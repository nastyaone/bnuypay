export const assets = {
  BTC: ["Bitcoin", "Bitcoin", 8],
  LN: ["Lightning", "Bitcoin Lightning", 8],
  ETH: ["Ethereum", "Ethereum", 18],
  SOL: ["Solana", "Solana", 9],
  XMR: ["Monero", "Monero", 12],
  USDT: ["Tether", "EVM", 6],
  USDC: ["USD Coin", "EVM", 6],
  USTC: ["TerraClassicUSD", "Terra Classic", 6],
  LTC: ["Litecoin", "Litecoin", 8],
} as const;
export type Coin = keyof typeof assets;
export const coins = Object.keys(assets) as Coin[];

export const fiats = {
  USD: { symbol: "$", label: "USD" },
  EUR: { symbol: "€", label: "EUR" },
} as const;
export type Fiat = keyof typeof fiats;

export const evmNetworks = {
  base: {
    name: "Base",
    chainId: 8453,
    explorer: "https://basescan.org/tx/",
    contracts: {
      USDC: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      USDT: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
    },
    supportsEth: true,
  },
  ethereum: {
    name: "Ethereum",
    chainId: 1,
    explorer: "https://etherscan.io/tx/",
    contracts: {
      USDT: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      USDC: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    },
    supportsEth: true,
  },
  arbitrum: {
    name: "Arbitrum",
    chainId: 42161,
    explorer: "https://arbiscan.io/tx/",
    contracts: {
      USDC: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
      USDT: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
    },
    supportsEth: true,
  },
  optimism: {
    name: "Optimism",
    chainId: 10,
    explorer: "https://optimistic.etherscan.io/tx/",
    contracts: {
      USDC: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
      USDT: "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58",
    },
    supportsEth: true,
  },
  polygon: {
    name: "Polygon",
    chainId: 137,
    explorer: "https://polygonscan.com/tx/",
    contracts: {
      USDC: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
      USDT: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
    },
    supportsEth: false,
  },
} as const;
export type EvmNetwork = keyof typeof evmNetworks;
export const evmNetworkIds = Object.keys(evmNetworks) as EvmNetwork[];

export function tokenInfo(coin: Coin, network: string | null) {
  if (
    !network ||
    !Object.hasOwn(evmNetworks, network) ||
    (coin !== "USDT" && coin !== "USDC")
  )
    return null;
  const n = evmNetworks[network as EvmNetwork],
    contract = n.contracts[coin];
  const name =
    coin === "USDC"
      ? "USDC"
      : network === "ethereum"
        ? "USDT"
        : network === "base" || network === "optimism"
          ? "Bridged USDT"
          : "USDT0";
  return {
    name,
    contract,
    url: new URL("/token/" + contract, n.explorer).href,
  };
}

export function networkFee(network: EvmNetwork) {
  return network === "ethereum" ? "High" : "Low";
}

export const defaultNetworks = evmNetworkIds.filter(
  (net) => networkFee(net) !== "High",
);

export function isEvmCoin(c: Coin): c is "ETH" | "USDT" | "USDC" {
  return c === "ETH" || c === "USDT" || c === "USDC";
}

export function networksForCoin(c: Coin, enabled?: EvmNetwork[]): EvmNetwork[] {
  if (!isEvmCoin(c)) return [];
  const list = enabled ?? defaultNetworks;
  return list.filter((n) => (c === "ETH" ? evmNetworks[n].supportsEth : true));
}

export function networkLabel(c: Coin, network?: string | null): string {
  if (isEvmCoin(c) && network && network in evmNetworks) {
    return evmNetworks[network as EvmNetwork].name;
  }
  return assets[c][1];
}

export const requiredConfirmations: Record<Coin, number> = {
  BTC: 1,
  LN: 1,
  LTC: 1,
  SOL: 1,
  ETH: 2,
  USDT: 2,
  USDC: 2,
  USTC: 2,
  XMR: 2,
};
export const themes = {
  Cloud: ["#e4f0ff", "#121621", "#fff", "/sky.webp"],
  Dusk: ["#fdece4", "#24191c", "#fffdfb", "/theme-dusk.webp"],
  Sakura: ["#fcebf0", "#2f1720", "#fffafb", "/theme-sakura.webp"],
  Iris: ["#ecebff", "#1d1a33", "#fdfdff", "/theme-iris.webp"],
  Mist: ["#e4f2eb", "#13261d", "#f9fffc", "/theme-mist.webp"],
  Dune: ["#f5efe6", "#26211b", "#fffdf9", "/theme-dune.webp"],
  Lagoon: ["#e3f4f6", "#11242b", "#f8feff", "/theme-lagoon.webp"],
  Midnight: ["#0c0f18", "#f4f6fc", "#171c28", "/theme-midnight.webp"],
} as const;
export const bunnySizes = ["Small", "Medium", "Large"] as const;
export const bunnyPoses = ["Sitting", "Sleeping", "Waving"] as const;
export const intensities = ["Subtle", "Normal", "Vivid"] as const;
export const layouts = ["Classic", "Compact", "Split"];
export const fonts = ["Grotesk", "Serif", "Mono"];
export const shapes = ["Round", "Soft", "Square"];
export const defaultPresets = ["5", "10", "25", "50"];

