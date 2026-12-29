import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { base58 } from "@scure/base";
import { evmNetworks, evmNetworkIds, tokenInfo } from "../src/lib/pay";
import {
  createVerifier,
  currentTransfer,
  type ChainMatch,
} from "../src/lib/server/verify";
import { createIntents } from "../src/lib/server/intents";
import { paymentAccess } from "../src/lib/server/access";
import { loginThrottle } from "../src/lib/server/limits";
import { checkWalletProof } from "../src/lib/server/monero";

const created = Date.now() - 30000;
const address = "0x" + "ab".repeat(20);
const hash = "0x" + "42".repeat(32);
const input = {
  coin: "BTC" as const,
  owner: "owner",
  slug: "payee",
  address: "fixture",
  usd: "12.00",
  amount: "0.0002",
  message: "private note",
};
const match = {
  txHash: "1".repeat(64),
  receivedUnits: 20000n,
  blockHeight: 101,
  timestamp: created + 1000,
  confirmations: 2,
};
const verifier = {
  getStartBlock: async () => 100,
  checkIntent: async (): Promise<ChainMatch | null> => null,
  checkTxHash: async () => match,
};

test("EVM verification uses canonical successful receipts after checkout on every network", async () => {
  for (const network of evmNetworkIds) {
    const net = evmNetworks[network];
    for (const coin of ["ETH", "USDC", "USDT"] as const) {
      const target = {
        coin,
        network,
        address,
        created,
        startBlock: 100,
        reference: null,
        expectedUnits: 32n,
      };
      const block = {
        number: "0x65",
        timestamp: Math.floor(created / 1000) - 500,
        hash: "0x" + "99".repeat(32),
      };
      const tx = {
        hash,
        blockNumber: block.number,
        blockHash: block.hash,
        to: address,
        value: "0x20",
      };
      const receipt = {
        ...tx,
        status: "0x1",
        transactionHash: hash,
        logs:
          coin === "ETH"
            ? []
            : [
                {
                  address: net.contracts[coin],
                  topics: [
                    "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
                    null,
                    "0x" + address.slice(2).padStart(64, "0"),
                  ],
                  data: "0x20",
                },
              ],
      };
      const responses: Record<string, unknown> = {
        eth_chainId: net.chainId,
        eth_blockNumber: "0x66",
        eth_getTransactionByHash: tx,
        eth_getTransactionReceipt: receipt,
        eth_getBlockByNumber: block,
      };
      const provider = async (_url: string, init?: RequestInit) =>
        Response.json({
          result: responses[JSON.parse(String(init?.body)).method],
        });
      const chain = createVerifier(provider);
      responses.eth_blockNumber = "0x64";
      expect(await chain.getStartBlock(coin, network)).toBe(100);
      responses.eth_blockNumber = "0x66";
      const lookup = () =>
        chain.checkTxHash(coin, address, hash, undefined, network);
      expect(currentTransfer(target, (await lookup())!)).toBeFalse();
      block.timestamp = Math.floor(created / 1000) + 1;
      const recent = (await lookup())!;
      expect(recent.receivedUnits).toBe(32n);
      if (coin !== "ETH") {
        responses.eth_getLogs = [
          { transactionHash: hash, data: "0x" },
          { transactionHash: hash, data: "0x20" },
        ];
        expect((await chain.checkIntent(target, new Set()))?.txHash).toBe(hash);
      }
      expect(currentTransfer(target, recent)).toBeTrue();
      expect(
        currentTransfer({ ...target, startBlock: 101 }, recent),
      ).toBeFalse();
      receipt.status = "0x0";
      expect(await lookup()).toBeNull();
      receipt.status = "0x1";
      block.hash = "different";
      expect(await lookup()).toBeNull();
      responses.eth_chainId = 0;
      expect(
        await createVerifier(provider).getStartBlock(coin, network),
      ).toBeNull();
    }
  }
  expect(tokenInfo("USDT", "base")?.name).toMatch(/bridged/i);
  expect(tokenInfo("USDT", "arbitrum")?.name).toContain("USDT0");
});

