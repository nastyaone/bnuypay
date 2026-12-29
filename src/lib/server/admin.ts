import { error } from "@sveltejs/kit";
import { cleanup, db, isAdmin } from "./db";

export const moderate = db.transaction(
  (actor: string, input: Record<string, unknown>) => {
    if (!isAdmin(actor)) error(403, "Admin access required.");
    const { action, owner, slug, version } = input;
    if (typeof owner !== "string") error(400);
    if (action === "delete") {
      if (typeof slug !== "string" || typeof version !== "string") error(400);
      const result = db
        .query(
          `DELETE FROM pages WHERE owner=? AND slug=?
      AND json_extract(profile,'$.version')=?`,
        )
        .run(owner, slug, version);
      if (!result.changes) error(409, "Page changed. Refresh and try again.");
      return;
    }
    if (action !== "suspend" && action !== "restore") error(400);
    if (actor === owner || isAdmin(owner))
      error(403, "Admin accounts are protected.");
    const suspended = Number(action === "suspend");
    const result = db
      .query("UPDATE user SET suspended=? WHERE id=? AND suspended<>?")
      .run(suspended, owner, suspended);
    if (!result.changes) error(409, "Account changed. Refresh and try again.");
    if (suspended) db.query("DELETE FROM session WHERE userId=?").run(owner);
  },
);

type Account = { id: string; name: string; role: string; suspended: number };
type Site = { slug: string; expires: number | null; version: string };
export function directory(actor: string, url: URL) {
  if (!isAdmin(actor)) error(403, "Admin access required.");
  cleanup();
  const search = (url.searchParams.get("q") || "")
    .trim()
    .toLowerCase()
    .slice(0, 64);
  const filter =
    url.searchParams.get("status") === "suspended" ? "suspended" : "all";
  const where = `WHERE (?='all' OR suspended=1) AND
    (?='' OR instr(lower(name),?) OR EXISTS (SELECT 1 FROM pages WHERE owner=user.id AND instr(slug,?)))`;
  const args = [filter, search, search, search];
  const count = db
    .query<{ total: number }, string[]>(
      `SELECT count(*) total FROM user ${where}`,
    )
    .get(...args)!.total;
  const size = 25;
  const last = Math.max(1, Math.ceil(count / size));
  const page = Math.max(
    1,
    Math.min(last, Math.floor(Number(url.searchParams.get("page"))) || 1),
  );
  const sites = db.query<
    Site,
    [string]
  >(`SELECT slug,expires,json_extract(profile,'$.version') version
    FROM pages WHERE owner=? ORDER BY slug`);
  const accounts = db
    .query<Account, (string | number)[]>(
      `SELECT id,name,role,suspended FROM user ${where}
    ORDER BY createdAt DESC,id LIMIT ? OFFSET ?`,
    )
    .all(...args, size, (page - 1) * size)
    .map((account) => ({ ...account, sites: sites.all(account.id) }));
  const stats = db
    .query<
      { users: number; suspended: number; live: number; pages: number },
      []
    >(
      `SELECT count(*) users, count(*) FILTER (WHERE suspended=1) suspended,
    (SELECT count(*) FROM pages) pages,
    (SELECT count(*) FROM pages JOIN user ON owner=user.id WHERE suspended=0 AND expires IS NULL) live FROM user`,
    )
    .get()!;
  const now = Date.now();
  const queue = db
    .query<{ due: number; delayed: number; oldest: number | null }, [number]>(
      "SELECT count(*) due, count(*) FILTER (WHERE attempts>0) delayed, min(next_check) oldest FROM intents WHERE status IN ('waiting','detected') AND next_check<=?",
    )
    .get(now)!;
  return {
    accounts,
    stats,
    search,
    filter,
    page,
    last,
    count,
    queue: {
      due: queue.due,
      retries: queue.delayed,
      seconds: queue.oldest ? Math.floor((now - queue.oldest) / 1000) : 0,
    },
  };
}
