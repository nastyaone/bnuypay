import {
  activeSession,
  isAdmin,
  pagesOf,
  profile,
  intents,
} from "#lib/server/db";
import { redirect } from "@sveltejs/kit";
export async function load({ request, url, depends }) {
  depends("app:transactions");
  const session = await activeSession(request.headers);
  if (!session) redirect(303, "/login");
  const id = session.user.id;
  const pages = pagesOf(id).map((row) => ({
    slug: row.slug,
    profile: profile(row),
    expires: row.expires,
  }));
  const requested = url.searchParams.get("page")?.toLowerCase();
  const selected =
    (requested && pages.find((pg) => pg.slug === requested)) ||
    pages[0] ||
    null;
  return {
    isAdmin: isAdmin(id),
    pages,
    profile: selected ? selected.profile : null,
    expires: selected ? selected.expires : null,
    transactions: intents.listConfirmed(id),
    review: intents.listReview(id),
  };
}