test("Solana requires the read-only checkout reference on the actual transfer", async () => {
  const sig = base58.encode(new Uint8Array(64).fill(2));
  const ref = base58.encode(new Uint8Array(32).fill(3));
  const data = Buffer.alloc(12);
  data.writeUInt32LE(2);
  data.writeBigUInt64LE(123n, 4);
  const ix = {
    accounts: [0, 1, 3],
    programIdIndex: 2,
    data: base58.encode(data),
  };
  const message = {
    accountKeys: [
      "sender",
      "recipient",
      "11111111111111111111111111111111",
      ref,
    ],
    header: { numRequiredSignatures: 1, numReadonlyUnsignedAccounts: 2 },
    instructions: [ix],
  };
  const tx = {
    blockTime: Math.floor(created / 1000) + 1,
    transaction: { signatures: [sig], message },
    meta: { err: null, preBalances: [500, 10], postBalances: [377, 133] },
  };
  const chain = createVerifier(async (_, init) =>
    Response.json({
      result:
        JSON.parse(String(init?.body)).method === "getTransaction"
          ? tx
          : { value: [{ err: null, confirmationStatus: "finalized" }] },
    }),
  );
  const lookup = () =>
    chain.checkTxHash("SOL", "recipient", sig, undefined, null, ref);
  expect((await lookup())?.receivedUnits).toBe(123n);
  ix.accounts.pop();
  expect(await lookup()).toBeNull();
  ix.accounts.push(3);
  message.header.numReadonlyUnsignedAccounts = 0;
  expect(await lookup()).toBeNull();
});

test("checkout revalidates the wallet and quote after asynchronous work", async () => {
  const db = new Database(":memory:");
  let time = created,
    active = true;
  const store = createIntents(db, verifier, () => time);
  const pending = store.create({ ...input, validateDestination: () => active });
  active = false;
  await expect(pending).rejects.toMatchObject({ status: 409 });
  const stale = store.create({ ...input, quoteExpires: time + 10 });
  time += 11;
  await expect(stale).rejects.toMatchObject({ status: 409 });
  expect(db.query("SELECT id FROM intents").all()).toHaveLength(0);
  db.close();
});

test("a delayed proof, poll or expiry cannot replace the winning transaction", async () => {
  for (const winner of ["proof", "poll", "expiry"]) {
    const db = new Database(":memory:");
    let now = created;
    const poll = Promise.withResolvers<ChainMatch | null>(),
      proof = Promise.withResolvers<ChainMatch | null>();
    const store = createIntents(
      db,
      {
        ...verifier,
        checkIntent: () => poll.promise,
        checkTxHash: () => proof.promise,
      },
      () => now,
    );
    const intent = await store.create(input);
    const manual = store.submitProof(intent.id, match.txHash);
    if (winner === "expiry") now = intent.expires;
    const auto = store.check(intent.id);
    const other = { ...match, txHash: "2".repeat(64) };
    if (winner === "proof") {
      proof.resolve(match);
      await manual;
      poll.resolve(other);
    } else {
      poll.resolve(winner === "expiry" ? null : other);
      await auto;
      proof.resolve(match);
    }
    for (const result of await Promise.all([manual, auto])) {
      expect(result.status).toBe(winner === "expiry" ? "expired" : "confirmed");
      expect(result.txHash).toBe(
        winner === "expiry"
          ? null
          : winner === "proof"
            ? match.txHash
            : other.txHash,
      );
    }
    db.close();
  }
});

test("exact units, manual review, owner isolation and actual historic receipts", async () => {
  const db = new Database(":memory:");
  const store = createIntents(
    db,
    { ...verifier, checkIntent: async () => ({ ...match, ambiguous: true }) },
    () => created,
  );
  const a = await store.create(input),
    b = await store.create(input);
  expect(b.amount).not.toBe(a.amount);
  await expect(store.submitProof(b.id, match.txHash)).rejects.toMatchObject({
    status: 400,
  });
  expect((await store.check(b.id)).status).toBe("waiting");
  expect((await store.check(a.id)).status).toBe("review");
  expect(store.listConfirmed(input.owner)).toHaveLength(0);
  expect(() => store.dismissReview("different", a.id)).toThrow();
  store.dismissReview(input.owner, a.id);
  expect(store.listReview(input.owner)).toHaveLength(0);
  expect((await store.check(a.id)).status).toBe("review");
  db.query(
    "UPDATE intents SET status='confirmed', tx_hash=?,received_units='24000' WHERE id=?",
  ).run(match.txHash, b.id);
  expect(store.listConfirmed(input.owner)[0].amount).toBe("0.00024");
  db.close();
});

test("worker reaches later checkouts and retries failed final observations", async () => {
  const db = new Database(":memory:");
  let now = created;
  const seen = new Set<string>();
  const store = createIntents(
    db,
    {
      ...verifier,
      checkIntent: async (target) => {
        seen.add(target.address);
        if (target.address === "0") throw Error("offline");
        return null;
      },
    },
    () => now,
  );
  for (let i = 0; i < 40; i++)
    await store.create({ ...input, address: String(i) });
  await store.tick();
  await store.tick();
  expect(seen.size).toBe(40);
  now += 1200000;
  await store.tick();
  await store.tick();
  now += 300000;
  await store.tick();
  expect(store.listReview(input.owner)).toHaveLength(1);
  db.close();
});

