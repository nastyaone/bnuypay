import { readBytes } from "./limits";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { bech32 } from "@scure/base";
import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { env } from "node:process";
import type { FetchLike } from "./monero";
import { validLightningAddress } from "../pay";

export type LnurlPayMetadata = {
  callback: string;
  minSendable: number;
  maxSendable: number;
  metadata: string;
  commentAllowed: number;
  tag: "payRequest";
};

export type DecodedBolt11 = {
  amountMsats: bigint;
  timestamp: number;
  expirySec: number;
  expiresAt: number;
  paymentHash: string;
  descriptionHash: string | null;
};

export type DnsResolver = (hostname: string) => Promise<string[]>;

export class LnError extends Error {
  status: 400 | 502;
  constructor(status: 400 | 502, message: string) {
    super(message);
    this.status = status;
  }
}

const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const MAX_JSON_BYTES = 65_536;
const MAX_REDIRECTS = 3;

export function isSelfLightningDomain(domain: string): boolean {
  const clean = domain.trim().toLowerCase().replace(/\.$/, "");
  if (env.ORIGIN) {
    try {
      const originHost = new URL(env.ORIGIN).hostname
        .toLowerCase()
        .replace(/\.$/, "");
      if (originHost && clean === originHost) return true;
    } catch {
      // ignore invalid ORIGIN
    }
  }
  return false;
}

export function isPrivateIp(ip: string): boolean {
  const raw = ip.trim().toLowerCase();
  const family = isIP(raw);
  if (family === 4) {
    const octets = raw.split(".").map(Number);
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n))) {
      return true;
    }
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 169 && b === 254) return true; // link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 192 && b === 0 && octets[2] === 0) return true;
    if (a === 192 && b === 0 && octets[2] === 2) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && octets[2] === 100) return true;
    if (a === 203 && b === 0 && octets[2] === 113) return true;
    if (a >= 224) return true; // multicast & reserved
    return false;
  }
  if (family === 6) {
    const clean = raw.split("%")[0];
    if (clean === "::" || clean === "::1") return true;
    // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (clean.startsWith("::ffff:")) {
      const tail = clean.slice(7);
      if (isIP(tail) === 4) return isPrivateIp(tail);
      const parts = tail.split(":");
      if (parts.length === 2) {
        const hi = parseInt(parts[0], 16);
        const lo = parseInt(parts[1], 16);
        if (Number.isFinite(hi) && Number.isFinite(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateIp(ipv4);
        }
      }
      return true;
    }
    const first = parseInt(clean.split(":")[0] || "0", 16);
    if (!Number.isFinite(first)) return true;
    if (
      (first & 0xe000) !== 0x2000 ||
      first === 0x2002 ||
      clean.startsWith("2001:db8:") ||
      clean.startsWith("2001:0:")
    )
      return true;
    return false;
  }
  return true;
}

