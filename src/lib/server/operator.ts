import { Database } from "bun:sqlite";
import { createVerifier } from "./verify";
import { hashPassword, usernamePattern, validPassword } from "./password";

const readyPath = "/api/health";
const local = `http://127.0.0.1:${process.env.PORT || 3000}`;
const origin = process.env.ORIGIN;
const [command, ...args] = process.argv.slice(2);

function request(url: string, headers?: Headers) {
  return fetch(url, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
}

async function checkReady(base: string) {
  const res = await request(base + readyPath);
  if (!res.ok) throw Error(`readiness returned HTTP ${res.status}`);
  const body = await res.json();
  if (body.app !== "bnuypay" || body.ready !== true)
    throw Error("unexpected readiness response");
}

async function owner(args: string[]) {
  const promote = args[0] === "--promote";
  const username = (promote ? args[1] : args[0])?.trim().toLowerCase();
  if (
    !username ||
    !usernamePattern.test(username) ||
    args.length !== (promote ? 2 : 1)
  )
    throw Error(
      "Use a username with 3–32 letters, numbers, underscores or hyphens.",
    );

  const password = promote
    ? null
    : (await Bun.stdin.text()).replace(/\r?\n$/, "");
  if (!promote && !validPassword(password))
    throw Error("Use 10–128 characters for your password.");
  const hash = password === null ? null : await hashPassword(password);
  await checkReady(local);
  using db = new Database(process.env.DB_PATH || "/data/bnuy.sqlite", {
    readwrite: true,
  });
  db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
  db.transaction(() => {
    if (db.query("SELECT 1 FROM user WHERE role='admin'").get())
      throw Error("An owner already exists.");
    const account = db
      .query<{ id: string; suspended: number }, [string]>(
        "SELECT id,suspended FROM user WHERE name=? COLLATE NOCASE",
      )
      .get(username);

    if (promote) {
      if (!account || account.suspended)
        throw Error("Choose an existing active account.");
      db.query("UPDATE user SET role='admin' WHERE id=?").run(account.id);
      return;
    }

    if (account)
      throw Error(
        "Username already taken. Use owner --promote to grant access to an existing account.",
      );
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.query(
      "INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt,role) VALUES(?,?,?,0,?,?,'admin')",
    ).run(id, username, `${crypto.randomUUID()}@user.invalid`, now, now);
    // Match Better Auth's email/password account representation. Login uses the
    // same internal alias and password hash as an account created through signup.
    db.query(
      "INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,'credential',?,?,?,?)",
    ).run(crypto.randomUUID(), id, id, hash, now, now);
  }).immediate();
  console.log(`Owner ${username} can sign in at ${origin}/login.`);
}

async function doctor(localOnly: boolean) {
  try {
    await checkReady(local);
    console.log("OK Local app and SQLite are ready.");
  } catch {
    throw Error(
      "Local readiness failed. Check `docker compose logs --tail 50 pay` for startup or database errors.",
    );
  }
  if (localOnly) return;

  let failed = false;
  try {
    if (!origin) throw Error("Missing origin");
    await checkReady(origin);
    console.log("OK Public HTTPS reaches Bnuy Pay.");
  } catch {
    console.error(
      "FAIL Public HTTPS. Check ORIGIN, DNS, the TLS certificate, and proxy routing to the app port.",
    );
    failed = true;
  }
  if (!failed) {
    try {
      const headers = new Headers();
      const addressHeader = process.env.ADDRESS_HEADER;
      if (addressHeader) headers.set(addressHeader, "invalid-client-address");
      if (process.env.TRUST_CLOUDFLARE === "true")
        headers.set("cf-connecting-ip", "invalid-client-address");
      const res = await request(origin + "/login", headers);
      const html = res.headers.get("content-type")?.includes("text/html");
      await res.body?.cancel();
      if (!res.ok || !html) throw Error("Login response");
      console.log("OK Public login route accepts the proxy configuration.");
    } catch {
      console.error(
        "FAIL Public login. Check proxy access rules and whether the proxy overwrites the configured client IP header.",
      );
      failed = true;
    }
  }
  const providers = Object.entries(createVerifier().providerHeights());
  const results = await Promise.allSettled(providers.map(([, probe]) => probe));
  results.forEach((result, index) => {
    const name = providers[index][0];
    if (
      result.status === "fulfilled" &&
      Number.isSafeInteger(result.value) &&
      result.value > 0
    ) {
      console.log(`OK ${name} provider responded.`);
    } else {
      console.error(
        `FAIL ${name} provider. Check its URL, network access, and rate limits.`,
      );
      failed = true;
    }
  });
  if (failed) process.exitCode = 1;
}

try {
  if (command === "ready" && args.length === 0) await checkReady(local);
  else if (command === "owner") await owner(args);
  else if (
    command === "doctor" &&
    (args.length === 0 || (args.length === 1 && args[0] === "--local"))
  )
    await doctor(args.length !== 0);
  else throw Error("Unknown operator command.");
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Operator command failed.",
  );
  process.exitCode = 1;
}
