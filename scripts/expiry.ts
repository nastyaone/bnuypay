import { Database } from "bun:sqlite";
import assert from "node:assert/strict";
const d = new Database(process.argv[2]);
const origin = process.argv[3];
const response = await fetch(origin + "/api/signup", {
  method: "POST",
  headers: { origin, "content-type": "application/json" },
  body: JSON.stringify({
    username: "expiration",
    password: crypto.randomUUID(),
    slug: "expiration",
  }),
});
assert.equal(response.status, 200);
const deadline = d
  .query<{ expires: number }, [string]>(
    "select expires from pages where slug=?",
  )
  .get("expiration")!.expires;
assert(Math.abs(deadline - Date.now() - 86400000) < 5000);
const check = async () =>
  (await (await fetch(origin + "/api/available?slug=expiration")).json()).free;
assert.equal(await check(), false);
d.run("update pages set expires=1 where slug='expiration'");
assert.equal(await check(), true);
console.log("Draft expiration passed");
for (const [path, details] of [
  ["signup", { username: "second", email: "someone@example.org" }],
  ["login", { username: "someone@example.org" }],
] as const) {
  const r = await fetch(origin + "/api/" + path, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({
      ...details,
      slug: "second",
      password: crypto.randomUUID(),
    }),
  });
  assert.equal(r.status, 400);
}
console.log("Username-only enforcement passed");