test("legacy Lightning evidence is migrated once and new invoices cannot reuse payment hashes", async () => {
  const db = new Database(":memory:");
  const preimage = "33".repeat(32);
  const paymentHash = createHash("sha256")
    .update(Buffer.from(preimage, "hex"))
    .digest("hex");
  const handlers = {
    requestInvoice: async (_a: string, _s: bigint, comment: string) => {
      expect(comment).toBe("");
      return {
        invoice: "sample",
        paymentHash,
        verifyUrl: "https://example.invalid",
      };
    },
    checkVerify: async () => ({ settled: true }),
  };
  const fresh = () => createIntents(db, verifier, () => created, handlers);
  const store = fresh();
  const invoice = { ...input, coin: "LN" as const };
  const first = await store.create(invoice);
  await expect(store.create(invoice)).rejects.toMatchObject({ status: 409 });
  expect((await store.check(first.id)).txHash).toBe(paymentHash);
  db.exec(
    "DROP INDEX unique_chain_payment; CREATE UNIQUE INDEX unique_payment_tx ON intents(coin,tx_hash)",
  );
  db.query(
    "UPDATE intents SET tx_hash=?, payment_hash=upper(payment_hash)",
  ).run(preimage);
  db.exec(
    "DELETE FROM lightning_payments; INSERT INTO intents(id,owner,slug,coin,address,usd,amount,units,status,tx_hash,message,created,expires) SELECT 'unsupported',owner,slug,coin,address,usd,amount,units,'confirmed','legacy',message,created,expires FROM intents",
  );
  for (let i = 0; i < 2; i++) {
    const migrated = fresh();
    expect(migrated.listConfirmed(input.owner)[0].txHash).toBe(paymentHash);
    expect(
      db
        .query(
          "SELECT status,message,tx_hash FROM intents WHERE id='unsupported'",
        )
        .get(),
    ).toEqual({ status: "review", message: "", tx_hash: null });
    await expect(migrated.create(invoice)).rejects.toMatchObject({
      status: 409,
    });
    expect(
      JSON.stringify(db.query("SELECT * FROM intents").all()),
    ).not.toContain(preimage);
  }
  db.close();
});

test("wallet proof uses only the signed message and public transaction details", async () => {
  const signature = "OutProofV2" + "A".repeat(80);
  const amount = await checkWalletProof(
    "https://example.invalid",
    match.txHash,
    address,
    "checkout",
    signature,
    async (_, init) => {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        method: "check_tx_proof",
        params: { message: "checkout", txid: match.txHash, signature, address },
      });
      return Response.json({ result: { good: true, received: 123 } });
    },
  );
  expect(amount).toBe(123n);
});

test("status access is bound to the checkout and expires, account cooldown resets", () => {
  let now = created;
  const access = paymentAccess("test secret", () => now),
    id = crypto.randomUUID();
  const token = access.issue(id, now);
  expect(access.require(id, token)).toBe(id);
  expect(() => access.require(crypto.randomUUID(), token)).toThrow();
  now += 86400000;
  expect(() => access.require(id, token)).toThrow();
  const throttle = loginThrottle(() => now);
  for (let i = 0; i < 5; i++) throttle.record("alice", false);
  expect(() => throttle.check("alice")).toThrow();
  throttle.check("bob");
  now += 1000;
  throttle.check("alice");
  throttle.record("alice", true);
  throttle.record("alice", false);
  throttle.check("alice");
});

test("slow providers cannot block other queues and stale detections stop polling", async () => {
  const db = new Database(":memory:");
  let now = created;
  const pending = Promise.withResolvers<null>();
  const store = createIntents(
    db,
    {
      ...verifier,
      checkIntent: async ({ coin }) =>
        coin === "BTC" ? pending.promise : { ...match, confirmations: 0 },
    },
    () => now,
  );
  for (let i = 0; i < 32; i++)
    await store.create({ ...input, address: String(i) });
  const slow = store.tick();
  const litecoin = await store.create({ ...input, coin: "LTC" });
  await store.tick();
  expect((await store.check(litecoin.id)).status).toBe("detected");
  pending.resolve(null);
  await slow;
  now += 86400001;
  await store.tick();
  expect((await store.check(litecoin.id)).status).toBe("review");
  db.close();
});

