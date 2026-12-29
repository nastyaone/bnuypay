import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("legacy pages schema migration preserves existing page and allows multi-page admins via API", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bnuy-admin-test-"));
  const dbPath = join(dir, "test.sqlite");
  const port = 5197;
  const origin = `http://127.0.0.1:${port}`;

  // Seed a legacy database with owner PRIMARY KEY on pages and no role column on user
  const seed = new Database(dbPath, { create: true });
  seed.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);
    CREATE TABLE pages(owner TEXT PRIMARY KEY REFERENCES user(id),slug TEXT UNIQUE NOT NULL,expires INTEGER,profile TEXT NOT NULL);
  `);
  seed
    .query(
      `INSERT INTO "user" (id, name, email, emailVerified, image, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?)`,
    )
    .run(
      "legacy-owner-1",
      "legacyuser",
      "legacy@user.invalid",
      0,
      null,
      new Date().toISOString(),
      new Date().toISOString(),
    );
  seed
    .query(`INSERT INTO pages(owner, slug, expires, profile) VALUES (?,?,?,?)`)
    .run(
      "legacy-owner-1",
      "legacypage",
      null,
      JSON.stringify({
        slug: "legacypage",
        name: "Legacy",
        bio: "",
        theme: "Cloud",
        layout: "Classic",
        font: "Grotesk",
        shape: "Round",
        wallets: { BTC: "1BoatSLRHtKNngkdXEeobR76b53LETtpyT" },
        version: "v-legacy",
      }),
    );
  seed.close();

  const proc = Bun.spawn(
    [
      "bun",
      "--bun",
      "node_modules/vite/bin/vite.js",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "development",
        SIGNUPS_ENABLED: "true",
        PAYMENT_FOOTER_ENABLED: "true",
        TURNSTILE_ENABLED: "false",
        ORIGIN: origin,
        DB_PATH: dbPath,
        TURNSTILE_SECRET_KEY: "",
        TURNSTILE_SITE_KEY: "",
      },
      stdout: "ignore",
      stderr: "inherit",
    },
  );

  try {
    // Wait for dev server to start and run migrations
    let ready = false;
    for (let i = 0; i < 120; i++) {
      try {
        const r = await fetch(`${origin}/api/available?slug=probe`);
        if (r.ok) {
          ready = true;
          break;
        }
      } catch {}
      await Bun.sleep(250);
    }
    expect(ready).toBeTrue();

    const db = new Database(dbPath);

    // 1. Legacy page is preserved and migrated to slug PRIMARY KEY
    const legacyPub = await fetch(`${origin}/legacypage`);
    expect(legacyPub.status).toBe(200);
    expect(await legacyPub.text()).toContain('class="powered');
    const cols = db
      .query<{ name: string; pk: number }, []>(
        "SELECT name, pk FROM pragma_table_info('pages')",
      )
      .all();
    expect(cols.find((c) => c.name === "slug")?.pk).toBe(1);
    expect(cols.find((c) => c.name === "owner")?.pk).toBe(0);

    // Helper for authenticated requests
    const api = async (
      path: string,
      body: Record<string, unknown>,
      cookie = "",
    ) => {
      const headers: Record<string, string> = {
        origin,
        "content-type": "application/json",
      };
      if (cookie) headers.cookie = cookie;
      return fetch(`${origin}/api/${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
    };

    const getCookie = (res: Response) =>
      res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");

    // 2. Non-admin user can claim 1 page (on signup) but NOT a 2nd page
    const regularSignup = await api("signup", {
      username: "regularuser",
      password: "super-secret-password-1",
      slug: "regular-one",
    });
    expect(regularSignup.status).toBe(200);
    const regularCookie = getCookie(regularSignup);

    const regularSecond = await api(
      "claim",
      { slug: "regular-two" },
      regularCookie,
    );
    expect(regularSecond.status).toBe(409);

    // 3. Admin user can create and manage multiple pages independently
    const adminSignup = await api("signup", {
      username: "nastya_test",
      password: "super-secret-password-2",
      slug: "page-one",
    });
    expect(adminSignup.status).toBe(200);
    const adminCookie = getCookie(adminSignup);

    // Promote user to admin in SQLite
    db.query(
      "UPDATE user SET role='admin' WHERE lower(name)='nastya_test'",
    ).run();

    // Claim 2nd and 3rd pages
    const claimTwo = await api("claim", { slug: "page-two" }, adminCookie);
    expect(claimTwo.status).toBe(200);
    const claimThree = await api("claim", { slug: "page-three" }, adminCookie);
    expect(claimThree.status).toBe(200);

    // Cannot claim duplicate slug
    const claimDup = await api("claim", { slug: "page-two" }, adminCookie);
    expect(claimDup.status).toBe(409);

    // Fetch current profiles from DB to get versions
    const getRow = (s: string) =>
      db
        .query<{ profile: string; expires: number | null }, [string]>(
          "SELECT profile, expires FROM pages WHERE slug=?",
        )
        .get(s)!;

    const p1 = JSON.parse(getRow("page-one").profile);
    const p2 = JSON.parse(getRow("page-two").profile);

    // Publish page-one with BTC wallet, leave page-two as draft with ETH wallet
    p1.name = "Page One";
    p1.wallets = { BTC: "1BoatSLRHtKNngkdXEeobR76b53LETtpyT" };
    const pub1 = await api("publish", p1, adminCookie);
    expect(pub1.status).toBe(200);

    p2.name = "Page Two";
    p2.wallets = { ETH: "0x000000000000000000000000000000000000dEaD" };
    const save2 = await api("save", p2, adminCookie);
    expect(save2.status).toBe(200);
    const saved2 = await save2.json();

    // page-one is public, page-two is still draft (404), and page-one wasn't clobbered
    expect((await fetch(`${origin}/page-one`)).status).toBe(200);
    expect((await fetch(`${origin}/page-two`)).status).toBe(404);
    expect(JSON.parse(getRow("page-one").profile).name).toBe("Page One");
    expect(JSON.parse(getRow("page-two").profile).name).toBe("Page Two");

    // Publish page-two as well -> both are live
    const pub2 = await api("publish", saved2.profile, adminCookie);
    expect(pub2.status).toBe(200);
    const published2 = await pub2.json();
    expect((await fetch(`${origin}/page-two`)).status).toBe(200);

    const setHomepage = (slug: string, cookie: string) =>
      fetch(origin + "/admin/self-host", {
        method: "POST",
        headers: { origin, cookie, accept: "text/html" },
        body: new URLSearchParams({ homepage: slug }),
        redirect: "manual",
      });
    expect((await setHomepage("page-two", "")).status).toBe(303);
    expect((await setHomepage("page-two", regularCookie)).status).toBe(403);
    expect((await setHomepage("page-three", adminCookie)).status).toBe(400);
    expect((await setHomepage("page-two", adminCookie)).status).toBe(200);
    expect(await (await fetch(origin + "/")).text()).toContain("Page Two");

    // Dashboard renders page switcher + New page for admin, not for regular user
    const adminDash = await (
      await fetch(`${origin}/dashboard?page=page-two`, {
        headers: { cookie: adminCookie },
      })
    ).text();
    expect(adminDash).toContain("/page-one");
    expect(adminDash).toContain("/page-two");
    expect(adminDash).toContain("/page-three");
    expect(adminDash).toContain("New page");
    expect(adminDash).toContain("My pages");
    expect(adminDash).toContain("/dashboard/account?page=page-two");

    const regularDash = await (
      await fetch(`${origin}/dashboard`, {
        headers: { cookie: regularCookie },
      })
    ).text();
    expect(regularDash).toContain("/regular-one");
    expect(regularDash).not.toContain("New page");
    expect(regularDash).toContain("My page");
    expect(regularDash).toContain('href="/dashboard/account"');
    expect(regularDash).not.toContain("Active sessions");
    expect(regularDash).not.toContain("Session started");
    expect(regularDash).not.toContain("Add passkey");
    const accountPath = "/dashboard/account";
    const account = await fetch(origin + accountPath, {
      headers: { cookie: regularCookie },
    });
    expect(account.status).toBe(200);
    expect(account.headers.get("cache-control")).toContain("no-store");
    const accountData = await fetch(origin + accountPath + "/__data.json", {
      headers: { cookie: regularCookie },
    });
    expect(accountData.status).toBe(200);
    expect(accountData.headers.get("cache-control")).toContain("no-store");
    const settings = await account.text();
    for (const text of [
      "regularuser",
      "Change password",
      "Optional",
      "Add passkey",
      "This session",
      "Recent activity",
      "Log out",
    ])
      expect(settings).toContain(text);
    expect(settings).not.toContain("Release link");
    expect(settings).not.toContain("/regular-one");
    expect(settings).not.toContain("nastya_test");
    expect(settings).not.toContain("super-secret-password-1");

    // Releasing page-two removes ONLY page-two; page-one & page-three stay intact
    const rel2 = await api("release", published2.profile, adminCookie);
    expect(rel2.status).toBe(200);
    expect((await fetch(`${origin}/page-two`)).status).toBe(404);
    expect((await fetch(`${origin}/page-one`)).status).toBe(200);
    expect(getRow("page-three")).toBeTruthy();
    expect(await (await fetch(origin + "/")).text()).toContain(
      "One payment link for all your wallets.",
    );

    const free = async (slug: string) =>
      (await (await fetch(origin + "/api/available?slug=" + slug)).json()).free;
    expect(await free("page-two")).toBeFalse();
    expect((await api("claim", { slug: "page-two" }, adminCookie)).status).toBe(
      409,
    );
    const unpublish = await api(
      "unpublish",
      (await pub1.json()).profile,
      adminCookie,
    );
    expect(unpublish.status).toBe(200);
    expect(getRow("page-one").expires).toBe(0);
    expect(await free("page-one")).toBeFalse();
    expect(
      (await api("publish", (await unpublish.json()).profile, adminCookie))
        .status,
    ).toBe(200);
    db.exec("UPDATE pages SET expires=1 WHERE slug='page-three'");
    expect(await free("page-three")).toBeTrue();

    const visit = (path: string, cookie = "") =>
      fetch(origin + path, { headers: { cookie }, redirect: "manual" });
    const ownSignup = await visit("/signup", regularCookie);
    expect(ownSignup.status).toBe(303);
    expect(ownSignup.headers.get("location")).toBe("/dashboard");
    const adminSignupPage = await visit("/signup", adminCookie);
    expect(adminSignupPage.status).toBe(200);
    expect(await adminSignupPage.text()).toContain("Choose your link");
    expect((await visit(accountPath)).status).toBe(303);
    expect((await visit("/admin")).status).toBe(303);
    expect((await visit("/admin", regularCookie)).status).toBe(403);
    const directory = await visit("/admin", adminCookie);
    expect(directory.status).toBe(200);
    expect(directory.headers.get("cache-control")).toContain("no-store");
    const html = await directory.text();
    expect(html).toContain("regularuser");
    expect(html).toContain("/legacypage");
    expect(html).not.toContain("legacy@user.invalid");
    const owner = db
      .query<{ owner: string }, []>(
        "SELECT owner FROM pages WHERE slug='regular-one'",
      )
      .get()!.owner;
    const suspend = { action: "suspend", owner };
    const adminId = db
      .query<{ id: string }, []>("SELECT id FROM user WHERE role='admin'")
      .get()!.id;
    expect(
      (await api("admin", { ...suspend, owner: adminId }, adminCookie)).status,
    ).toBe(403);
    expect((await api("admin", suspend, regularCookie)).status).toBe(403);
    const regular = JSON.parse(getRow("regular-one").profile);
    regular.wallets = p1.wallets;
    const published = await (
      await api("publish", regular, regularCookie)
    ).json();
    expect((await visit("/regular-one")).status).toBe(200);
    expect((await setHomepage("regular-one", adminCookie)).status).toBe(200);
    const credentials = {
      username: "regularuser",
      password: "super-secret-password-1",
    };
    const otherCookie = getCookie(await api("login", credentials));
    expect((await api("admin", suspend, adminCookie)).status).toBe(200);
    expect(await (await fetch(origin + "/")).text()).toContain(
      "One payment link for all your wallets.",
    );
    for (const cookie of [regularCookie, otherCookie]) {
      expect((await visit("/dashboard", cookie)).status).toBe(303);
      expect((await visit(accountPath, cookie)).status).toBe(303);
      expect((await api("save", published.profile, cookie)).status).toBe(401);
    }
    const blocked = await api("login", credentials);
    expect(blocked.status).toBe(403);
    expect(getCookie(blocked)).toBe("");
    for (const path of [
      "/regular-one",
      "/regular-one/oembed.json",
      "/regular-one/share/og.png",
      "/.well-known/lnurlp/regular-one",
    ])
      expect((await visit(path)).status).toBe(404);
    for (const path of ["quote", "intent"])
      expect(
        (await api(path, { ...published.profile, coin: "BTC" })).status,
      ).toBe(409);
    expect(
      (await api("admin", { action: "restore", owner }, adminCookie)).status,
    ).toBe(200);
    expect((await visit("/regular-one")).status).toBe(200);
    expect((await visit("/dashboard", regularCookie)).status).toBe(303);
    expect((await api("login", credentials)).status).toBe(200);
    const remove = {
      action: "delete",
      owner,
      slug: "regular-one",
      version: regular.version,
    };
    expect((await api("admin", remove, adminCookie)).status).toBe(409);
    remove.version = published.profile.version;
    expect((await api("admin", remove, adminCookie)).status).toBe(200);
    expect((await visit("/regular-one")).status).toBe(404);
    expect((await visit("/page-one")).status).toBe(200);
    expect(await free("regular-one")).toBeFalse();
    expect((await visit("/api/intent?id=old")).status).toBe(405);
    const invalid = await api("intent-status", { id: crypto.randomUUID() });
    expect(invalid.status).toBe(403);
    expect(invalid.headers.get("cache-control")).toContain("no-store");
    const remote = db
      .query<{ id: string }, [string]>("SELECT id FROM session WHERE userId=?")
      .get(owner)!;
    const live = getCookie(await api("login", credentials));
    expect((await visit(accountPath, live)).status).toBe(200);
    expect((await api("revoke-session", remote, adminCookie)).status).toBe(409);
    expect((await api("revoke-session", remote, live)).status).toBe(200);
    const spare = getCookie(await api("login", credentials));
    const newPassword = crypto.randomUUID();
    const changed = await api(
      "change-password",
      { currentPassword: credentials.password, newPassword },
      live,
    );
    expect(changed.status).toBe(200);
    expect((await visit("/dashboard", spare)).status).toBe(303);
    expect((await visit("/dashboard", getCookie(changed))).status).toBe(200);
    expect(
      (await api("login", { ...credentials, password: newPassword })).status,
    ).toBe(200);
    db.close();
  } finally {
    proc.kill();
    await proc.exited.catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
