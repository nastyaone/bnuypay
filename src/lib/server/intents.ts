import { base58 } from "@scure/base";
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import {
  explorerUrl,
  fromUnits,
  requiredConfirmations,
  toUnits,
  type Coin,
  type Fiat,
  type IntentStatus,
  type PaymentIntent,
} from "../pay";
import {
  checkLightningVerifyUrl,
  LnError,
  requestLightningInvoice,
} from "./lightning";
import { createVerifier, meetsAmount, type ChainMatch } from "./verify";

type IntentRow = {
  id: string;
  owner: string;
  slug: string;
  coin: Coin;
  network: string | null;
  address: string;
  fiat: Fiat;
  usd: string;
  amount: string;
  units: string;
  reference: string | null;
  invoice: string | null;
  verify_url: string | null;
  payment_hash: string | null;
  message: string;
  status: IntentStatus;
  tx_hash: string | null;
  confirmations: number;
  required_confirmations: number;
  received_units: string | null;
  created: number;
  expires: number;
  detected_at: number | null;
  confirmed_at: number | null;
  start_block: number | null;
};

export type ConfirmedTx = {
  id: string;
  slug: string;
  coin: Coin;
  network: string | null;
  amount: string;
  fiat: Fiat;
  usd: string;
  message: string;
  txHash: string;
  confirmations: number;
  explorerUrl: string | null;
  created: number;
  confirmedAt: number;
};

const INTENT_TTL_MS = 20 * 60 * 1000;

function toPublic(row: IntentRow, ts = Date.now()): PaymentIntent {
  return {
    id: row.id,
    coin: row.coin,
    network: row.network,
    address: row.address,
    fiat: row.fiat || "USD",
    usd: row.usd,
    amount: row.amount,
    reference: row.reference,
    invoice: row.invoice,
    canAutoVerify:
      row.coin === "LN" ? Boolean(row.verify_url) : row.coin !== "XMR",
    status: row.status,
    txHash: row.tx_hash,
    confirmations: row.confirmations,
    requiredConfirmations: row.required_confirmations,
    expires: row.expires,
    ttl: Math.max(0, row.expires - ts),
    explorerUrl: row.tx_hash
      ? explorerUrl(row.coin, row.tx_hash, row.network)
      : null,
  };
}

export type LnHandlers = {
  requestInvoice: (
    lightningAddress: string,
    sats: bigint,
    comment: string,
  ) => Promise<{
    invoice: string;
    verifyUrl: string | null;
    expiresAt?: number;
    paymentHash?: string | null;
  }>;
  checkVerify: (
    verifyUrl: string,
    expected?: { invoice?: string | null; paymentHash?: string | null },
  ) => Promise<{ settled: boolean; preimage: string | null }>;
};