export function isSafeHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    if (u.port && u.port !== "443") return false;
    const h = u.hostname.toLowerCase().replace(/\.$/, "");
    if (!h || !DOMAIN_RE.test(h)) return false;
    if (
      h === "localhost" ||
      h.endsWith(".localhost") ||
      h.endsWith(".local") ||
      h.endsWith(".internal") ||
      /^\d+\.\d+\.\d+\.\d+$/.test(h) ||
      h.includes(":")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function defaultResolveDns(hostname: string): Promise<string[]> {
  const results = await dnsLookup(hostname, { all: true });
  return results.map((r) => r.address);
}

async function assertPublicHost(
  rawUrl: string,
  resolveDns?: DnsResolver | null,
): Promise<string | undefined> {
  if (!isSafeHttpsUrl(rawUrl)) {
    throw new LnError(502, "Unsafe Lightning provider URL.");
  }
  const u = new URL(rawUrl);
  if (isSelfLightningDomain(u.hostname))
    throw new LnError(502, "Unsafe Lightning provider URL.");
  if (resolveDns) {
    let addrs: string[];
    try {
      addrs = await resolveDns(u.hostname.replace(/\.$/, ""));
    } catch {
      throw new LnError(502, "Lightning provider is unavailable.");
    }
    if (!addrs.length || addrs.some((ip) => isPrivateIp(ip))) {
      throw new LnError(502, "Unsafe Lightning provider address.");
    }
    return addrs.find((ip) => isIP(ip) === 4) ?? addrs[0];
  }
}

async function readJsonCapped(res: Response): Promise<unknown> {
  try {
    return JSON.parse((await readBytes(res, MAX_JSON_BYTES)).toString());
  } catch (e) {
    if (e instanceof RangeError)
      throw new LnError(502, "Lightning provider response was too large.");
    throw new LnError(502, "Invalid response from Lightning provider.");
  }
}

async function safeFetchJson(
  initialUrl: string,
  {
    fetchFn = fetch,
    timeoutMs = 8000,
    resolveDns = fetchFn === fetch ? defaultResolveDns : null,
  }: {
    fetchFn?: FetchLike;
    timeoutMs?: number;
    resolveDns?: DnsResolver | null;
  } = {},
): Promise<{ status: number; ok: boolean; data: unknown }> {
  let currentUrl = initialUrl;
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const address = await assertPublicHost(
      currentUrl,
      fetchFn === fetch ? defaultResolveDns : resolveDns,
    );
    const target = new URL(currentUrl);
    const host = target.hostname;
    // Pin each connection to the vetted IP. Keep the provider name for HTTP and TLS.
    if (address && fetchFn === fetch)
      target.hostname = isIP(address) === 6 ? "[" + address + "]" : address;
    let res: Response;
    try {
      const options: RequestInit & { tls: { serverName: string } } = {
        headers: { accept: "application/json", host },
        tls: { serverName: host },
        keepalive: false,
        redirect: "manual",
        signal,
      };
      res = await fetchFn(target.href, options);
    } catch {
      throw new LnError(502, "Lightning provider is unavailable.");
    }
    if (!res.ok) void res.body?.cancel().catch(() => {});
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location || hop === MAX_REDIRECTS) {
        throw new LnError(502, "Lightning provider redirect was rejected.");
      }
      try {
        currentUrl = new URL(location, currentUrl).toString();
      } catch {
        throw new LnError(502, "Lightning provider redirect was rejected.");
      }
      continue;
    }
    if (!res.ok) {
      return { status: res.status, ok: false, data: null };
    }
    const data = await readJsonCapped(res);
    return { status: res.status, ok: true, data };
  }
  throw new LnError(502, "Lightning provider redirect was rejected.");
}

function validLnurlMetadata(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return false;
    return parsed.some(
      (entry) =>
        Array.isArray(entry) &&
        entry.length >= 2 &&
        entry[0] === "text/plain" &&
        typeof entry[1] === "string",
    );
  } catch {
    return false;
  }
}

function wordsToBigInt(words: number[]): bigint {
  let acc = 0n;
  for (const w of words) {
    acc = (acc << 5n) | BigInt(w);
  }
  return acc;
}

