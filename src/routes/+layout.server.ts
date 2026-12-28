import {
  activeSession,
  origin,
  signups,
  githubLink,
  turnstile,
  db,
  isAdmin,
} from "#lib/server/db";
import { env } from "node:process";
export async function load({ request, route, setHeaders }) {
  const session = await activeSession(request.headers);
  const isPublic = !session && (route.id === "/[slug]" || route.id === "/");
  setHeaders({
    "cache-control": isPublic
      ? "public, max-age=0, must-revalidate"
      : "private, no-store",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
  });
  const ownsPage =
    !!session &&
    !!db
      .query(
        "SELECT 1 FROM pages WHERE owner=? AND (expires IS NULL OR expires>?)",
      )
      .get(session.user.id, Date.now());
  return {
    ownsPage,
    isAdmin: !!session && isAdmin(session.user.id),
    user: session?.user.name,
    siteKey: turnstile ? env.TURNSTILE_SITE_KEY : "",
    signups,
    githubLink,
    host: new URL(origin).host,
  };
}
