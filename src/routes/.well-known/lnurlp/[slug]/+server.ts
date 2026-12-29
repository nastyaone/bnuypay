import { json, type RequestHandler } from "@sveltejs/kit";
import { limit, client, concurrency } from "#lib/server/limits";
import { published, profile } from "#lib/server/db";
import { fetchLnurlMetadata } from "#lib/server/lightning";

const CORS = { "access-control-allow-origin": "*" };
const lookup = concurrency(8);
const pending = new Map<string, ReturnType<typeof fetchLnurlMetadata>>();
const cache = new Map<
  string,
  { body: Record<string, unknown>; expires: number }
>();

function lnurlError(status: number, reason: string) {
  return json(
    { status: "ERROR", reason },
    { status, headers: { ...CORS, "cache-control": "no-store" } },
  );
}

export const GET: RequestHandler = async (event) => {
  const { params } = event;
  try {
    limit(client(event), "lnurl", 60);
  } catch {
    return lnurlError(429, "Too many requests. Try again in a minute.");
  }
  const slug = (params.slug || "").toLowerCase();
  const row = published(slug);
  if (!row) return lnurlError(404, "Not found");
  const p = profile(row);
  const ln = p.wallets.LN;
  if (!ln) return lnurlError(404, "Lightning not enabled for this page.");

  const cacheKey = `${slug}:${ln}`;
  const now = Date.now();
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > now) {
    return json(cached.body, {
      headers: { ...CORS, "cache-control": "no-store" },
    });
  }

  try {
    let request = pending.get(ln);
    if (!request) {
      limit("global", "ln-lookups", 120);
      request = lookup(() => fetchLnurlMetadata(ln)).finally(() =>
        pending.delete(ln),
      );
      pending.set(ln, request);
    }
    const meta = await request;
    const current = published(slug);
    if (
      !current ||
      current.owner !== row.owner ||
      profile(current).version !== p.version ||
      profile(current).wallets.LN !== ln
    )
      return lnurlError(409, "This Lightning address has changed.");
    const body: Record<string, unknown> = {
      tag: "payRequest",
      callback: meta.callback,
      minSendable: meta.minSendable,
      maxSendable: meta.maxSendable,
      metadata: meta.metadata,
    };
    if (meta.commentAllowed > 0) {
      body.commentAllowed = meta.commentAllowed;
    }
    if (cache.size >= 512) cache.delete(cache.keys().next().value!);
    cache.set(cacheKey, { body, expires: now + 30_000 });
    return json(body, {
      headers: { ...CORS, "cache-control": "no-store" },
    });
  } catch {
    return lnurlError(502, "Lightning provider is temporarily unavailable.");
  }
};
