import { expect, test } from "bun:test";
import {
  boundedRequest,
  concurrency,
  limiter,
  client,
} from "../src/lib/server/limits";

test("POST limits count streamed bytes even without Content-Length", async () => {
  function request() {
    const body = new ReadableStream({
      start(controller) {
        for (const text of ['"', "é", '"'])
          controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      },
    });
    return new Request("https://example.org/api/login", {
      method: "POST",
      body,
    });
  }
  await expect(boundedRequest(request(), 3)).rejects.toMatchObject({
    status: 413,
  });
  expect(await (await boundedRequest(request(), 4)).json()).toBe("é");
});

test("limits retain active buckets and reject excess keys", () => {
  const limit = limiter(1);
  limit("one", "test", 1);
  expect(() => limit("two", "test", 1)).toThrow();
  expect(() => limit("one", "test", 1)).toThrow();
});

test("a failed task releases its slot", async () => {
  const run = concurrency(1);
  const first = run(async () => {
    await Bun.sleep(5);
    throw Error("failed");
  });
  await expect(run(async () => true)).rejects.toMatchObject({ status: 503 });
  await expect(first).rejects.toThrow("failed");
  expect(await run(async () => true)).toBeTrue();
});
test("IPv6 privacy addresses share a limit", () => {
  const key = (ip: string) =>
    client({
      request: new Request("https://example.org"),
      getClientAddress: () => ip,
    });
  expect(key("2001:db8:0:1::1")).toBe(key("2001:db8:0:1:aaaa::b"));
  expect(key("2001:db8:0:2::1")).not.toBe(key("2001:db8:0:1::1"));
});