test("native ETH catches up from its stored block after a restart", async () => {
  const db = new Database(":memory:");
  let tip = 100,
    now = created;
  const heights: number[] = [];
  const chain = createVerifier(async (_, init) => {
    const { method, params } = JSON.parse(String(init?.body));
    if (method === "eth_getBlockByNumber") {
      heights.push(Number(params[0]));
      return Response.json({ result: { number: params[0], transactions: [] } });
    }
    return Response.json({ result: method === "eth_chainId" ? 1 : tip });
  });
  const load = () => createIntents(db, chain, () => now);
  const store = load();
  await store.create({ ...input, coin: "ETH", network: "ethereum", address });
  tip = 201;
  await store.tick();
  now += 5000;
  await load().tick();
  expect(heights).toEqual(Array.from({ length: 101 }, (_, i) => 101 + i));
  db.close();
});

test("a new Terra Classic block refreshes a cached height before accepting a proof", async () => {
  let height = 100;
  const tx = {
    txhash: match.txHash,
    code: 0,
    height: 101,
    timestamp: new Date(created).toISOString(),
    events: [
      {
        type: "transfer",
        attributes: [
          { key: "recipient", value: address },
          { key: "amount", value: "12uusd" },
        ],
      },
    ],
  };
  const chain = createVerifier(async (url) =>
    Response.json(
      url.endsWith("latest")
        ? { block: { header: { height } } }
        : { tx_response: tx },
    ),
  );
  expect(await chain.getStartBlock("USTC")).toBe(100);
  expect(await chain.checkTxHash("USTC", address, match.txHash)).toBeNull();
  height = 101;
  expect(
    (await chain.checkTxHash("USTC", address, match.txHash))?.confirmations,
  ).toBe(1);
});

test("block time drift requires independent checkout evidence", () => {
  const target = {
    coin: "ETH" as const,
    created,
    address,
    reference: null,
    expectedUnits: match.receivedUnits,
    startBlock: 100,
    now: () => created,
  };
  const early = { ...match, timestamp: created - 5000 };
  expect(currentTransfer(target, early)).toBeTrue();
  expect(currentTransfer(target, { ...early, blockHeight: 100 })).toBeFalse();
  expect(
    currentTransfer(target, { ...match, timestamp: created + 35000 }),
  ).toBeFalse();
  expect(
    currentTransfer(
      { ...target, coin: "SOL", reference: "checkout", startBlock: null },
      early,
    ),
  ).toBeTrue();
  expect(
    currentTransfer({ ...target, coin: "XMR", startBlock: null }, early),
  ).toBeFalse();
  for (const coin of ["BTC", "LTC", "XMR"] as const) {
    const pinned = {
      ...target,
      coin,
      startBlock: null,
      detectedHash: match.txHash,
    };
    for (const drift of [-3600000, 3600000]) {
      const mined = { ...match, timestamp: created + drift };
      expect(currentTransfer(pinned, mined)).toBeTrue();
      expect(
        currentTransfer({ ...pinned, detectedHash: "different" }, mined),
      ).toBeFalse();
    }
  }
});
test("Esplora excludes already claimed hashes regardless of case", async () => {
  const hash = "ab".repeat(32);
  const chain = createVerifier(async (url) =>
    url.endsWith("/height")
      ? new Response("100")
      : Response.json([
          {
            txid: hash.toUpperCase(),
            status: { confirmed: false },
            vout: [{ scriptpubkey_address: address, value: 20000 }],
          },
        ]),
  );
  expect(
    await chain.checkIntent(
      {
        coin: "BTC",
        created,
        address,
        expectedUnits: 20000n,
        startBlock: 100,
        reference: null,
      },
      new Set([hash]),
    ),
  ).toBeNull();
});

test("an unpaid fast chain checkout finishes its final scan at a fixed height", async () => {
  const db = new Database(":memory:");
  let now = created,
    tip = 100,
    active = 0,
    peak = 0;
  const heights: number[] = [];
  const chain = createVerifier(async (_, init) => {
    const { method, params } = JSON.parse(String(init?.body));
    if (method === "eth_getBlockByNumber") {
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      heights.push(Number(params[0]));
      return Response.json({ result: { number: params[0], transactions: [] } });
    }
    return Response.json({
      result: method === "eth_chainId" ? evmNetworks.arbitrum.chainId : tip,
    });
  });
  const store = createIntents(db, chain, () => now);
  const intent = await store.create({
    ...input,
    coin: "ETH",
    network: "arbitrum",
    address,
  });
  now += 15000;
  tip += 60;
  await store.tick();
  expect(heights.length).toBe(60);
  expect(peak).toBeGreaterThan(1);
  expect(peak).toBeLessThanOrEqual(4);
  now = intent.expires;
  tip = 260;
  await store.tick();
  now += 5000;
  tip = 280;
  await store.tick();
  expect((await store.check(intent.id)).status).toBe("expired");
  expect(heights).toEqual(Array.from({ length: 160 }, (_, i) => 101 + i));
  db.close();
});
