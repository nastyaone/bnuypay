import { assets, paymentMethods, type Coin, type Profile } from "./pay";

function formatList(items: string[]) {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} & ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} & ${items[items.length - 1]}`;
}

function summarizeMethods(coins: Coin[]) {
  if (!coins.length) return "";
  if (coins.length <= 3) return formatList(coins.map((c) => assets[c][0]));
  if (coins.length === 4) return formatList(coins);
  return `${coins.slice(0, 3).join(", ")} & ${coins.length - 3} more`;
}

export function embedMeta(p: Profile) {
  const coins = paymentMethods(p);
  const names = coins.map((c) => assets[c][0]);
  const summary = summarizeMethods(coins);
  const bio = p.bio.trim().replace(/\s+/g, " ");
  const title = "Pay " + p.name;
  const siteName = summary ? "Bnuy Pay · " + summary : "Bnuy Pay";
  const description = bio || `Send crypto directly to ${p.name}.`;
  const metaDescription = bio
    ? `${bio} — Pay ${p.name} on Bnuy Pay.`
    : summary
      ? `Pay ${p.name} directly with ${summary} on Bnuy Pay.`
      : `Send crypto directly to ${p.name} on Bnuy Pay.`;
  const alt = names.length
    ? `Pay ${p.name} on Bnuy Pay with ${names.join(", ")}`
    : `Pay ${p.name} on Bnuy Pay`;
  return {
    pageTitle: `${title} • Bnuy Pay`,
    title,
    siteName,
    description,
    metaDescription,
    alt,
  };
}
