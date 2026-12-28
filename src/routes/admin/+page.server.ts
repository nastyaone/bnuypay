import { redirect } from "@sveltejs/kit";
import { activeSession } from "#lib/server/db";
import { directory } from "#lib/server/admin";

export async function load({ request, url }) {
  const session = await activeSession(request.headers);
  if (!session) redirect(303, "/login");
  return directory(session.user.id, url);
}
