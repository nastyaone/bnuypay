import { db } from "#lib/server/db";
import { json } from "@sveltejs/kit";

export function GET() {
  const headers = { "cache-control": "no-store" };
  try {
    // Importing the database runs startup migrations before this handler loads.
    db.query("SELECT name FROM sqlite_schema LIMIT 1").get();
    return json({ app: "bnuypay", ready: true }, { headers });
  } catch {
    return json({ app: "bnuypay", ready: false }, { status: 503, headers });
  }
}
