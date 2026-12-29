import { error, fail, redirect } from "@sveltejs/kit";
import {
  activeSession,
  isAdmin,
  origin,
  recordEvent,
  signups,
} from "#lib/server/db";
import {
  homepageOptions,
  homepageSlug,
  setHomepage,
} from "#lib/server/homepage";
import type { Actions, PageServerLoad } from "./$types";

async function admin(request: Request) {
  const session = await activeSession(request.headers);
  if (!session) redirect(303, "/login");
  if (!isAdmin(session.user.id)) error(403, "Admin access required.");
  return session.user.id;
}

export const load: PageServerLoad = async ({ request }) => {
  await admin(request);
  return {
    origin,
    signups,
    selected: homepageSlug() || "",
    pages: homepageOptions(),
  };
};

export const actions: Actions = {
  default: async ({ request }) => {
    const actor = await admin(request);
    const slug = (await request.formData()).get("homepage");
    if (
      typeof slug !== "string" ||
      slug.length > 32 ||
      !setHomepage.immediate(slug)
    )
      return fail(400, { message: "Choose a published payment page." });
    recordEvent(
      actor,
      slug ? "Set homepage to /" + slug : "Restored Bnuy Pay homepage",
    );
    return { saved: true };
  },
};
