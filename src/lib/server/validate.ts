import { bech32, base58 } from "@scure/base";
import { isAddress, zeroAddress } from "viem";
import validator from "multicoin-address-validator";
import {
  coins,
  assets,
  layouts,
  bunnySizes,
  bunnyPoses,
  intensities,
  fonts,
  themes,
  shapes,
  fiats,
  evmNetworkIds,
  defaultNetworks,
  defaultPresets,
  isEvmCoin,
  networksForCoin,
  setReceivers,
  type Receiver,
  validFiatAmount,
  validLightningAddress,
  type Coin,
  type EvmNetwork,
  type Fiat,
  type Profile,
  type SocialLink,
} from "../pay";
import { error } from "@sveltejs/kit";
import { isTokenContract } from "../receive-link";
import { isSelfLightningDomain } from "./lightning";

export { validLightningAddress };

export function validAddress(c: Coin, a: string) {
  try {
    if (!a || a.length > 120) return false;
    if (isEvmCoin(c))
      return (
        isAddress(a) && a.toLowerCase() !== zeroAddress && !isTokenContract(a)
      );
    if (c === "LN") {
      if (!validLightningAddress(a)) return false;
      const domain = a.trim().toLowerCase().split("@")[1];
      return !isSelfLightningDomain(domain);
    }
    if (c === "SOL") return base58.decode(a).length === 32 && !/^1+$/.test(a);
    if (c === "USTC") {
      const v = bech32.decodeToBytes(a);
      return (
        v.prefix === "terra" && v.bytes.length === 20 && a === a.toLowerCase()
      );
    }
    return validator.validate(a, c);
  } catch {
    return false;
  }
}

export function validate(p: Profile, slug: string): Profile {
  if (
    typeof p?.name !== "string" ||
    !p.name.trim() ||
    p.name.length > 32 ||
    typeof p.bio !== "string" ||
    p.bio.length > 120 ||
    !Object.hasOwn(themes, p.theme) ||
    !layouts.includes(p.layout) ||
    !fonts.includes(p.font) ||
    !shapes.includes(p.shape)
  )
    error(400, "Check your profile details.");

  const fiat: Fiat = p.fiat && Object.hasOwn(fiats, p.fiat) ? p.fiat : "USD";

  let presets = [...defaultPresets];
  if (Array.isArray(p.presets)) {
    const cleaned = p.presets
      .map((v) => String(v ?? "").trim())
      .filter(Boolean)
      .slice(0, 4);
    if (cleaned.length > 0) {
      for (const v of cleaned) {
        if (!validFiatAmount(v) || Number(v) > 100_000) {
          error(400, "Preset amounts must be positive numbers up to 100,000.");
        }
      }
      presets = cleaned;
    }
  }

  const links: SocialLink[] = [];
  if (Array.isArray(p.links)) {
    for (const item of p.links.slice(0, 6)) {
      const label = typeof item?.label === "string" ? item.label.trim() : "";
      const rawUrl = typeof item?.url === "string" ? item.url.trim() : "";
      if (!label && !rawUrl) continue;
      if (!label || label.length > 24) {
        error(400, "Link labels must be 1–24 characters.");
      }
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        error(400, "Links must be valid https:// URLs.");
      }
      if (parsed.protocol !== "https:" || rawUrl.length > 200) {
        error(400, "Links must start with https://.");
      }
      links.push({ label, url: parsed.toString() });
    }
  }

  let networks: EvmNetwork[] = [...defaultNetworks];
  if (Array.isArray(p.networks)) {
    const picked = p.networks.filter((n): n is EvmNetwork =>
      evmNetworkIds.includes(n as EvmNetwork),
    );
    const unique = [...new Set(picked)];
    if (unique.length === 0) {
      error(400, "Select at least one EVM network.");
    }
    networks = unique;
  }

  const wallets: Profile["wallets"] = {};
  for (const c of coins) {
    const a = p.wallets?.[c];
    if (!a) continue;
    if (typeof a !== "string" || !validAddress(c, a.trim()))
      error(400, "Check your " + c + " address on " + assets[c][1] + ".");
    wallets[c] = c === "LN" ? a.trim().toLowerCase() : a.trim();
  }

  const result: Profile = {
    slug,
    name: p.name.trim(),
    bio: p.bio.trim(),
    font: p.font,
    shape: p.shape,
    theme: p.theme,
    dark: typeof p.dark === "boolean" ? p.dark : p.theme === "Midnight",
    uiFont: p.uiFont === true,
    recommended:
      p.recommended && coins.includes(p.recommended) ? p.recommended : "LN",
    layout: p.layout,
    fiat,
    presets,
    links,
    networks,
    bunny: p.bunny !== false,
    bunnySize: bunnySizes.find((v) => v === p.bunnySize) ?? "Medium",
    bunnyPose: bunnyPoses.find((v) => v === p.bunnyPose) ?? "Sitting",
    intensity: intensities.find((v) => v === p.intensity) ?? "Normal",
    bunnySide: p.bunnySide === "Left" ? "Left" : "Right",
    showRecommended: p.showRecommended !== false,
    wallets,
    version: crypto.randomUUID(),
  };
  if (p.receivers != null) {
    if (typeof p.receivers !== "object" || Array.isArray(p.receivers))
      error(400, "Invalid address list.");
    for (const c of coins) {
      const entries = p.receivers[c];
      if (entries === undefined) continue;
      if (!Array.isArray(entries)) error(400, "Invalid address list.");
      const used = new Set<string>();
      const active = new Set<EvmNetwork | null>();
      const clean: Receiver[] = [];
      for (const entry of entries) {
        if (
          !entry ||
          typeof entry.address !== "string" ||
          typeof entry.active !== "boolean"
        )
          error(400, "Invalid receiving address.");
        const { network } = entry;
        if (
          isEvmCoin(c)
            ? !network || !networksForCoin(c, evmNetworkIds).includes(network)
            : network !== null
        )
          error(400, "Choose a supported network for " + c + ".");
        const address =
          c === "LN"
            ? entry.address.trim().toLowerCase()
            : entry.address.trim();
        if (!validAddress(c, address))
          error(400, "Check your " + c + " address.");
        const key =
          network + ":" + (isEvmCoin(c) ? address.toLowerCase() : address);
        if (used.has(key))
          error(400, "This address is already saved on this network.");
        if (entry.active && active.has(network))
          error(400, "Use only one active address per network.");
        used.add(key);
        if (entry.active) active.add(network);
        clean.push({ network, address, active: entry.active });
      }
      setReceivers(result, c, clean);
    }
  }
  return result;
}
