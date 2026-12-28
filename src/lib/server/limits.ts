import { error, type RequestEvent } from "@sveltejs/kit";
import { isIP } from "node:net";

export function client(
  event: Pick<RequestEvent, "getClientAddress" | "request">,
) {
  const ip =
    (process.env.TRUST_CLOUDFLARE === "true" &&
      event.request.headers.get("cf-connecting-ip")) ||
    event.getClientAddress();
  if (!ip || !isIP(ip)) error(400, "Invalid client address.");
  // Count IPv6 privacy addresses on the same /64 together.
  if (ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4) return ip.slice(7);
  if (isIP(ip) === 6) {
    const canonical = new URL("http://[" + ip + "]").hostname.slice(1, -1);
    const [head, tail] = canonical.split("::");
    const a = head ? head.split(":") : [],
      b = tail ? tail.split(":") : [];
    return [...a, ...Array(8 - a.length - b.length).fill("0"), ...b]
      .slice(0, 4)
      .join(":");
  }
  return ip;
}

export function limiter(capacity = 10000) {
  const buckets = new Map<string, number[]>();
  return (ip: string, action: string, max: number) => {
    const key = ip + "|" + action,
      now = Date.now();
    const list = (buckets.get(key) || []).filter((t) => t > now - 60000);
    if (list.length >= max)
      error(429, "Too many requests. Try again in a minute.");
    // Keep buckets ordered by their most recent accepted request.
    buckets.delete(key);
    if (buckets.size >= capacity) {
      const oldest = buckets.keys().next().value!;
      if (buckets.get(oldest)!.at(-1)! > now - 60000)
        error(429, "Too many requests.");
      buckets.delete(oldest);
    }
    list.push(now);
    buckets.set(key, list);
  };
}
export const limit = limiter();
export function concurrency(max: number) {
  let active = 0;
  return async function run<T>(work: () => Promise<T>) {
    if (active >= max) error(503, "Server busy. Try again shortly.");
    active++;
    try {
      return await work();
    } finally {
      active--;
    }
  };
}
export const paymentWork = concurrency(16),
  authWork = concurrency(4);

export async function readBytes(message: Request | Response, max: number) {
  if (Number(message.headers.get("content-length")) > max) {
    void message.body?.cancel().catch(() => {});
    throw new RangeError("Body too large");
  }
  const reader = message.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  let length = 0;
  const chunks: Uint8Array[] = [];
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    void reader.cancel().catch(() => {});
  }, 10000);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (expired) throw Error("Read timeout");
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > max) throw new RangeError("Body too large");
      if (value.byteLength) chunks.push(value);
    }
  } catch (e) {
    void reader.cancel().catch(() => {});
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
export async function boundedRequest(request: Request, max: number) {
  const body = await readBytes(request, max).catch((e) =>
    error(e instanceof RangeError ? 413 : 400, "Invalid request body."),
  );
  const headers = new Headers(request.headers);
  headers.delete("transfer-encoding");
  headers.set("content-length", String(body.length));
  return new Request(request.url, {
    method: request.method,
    headers,
    body,
    signal: request.signal,
  });
}
export async function providerJson(response: Response) {
  return JSON.parse((await readBytes(response, 4 * 1024 * 1024)).toString());
}