export function decodeBolt11(pr: string): DecodedBolt11 {
  const clean = pr.trim();
  let decoded: { prefix: string; words: number[] };
  try {
    decoded = bech32.decode(clean as `${string}1${string}`, false);
  } catch {
    throw new LnError(502, "Lightning provider returned an invalid invoice.");
  }

  const hrp = decoded.prefix.toLowerCase();
  const match = /^lnbc(\d+)([munp])$/.exec(hrp);
  if (!match) {
    throw new LnError(
      502,
      "Lightning provider returned an unsupported or amountless invoice.",
    );
  }

  const value = BigInt(match[1]);
  const mult = match[2];
  let amountMsats: bigint;
  switch (mult) {
    case "m":
      amountMsats = value * 100_000_000n;
      break;
    case "u":
      amountMsats = value * 100_000n;
      break;
    case "n":
      amountMsats = value * 100n;
      break;
    case "p":
      if (value % 10n !== 0n) {
        throw new LnError(
          502,
          "Lightning provider returned an invoice with sub-millisatoshi precision.",
        );
      }
      amountMsats = value / 10n;
      break;
    default:
      throw new LnError(502, "Lightning provider returned an invalid invoice.");
  }

  // BOLT11 data part: 7 words (35 bits) timestamp + tagged fields + 104 words (520 bits) signature
  const words = decoded.words;
  if (words.length < 7 + 104) {
    throw new LnError(502, "Lightning provider returned a truncated invoice.");
  }
  const timestamp = Number(wordsToBigInt(words.slice(0, 7)));
  const dataEnd = words.length - 104;
  let pos = 7;
  let expirySec = 3600;
  const fields = new Map<number, number[]>();
  const invalid = () =>
    new LnError(502, "Lightning provider returned a malformed invoice.");

  while (pos + 3 <= dataEnd) {
    const tag = words[pos];
    const len = (words[pos + 1] << 5) | words[pos + 2];
    pos += 3;
    if (pos + len > dataEnd) {
      throw new LnError(
        502,
        "Lightning provider returned a malformed invoice.",
      );
    }
    const field = words.slice(pos, pos + len);
    pos += len;
    if ([1, 16, 6, 13, 19, 23].includes(tag)) {
      if (fields.has(tag)) throw invalid();
      fields.set(tag, field);
    }
    if (tag === 6) expirySec = Number(wordsToBigInt(field));
  }
  if (
    pos !== dataEnd ||
    fields.get(1)?.length !== 52 ||
    fields.get(16)?.length !== 52 ||
    fields.has(13) === fields.has(23)
  )
    throw invalid();
  let paymentHash: string,
    descriptionHash: string | null = null;
  try {
    paymentHash = Buffer.from(bech32.fromWords(fields.get(1)!)).toString("hex");
    bech32.fromWords(fields.get(16)!);
    if (fields.has(23)) {
      if (fields.get(23)!.length !== 52) throw invalid();
      descriptionHash = Buffer.from(bech32.fromWords(fields.get(23)!)).toString(
        "hex",
      );
    } else
      new TextDecoder("utf-8", { fatal: true }).decode(
        bech32.fromWords(fields.get(13)!),
      );
    // BOLT 11 signs the HRP and the data words padded to the next byte.
    const padded = words.slice(0, dataEnd);
    while (padded.length % 8) padded.push(0);
    const message = Buffer.concat([
      Buffer.from(hrp),
      bech32.fromWords(padded).slice(0, Math.ceil((dataEnd * 5) / 8)),
    ]);
    const sig = bech32.fromWords(words.slice(dataEnd));
    if (sig[64] > 3) throw invalid();
    const compact = sig.slice(0, 64);
    const key = secp256k1.recoverPublicKey(
      Uint8Array.of(sig[64], ...compact),
      message,
    );
    if (
      fields.has(19) &&
      !Buffer.from(key).equals(bech32.fromWords(fields.get(19)!))
    )
      throw invalid();
    if (!secp256k1.verify(compact, message, key, { lowS: fields.has(19) }))
      throw invalid();
  } catch {
    throw invalid();
  }
  if (
    !Number.isSafeInteger(timestamp) ||
    !Number.isSafeInteger((timestamp + expirySec) * 1000) ||
    expirySec <= 0
  ) {
    throw new LnError(502, "Lightning provider returned an invalid invoice.");
  }

  return {
    amountMsats,
    timestamp,
    expirySec,
    expiresAt: (timestamp + expirySec) * 1000,
    paymentHash,
    descriptionHash,
  };
}

export async function fetchLnurlMetadata(
  lightningAddress: string,
  fetchFn: FetchLike = fetch,
  resolveDns?: DnsResolver | null,
): Promise<LnurlPayMetadata> {
  if (!validLightningAddress(lightningAddress)) {
    throw new LnError(400, "Invalid Lightning Address.");
  }
  const [local, domain] = lightningAddress.trim().toLowerCase().split("@");
  if (isSelfLightningDomain(domain)) {
    throw new LnError(
      400,
      "Lightning Address cannot forward to this same domain.",
    );
  }
  const url = `https://${domain}/.well-known/lnurlp/${encodeURIComponent(local)}`;
  const res = await safeFetchJson(url, {
    fetchFn,
    timeoutMs: 8000,
    resolveDns,
  });
  if (!res.ok) {
    throw new LnError(502, "Lightning provider is unavailable.");
  }
  const data = res.data as Record<string, unknown> | null;
  if (data?.status === "ERROR") {
    throw new LnError(
      502,
      typeof data.reason === "string" && data.reason
        ? data.reason
        : "Lightning provider rejected this address.",
    );
  }
  if (
    data?.tag !== "payRequest" ||
    typeof data?.callback !== "string" ||
    !isSafeHttpsUrl(data.callback) ||
    !Number.isSafeInteger(data?.minSendable) ||
    !Number.isSafeInteger(data?.maxSendable) ||
    Number(data.minSendable) < 0 ||
    Number(data.maxSendable) < Number(data.minSendable) ||
    !validLnurlMetadata(data?.metadata)
  ) {
    throw new LnError(502, "Invalid response from Lightning provider.");
  }
  const commentAllowed =
    typeof data.commentAllowed === "number" &&
    Number.isFinite(data.commentAllowed)
      ? Math.max(0, Math.floor(data.commentAllowed))
      : 0;
  return {
    callback: data.callback,
    minSendable: Number(data.minSendable),
    maxSendable: Number(data.maxSendable),
    metadata: data.metadata,
    commentAllowed,
    tag: "payRequest",
  };
}

