import type { Handle } from "@sveltejs/kit/hooks";
import { client, limit, concurrency } from "#lib/server/limits";

const requests = concurrency(96);
export const handle: Handle = async ({ event, resolve }) => {
  limit(client(event), "requests", 300);
  return requests(() => resolve(event));
};
