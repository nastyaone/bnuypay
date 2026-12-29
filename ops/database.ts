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
import { pipeline } from "node:stream/promises";

const command = process.argv.at(-1);
const database = "/data/bnuy.sqlite";

function verify(path: string) {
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

function sync(path: string) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

async function main() {
  if (command !== "snapshot" && command !== "restore")
    throw Error("Unknown database command.");
  const restoring = command === "restore";
  if (
    restoring &&
    ["", "-wal", "-shm", "-journal"].some((suffix) =>
      existsSync(database + suffix),
    )
  )
    throw Error(
      "The target volume already has a database. Choose a fresh Compose project.",
    );

  const temp = mkdtempSync(restoring ? "/data/.restore-" : "/tmp/bnuy-backup-");
  const copy = temp + "/db.sqlite";
  try {
    if (restoring) {
      await pipeline(
        process.stdin,
        createWriteStream(copy, { mode: 0o600, flags: "wx" }),
      );
      verify(copy);
      sync(copy);
      // Both files live on the same volume. Linking fails if a database has
      // appeared since the check above, without overwriting it.
      linkSync(copy, database);
      sync("/data");
    } else {
      using db = new Database(database, { readonly: true });
      db.exec("PRAGMA busy_timeout=10000");
      db.query("VACUUM INTO ?").run(copy);
      verify(copy);
      await pipeline(createReadStream(copy), process.stdout);
    }
  } finally {
    rmSync(temp, { force: true, recursive: true });
  }
}

try {
  await main();
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Database operation failed.",
  );
  process.exitCode = 1;
}
