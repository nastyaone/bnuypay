import { publicProfile } from "#lib/pay";
import { published, profile, origin } from "#lib/server/db";
import { error } from "@sveltejs/kit";
export function load({ params }) {
  const row = published(params.slug);
  if (!row) error(404, "This page isn’t public.");
  return { profile: publicProfile(profile(row)), origin };
}
