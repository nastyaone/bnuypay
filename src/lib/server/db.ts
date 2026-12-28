import { readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { APIError } from "better-auth/api";
import { betterAuth } from "better-auth";
import { passkey } from "@better-auth/passkey";
import { getMigrations } from "better-auth/db/migration";
import { dev, building } from "$app/env";
import { env } from "node:process";
import { error } from "@sveltejs/kit";
import {
  defaultNetworks,
  evmNetworkIds,
  fresh,
  isEvmCoin,
  coins,
  type Profile,
} from "../pay";
import { createIntents } from "./intents";
const authSecret =
  !building && env.BETTER_AUTH_SECRET_FILE
    ? readFileSync(env.BETTER_AUTH_SECRET_FILE, "utf8").trim()
    : env.BETTER_AUTH_SECRET;
export const origin = env.ORIGIN || "http://localhost:5173";
export const local =
  dev && ["localhost", "127.0.0.1"].includes(new URL(origin).hostname);
if (
  !building &&
  !local &&
  (!env.ORIGIN ||
    !authSecret ||
    authSecret.length < 32 ||
    !origin.startsWith("https://"))
)
  throw Error(
    "Configure an HTTPS ORIGIN and a BETTER_AUTH_SECRET of at least 32 characters",
  );
function flag(name: string, fallback: boolean) {
  const value = env[name];
  if (value === undefined) return fallback;
  if (value !== "true" && value !== "false")
    throw Error(name + " must be true or false");
  return value === "true";
}
export const signups = flag("SIGNUPS_ENABLED", true);
export const githubLink = flag("GITHUB_LINK_ENABLED", true);
export const turnstile = flag(
  "TURNSTILE_ENABLED",
  !local || !!(env.TURNSTILE_SECRET_KEY || env.TURNSTILE_SITE_KEY),
);
if (
  !building &&
  turnstile &&
  (!env.TURNSTILE_SECRET_KEY || !env.TURNSTILE_SITE_KEY)
)
  throw Error("Set both Turnstile keys or set TURNSTILE_ENABLED=false");
if (!building && new URL(origin).origin !== origin)
  throw Error("ORIGIN must be an origin without a path or trailing slash");
export const db = new Database(
  building ? ":memory:" : env.DB_PATH || "bnuy.sqlite",
  { create: true },
);
db.exec(
  "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON",
);
export const auth = betterAuth({
  database: db,
  appName: "Bnuy Pay",
  baseURL: origin,
  secret: authSecret || crypto.randomUUID() + crypto.randomUUID(),
  emailAndPassword: {
    enabled: true,
    disableSignUp: !signups,
    minPasswordLength: 10,
    password: {
      hash: (p) => Bun.password.hash(p),
      verify: ({ hash, password }) => Bun.password.verify(password, hash),
    },
  },
  databaseHooks: {
    session: {
      create: {
        async before(session) {
          if (!active(session.userId))
            throw new APIError("FORBIDDEN", { message: "Account suspended." });
        },
      },
    },
  },
  plugins: [
    passkey({ rpName: "Bnuy Pay", rpID: new URL(origin).hostname, origin }),
  ],
});
await (await getMigrations(auth.options)).runMigrations();
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS unique_login ON user(name COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS pages(owner TEXT NOT NULL REFERENCES user(id),slug TEXT PRIMARY KEY,expires INTEGER,profile TEXT NOT NULL);
`);
if (
  !db.query("SELECT 1 FROM pragma_table_info('user') WHERE name='role'").get()
)
  db.exec("ALTER TABLE user ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
if (
  !db
    .query("SELECT 1 FROM pragma_table_info('user') WHERE name='suspended'")
    .get()
)
  db.exec("ALTER TABLE user ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0");
// Cover sign-ins already in progress when a suspension commits.
db.exec(`CREATE TRIGGER IF NOT EXISTS reject_suspended_session BEFORE INSERT ON session
WHEN (SELECT suspended FROM user WHERE id=NEW.userId)=1
BEGIN SELECT RAISE(ABORT, 'Account suspended'); END;`);
function active(id: string) {
  return !!db.query("SELECT 1 FROM user WHERE id=? AND suspended=0").get(id);
}
export async function activeSession(headers: Headers) {
  const session = await auth.api.getSession({ headers });
  return session && active(session.user.id) ? session : null;
}
const ownerCol = db
  .query<{ pk: number }, []>(
    "SELECT pk FROM pragma_table_info('pages') WHERE name='owner'",
  )
  .get();
if (ownerCol && ownerCol.pk === 1) {
  db.transaction(() => {
    db.exec(`CREATE TABLE pages_new(owner TEXT NOT NULL REFERENCES user(id),slug TEXT PRIMARY KEY,expires INTEGER,profile TEXT NOT NULL);
INSERT INTO pages_new(owner,slug,expires,profile) SELECT owner,slug,expires,profile FROM pages;
DROP TABLE pages;
ALTER TABLE pages_new RENAME TO pages;`);
  })();
}
db.exec("CREATE INDEX IF NOT EXISTS pages_owner ON pages(owner);");
db.exec("CREATE INDEX IF NOT EXISTS page_expiry ON pages(expires)");
export type Row = {
  owner: string;
  slug: string;
  expires: number | null;
  profile: string;
};
export const day = 86400000;
export function isAdmin(id: string) {
  return (
    db
      .query<{ role: string }, [string]>(
        "SELECT role FROM user WHERE id=? AND suspended=0",
      )
      .get(id)?.role === "admin"
  );
}
export function cleanup() {
  db.query("DELETE FROM pages WHERE expires<=?").run(Date.now());
}
export function pagesOf(id: string) {
  cleanup();
  return db
    .query<Row, [string]>(
      "SELECT * FROM pages WHERE owner=? ORDER BY rowid ASC",
    )
    .all(id);
}
export function ownedPage(id: string, slug: string) {
  cleanup();
  return db
    .query<Row, [string, string]>(
      "SELECT * FROM pages WHERE owner=? AND slug=?",
    )
    .get(id, slug);
}
export function mine(id: string) {
  return pagesOf(id)[0];
}
export function published(slug: string) {
  return db
    .query<Row, [string]>(
      "SELECT pages.* FROM pages JOIN user ON user.id=pages.owner WHERE slug=? AND expires IS NULL AND suspended=0",
    )
    .get(slug);
}
export function available(s: string) {
  if (
    !/^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/.test(s) ||
    [
      "api",
      "dashboard",
      "login",
      "signup",
      "admin",
      "settings",
      "support",
      "help",
      "bnuy",
      "about",
      "privacy",
      "terms",
      "auth",
      "assets",
      "pay",
      "security",
    ].includes(s)
  )
    return false;
  cleanup();
  return !db.query("SELECT 1 FROM pages WHERE slug=?").get(s);
}
export const claim = db.transaction((id: string, s: string) => {
  if (!available(s)) error(409, "This link is no longer available.");
  if (!isAdmin(id) && pagesOf(id).length > 0)
    error(409, "Your account can only have one page.");
  db.query("INSERT INTO pages(owner,slug,expires,profile) VALUES(?,?,?,?)").run(
    id,
    s,
    Date.now() + day,
    JSON.stringify(fresh(s)),
  );
});
export function profile(row: Row): Profile {
  const p: Profile = JSON.parse(row.profile);
  // Replace only the old untouched preset on pages without any EVM wallet.
  // Explicit choices and existing payment routes must survive the default change.
  if (
    p.networks?.join() === evmNetworkIds.join() &&
    !coins.some((c) => isEvmCoin(c) && p.wallets[c])
  ) {
    p.networks = [...defaultNetworks];
  }
  return p;
}
export const intents = createIntents(db);
if (!building) intents.startBackground();
