import { createHmac, timingSafeEqual } from "node:crypto";
import { error } from "@sveltejs/kit";

// The durable receipt ID is safe to show in the dashboard. Polling and proof
// submission additionally require a short-lived capability held by the checkout.
export function paymentAccess(secret: string, now = Date.now) {
  function sign(id: string, expires: number) {
    return createHmac("sha256", secret)
      .update("payment-status:" + id + ":" + expires)
      .digest("hex");
  }
  return {
    issue(id: string, deadline: number) {
      const expires = deadline + 86400000;
      return expires + "." + sign(id, expires);
    },
    require(id: unknown, token: unknown) {
      if (
        typeof id !== "string" ||
        !/^[a-f0-9-]{36}$/.test(id) ||
        typeof token !== "string" ||
        !/^[0-9]{10,15}\.[a-f0-9]{64}$/.test(token)
      )
        error(403, "Invalid payment session.");
      const [deadline, mac] = token.split(".");
      if (
        Number(deadline) <= now() ||
        !timingSafeEqual(
          Buffer.from(mac),
          Buffer.from(sign(id, Number(deadline))),
        )
      )
        error(403, "Payment session unavailable.");
      return id;
    },
  };
}
