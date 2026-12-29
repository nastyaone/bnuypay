import { Database } from "bun:sqlite";
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fsyncSync,
  linkSync,
  mkdtempSync,
  openSync,
  rmSync,
} from "node:fs";
import { dirname } from "node:path";
import { pipeline } from "node:stream/promises";
import { createVerifier } from "./verify";
import { hashPassword, usernamePattern, validPassword } from "./password";

const readyPath = "/api/health";
const local = `http://127.0.0.1:${process.env.PORT || 3000}`;
const origin = process.env.ORIGIN;
const dbPath = process.env.DB_PATH || "/data/bnuy.sqlite";
const [command, ...args] = process.argv.slice(2);

function usage() {
  console.log(`Usage: bnuy <command>

Commands:
  owner <username>             Create the first admin account
  owner --promote <username>   Grant admin access to an existing user
  doctor [--local]             Check readiness, HTTPS, login, and providers
  backup                       Write a verified SQLite backup to stdout
  restore                      Restore a verified SQLite backup from stdin
  ready                        Check local app and SQLite readiness`);
}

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

function verifyDatabase(path: string) {
  using db = new Database(path, { readonly: true });
  const result = db
    .query<{ integrity_check: string }, []>("PRAGMA integrity_check")
    .all();
  if (result.length !== 1 || result[0].integrity_check !== "ok")
    throw Error("SQLite integrity check failed.");
  const schema = db
    .query(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('user','account','pages','intents')",
    )
    .all();
  if (schema.length !== 4)
    throw Error("The file is missing the Bnuy Pay schema.");
}

function syncPath(path: string) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

async function readHiddenLine(prompt: string): Promise<string> {
  process.stderr.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return await new Promise<string>((resolve, reject) => {
    let value = "";
    const finish = () => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };
    const onData = (chunk: Buffer) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          finish();
          process.stderr.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003" || ch === "\u0004") {
          finish();
          process.stderr.write("\n");
          reject(Error("Cancelled."));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1);
        } else if (ch >= " ") {
          value += ch;
        }
      }
    };
    process.stdin.on("data", onData);
  });
}

async function readPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    return (await Bun.stdin.text()).replace(/\r?\n$/, "");
  }
  const password = await readHiddenLine("Owner password: ");
  const confirm = await readHiddenLine("Repeat password: ");
  if (password !== confirm) throw Error("Passwords did not match.");
  return password;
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

  const password = promote ? null : await readPassword();
  if (!promote && (password === null || !validPassword(password)))
    throw Error("Use 10–128 characters for your password.");
  const hash = password === null ? null : await hashPassword(password);
  await checkReady(local);
  using db = new Database(dbPath, { readwrite: true });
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

async function backup() {
  if (process.stdout.isTTY)
    throw Error(
      "Redirect stdout to a file, e.g.: docker compose exec -T pay bnuy backup > bnuy-backup.sqlite",
    );
  const temp = mkdtempSync("/tmp/bnuy-backup-");
  const copy = temp + "/db.sqlite";
  try {
    using db = new Database(dbPath, { readonly: true });
    db.exec("PRAGMA busy_timeout=10000");
    db.query("VACUUM INTO ?").run(copy);
    verifyDatabase(copy);
    await pipeline(createReadStream(copy), process.stdout);
  } finally {
    rmSync(temp, { force: true, recursive: true });
  }
}

async function restore() {
  if (process.stdin.isTTY)
    throw Error(
      "Pipe a backup file into stdin, e.g.: docker compose run --rm -T pay bnuy restore < bnuy-backup.sqlite",
    );
  if (
    ["", "-wal", "-shm", "-journal"].some((suffix) =>
      existsSync(dbPath + suffix),
    )
  )
    throw Error(
      `A database already exists at ${dbPath}. Restore into a fresh volume or stop the app and remove the existing database first.`,
    );

  const dir = dirname(dbPath);
  const temp = mkdtempSync(dir + "/.restore-");
  const copy = temp + "/db.sqlite";
  try {
    await pipeline(
      process.stdin,
      createWriteStream(copy, { mode: 0o600, flags: "wx" }),
    );
    verifyDatabase(copy);
    syncPath(copy);
    // Both files live on the same volume. Linking fails if a database appears
    // concurrently, without overwriting it.
    linkSync(copy, dbPath);
    syncPath(dir);
    console.log(`Restored verified database to ${dbPath}.`);
  } finally {
    rmSync(temp, { force: true, recursive: true });
  }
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
      // Only test header spoofing against custom reverse proxies. Cloudflare's
      // edge rejects external requests that include CF-Connecting-IP with 403.
      if (addressHeader && process.env.TRUST_CLOUDFLARE !== "true") {
        headers.set(addressHeader, "invalid-client-address");
      }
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
  if (
    !command ||
    command === "help" ||
    command === "--help" ||
    command === "-h"
  ) {
    usage();
  } else if (command === "ready" && args.length === 0) {
    await checkReady(local);
  } else if (command === "owner") {
    await owner(args);
  } else if (command === "backup" && args.length === 0) {
    await backup();
  } else if (command === "restore" && args.length === 0) {
    await restore();
  } else if (
    command === "doctor" &&
    (args.length === 0 || (args.length === 1 && args[0] === "--local"))
  ) {
    await doctor(args.length !== 0);
  } else {
    throw Error("Unknown command. Run `bnuy --help` for usage.");
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Operator command failed.",
  );
  process.exitCode = 1;
}
