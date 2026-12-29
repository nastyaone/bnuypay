import { publicProfile } from "#lib/pay";
import { origin, profile } from "#lib/server/db";
import { homepagePage } from "#lib/server/homepage";

export function load() {
  const row = homepagePage();
  return { homepageProfile: row ? publicProfile(profile(row)) : null, origin };
}