export type SocialLink = { label: string; url: string };
export type SocialIconKind = "x" | "bluesky" | "github";
export const socialPresets = [
  {
    id: "x" as const,
    label: "X",
    placeholder: "https://x.com/handle",
  },
  {
    id: "bluesky" as const,
    label: "Bluesky",
    placeholder: "https://bsky.app/profile/handle.bsky.social",
  },
  {
    id: "github" as const,
    label: "GitHub",
    placeholder: "https://github.com/you",
  },
] as const;

export function detectSocialIcon(item: SocialLink): SocialIconKind | null {
  try {
    const host = new URL(item.url.trim()).hostname
      .toLowerCase()
      .replace(/^www\./, "");
    if (host === "x.com" || host === "twitter.com") return "x";
    if (
      host === "bsky.app" ||
      host === "bsky.social" ||
      host.endsWith(".bsky.social")
    )
      return "bluesky";
    if (host === "github.com") return "github";
  } catch {}
  if (item.url.trim()) return null;
  const lbl = item.label.trim().toLowerCase();
  if (lbl === "x" || lbl === "twitter") return "x";
  if (lbl === "bluesky" || lbl === "bsky") return "bluesky";
  if (lbl === "github") return "github";
  return null;
}
export type Receiver = {
  address: string;
  network: EvmNetwork | null;
  active: boolean;
};
export type Profile = {
  receivers?: Partial<Record<Coin, Receiver[]>>;
  slug: string;
  name: string;
  bio: string;
  theme: keyof typeof themes;
  layout: string;
  font: string;
  shape: string;
  fiat?: Fiat;
  presets?: string[];
  links?: SocialLink[];
  networks?: EvmNetwork[];
  bunny?: boolean;
  bunnySize?: (typeof bunnySizes)[number];
  bunnyPose?: (typeof bunnyPoses)[number];
  intensity?: (typeof intensities)[number];
  bunnySide?: "Left" | "Right";
  showRecommended?: boolean;
  wallets: Partial<Record<Coin, string>>;
  version: string;
};
// Older profiles used one address for every selected network. Keep those
// routes intact until the owner edits this asset.
export function receiversFor(p: Profile, coin: Coin): Receiver[] {
  const saved = p.receivers?.[coin];
  if (saved) return saved;
  const address = p.wallets[coin];
  if (!address) return [];
  const networks = isEvmCoin(coin) ? networksForCoin(coin, p.networks) : [null];
  return networks.map((network) => ({ address, network, active: true }));
}

export function setReceivers(p: Profile, coin: Coin, entries: Receiver[]) {
  p.receivers ??= {};
  p.receivers[coin] = entries;
  const first = entries.find((entry) => entry.active);
  if (first) p.wallets[coin] = first.address;
  else delete p.wallets[coin];
}

export function activeNetworks(p: Profile, coin: Coin): EvmNetwork[] {
  return receiversFor(p, coin).flatMap((r) =>
    r.active && r.network ? [r.network] : [],
  );
}

export function receiverAddress(
  p: Profile,
  coin: Coin,
  network: EvmNetwork | null,
) {
  return receiversFor(p, coin).find((r) => r.active && r.network === network)
    ?.address;
}

export function paymentMethods(p: Profile) {
  return coins.filter((c) => receiversFor(p, c).some((entry) => entry.active));
}

// Only send active addresses to the public page, never the owner's saved alternatives.
export function publicProfile(p: Profile): Profile {
  const result: Profile = { ...p, wallets: {}, receivers: {} };
  for (const coin of paymentMethods(p)) {
    setReceivers(
      result,
      coin,
      receiversFor(p, coin).filter((r) => r.active),
    );
  }
  return result;
}