export function createIntents(
  db: Database,
  verifier = createVerifier(),
  now = Date.now,
  lnHandlers: LnHandlers = {
    requestInvoice: requestLightningInvoice,
    checkVerify: checkLightningVerifyUrl,
  },
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS intents (
      id TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      slug TEXT NOT NULL,
      coin TEXT NOT NULL,
      network TEXT,
      address TEXT NOT NULL,
      fiat TEXT NOT NULL DEFAULT 'USD',
      usd TEXT NOT NULL,
      amount TEXT NOT NULL,
      units TEXT NOT NULL,
      reference TEXT,
      invoice TEXT,
      verify_url TEXT,
      payment_hash TEXT,
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'waiting',
      tx_hash TEXT,
      confirmations INTEGER NOT NULL DEFAULT 0,
      required_confirmations INTEGER NOT NULL DEFAULT 1,
      received_units TEXT,
      created INTEGER NOT NULL,
      expires INTEGER NOT NULL,
      detected_at INTEGER,
      confirmed_at INTEGER,
      start_block INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS unique_payment_tx
      ON intents(coin, tx_hash) WHERE tx_hash IS NOT NULL;
    CREATE INDEX IF NOT EXISTS intents_owner_confirmed
      ON intents(owner, status, confirmed_at);
    CREATE INDEX IF NOT EXISTS intent_address ON intents(coin,address,status,expires);
    CREATE INDEX IF NOT EXISTS intents_status
      ON intents(status, expires);
  `);

  // Safe migrations for existing SQLite files created before L2 / LN / EUR
  for (const [col, def] of [
    ["network", "TEXT"],
    ["fiat", "TEXT NOT NULL DEFAULT 'USD'"],
    ["invoice", "TEXT"],
    ["verify_url", "TEXT"],
    ["payment_hash", "TEXT"],
  ]) {
    if (
      !db
        .query(`SELECT 1 FROM pragma_table_info('intents') WHERE name='${col}'`)
        .get()
    ) {
      db.exec(`ALTER TABLE intents ADD COLUMN ${col} ${def}`);
    }
  }

  const lastChecked = new Map<string, number>();

  function getRow(id: string): IntentRow | null {
    return (
      db
        .query<IntentRow, [string]>("SELECT * FROM intents WHERE id=?")
        .get(id) || null
    );
  }

  const used = db.query("SELECT 1 FROM intents WHERE coin=? AND tx_hash=?");
  function usedHashesFor(coin: Coin) {
    return { has: (hash: string) => !!used.get(coin, hash) };
  }

  function applyMatch(row: IntentRow, match: ChainMatch): IntentRow {
    const ts = now();
    const isConfirmed = match.confirmations >= row.required_confirmations;
    const nextStatus: IntentStatus = isConfirmed ? "confirmed" : "detected";
    const detectedAt = row.detected_at ?? ts;
    const confirmedAt = isConfirmed ? (row.confirmed_at ?? ts) : null;
    const receivedUnits =
      match.receivedUnits > 0n
        ? match.receivedUnits.toString()
        : row.received_units;

    try {
      db.query(
        `UPDATE intents
         SET status=?, tx_hash=?, confirmations=?, received_units=?, detected_at=?, confirmed_at=?
         WHERE id=?`,
      ).run(
        nextStatus,
        match.txHash,
        match.confirmations,
        receivedUnits,
        detectedAt,
        confirmedAt,
        row.id,
      );
    } catch {
      error(409, "This transaction has already been claimed.");
    }
    return getRow(row.id)!;
  }

  async function create(input: {
    owner: string;
    slug: string;
    coin: Coin;
    network?: string | null;
    address: string;
    fiat?: Fiat;
    usd: string;
    amount: string;
    message: string;
  }): Promise<PaymentIntent> {
    const ts = now();
    const fiat: Fiat = input.fiat || "USD";
    const network = input.network || null;
    const baseUnits = toUnits(input.coin, input.amount);
    if (baseUnits <= 0n) error(400, "Amount is too small for this currency.");

    const startBlock =
      input.coin === "LN"
        ? null
        : await verifier.getStartBlock(input.coin, network);
    let units = baseUnits;
    let invoice: string | null = null;
    let verifyUrl: string | null = null;
    let paymentHash: string | null = null;
    let expiresAt = ts + INTENT_TTL_MS;

    if (input.coin === "LN") {
      try {
        const res = await lnHandlers.requestInvoice(
          input.address,
          units,
          input.message.trim(),
        );
        invoice = res.invoice;
        verifyUrl = res.verifyUrl;
        paymentHash = res.paymentHash ?? null;
        if (typeof res.expiresAt === "number" && res.expiresAt > ts) {
          expiresAt = Math.min(ts + INTENT_TTL_MS, res.expiresAt);
        }
      } catch (e) {
        const status = e instanceof LnError ? e.status : 502;
        error(
          status,
          (e as Error).message || "Couldn’t request a Lightning invoice.",
        );
      }
    } else {
      // Prevent concurrent collision on static addresses by bumping dust by 1 unit if needed
      const active = db
        .query<{ units: string }, [string, string, number]>(
          "SELECT units FROM intents WHERE coin=? AND address=? AND status='waiting' AND expires>?",
        )
        .all(input.coin, input.address, ts);
      const taken = new Set(active.map((r) => r.units));
      if (taken.size >= 200)
        error(429, "Too many pending payments for this wallet.");
      while (taken.has(units.toString())) {
        units += 1n;
      }
    }

    const finalAmount = fromUnits(input.coin, units);
    const reference =
      input.coin === "SOL"
        ? base58.encode(crypto.getRandomValues(new Uint8Array(32)))
        : null;
    const id = crypto.randomUUID();
    const reqConfs = requiredConfirmations[input.coin];

    db.query(
      `INSERT INTO intents (
        id, owner, slug, coin, network, address, fiat, usd, amount, units,
        reference, invoice, verify_url, payment_hash, message, status, required_confirmations,
        created, expires, start_block
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'waiting',?,?,?,?)`,
    ).run(
      id,
      input.owner,
      input.slug,
      input.coin,
      network,
      input.address,
      fiat,
      input.usd,
      finalAmount,
      units.toString(),
      reference,
      invoice,
      verifyUrl,
      paymentHash,
      input.message.trim(),
      reqConfs,
      ts,
      expiresAt,
      startBlock,
    );
    return toPublic(getRow(id)!, ts);
  }

  const checking = new Map<string, Promise<PaymentIntent>>();
  function check(id: string, force = false) {
    const pending = checking.get(id);
    if (pending) return pending;
    const result = checkOnce(id, force).finally(() => checking.delete(id));
    checking.set(id, result);
    return result;
  }

  async function checkOnce(id: string, force: boolean): Promise<PaymentIntent> {
    const row = getRow(id);
    if (!row) error(404, "Payment session not found.");
    const ts = now();
    if (row.status === "confirmed" || row.status === "expired") {
      return toPublic(row, ts);
    }
    if (row.status === "waiting" && ts >= row.expires) {
      if (row.coin === "LN" && row.verify_url) {
        const res = await lnHandlers
          .checkVerify(row.verify_url, {
            invoice: row.invoice,
            paymentHash: row.payment_hash,
          })
          .catch(() => ({ settled: false, preimage: null }));
        if (res.settled) {
          const hash = res.preimage || `ln:${row.id}`;
          return toPublic(
            applyMatch(row, {
              txHash: hash,
              receivedUnits: BigInt(row.units),
              confirmations: 1,
              timestamp: ts,
            }),
            ts,
          );
        }
      }
      db.query("UPDATE intents SET status='expired' WHERE id=?").run(id);
      return toPublic(getRow(id)!, ts);
    }
    const prev = lastChecked.get(id) || 0;
    if (!force && ts - prev < 3000) {
      return toPublic(row, ts);
    }
    lastChecked.set(id, ts);

    if (row.status === "waiting") {
      if (row.coin === "LN") {
        if (!row.verify_url) return toPublic(row, ts);
        const res = await lnHandlers
          .checkVerify(row.verify_url, {
            invoice: row.invoice,
            paymentHash: row.payment_hash,
          })
          .catch(() => ({ settled: false, preimage: null }));
        if (res.settled) {
          const hash = res.preimage || `ln:${row.id}`;
          return toPublic(
            applyMatch(row, {
              txHash: hash,
              receivedUnits: BigInt(row.units),
              confirmations: 1,
              timestamp: ts,
            }),
            ts,
          );
        }
        return toPublic(row, ts);
      }

      const match = await verifier.checkIntent(
        {
          coin: row.coin,
          network: row.network,
          address: row.address,
          expectedUnits: BigInt(row.units),
          created: row.created,
          startBlock: row.start_block,
          reference: row.reference,
        },
        usedHashesFor(row.coin),
      );
      if (match) return toPublic(applyMatch(row, match), ts);
      return toPublic(row, ts);
    }

    if (row.status === "detected" && row.tx_hash) {
      const match = await verifier
        .checkTxHash(row.coin, row.address, row.tx_hash, undefined, row.network)
        .catch(() => null);
      if (match) return toPublic(applyMatch(row, match), ts);
    }
    return toPublic(row, ts);
  }

  async function submitProof(
    id: string,
    txHash: string,
    txKey?: string,
  ): Promise<PaymentIntent> {
    const row = getRow(id);
    if (!row) error(404, "Payment session not found.");
    if (row.status === "confirmed" || row.status === "detected") {
      return toPublic(row);
    }
    if (row.status === "expired" || now() >= row.expires) {
      db.query("UPDATE intents SET status='expired' WHERE id=?").run(id);
      error(410, "This payment session has expired.");
    }
    if (row.coin === "LN") {
      error(400, "Lightning invoices verify automatically when supported.");
    }
    const cleanHash = typeof txHash === "string" ? txHash.trim() : "";
    if (!cleanHash || cleanHash.length > 128) {
      error(400, "Enter a valid transaction ID.");
    }
    if (row.coin === "XMR") {
      if (
        typeof txKey !== "string" ||
        !/^[0-9a-fA-F]{64}$/.test(txKey.trim())
      ) {
        error(
          400,
          "Enter the 64-character Monero transaction secret key (tx_key).",
        );
      }
    }
    const normalizedHash =
      row.coin === "SOL" ? cleanHash : cleanHash.toLowerCase();
    const alreadyUsed = db
      .query<{ id: string }, [string, string]>(
        "SELECT id FROM intents WHERE coin=? AND tx_hash=?",
      )
      .get(row.coin, normalizedHash);
    if (alreadyUsed && alreadyUsed.id !== row.id) {
      error(409, "This transaction has already been used.");
    }

    let match: ChainMatch | null = null;
    try {
      match = await verifier.checkTxHash(
        row.coin,
        row.address,
        cleanHash,
        row.coin === "XMR" ? txKey!.trim() : undefined,
        row.network,
      );
    } catch (e) {
      error(400, (e as Error).message || "Couldn’t verify this transaction.");
    }
    if (!match) {
      error(
        400,
        row.coin === "XMR"
          ? "Transaction not found or key doesn’t match this receiving address."
          : "Transaction not found for this receiving address yet. Wait a few seconds and try again.",
      );
    }
    if (match.timestamp < row.created - 300_000) {
      error(400, "This transaction was sent before this payment started.");
    }
    if (!meetsAmount(match.receivedUnits, BigInt(row.units))) {
      error(
        400,
        `Received ${fromUnits(row.coin, match.receivedUnits)} ${row.coin}, expected at least ${row.amount} ${row.coin}.`,
      );
    }
    return toPublic(applyMatch(row, match));
  }

  function listConfirmed(owner: string): ConfirmedTx[] {
    const rows = db
      .query<IntentRow, [string]>(
        `SELECT * FROM intents
         WHERE owner=? AND status='confirmed'
         ORDER BY confirmed_at DESC
         LIMIT 100`,
      )
      .all(owner);
    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      coin: r.coin,
      network: r.network,
      amount: r.amount,
      fiat: r.fiat || "USD",
      usd: r.usd,
      message: r.message,
      txHash: r.tx_hash!,
      confirmations: r.confirmations,
      explorerUrl: explorerUrl(r.coin, r.tx_hash!, r.network),
      created: r.created,
      confirmedAt: r.confirmed_at || r.created,
    }));
  }

  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      const ts = now();
      // Poll waiting Lightning intents (including just-expired ones) before expiring
      const waitingLn = db
        .query<{ id: string }, []>(
          "SELECT id FROM intents WHERE coin='LN' AND status='waiting' AND verify_url IS NOT NULL ORDER BY created ASC LIMIT 25",
        )
        .all();
      for (const { id } of waitingLn) {
        await check(id, true).catch(() => {});
      }
      db.query(
        "UPDATE intents SET status='expired' WHERE status='waiting' AND expires<=?",
      ).run(ts);
      db.query("DELETE FROM intents WHERE status='expired' AND expires<?").run(
        ts - 86400000,
      );
      const pending = db
        .query<{ id: string }, []>(
          "SELECT id FROM intents WHERE status='detected' ORDER BY detected_at ASC LIMIT 25",
        )
        .all();
      for (const { id } of pending) {
        await check(id, true).catch(() => {});
      }
      for (const [k, v] of lastChecked) {
        if (ts - v > 60_000) lastChecked.delete(k);
      }
    } finally {
      running = false;
    }
  }

  let timer: ReturnType<typeof setInterval> | null = null;
  function startBackground(intervalMs = 12000) {
    if (timer) return;
    timer = setInterval(() => {
      void tick();
    }, intervalMs);
    timer.unref?.();
  }

  return {
    create,
    check,
    submitProof,
    listConfirmed,
    tick,
    startBackground,
  };
}
