import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import {
  decodeMoneroAddress,
  verifyMoneroTxKey,
  type MoneroTxJson,
} from "../src/lib/server/monero";
import { createVerifier, withFallback } from "../src/lib/server/verify";
import { createIntents } from "../src/lib/server/intents";
import { createRates } from "../src/lib/server/rates";
import { validate, validLightningAddress } from "../src/lib/server/validate";
import { uri, explorerUrl, fresh } from "../src/lib/pay";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ENCODED_SIZES = [0, 2, 3, 5, 6, 7, 9, 10, 11];
const L = ed25519.Point.Fn.ORDER;

function encodeMoneroBase58(bytes: Uint8Array): string {
  let out = "";
  for (let offset = 0; offset < bytes.length; offset += 8) {
    const chunk = bytes.slice(offset, Math.min(offset + 8, bytes.length));
    const size = ENCODED_SIZES[chunk.length];
    let num = 0n;
    for (const b of chunk) num = (num << 8n) | BigInt(b);
    let block = "";
    for (let i = 0; i < size; i++) {
      block = B58[Number(num % 58n)] + block;
      num /= 58n;
    }
    out += block;
  }
  return out;
}

function makeMoneroAddress(
  prefix: number,
  spendPub: Uint8Array,
  viewPub: Uint8Array,
): string {
  const body = new Uint8Array(65);
  body[0] = prefix;
  body.set(spendPub, 1);
  body.set(viewPub, 33);
  const checksum = keccak_256(body).slice(0, 4);
  const full = new Uint8Array(69);
  full.set(body, 0);
  full.set(checksum, 65);
  return encodeMoneroBase58(full);
}