export function fresh(slug: string): Profile {
  return {
    slug,
    name: slug,
    bio: "",
    theme: "Cloud",
    layout: "Classic",
    font: "Grotesk",
    shape: "Round",
    fiat: "USD",
    presets: [...defaultPresets],
    links: [],
    networks: [...defaultNetworks],
    bunny: false,
    bunnySize: "Medium",
    bunnyPose: "Sitting",
    intensity: "Normal",
    bunnySide: "Right",
    showRecommended: true,
    wallets: {},
    version: crypto.randomUUID(),
  };
}
export function validAmount(c: Coin, s: string) {
  return (
    new RegExp("^(0|[1-9]\\d{0,11})(\\.\\d{1," + assets[c][2] + "})?$").test(
      s,
    ) && Number(s) > 0
  );
}
export function toUnits(c: Coin, s: string): bigint {
  const [whole, fraction = ""] = s.split(".");
  const digits =
    whole + fraction.padEnd(assets[c][2], "0").slice(0, assets[c][2]);
  return BigInt(digits.replace(/^0+(?=\d)/, "") || "0");
}
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function validLightningAddress(a: string): boolean {
  const trimmed = a.trim().toLowerCase();
  const parts = trimmed.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!/^[a-z0-9._-]{1,64}$/.test(local)) return false;
  if (!domain || domain.length > 120 || !DOMAIN_RE.test(domain)) return false;
  if (
    domain === "localhost" ||
    domain.endsWith(".localhost") ||
    domain.endsWith(".local") ||
    domain.endsWith(".internal") ||
    /^\d+\.\d+\.\d+\.\d+$/.test(domain)
  )
    return false;
  return true;
}

export function fromUnits(c: Coin, units: bigint): string {
  const decimals = assets[c][2];
  const raw = units.toString().padStart(decimals + 1, "0");
  const whole = raw.slice(0, -decimals);
  const fraction = raw.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}
export function explorerUrl(
  c: Coin,
  txHash: string,
  network?: string | null,
): string | null {
  switch (c) {
    case "BTC":
      return `https://mempool.space/tx/${txHash}`;
    case "LN":
      return null;
    case "LTC":
      return `https://litecoinspace.org/tx/${txHash}`;
    case "SOL":
      return `https://solscan.io/tx/${txHash}`;
    case "XMR":
      return `https://xmrchain.net/tx/${txHash}`;
    case "USTC":
      return `https://finder.terra.money/classic/tx/${txHash}`;
    case "ETH":
    case "USDT":
    case "USDC": {
      const net =
        network && network in evmNetworks
          ? evmNetworks[network as EvmNetwork]
          : evmNetworks.ethereum;
      return `${net.explorer}${txHash}`;
    }
  }
}
export function uri(
  c: Coin,
  address: string,
  s: string,
  reference?: string | null,
  network?: string | null,
  invoice?: string | null,
) {
  if (c === "LN") {
    return invoice ? "lightning:" + invoice : "lightning:" + address;
  }
  const units = toUnits(c, s).toString();
  switch (c) {
    case "ETH": {
      const net =
        network && network in evmNetworks
          ? evmNetworks[network as EvmNetwork]
          : evmNetworks.ethereum;
      return "ethereum:" + address + "@" + net.chainId + "?value=" + units;
    }
    case "USDT":
    case "USDC": {
      const net =
        network && network in evmNetworks
          ? evmNetworks[network as EvmNetwork]
          : evmNetworks.ethereum;
      return (
        "ethereum:" +
        net.contracts[c] +
        "@" +
        net.chainId +
        "/transfer?address=" +
        address +
        "&uint256=" +
        units
      );
    }
    case "USTC":
      return address;
    case "XMR":
      return "monero:" + address + "?tx_amount=" + s;
    case "SOL":
      return (
        "solana:" +
        address +
        "?amount=" +
        s +
        (reference ? "&reference=" + encodeURIComponent(reference) : "")
      );
    default:
      return (
        { BTC: "bitcoin", LTC: "litecoin" }[c] + ":" + address + "?amount=" + s
      );
  }
}
export async function post(path: string, data: unknown = {}) {
  const r = await fetch("/api/" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
  });
  const res = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Error(res.message || "Something went wrong. Please try again.");
  return res;
}

export type Quote = {
  coin: Coin;
  fiat: Fiat;
  usd: string;
  amount: string;
  rate: string;
  rateId: string;
  ttl: number;
};
export type IntentStatus =
  "review" | "waiting" | "detected" | "confirmed" | "expired";
export type PaymentIntent = {
  id: string;
  coin: Coin;
  network: string | null;
  address: string;
  fiat: Fiat;
  usd: string;
  amount: string;
  reference: string | null;
  invoice: string | null;
  canAutoVerify: boolean;
  delayed: boolean;
  status: IntentStatus;
  quotedAt: number | null;
  moneroProof: boolean;
  access?: string;
  txHash: string | null;
  confirmations: number;
  requiredConfirmations: number;
  expires: number;
  ttl: number;
  explorerUrl: string | null;
};
export function validUSD(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value) &&
    Number(value) > 0
  );
}
export const validFiatAmount = validUSD;
