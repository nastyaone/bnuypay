import { db, published } from "./db";

export function homepageSlug() {
  return db
    .query<{ slug: string }, []>(
      "SELECT slug FROM instance_homepage WHERE id=1",
    )
    .get()?.slug;
}

export function homepagePage() {
  const slug = homepageSlug();
  return slug ? published(slug) : undefined;
}

export function homepageOptions() {
  return db
    .query<{ slug: string; name: string | null }, []>(
      `SELECT p.slug,json_extract(p.profile,'$.name') AS name
     FROM pages p JOIN user u ON p.owner=u.id
     WHERE p.expires IS NULL AND u.suspended=0 ORDER BY p.slug`,
    )
    .all();
}

export const setHomepage = db.transaction((slug: string) => {
  if (!slug) {
    db.exec("DELETE FROM instance_homepage WHERE id=1");
    return true;
  }
  if (!published(slug)) return false;
  db.query(
    "INSERT INTO instance_homepage(id,slug) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug",
  ).run(slug);
  return true;
});
