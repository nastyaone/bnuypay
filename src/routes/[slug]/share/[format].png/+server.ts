import { limit, client, concurrency } from "#lib/server/limits";
import { error } from "@sveltejs/kit";
import { published, profile } from "#lib/server/db";
import { renderShare } from "#lib/server/share";
import type { RequestHandler } from "./$types";

// Check publication before every cache hit. Share in-flight renders between crawlers.
const render = concurrency(3);
const cache = new Map<string, ReturnType<typeof renderShare>>();
export const GET: RequestHandler = async (event) => {
  const { params } = event;
  const { slug, format } = params;
  if (format !== "x" && format !== "og") error(404);
  const row = published(slug);
  if (!row) error(404);
  const p = profile(row);
  const key = slug + "/" + p.version + "/" + format;
  let card = cache.get(key);
  if (!card) {
    limit(client(event), "render", 12);
    limit("global", "renders", 60);
    card = render(() => renderShare(p, format));
    cache.set(key, card);
    if (cache.size > 32) cache.delete(cache.keys().next().value!);
    card.catch(() => {
      if (cache.get(key) === card) cache.delete(key);
    });
  }
  return new Response(new Uint8Array(await card), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=0, must-revalidate",
      "X-Content-Type-Options": "nosniff",
    },
  });
};
