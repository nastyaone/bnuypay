import { signups } from "#lib/server/db";
import { redirect } from "@sveltejs/kit";
export function load({ url }) {
  if (!signups || !url.searchParams.get("slug")) redirect(303, "/");
}