function bytesToHex(b: Uint8Array): string {
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function bigIntToLE(v: bigint, len: number): Uint8Array {
  const out = new Uint8Array(len);
  let x = v;
  for (let i = 0; i < len; i++) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
}

function leToBigInt(b: Uint8Array): bigint {
  let r = 0n;
  for (let i = b.length - 1; i >= 0; i--) r = (r << 8n) | BigInt(b[i]);
  return r;
}

function buildSyntheticMoneroTx(
  address: string,
  txSecretScalar: bigint,
  amountPiconero: bigint,
  outputIndex = 0,
): MoneroTxJson {
  const decoded = decodeMoneroAddress(address);
  const viewPoint = ed25519.Point.fromBytes(decoded.viewKey);
  const spendPoint = ed25519.Point.fromBytes(decoded.spendKey);
  const derivation = viewPoint
    .multiply(txSecretScalar)
    .clearCofactor()
    .toBytes();
  const derivInput = new Uint8Array(derivation.length + 1);
  derivInput.set(derivation, 0);
  derivInput[derivation.length] = outputIndex;
  const scalar = leToBigInt(keccak_256(derivInput)) % L;
  const stealthPub = ed25519.Point.BASE.multiply(scalar)
    .add(spendPoint)
    .toHex();

  const prefix = new TextEncoder().encode("amount");
  const scalarBytes = bigIntToLE(scalar, 32);
  const maskInput = new Uint8Array(prefix.length + 32);
  maskInput.set(prefix, 0);
  maskInput.set(scalarBytes, prefix.length);
  const mask = keccak_256(maskInput).slice(0, 8);
  const plain = bigIntToLE(amountPiconero, 8);
  const enc = new Uint8Array(8);
  for (let i = 0; i < 8; i++) enc[i] = plain[i] ^ mask[i];

  return {
    vout: [{ amount: 0, target: { tagged_key: { key: stealthPub } } }],
    rct_signatures: {
      type: 6,
      ecdhInfo: [{ amount: bytesToHex(enc) }],
    },
  };
}

test("Monero tx_key cryptographic verification decodes exact RingCT v2 amount for standard and subaddresses", () => {
  const spendPub = ed25519.Point.BASE.multiply(1234567n).toBytes();
  const viewPub = ed25519.Point.BASE.multiply(7654321n).toBytes();
  const standardAddr = makeMoneroAddress(18, spendPub, viewPub);
  const subAddr = makeMoneroAddress(42, spendPub, viewPub);

  const txSecret = 987654321012345n;
  const txKeyHex = bytesToHex(bigIntToLE(txSecret, 32));
  const wrongKeyHex = bytesToHex(bigIntToLE(txSecret + 1n, 32));
  const expectedPiconero = 50000000000n; // 0.05 XMR

  for (const addr of [standardAddr, subAddr]) {
    const tx = buildSyntheticMoneroTx(addr, txSecret, expectedPiconero);
    const ok = verifyMoneroTxKey(addr, txKeyHex, tx);
    expect(ok.matchedOutputs).toBe(1);
    expect(ok.totalPiconero).toBe(expectedPiconero);

    const wrongKey = verifyMoneroTxKey(addr, wrongKeyHex, tx);
    expect(wrongKey.matchedOutputs).toBe(0);
    expect(wrongKey.totalPiconero).toBe(0n);
  }
});

test("BTC mempool detection is instant for sender, receiver waits for confirmation, replay is blocked", async () => {
  const db = new Database(":memory:");
  let now = 1_700_000_000_000;
  let tipHeight = 900_000;
  let txConfirmed = false;
  const btcAddr = "1BoatSLRHtKNngkdXEeobR76b53LETtpyT";
  const txHash = "a".repeat(64);

  const mockFetch = async (url: string) => {
    if (url.endsWith("/blocks/tip/height")) {
      return new Response(String(tipHeight));
    }
    if (url.includes(`/address/${btcAddr}/txs`)) {
      return Response.json([
        {
          txid: txHash,
          status: txConfirmed
            ? {
                confirmed: true,
                block_height: 900_001,
                block_time: Math.floor(now / 1000),
              }
            : { confirmed: false },
          vout: [{ scriptpubkey_address: btcAddr, value: 20000 }],
        },
      ]);
    }
    if (url.endsWith(`/tx/${txHash}`)) {
      return Response.json({
        txid: txHash,
        status: txConfirmed
          ? {
              confirmed: true,
              block_height: 900_001,
              block_time: Math.floor(now / 1000),
            }
          : { confirmed: false },
        vout: [{ scriptpubkey_address: btcAddr, value: 20000 }],
      });
    }
    return new Response("not found", { status: 404 });
  };

  const verifier = createVerifier(mockFetch);
  const intents = createIntents(db, verifier, () => now);

  const intent = await intents.create({
    owner: "user-1",
    slug: "felix",
    coin: "BTC",
    address: btcAddr,
    usd: "10.00",
    amount: "0.0002",
    message: "Great work!",
  });
  expect(intent.status).toBe("waiting");

  // 1. Mempool 0-conf -> immediately detected for sender, NOT yet in receiver's dashboard
  const detected = await intents.check(intent.id, true);
  expect(detected.status).toBe("detected");
  expect(detected.txHash).toBe(txHash);
  expect(detected.confirmations).toBe(0);
  expect(intents.listConfirmed("user-1")).toHaveLength(0);

  // 2. Block mines -> background tick promotes to confirmed -> appears in receiver's dashboard
  txConfirmed = true;
  tipHeight = 900_001;
  await intents.tick();

  const confirmed = await intents.check(intent.id, true);
  expect(confirmed.status).toBe("confirmed");
  expect(confirmed.confirmations).toBe(1);
  const list = intents.listConfirmed("user-1");
  expect(list).toHaveLength(1);
  expect(list[0].message).toBe("Great work!");
  expect(list[0].txHash).toBe(txHash);

  // 3. Replay attack with same txHash is rejected
  const second = await intents.create({
    owner: "user-1",
    slug: "felix",
    coin: "BTC",
    address: btcAddr,
    usd: "10.00",
    amount: "0.0002",
    message: "Fake replay",
  });
  await expect(intents.submitProof(second.id, txHash)).rejects.toMatchObject({
    status: 409,
  });
});

test("Concurrent intents avoid amount collision and SOL embeds Solana Pay reference", async () => {
  const db = new Database(":memory:");
  const verifier = createVerifier(
    async () => new Response("{}", { status: 503 }),
  );
  const intents = createIntents(db, verifier);

  const create = () =>
    intents.create({
      owner: "u1",
      slug: "felix",
      coin: "BTC",
      address: "1BoatSLRHtKNngkdXEeobR76b53LETtpyT",
      usd: "10.00",
      amount: "0.0002",
      message: "",
    });
  const [a, b] = await Promise.all([create(), create()]);
  expect(a.amount).toBe("0.0002");
  expect(b.amount).toBe("0.00020001");

  const sol = await intents.create({
    owner: "u1",
    slug: "felix",
    coin: "SOL",
    address: "11111111111111111111111111111112",
    usd: "5.00",
    amount: "0.05",
    message: "hi",
  });
  expect(sol.reference).toBeTruthy();
  expect(uri("SOL", sol.address, sol.amount, sol.reference)).toContain(
    `&reference=${sol.reference}`,
  );
});

test("Monero intent proof rejects underpayment and promotes on confirmation", async () => {
  const db = new Database(":memory:");
  let now = 1_700_000_000_000;
  const spendPub = ed25519.Point.BASE.multiply(22222n).toBytes();
  const viewPub = ed25519.Point.BASE.multiply(33333n).toBytes();
  const xmrAddr = makeMoneroAddress(18, spendPub, viewPub);
  const txSecret = 444444444444n;
  const txKeyHex = bytesToHex(bigIntToLE(txSecret, 32));
  const txHash = "b".repeat(64);
  const paidPiconero = 50_000_000_000n; // 0.05 XMR
  const txJson = buildSyntheticMoneroTx(xmrAddr, txSecret, paidPiconero);
  let inPool = true;
  let tipHeight = 3_300_000;

  const mockFetch = async (url: string) => {
    if (url.endsWith("/get_transactions")) {
      return Response.json({
        txs: [
          {
            as_json: JSON.stringify(txJson),
            in_pool: inPool,
            block_height: inPool ? 0 : 3_300_001,
            block_timestamp: Math.floor(now / 1000) - 600,
          },
        ],
      });
    }
    if (url.endsWith("/get_info")) {
      return Response.json({ height: tipHeight });
    }
    return new Response("not found", { status: 404 });
  };

  const verifier = createVerifier(mockFetch);
  const intents = createIntents(db, verifier, () => now);

  // Underpayment rejected (asks for 0.1 XMR, tx only paid 0.05 XMR)
  const tooHigh = await intents.create({
    owner: "u-xmr",
    slug: "felix",
    coin: "XMR",
    address: xmrAddr,
    usd: "20.00",
    amount: "0.1",
    message: "nope",
  });
  await expect(
    intents.submitProof(tooHigh.id, txHash, txKeyHex),
  ).rejects.toMatchObject({ status: 400 });

  // Matching amount accepted immediately in pool (detected for sender, hidden from receiver)
  const good = await intents.create({
    owner: "u-xmr",
    slug: "felix",
    coin: "XMR",
    address: xmrAddr,
    usd: "10.00",
    amount: "0.05",
    message: "Private tip!",
  });
  const detected = await intents.submitProof(good.id, txHash, txKeyHex);
  expect(detected.status).toBe("detected");
  expect(intents.listConfirmed("u-xmr")).toHaveLength(0);

  // After 2 Monero blocks mine -> tick confirms without needing tx_key again!
  inPool = false;
  tipHeight = 3_300_002;
  expect((await intents.check(good.id, true)).confirmations).toBe(1);
  expect(intents.listConfirmed("u-xmr")).toHaveLength(0);
  tipHeight++;
  now += 12000;
  await intents.tick();
  const list = intents.listConfirmed("u-xmr");
  expect(list).toHaveLength(1);
  expect(list[0].message).toBe("Private tip!");
  expect(list[0].txHash).toBe(txHash);
});

test("L2 URIs, explorers, multi-RPC fallback, EUR rates, Lightning LUD-21, and profile validation", async () => {
  // 1. L2 EIP-681 URIs & explorers
  const baseUsdcUri = uri(
    "USDC",
    "0x000000000000000000000000000000000000dEaD",
    "10",
    null,
    "base",
  );
  expect(baseUsdcUri).toBe(
    "ethereum:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913@8453/transfer?address=0x000000000000000000000000000000000000dEaD&uint256=10000000",
  );
  expect(explorerUrl("USDC", "0xabc", "base")).toBe(
    "https://basescan.org/tx/0xabc",
  );
  expect(explorerUrl("ETH", "0xabc", "arbitrum")).toBe(
    "https://arbiscan.io/tx/0xabc",
  );

  // 2. Multi-RPC fallback switches seamlessly to healthy node
  const tried: string[] = [];
  const val = await withFallback(
    ["https://dead.invalid", "https://good.example"],
    async (url) => {
      tried.push(url);
      if (url.includes("dead")) throw Error("timeout");
      return 42;
    },
  );
  expect(val).toBe(42);
  expect(tried).toEqual(["https://dead.invalid", "https://good.example"]);

  // 3. Lightning Address validation blocks SSRF/localhost
  expect(validLightningAddress("felix@getalby.com")).toBeTrue();
  expect(validLightningAddress("felix@localhost")).toBeFalse();
  expect(validLightningAddress("felix@127.0.0.1")).toBeFalse();
  expect(validLightningAddress("felix@router.local")).toBeFalse();

  // 4. EUR rates work alongside USD
  const rateDb = new Database(":memory:");
  const t = 1_700_000_000_000;
  const rates = createRates(
    rateDb,
    async () =>
      Response.json({
        bitcoin: {
          usd: 50000,
          eur: 45000,
          last_updated_at: Math.floor(t / 1000),
        },
      }),
    () => t,
  );
  const eurQuote = await rates.quote("LN", "45", "EUR");
  expect(eurQuote.fiat).toBe("EUR");
  expect(eurQuote.amount).toBe("0.001");

  // 5. Lightning intent creates BOLT11 invoice & auto-confirms via LUD-21 verify
  const db = new Database(":memory:");
  let settled = false;
  const intents = createIntents(db, createVerifier(), () => t, {
    requestInvoice: async () => ({
      invoice: "lnbc100000n1ptestinvoice",
      paymentHash: "ab".repeat(32),
      verifyUrl: "https://getalby.com/lnurlp/verify/123",
    }),
    checkVerify: async () => ({ settled }),
  });
  const lnIntent = await intents.create({
    owner: "u-ln",
    slug: "felix",
    coin: "LN",
    address: "felix@getalby.com",
    fiat: "EUR",
    usd: "45.00",
    amount: "0.001",
    message: "Zap!",
  });
  expect(lnIntent.invoice).toBe("lnbc100000n1ptestinvoice");
  expect(lnIntent.canAutoVerify).toBeTrue();
  expect((await intents.check(lnIntent.id, true)).status).toBe("waiting");
  settled = true;
  const done = await intents.check(lnIntent.id, true);
  expect(done.status).toBe("confirmed");
  expect(intents.listConfirmed("u-ln")[0].fiat).toBe("EUR");

  // 6. Profile validation accepts EUR, custom presets, https links, L2 networks & LN wallet
  const prof = fresh("felix");
  prof.fiat = "EUR";
  prof.presets = ["3", "8", "15", "40"];
  prof.links = [{ label: "GitHub", url: "https://github.com/felix" }];
  prof.networks = ["base", "arbitrum"];
  prof.wallets = { LN: "Felix@GetAlby.com" };
  const clean = validate(prof, "felix");
  expect(clean.fiat).toBe("EUR");
  expect(clean.presets).toEqual(["3", "8", "15", "40"]);
  expect(clean.links).toEqual([
    { label: "GitHub", url: "https://github.com/felix" },
  ]);
  expect(clean.wallets.LN).toBe("felix@getalby.com");

  // Rejects javascript: or http: links
  const bad = fresh("felix");
  bad.links = [{ label: "Bad", url: "javascript:alert(1)" }];
  expect(() => validate(bad, "felix")).toThrow();
});

test("Lightning LNURL-pay, BOLT11, SSRF, LUD-21, and background tick", async () => {
  const { bech32 } = await import("@scure/base");
  const { createHash } = await import("node:crypto");
  const {
    fetchLnurlMetadata,
    requestLightningInvoice,
    checkLightningVerifyUrl,
    decodeBolt11,
    isSafeHttpsUrl,
    isPrivateIp,
    LnError,
  } = await import("../src/lib/server/lightning");

  function intToWords(value: bigint, count?: number): number[] {
    const out: number[] = [];
    let v = value;
    while (v > 0n) {
      out.unshift(Number(v & 31n));
      v >>= 5n;
    }
    if (count !== undefined) {
      while (out.length < count) out.unshift(0);
    }
    return out.length ? out : [0];
  }

  const upstreamMetadata = JSON.stringify([
    ["text/plain", "Pay Felix on GetAlby"],
    ["text/identifier", "felix@getalby.com"],
  ]);

  function makeBolt11({
    hrp = "lnbc500n",
    timestamp = 1_700_000_000,
    expirySec = 300,
    paymentHashHex = "a".repeat(64),
  } = {}): string {
    const words: number[] = [...intToWords(BigInt(timestamp), 7)];
    // tag 'p' (1): 32-byte payment_hash -> 52 5-bit words
    const pWords = bech32.toWords(Buffer.from(paymentHashHex, "hex"));
    words.push(1, (pWords.length >> 5) & 31, pWords.length & 31, ...pWords);
    // tag 'x' (6): expiry
    const xWords = intToWords(BigInt(expirySec));
    words.push(6, (xWords.length >> 5) & 31, xWords.length & 31, ...xWords);
    words.push(16, 1, 20, ...bech32.toWords(new Uint8Array(32).fill(3)));
    words.push(
      23,
      1,
      20,
      ...bech32.toWords(createHash("sha256").update(upstreamMetadata).digest()),
    );
    const data = Buffer.alloc(Math.ceil((words.length * 5) / 8));
    words.forEach((v, i) => {
      for (let bit = 0; bit < 5; bit++) {
        const n = i * 5 + bit;
        data[n >> 3] |= ((v >> (4 - bit)) & 1) << (7 - (n % 8));
      }
    });
    const sig = secp256k1.sign(
      Buffer.concat([Buffer.from(hrp), data]),
      new Uint8Array(32).fill(7),
      { format: "recovered" },
    );
    words.push(...bech32.toWords(Uint8Array.of(...sig.slice(1), sig[0])));
    return bech32.encode(hrp, words, false);
  }

  const nowSec = 1_700_000_000;
  const nowMs = nowSec * 1000;
  const preimage = "11".repeat(32);
  const paymentHash = createHash("sha256")
    .update(Buffer.from(preimage, "hex"))
    .digest("hex");
  const validInvoice = makeBolt11({
    hrp: "lnbc500n", // 50 sats = 50,000 msats
    timestamp: nowSec,
    expirySec: 300,
    paymentHashHex: paymentHash,
  });

  // 1. SSRF & hostname hardening
  expect(validLightningAddress("a@sub.localhost")).toBeFalse();
  expect(validLightningAddress("a@..com")).toBeFalse();
  expect(validLightningAddress("a@-bad.com")).toBeFalse();
  expect(isSafeHttpsUrl("https://getalby.com/cb")).toBeTrue();
  expect(isSafeHttpsUrl("https://localhost./cb")).toBeFalse();
  expect(isSafeHttpsUrl("https://a.localhost/cb")).toBeFalse();
  expect(isSafeHttpsUrl("https://metadata/cb")).toBeFalse();
  expect(isSafeHttpsUrl("https://getalby.com:8443/cb")).toBeFalse();
  expect(isSafeHttpsUrl("https://user:pass@getalby.com/cb")).toBeFalse();
  expect(isPrivateIp("127.0.0.1")).toBeTrue();
  expect(isPrivateIp("169.254.169.254")).toBeTrue();
  expect(isPrivateIp("100.64.0.1")).toBeTrue();
  expect(isPrivateIp("::ffff:127.0.0.1")).toBeTrue();
  expect(isPrivateIp("fc00::1")).toBeTrue();
  expect(isPrivateIp("8.8.8.8")).toBeFalse();

  // Rejects self-forwarding domain in profile validation and fetchLnurlMetadata
  const previous = process.env.ORIGIN;
  process.env.ORIGIN = "https://pay.example.org";
  try {
    const selfProf = fresh("nastya");
    selfProf.wallets = { LN: "nastya@pay.example.org" };
    expect(() => validate(selfProf, "nastya")).toThrow();
    await expect(fetchLnurlMetadata("nastya@pay.example.org")).rejects.toThrow(
      "same domain",
    );
  } finally {
    if (previous === undefined) delete process.env.ORIGIN;
    else process.env.ORIGIN = previous;
  }
  // Rejects DNS resolution to private IPs
  await expect(
    fetchLnurlMetadata(
      "felix@getalby.com",
      async () => Response.json({}),
      async () => ["127.0.0.1"],
    ),
  ).rejects.toThrow("Unsafe Lightning provider address");

  // Rejects HTTPS -> HTTP redirect
  await expect(
    fetchLnurlMetadata(
      "felix@getalby.com",
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        }),
    ),
  ).rejects.toThrow("Unsafe Lightning provider URL");

  // 2. BOLT11 validation (mainnet, checksum, amount, expiry)
  const decoded = decodeBolt11(validInvoice);
  expect(decoded.amountMsats).toBe(50_000n);
  expect(decoded.expirySec).toBe(300);
  expect(decoded.paymentHash).toBe(paymentHash);
  expect(() =>
    decodeBolt11(makeBolt11({ hrp: "lntb500n", timestamp: nowSec })),
  ).toThrow();
  expect(() =>
    decodeBolt11(makeBolt11({ hrp: "lnbc", timestamp: nowSec })),
  ).toThrow();

  let requestedCallback = "";
  let verifyResponse: Record<string, unknown> = {
    settled: true,
    preimage,
    pr: validInvoice,
  };
  let returnedPr = validInvoice;

  const mockFetch = async (url: string | URL | Request) => {
    const s = String(url);
    if (s === "https://getalby.com/.well-known/lnurlp/felix") {
      return Response.json({
        tag: "payRequest",
        callback: "https://getalby.com/lnurlp/felix/callback",
        minSendable: 1000,
        maxSendable: 1_000_000,
        commentAllowed: 4,
        metadata: upstreamMetadata,
      });
    }
    if (s.startsWith("https://getalby.com/lnurlp/felix/callback")) {
      requestedCallback = s;
      return Response.json({
        pr: returnedPr,
        verify: "https://getalby.com/lnurlp/verify/abc",
      });
    }
    if (s === "https://getalby.com/lnurlp/verify/abc") {
      return Response.json(verifyResponse);
    }
    return Response.json({ status: "ERROR", reason: "User not found" });
  };

  // Preserves exact upstream metadata string for description_hash validation
  const meta = await fetchLnurlMetadata("Felix@GetAlby.com", mockFetch);
  expect(meta.metadata).toBe(upstreamMetadata);
  expect(meta.callback).toBe("https://getalby.com/lnurlp/felix/callback");

  // Surfaces provider ERROR reason from metadata endpoint
  await expect(
    fetchLnurlMetadata("missing@getalby.com", mockFetch),
  ).rejects.toThrow("User not found");

  // Enforces minSendable / maxSendable bounds with HTTP 400 LnError
  try {
    await requestLightningInvoice("felix@getalby.com", 0n, "", mockFetch);
    throw Error("expected throw");
  } catch (e) {
    expect(e).toBeInstanceOf(LnError);
    expect((e as InstanceType<typeof LnError>).status).toBe(400);
  }
  await expect(
    requestLightningInvoice("felix@getalby.com", 2000n, "", mockFetch),
  ).rejects.toThrow("Maximum Lightning payment");

  // Rejects wrong-amount invoice and already-expired invoice
  returnedPr = makeBolt11({ hrp: "lnbc900n", timestamp: nowSec });
  await expect(
    requestLightningInvoice(
      "felix@getalby.com",
      50n,
      "",
      mockFetch,
      null,
      () => nowMs,
    ),
  ).rejects.toThrow("wrong amount");

  returnedPr = makeBolt11({
    hrp: "lnbc500n",
    timestamp: nowSec - 500,
    expirySec: 60,
  });
  await expect(
    requestLightningInvoice(
      "felix@getalby.com",
      50n,
      "",
      mockFetch,
      null,
      () => nowMs,
    ),
  ).rejects.toThrow("already-expired");

  // Requests invoice with amount in msats & slices Unicode emoji by code points
  returnedPr = validInvoice;
  const inv = await requestLightningInvoice(
    "felix@getalby.com",
    50n,
    "Hi⚡🐰!",
    mockFetch,
    null,
    () => nowMs,
  );
  const cbUrl = new URL(requestedCallback);
  expect(cbUrl.searchParams.get("amount")).toBe("50000");
  expect(cbUrl.searchParams.get("comment")).toBe("Hi⚡🐰");
  expect(inv.invoice).toBe(validInvoice);
  expect(inv.expiresAt).toBe((nowSec + 300) * 1000);
  expect(inv.paymentHash).toBe(paymentHash);

  // 3. LUD-21 verify hardening
  verifyResponse = { settled: "false", preimage };
  expect(
    await checkLightningVerifyUrl(
      inv.verifyUrl!,
      { invoice: validInvoice, paymentHash },
      mockFetch,
    ),
  ).toEqual({ settled: false });

  verifyResponse = { status: "ERROR", settled: true, preimage };
  await expect(
    checkLightningVerifyUrl(
      inv.verifyUrl!,
      { invoice: validInvoice, paymentHash },
      mockFetch,
    ),
  ).rejects.toThrow("unavailable");

  // Wrong preimage (doesn't hash to paymentHash) is rejected
  verifyResponse = {
    settled: true,
    pr: validInvoice,
    preimage: "22".repeat(32),
  };
  expect(
    await checkLightningVerifyUrl(
      inv.verifyUrl!,
      { invoice: validInvoice, paymentHash },
      mockFetch,
    ),
  ).toEqual({ settled: false });

  for (const incomplete of [
    { settled: true },
    { settled: true, pr: validInvoice },
    { settled: true, preimage },
  ]) {
    verifyResponse = incomplete;
    expect(
      (
        await checkLightningVerifyUrl(
          inv.verifyUrl!,
          { invoice: validInvoice, paymentHash },
          mockFetch,
        )
      ).settled,
    ).toBeFalse();
  }
  // Valid preimage matching paymentHash succeeds
  verifyResponse = { settled: true, preimage, pr: validInvoice };
  expect(
    await checkLightningVerifyUrl(
      inv.verifyUrl!,
      { invoice: validInvoice, paymentHash },
      mockFetch,
    ),
  ).toEqual({ settled: true });

  // 4. Background tick() confirms waiting/just-expired LN intents (mobile flow)
  const db = new Database(":memory:");
  let clock = nowMs;
  let mobileSettled = false;
  const intents = createIntents(db, createVerifier(), () => clock, {
    requestInvoice: async () => ({
      invoice: validInvoice,
      verifyUrl: "https://getalby.com/lnurlp/verify/abc",
      expiresAt: nowMs + 300_000,
      paymentHash,
    }),
    checkVerify: async () => ({
      settled: mobileSettled,
      preimage: mobileSettled ? preimage : null,
    }),
  });
  const created = await intents.create({
    owner: "u-mobile",
    slug: "felix",
    coin: "LN",
    address: "felix@getalby.com",
    fiat: "USD",
    usd: "0.05",
    amount: "0.0000005",
    message: "Mobile zap",
  });
  expect(created.ttl).toBe(300_000);
  expect(created.expires).toBe(nowMs + 300_000);

  // Advance clock past expiry after mobile payment settled while tab was backgrounded
  clock = nowMs + 301_000;
  mobileSettled = true;
  await intents.tick();
  const afterTick = await intents.check(created.id, true);
  expect(afterTick.status).toBe("confirmed");
  expect(afterTick.txHash).toBe(paymentHash);
});
