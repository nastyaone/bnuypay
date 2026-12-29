import { signups } from "#lib/server/db";
import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url, parent }) => {
  if (!signups) redirect(303, "/");
  if (!url.searchParams.get("slug")) {
    const { ownsPage, isAdmin } = await parent();
    if (ownsPage && !isAdmin) redirect(303, "/dashboard");
  }
};