export async function requestLightningInvoice(
  lightningAddress: string,
  sats: bigint,
  comment: string,
  fetchFn: FetchLike = fetch,
  resolveDns?: DnsResolver | null,
  now = Date.now,
): Promise<{
  invoice: string;
  verifyUrl: string | null;
  expiresAt: number;
  paymentHash: string;
}> {
  const meta = await fetchLnurlMetadata(lightningAddress, fetchFn, resolveDns);
  const msats = sats * 1000n;
  const minMsats = BigInt(meta.minSendable);
  const maxMsats = BigInt(meta.maxSendable);
  if (msats <= 0n || msats < minMsats) {
    throw new LnError(
      400,
      `Minimum Lightning payment is ${Math.ceil(meta.minSendable / 1000)} sats.`,
    );
  }
  if (msats > maxMsats) {
    throw new LnError(
      400,
      `Maximum Lightning payment is ${Math.floor(meta.maxSendable / 1000)} sats.`,
    );
  }
  const cb = new URL(meta.callback);
  cb.searchParams.set("amount", msats.toString());
  if (comment && meta.commentAllowed > 0) {
    const truncated = [...comment].slice(0, meta.commentAllowed).join("");
    if (truncated) cb.searchParams.set("comment", truncated);
  }
  const res = await safeFetchJson(cb.toString(), {
    fetchFn,
    timeoutMs: 8000,
    resolveDns,
  });
  if (!res.ok) {
    throw new LnError(502, "Couldn’t create a Lightning invoice. Try again.");
  }
  const data = res.data as Record<string, unknown> | null;
  if (data?.status === "ERROR") {
    throw new LnError(
      502,
      typeof data.reason === "string" && data.reason
        ? data.reason
        : "Lightning provider rejected this payment.",
    );
  }
  if (typeof data?.pr !== "string") {
    throw new LnError(502, "Lightning provider returned an invalid invoice.");
  }
  const invoice = data.pr.trim();
  const decoded = decodeBolt11(invoice);
  if (decoded.amountMsats !== msats) {
    throw new LnError(
      502,
      "Lightning provider returned an invoice for the wrong amount.",
    );
  }
  if (
    decoded.descriptionHash !==
    createHash("sha256").update(meta.metadata).digest("hex")
  )
    throw new LnError(
      502,
      "Invoice does not match the Lightning address metadata.",
    );
  if (decoded.timestamp * 1000 > now() + 30000)
    throw new LnError(502, "Lightning invoice is dated in the future.");
  if (decoded.expiresAt <= now()) {
    throw new LnError(
      502,
      "Lightning provider returned an already-expired invoice.",
    );
  }
  const verifyUrl =
    typeof data.verify === "string" && isSafeHttpsUrl(data.verify)
      ? data.verify
      : null;
  return {
    invoice,
    verifyUrl,
    expiresAt: decoded.expiresAt,
    paymentHash: decoded.paymentHash,
  };
}

export async function checkLightningVerifyUrl(
  verifyUrl: string,
  expected?: { invoice?: string | null; paymentHash?: string | null },
  fetchFn: FetchLike = fetch,
  resolveDns?: DnsResolver | null,
): Promise<{ settled: boolean }> {
  if (!expected?.invoice || !expected.paymentHash || !isSafeHttpsUrl(verifyUrl))
    return { settled: false };
  const res = await safeFetchJson(verifyUrl, {
    fetchFn,
    timeoutMs: 6000,
    resolveDns,
  });
  const data = res.data as Record<string, unknown> | null;
  if (!res.ok || !data || data.status === "ERROR")
    throw new LnError(502, "Lightning verification unavailable.");
  if (
    data.settled !== true ||
    typeof data.pr !== "string" ||
    data.pr.trim().toLowerCase() !== expected.invoice.trim().toLowerCase() ||
    typeof data.preimage !== "string" ||
    !/^[0-9a-f]{64}$/i.test(data.preimage)
  )
    return { settled: false };
  const hash = createHash("sha256")
    .update(Buffer.from(data.preimage, "hex"))
    .digest("hex");
  return { settled: hash === expected.paymentHash.toLowerCase() };
}
