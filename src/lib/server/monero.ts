import { providerJson } from "./limits";
import { ed25519 } from "@noble/curves/ed25519.js";
import { keccak_256 } from "@noble/hashes/sha3.js";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ALPHABET_MAP = new Map<string, bigint>(
  [...ALPHABET].map((ch, i) => [ch, BigInt(i)]),
);
const ENCODED_BLOCK_SIZES = [0, 2, 3, 5, 6, 7, 9, 10, 11];
const FULL_BLOCK_SIZE = 8;
const FULL_ENCODED_BLOCK_SIZE = 11;
const L = ed25519.Point.Fn.ORDER;

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) {
    throw Error("Invalid hex string");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBigIntLE(bytes: Uint8Array): bigint {
  let result = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    result = (result << 8n) | BigInt(bytes[i]);
  }
  return result;
}

function bigIntToBytesLE(value: bigint, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let v = value;
  for (let i = 0; i < length; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function encodeVarint(n: number): Uint8Array {
  const bytes: number[] = [];
  let v = n;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return new Uint8Array(bytes);
}

function decodeBase58Block(block: string, byteSize: number): Uint8Array {
  let num = 0n;
  for (const ch of block) {
    const digit = ALPHABET_MAP.get(ch);
    if (digit === undefined) throw Error("Invalid Monero Base58 character");
    num = num * 58n + digit;
  }
  const max = 1n << BigInt(byteSize * 8);
  if (num >= max) throw Error("Monero Base58 overflow");
  const out = new Uint8Array(byteSize);
  for (let i = byteSize - 1; i >= 0; i--) {
    out[i] = Number(num & 0xffn);
    num >>= 8n;
  }
  return out;
}

export function decodeMoneroBase58(input: string): Uint8Array {
  const fullBlocks = Math.floor(input.length / FULL_ENCODED_BLOCK_SIZE);
  const lastSize = input.length % FULL_ENCODED_BLOCK_SIZE;
  const lastByteSize = ENCODED_BLOCK_SIZES.indexOf(lastSize);
  if (lastByteSize === -1) throw Error("Invalid Monero address length");
  const out = new Uint8Array(fullBlocks * FULL_BLOCK_SIZE + lastByteSize);
  for (let i = 0; i < fullBlocks; i++) {
    const chunk = input.slice(
      i * FULL_ENCODED_BLOCK_SIZE,
      (i + 1) * FULL_ENCODED_BLOCK_SIZE,
    );
    out.set(decodeBase58Block(chunk, FULL_BLOCK_SIZE), i * FULL_BLOCK_SIZE);
  }
  if (lastByteSize > 0) {
    const chunk = input.slice(fullBlocks * FULL_ENCODED_BLOCK_SIZE);
    out.set(
      decodeBase58Block(chunk, lastByteSize),
      fullBlocks * FULL_BLOCK_SIZE,
    );
  }
  return out;
}

export type MoneroAddress = {
  network: number;
  isSubaddress: boolean;
  spendKey: Uint8Array;
  viewKey: Uint8Array;
};

export function decodeMoneroAddress(address: string): MoneroAddress {
  const raw = decodeMoneroBase58(address.trim());
  if (raw.length < 69) throw Error("Invalid Monero address");
  const body = raw.slice(0, -4);
  const checksum = raw.slice(-4);
  const expected = keccak_256(body).slice(0, 4);
  for (let i = 0; i < 4; i++) {
    if (checksum[i] !== expected[i]) {
      throw Error("Invalid Monero address checksum");
    }
  }
  const network = body[0];
  // Mainnet: 18 (standard), 19 (integrated), 42 (subaddress)
  // Stagenet: 24, 25, 36; Testnet: 53, 54, 63
  if (![18, 19, 42, 24, 25, 36, 53, 54, 63].includes(network)) {
    throw Error("Unsupported Monero address prefix");
  }
  const spendKey = body.slice(1, 33);
  const viewKey = body.slice(33, 65);
  return {
    network,
    isSubaddress: network === 42 || network === 36 || network === 63,
    spendKey,
    viewKey,
  };
}

function hashToScalar(data: Uint8Array): bigint {
  return bytesToBigIntLE(keccak_256(data)) % L;
}

export type MoneroTxJson = {
  vout?: Array<{
    amount?: number;
    target?: {
      key?: string;
      tagged_key?: { key?: string; view_tag?: string };
    };
  }>;
  rct_signatures?: {
    type?: number;
    ecdhInfo?: Array<{ amount?: string; mask?: string }>;
  };
};

export function verifyMoneroTxKey(
  address: string,
  txKeyHex: string,
  tx: MoneroTxJson,
): { matchedOutputs: number; totalPiconero: bigint } {
  if (!/^[0-9a-fA-F]{64}$/.test(txKeyHex)) {
    throw Error("Transaction secret key must be 64 hex characters.");
  }
  const r = bytesToBigIntLE(hexToBytes(txKeyHex));
  if (r <= 0n || r >= L) {
    throw Error("Invalid Monero transaction secret key.");
  }
  const decoded = decodeMoneroAddress(address);
  const viewPoint = ed25519.Point.fromBytes(decoded.viewKey);
  const spendPoint = ed25519.Point.fromBytes(decoded.spendKey);

  // Monero key derivation: D = 8 * r * A (works for both standard and subaddresses)
  const derivationBytes = viewPoint.multiply(r).clearCofactor().toBytes();

  const vouts = tx.vout || [];
  const ecdhInfo = tx.rct_signatures?.ecdhInfo || [];
  const rctType = tx.rct_signatures?.type ?? 0;

  let matchedOutputs = 0;
  let totalPiconero = 0n;

  for (let i = 0; i < vouts.length; i++) {
    const outKey =
      vouts[i]?.target?.key || vouts[i]?.target?.tagged_key?.key || "";
    if (!/^[0-9a-fA-F]{64}$/.test(outKey)) continue;

    const indexBytes = encodeVarint(i);
    const derivInput = new Uint8Array(
      derivationBytes.length + indexBytes.length,
    );
    derivInput.set(derivationBytes, 0);
    derivInput.set(indexBytes, derivationBytes.length);

    const scalar = hashToScalar(derivInput);
    if (scalar === 0n) continue;

    const expectedKey = ed25519.Point.BASE.multiply(scalar)
      .add(spendPoint)
      .toHex()
      .toLowerCase();
    if (expectedKey !== outKey.toLowerCase()) continue;

    matchedOutputs++;
    const plainAmount = vouts[i]?.amount ?? 0;
    if (plainAmount > 0) {
      totalPiconero += BigInt(plainAmount);
      continue;
    }

    // RingCT v2 (Bulletproofs / Bulletproofs+ / CLSAG, type >= 4)
    const encHex = ecdhInfo[i]?.amount;
    if (rctType >= 4 && encHex && /^[0-9a-fA-F]{16}$/.test(encHex)) {
      const scalarBytes = bigIntToBytesLE(scalar, 32);
      const prefix = new TextEncoder().encode("amount");
      const maskInput = new Uint8Array(prefix.length + scalarBytes.length);
      maskInput.set(prefix, 0);
      maskInput.set(scalarBytes, prefix.length);
      const mask = keccak_256(maskInput).slice(0, 8);
      const enc = hexToBytes(encHex);
      const plain = new Uint8Array(8);
      for (let b = 0; b < 8; b++) plain[b] = enc[b] ^ mask[b];
      totalPiconero += bytesToBigIntLE(plain);
    }
  }

  return { matchedOutputs, totalPiconero };
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export async function fetchMoneroTx(
  txHash: string,
  fetchFn: FetchLike = fetch,
  rpcUrl = process.env.MONERO_RPC_URL ||
    "https://xmr-node.cakewallet.com:18081",
) {
  if (!/^[0-9a-fA-F]{64}$/.test(txHash)) {
    throw Error("Monero transaction ID must be 64 hex characters.");
  }
  const base = rpcUrl.replace(/\/$/, "");
  const [txRes, infoRes] = await Promise.all([
    fetchFn(`${base}/get_transactions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        txs_hashes: [txHash.toLowerCase()],
        decode_as_json: true,
      }),
      signal: AbortSignal.timeout(8000),
    }),
    fetchFn(`${base}/get_info`, {
      signal: AbortSignal.timeout(8000),
    }),
  ]);
  if (!txRes.ok || !infoRes.ok) {
    throw Error("Monero node is temporarily unavailable. Try again shortly.");
  }
  const txData = await providerJson(txRes);
  const info = await providerJson(infoRes);
  const entry = txData?.txs?.[0];
  if (
    !entry ||
    !entry.as_json ||
    (entry.tx_hash && entry.tx_hash.toLowerCase() !== txHash.toLowerCase())
  ) {
    return null;
  }
  const parsed = JSON.parse(entry.as_json) as MoneroTxJson;
  const inPool = Boolean(entry.in_pool);
  const blockHeight = Number(entry.block_height || 0);
  const tipHeight = Number(info?.height || 0);
  const confirmations =
    !inPool && blockHeight > 0 && tipHeight > blockHeight
      ? tipHeight - blockHeight
      : 0;
  const timestamp = inPool ? 0 : Number(entry.block_timestamp) * 1000;
  return {
    txJson: parsed,
    inPool,
    blockHeight,
    confirmations,
    timestamp,
  };
}

// Optional operator-managed verification service. Never forward a transaction key.
export async function checkWalletProof(
  url: string,
  txid: string,
  address: string,
  message: string,
  signature: string,
  fetchFn: FetchLike = fetch,
) {
  if (!/^(In|Out)ProofV[12][1-9A-HJ-NP-Za-km-z]{30,8000}$/.test(signature))
    return null;
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "check_tx_proof",
      params: { txid, address, message, signature },
    }),
  });
  if (!res.ok) throw Error("Wallet proof service unavailable");
  const { result } = await providerJson(res);
  if (
    result?.good !== true ||
    !Number.isSafeInteger(result.received) ||
    result.received <= 0
  )
    return null;
  return BigInt(result.received);
}
