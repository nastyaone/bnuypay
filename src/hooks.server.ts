import type { Handle, HandleServerError } from "@sveltejs/kit/hooks";
import { isHttpError, json } from "@sveltejs/kit";
import { client, limit, concurrency } from "#lib/server/limits";

const requests = concurrency(96);
export const handle: Handle = async ({ event, resolve }) => {
  let response: Response;
  try {
    const health =
      event.route.id === "/api/health" &&
      (event.request.method === "GET" || event.request.method === "HEAD");
    if (!health) limit(client(event), "requests", 300);
    response = await requests(() => resolve(event));
  } catch (e) {
    if (!isHttpError(e)) throw e;
    response = json(e.body, {
      status: e.status,
      headers: { "cache-control": "private, no-store" },
    });
  }
  response.headers.set("referrer-policy", "no-referrer");
  response.headers.set("x-frame-options", "DENY");
  response.headers.set("x-content-type-options", "nosniff");
  if (event.url.protocol === "https:")
    response.headers.set("strict-transport-security", "max-age=31536000");
  if (
    event.url.pathname.startsWith("/api/") ||
    event.url.pathname.startsWith("/dashboard/")
  )
    response.headers.set("cache-control", "private, no-store");
  return response;
};

// Keep query strings, payment proofs, credentials and provider errors out of request logs.
export const handleError: HandleServerError = ({ event, kind }) => {
  if (kind !== "unknown") return;
  console.error("Request failed", event.route.id);
  return { message: "Request failed. Please try again." };
};
