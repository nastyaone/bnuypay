import { error, json, type RequestHandler } from "@sveltejs/kit";
import { env } from "node:process";
import {
  db,
  auth,
  activeSession,
  signups,
  turnstile,
  origin,
  isAdmin,
  ownedPage,
  claim,
  checkout,
  recordEvent,
  available,
  published,
  profile,
  intents,
} from "#lib/server/db";
import { validate, validAddress } from "#lib/server/validate";
import {
  coins,
  fiats,
  isEvmCoin,
  activeNetworks,
  receiverAddress,
  paymentMethods,
  type Coin,
  type EvmNetwork,
  type Fiat,
} from "#lib/pay";
import { createRates } from "#lib/server/rates";
import { moderate } from "#lib/server/admin";
import {
  limit,
  client,
  clientAddress,
  loginThrottle,
  authWork,
  paymentWork,
  boundedRequest,
} from "#lib/server/limits";
const rates = createRates(db);
const logins = loginThrottle();
async function verify(token: string, action: string) {
  if (!turnstile) return;
  if (!env.TURNSTILE_SECRET_KEY || !env.TURNSTILE_SITE_KEY)
    error(503, "Verification is not configured.");
  if (typeof token !== "string" || !token || token.length > 2048)
    error(403, "Complete verification first.");
  const r = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET_KEY,
        response: token,
      }),
      signal: AbortSignal.timeout(8000),
    },
  );
  const result = await r.json();
  if (
    !result.success ||
    result.hostname !== new URL(origin).hostname ||
    result.action !== action
  )
    error(403, "Verification failed. Please try again.");
}
const handler: RequestHandler = async (event) => {
  let { request } = event;
  const { params, url } = event;
  const path = params.path!,
    ip = client(event);
  limit(ip, "all", 120);
  if (
    request.method === "POST" &&
    (request.headers.get("origin") !== origin ||
      !request.headers.get("content-type")?.startsWith("application/json"))
  )
    error(403, "Invalid request origin.");
  if (path === "signup" && !signups) error(403, "Signups are closed.");
  if (request.method === "POST")
    request = await boundedRequest(
      request,
      ["save", "publish"].includes(path) ? 512000 : 16000,
    );
  if (
    path.startsWith("auth/") ||
    path === "signup" ||
    path === "login" ||
    path === "change-password"
  ) {
    const headers = new Headers(request.headers);
    headers.set("x-bnuy-client", clientAddress(event));
    request = new Request(request, { headers });
  }
  if (/^auth\/passkey\/[a-z-]+$/.test(path) || path === "auth/sign-out") {
    limit(ip, "passkey", 30);
    return authWork(() => auth.handler(request));
  }
  if (path === "available")
    return json(
      { free: available(url.searchParams.get("slug") || "") },
      { headers: { "cache-control": "no-store" } },
    );
  if (request.method !== "POST") error(405);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") error(400);
  const slug = typeof body.slug === "string" ? body.slug : "";
  if (path === "signup" || path === "login") {
    limit(ip, "auth", 10);
    if (path === "signup") limit("global", "registrations", 30);
    return authWork(async () => {
      await verify(body.token, path);
      const name = String(body.username || "")
          .trim()
          .toLowerCase(),
        password = body.password;
      if (
        typeof password !== "string" ||
        password.length < 10 ||
        password.length > 128
      )
        error(400, "Use 10–128 characters for your password.");
      const signup = path === "signup";
      if (
        "email" in body ||
        typeof body.username !== "string" ||
        !/^[a-z0-9_-]{3,32}$/.test(name)
      )
        error(
          400,
          "Use a username with 3–32 letters, numbers, underscores or hyphens.",
        );
      if (signup && !available(slug))
        error(409, "This link is no longer available.");
      // Better Auth requires an internal identifier for password accounts.
      // The client can never set or use it to authenticate.
      const alias = signup
        ? undefined
        : db
            .query<{ email: string }, [string]>(
              "SELECT email FROM user WHERE name=?",
            )
            .get(name)?.email;
      const email = alias ?? crypto.randomUUID() + "@user.invalid";
      if (signup && db.query("SELECT 1 FROM user WHERE name=?").get(name))
        error(409, "Username already taken.");
      if (!signup) logins.check(name);
      const result = signup
        ? await auth.api.signUpEmail({
            body: { email, password, name },
            headers: request.headers,
            asResponse: true,
          })
        : await auth.api.signInEmail({
            body: { email, password },
            headers: request.headers,
            asResponse: true,
          });
      if (!signup) logins.record(name, result.ok);
      if (!signup && result.status === 403)
        error(403, "This account is suspended.");
      if (!result.ok)
        error(
          400,
          signup
            ? "Check your details or try another username."
            : "Incorrect login or password.",
        );
      const { user } = await result.json();
      const headers = new Headers();
      for (const cookie of result.headers.getSetCookie())
        headers.append("set-cookie", cookie);
      let lost = false;
      if (signup) {
        if (available(slug)) claim.immediate(user.id, slug);
        else lost = true;
      }
      return json({ lost }, { headers });
    });
  }
  if (path === "quote") {
    limit(ip, "quote", 60);
    const c = body.coin as Coin;
    if (!coins.includes(c)) error(400, "Unknown currency.");
    const row = published(slug);
    if (
      !row ||
      profile(row).version !== body.version ||
      !paymentMethods(profile(row)).includes(c)
    )
      error(409, "Page changed. Reload before continuing.");
    const p = profile(row);
    const fiat: Fiat =
      body.fiat && Object.hasOwn(fiats, body.fiat)
        ? body.fiat
        : p.fiat || "USD";
    const quote = await rates.quote(c, body.usd, fiat);
    return json(quote, { headers: { "cache-control": "no-store" } });
  }
  if (path === "intent") {
    limit(ip, "intent", 20);
    const row = published(slug),
      c = body.coin as Coin;
    if (!row || profile(row).version !== body.version)
      error(409, "Page changed. Reload before continuing.");
    const p = profile(row);
    const msg = typeof body.message === "string" ? body.message.trim() : "";
    if (!coins.includes(c) || msg.length > 280)
      error(400, "Check your amount and message.");
    let network: EvmNetwork | null = null;
    if (isEvmCoin(c)) {
      const allowed = activeNetworks(p, c);
      const requested = body.network as EvmNetwork | undefined;
      if (
        !allowed.length ||
        (requested != null && !allowed.includes(requested))
      )
        error(400, "This network isn’t enabled for this payment method.");
      network = requested ?? allowed[0];
    }
    const fiat: Fiat =
      body.fiat && Object.hasOwn(fiats, body.fiat)
        ? body.fiat
        : p.fiat || "USD";
    const addr = receiverAddress(p, c, network);
    if (!addr) error(400, "No receiving address is active for this network.");
    const { amount, usd, quotedAt, quoteExpires } = rates.reported(
      c,
      body.usd,
      body.rateId,
      fiat,
    );
    limit("global", "create", 120);
    limit(slug, "page-create", 40);
    const created = await paymentWork(() =>
      intents.create({
        owner: row.owner,
        slug,
        coin: c,
        network,
        address: addr,
        fiat,
        usd,
        amount,
        message: msg,
        quotedAt,
        quoteExpires,
        validateDestination() {
          const current = published(slug);
          if (!current || current.owner !== row.owner) return false;
          const active = profile(current);
          return (
            active.version === p.version &&
            receiverAddress(active, c, network) === addr
          );
        },
      }),
    );
    created.access = checkout.issue(created.id, created.expires);
    return json(created, { headers: { "cache-control": "no-store" } });
  }
  if (path === "intent-status") {
    const id = checkout.require(body.id, body.access);
    return json(await paymentWork(() => intents.check(id)));
  }
  if (path === "intent-proof") {
    limit(ip, "proof", 15);
    const id = checkout.require(body.id, body.access);
    limit("global", "proofs", 90);
    const updated = await paymentWork(() =>
      intents.submitProof(id, body.txHash, body.txKey),
    );
    return json(updated, { headers: { "cache-control": "no-store" } });
  }
  const session = await activeSession(request.headers);
  if (!session) error(401, "Please log in again.");
  const id = session.user.id;
  if (path === "dismiss-review") {
    if (typeof body.id !== "string") error(400);
    intents.dismissReview(id, body.id);
    return json({ ok: true });
  }
  if (path === "change-password") {
    limit(ip, "change-password", 5);
    limit(id, "change-password-user", 5);
    const { currentPassword, newPassword } = body;
    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string" ||
      newPassword.length < 10 ||
      newPassword.length > 128 ||
      newPassword === currentPassword
    )
      error(400, "Choose a different password with 10–128 characters.");
    const result = await authWork(() =>
      auth.api.changePassword({
        asResponse: true,
        headers: request.headers,
        body: { currentPassword, newPassword, revokeOtherSessions: true },
      }),
    );
    if (!result.ok)
      error(
        400,
        "Could not change your password. Check your current password.",
      );
    const headers = new Headers();
    for (const cookie of result.headers.getSetCookie())
      headers.append("set-cookie", cookie);
    recordEvent(id, "Password changed and other sessions closed");
    return json({ ok: true }, { headers });
  }
  if (path === "revoke-session") {
    if (typeof body.id !== "string" || body.id === session.session.id)
      error(400);
    const result = db
      .query("DELETE FROM session WHERE userId=? AND id=?")
      .run(id, body.id);
    if (!result.changes) error(409, "This session has already ended.");
    recordEvent(id, "Remote session closed");
    return json({ ok: true });
  }
  if (path === "admin") {
    limit(ip, "admin", 30);
    moderate.immediate(id, body);
    recordEvent(id, "Moderation action: " + body.action);
    return json({ ok: true });
  }
  if (path === "check-address") {
    if (
      !coins.includes(body.coin) ||
      typeof body.address !== "string" ||
      !validAddress(body.coin, body.address)
    )
      error(400, "Check the receiving address for this asset.");
    return json({ ok: true });
  }
  if (path === "claim") {
    limit(ip, "claim", isAdmin(id) ? 30 : 5);
    claim.immediate(id, slug);
    recordEvent(id, "Claimed /" + slug);
    return json({ ok: true, slug });
  }
  const row = slug ? ownedPage(id, slug) : undefined;
  if (!row || profile(row).version !== body.version)
    error(409, "Your page changed or expired. Reload to continue.");
  if (path === "release") {
    db.query("DELETE FROM pages WHERE owner=? AND slug=?").run(id, row.slug);
    recordEvent(id, "Released /" + slug);
    return json({ ok: true });
  }
  if (!["save", "publish", "unpublish"].includes(path)) error(404);
  const p = path === "unpublish" ? profile(row) : validate(body, row.slug);
  p.version = crypto.randomUUID();
  if (path === "unpublish" && row.expires !== null)
    error(409, "Already unpublished.");
  const expires =
    path === "publish" ? null : path === "unpublish" ? 0 : row.expires;
  if (
    path === "publish" &&
    db
      .query("SELECT 1 FROM published_names WHERE slug=? AND owner<>?")
      .get(slug, id)
  )
    error(
      409,
      "This link has conflicting ownership records. Contact the operator or choose another link.",
    );
  if (expires === null && !paymentMethods(p).length)
    error(400, "Add a receiving address in Wallets first.");
  db.query("UPDATE pages SET profile=?,expires=? WHERE owner=? AND slug=?").run(
    JSON.stringify(p),
    expires,
    id,
    row.slug,
  );
  const previous = profile(row);
  if (path !== "save")
    recordEvent(
      id,
      (path === "publish" ? "Published /" : "Unpublished /") + slug,
    );
  if (
    JSON.stringify([p.wallets, p.receivers, p.networks]) !==
    JSON.stringify([previous.wallets, previous.receivers, previous.networks])
  )
    recordEvent(id, "Changed wallets on /" + slug);
  return json({ profile: p, expires });
};
export const GET = handler,
  POST = handler;
