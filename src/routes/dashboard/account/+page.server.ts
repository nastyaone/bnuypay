import { activeSession, securitySummary } from "#lib/server/db";
import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ request, depends }) => {
  depends("app:account");
  const session = await activeSession(request.headers);
  if (!session) redirect(303, "/login");
  return securitySummary(session.user.id, session.session.id);
};
