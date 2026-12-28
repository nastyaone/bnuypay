import { error } from "@sveltejs/kit";
import { embedMeta } from "#lib/embed";
import { origin, profile, published } from "#lib/server/db";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ params }) => {
  const row = published(params.slug);
  if (!row) error(404);
  const p = profile(row);
  const meta = embedMeta(p);
  return new Response(
    JSON.stringify({
      version: "1.0",
      type: "link",
      title: meta.title,
      provider_name: meta.siteName,
      provider_url: origin,
    }),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=0, must-revalidate",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
};
