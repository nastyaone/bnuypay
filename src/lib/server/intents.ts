import { createHash } from "node:crypto";
import { base58 } from "@scure/base";
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import {
  explorerUrl,
  isEvmCoin,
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
import {
  currentTransfer,
  createVerifier,
  meetsAmount,
  type ChainMatch,
} from "./verify";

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
  quoted_at: number | null;
  attempts: number;
  next_check: number;
  scanned_through: number | null;
  final_height: number | null;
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
  quotedAt: number | null;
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
    amount: row.received_units
      ? fromUnits(row.coin, BigInt(row.received_units))
      : row.amount,
    quotedAt: row.quoted_at,
    moneroProof: row.coin === "XMR" && !!process.env.MONERO_PROOF_URL,
    reference: row.reference,
    invoice: row.invoice,
    canAutoVerify:
      row.coin === "LN" ? Boolean(row.verify_url) : row.coin !== "XMR",
    status: row.status,
    delayed:
      row.attempts > 0 &&
      (row.status === "waiting" || row.status === "detected"),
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
  ) => Promise<{ settled: boolean }>;
};

export function createIntents(
  db: Database,
  verifier: Pick<
    ReturnType<typeof createVerifier>,
    "getStartBlock" | "checkIntent" | "checkTxHash"
  > = createVerifier(),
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
    ["quoted_at", "INTEGER"],
    ["next_check", "INTEGER NOT NULL DEFAULT 0"],
    ["attempts", "INTEGER NOT NULL DEFAULT 0"],
    ["scanned_through", "INTEGER"],
    ["final_height", "INTEGER"],
    ["dismissed", "INTEGER NOT NULL DEFAULT 0"],
  ]) {
    if (
      !db
        .query(`SELECT 1 FROM pragma_table_info('intents') WHERE name='${col}'`)
        .get()
    ) {
      db.exec(`ALTER TABLE intents ADD COLUMN ${col} ${def}`);
    }
  }

  db.transaction(() => {
    db.exec(`CREATE INDEX IF NOT EXISTS intent_checks ON intents(next_check) WHERE status IN ('waiting','detected');
      CREATE TABLE IF NOT EXISTS lightning_payments(hash TEXT PRIMARY KEY);
      INSERT OR IGNORE INTO lightning_payments SELECT lower(payment_hash) FROM intents WHERE coin='LN' AND payment_hash IS NOT NULL;
      CREATE INDEX IF NOT EXISTS intent_history ON intents(slug,owner);
      CREATE INDEX IF NOT EXISTS intent_destination ON intents(coin,network,address,units,expires);
    `);
    if (
      db
        .query("SELECT 1 FROM sqlite_master WHERE name='unique_payment_tx'")
        .get()
    ) {
      // Old Lightning rows used the preimage as the public transaction ID.
      // A pending invoice from an older checkout lacks the new metadata binding.
      db.exec(
        "UPDATE intents SET status='review',invoice=NULL,verify_url=NULL,message='' WHERE coin='LN' AND status='waiting'",
      );
      const legacy = db
        .query<IntentRow, []>(
          "SELECT * FROM intents WHERE coin='LN' AND tx_hash IS NOT NULL",
        )
        .all();
      db.exec(
        "DROP INDEX unique_payment_tx; UPDATE intents SET tx_hash=NULL WHERE coin='LN'",
      );
      for (const row of legacy) {
        const hash = /^[a-f0-9]{64}$/i.test(row.tx_hash!)
          ? createHash("sha256")
              .update(Buffer.from(row.tx_hash!, "hex"))
              .digest("hex")
          : null;
        const valid =
          hash &&
          hash === row.payment_hash?.toLowerCase() &&
          !db
            .query("SELECT 1 FROM intents WHERE coin='LN' AND tx_hash=?")
            .get(hash);
        db.query(
          "UPDATE intents SET status=?,tx_hash=?,invoice=NULL,verify_url=NULL,message=?,payment_hash=lower(payment_hash) WHERE id=?",
        ).run(
          valid ? row.status : "review",
          valid ? hash : null,
          valid ? row.message : "",
          row.id,
        );
      }
    }
    db.exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS unique_chain_payment ON intents(coin,coalesce(network,'ethereum'),tx_hash) WHERE tx_hash IS NOT NULL;`,
    );
  }).immediate();

  const read = db.query<IntentRow, [string]>(
    "SELECT * FROM intents WHERE id=?",
  );
  function getRow(id: string) {
    const row = read.get(id);
    if (!row) error(404, "Payment session not found.");
    return row;
  }

  const used = db.query(
    `SELECT 1 FROM intents WHERE coin=? AND coalesce(network,'ethereum')=coalesce(?,'ethereum') AND tx_hash=?`,
  );
  function usedHashesFor(row: IntentRow) {
    return { has: (hash: string) => !!used.get(row.coin, row.network, hash) };
  }

  function target(row: IntentRow) {
    return {
      coin: row.coin,
      network: row.network,
      address: row.address,
      expectedUnits: BigInt(row.units),
      created: row.created,
      startBlock: row.start_block,
      reference: row.reference,
      now,
      detectedHash: row.tx_hash,
      finalHeight: row.final_height,
    };
  }

  function finish(row: IntentRow, status: "review" | "expired") {
    db.query(
      `UPDATE intents SET status=?,message='',verify_url=NULL,invoice=NULL WHERE id=? AND status=? AND tx_hash IS ?`,
    ).run(status, row.id, row.status, row.tx_hash);
    return getRow(row.id);
  }

  // No network awaits in this transaction. A late observation cannot replace the winning transfer.
  const commitMatch = db.transaction(
    (row: IntentRow, match: ChainMatch): IntentRow => {
      const current = getRow(row.id);
      if (current.status !== row.status || current.tx_hash !== row.tx_hash)
        return current;
      if (current.status !== "waiting" && current.status !== "detected")
        return current;
      if (current.tx_hash && current.tx_hash !== match.txHash) return current;
      const ts = now(),
        first = current.status === "waiting";
      if (row.coin !== "LN" && !currentTransfer(target(row), match))
        return current;
      const units =
        row.coin === "XMR" && !first && row.received_units
          ? BigInt(row.received_units)
          : match.receivedUnits;
      if (!meetsAmount(units, BigInt(row.units))) return current;
      if (
        match.ambiguous ||
        (first &&
          row.coin !== "LN" &&
          ts > row.expires &&
          (match.timestamp || ts) > row.expires)
      )
        return finish(row, "review");
      if (
        first &&
        row.coin !== "LN" &&
        row.coin !== "SOL" &&
        db
          .query(
            `SELECT 1 FROM intents WHERE coin=? AND network IS ? AND
      address=? COLLATE NOCASE AND units=? AND id<>? AND created<? AND expires>? AND status IN ('waiting','review')`,
          )
          .get(
            row.coin,
            row.network,
            row.address,
            row.units,
            row.id,
            row.expires,
            row.created,
          )
      )
        return finish(row, "review");
      if (first && usedHashesFor(current).has(match.txHash))
        error(409, "This transaction has already been claimed.");
      const confirmed = match.confirmations >= current.required_confirmations;
      db.query(
        `UPDATE intents SET status=?,tx_hash=?,confirmations=?,received_units=?,detected_at=coalesce(detected_at,?),confirmed_at=?,
        next_check=?,attempts=0, verify_url=NULL,invoice=NULL
      WHERE id=? AND status=? AND tx_hash IS ?`,
      ).run(
        confirmed ? "confirmed" : "detected",
        match.txHash,
        match.confirmations,
        units.toString(),
        ts,
        confirmed ? ts : null,
        first ? ts : ts + 12000,
        row.id,
        row.status,
        row.tx_hash,
      );
      return getRow(row.id);
    },
  );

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
    quotedAt?: number;
    quoteExpires?: number;
    validateDestination?: () => boolean;
  }): Promise<PaymentIntent> {
    const ts = now(),
      network = input.network || null;
    const base = toUnits(input.coin, input.amount);
    if (base <= 0n) error(400, "Amount is too small for this currency.");
    const startBlock =
      input.coin === "LN"
        ? null
        : await verifier.getStartBlock(input.coin, network);
    if (isEvmCoin(input.coin) && !startBlock)
      error(503, "Could not verify the current block. Try again shortly.");
    let invoice: string | null = null,
      verifyUrl: string | null = null,
      paymentHash: string | null = null;
    let expires = ts + INTENT_TTL_MS;
    if (input.coin === "LN") {
      try {
        // Supporter notes stay on this server, including for LNURL providers that accept comments.
        const result = await lnHandlers.requestInvoice(input.address, base, "");
        invoice = result.invoice;
        verifyUrl = result.verifyUrl;
        paymentHash = result.paymentHash ?? null;
        if (!paymentHash || !/^[0-9a-f]{64}$/.test(paymentHash))
          error(502, "Invalid invoice.");
        if (result.expiresAt !== undefined)
          expires = Math.min(expires, result.expiresAt);
      } catch (e) {
        if (e instanceof LnError && e.status === 400) error(400, e.message);
        error(
          502,
          "Could not verify the Lightning invoice. Try again shortly.",
        );
      }
    }
    return db
      .transaction(() => {
        if (input.validateDestination && !input.validateDestination())
          error(409, "Page changed. Reload before continuing.");
        if (
          now() >= expires ||
          (input.quoteExpires !== undefined && now() >= input.quoteExpires)
        )
          error(409, "Quote expired. Refresh and try again.");
        if (
          paymentHash &&
          !db
            .query("INSERT OR IGNORE INTO lightning_payments VALUES(?)")
            .run(paymentHash).changes
        )
          error(409, "Provider reused an invoice. Request a new payment.");
        let units = base;
        if (input.coin !== "LN" && input.coin !== "SOL") {
          const taken = new Set(
            db
              .query<
                { units: string },
                [string, string | null, string, number]
              >(
                `SELECT units FROM intents WHERE coin=? AND network IS ? AND address=? COLLATE NOCASE AND expires>? AND status IN ('waiting','detected','review') LIMIT 200`,
              )
              .all(input.coin, network, input.address, ts)
              .map((r) => r.units),
          );
          if (taken.size >= 200)
            error(429, "Too many pending payments for this wallet.");
          while (taken.has(units.toString())) units++;
          if ((units - base) * 1000n > base)
            error(409, "Choose a different amount for this wallet.");
        }
        const reference =
          input.coin === "SOL"
            ? base58.encode(crypto.getRandomValues(new Uint8Array(32)))
            : null;
        const id = crypto.randomUUID();
        db.query(
          `INSERT INTO intents (id,owner,slug,coin,network,address,fiat,usd,amount,units,reference,invoice,verify_url,payment_hash,
          message,status,required_confirmations,created,expires,start_block,quoted_at,next_check)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'waiting',?,?,?,?,?,?)`,
        ).run(
          id,
          input.owner,
          input.slug,
          input.coin,
          network,
          input.address,
          input.fiat || "USD",
          input.usd,
          fromUnits(input.coin, units),
          units.toString(),
          reference,
          invoice,
          verifyUrl,
          paymentHash,
          input.message.trim(),
          requiredConfirmations[input.coin],
          ts,
          expires,
          startBlock,
          input.quotedAt ?? null,
          input.coin === "XMR" || (input.coin === "LN" && !verifyUrl)
            ? expires
            : ts,
        );
        return toPublic(getRow(id), now());
      })
      .immediate();
  }

  const checking = new Map<string, Promise<PaymentIntent>>();
  const lastChecked = new Map<string, number>();
  function check(id: string, force = false) {
    const pending = checking.get(id);
    if (pending) return pending;
    const result = checkOnce(id, force).finally(() => checking.delete(id));
    checking.set(id, result);
    return result;
  }

  async function observe(
    row: IntentRow,
    scanned: (height: number, tip: number) => void,
  ): Promise<ChainMatch | null> {
    if (row.status === "detected" && row.tx_hash) {
      return verifier.checkTxHash(
        row.coin,
        row.address,
        row.tx_hash,
        undefined,
        row.network,
        row.reference,
      );
    }
    if (row.coin === "LN") {
      if (!row.verify_url || !row.invoice || !row.payment_hash) return null;
      const result = await lnHandlers.checkVerify(row.verify_url, {
        invoice: row.invoice,
        paymentHash: row.payment_hash,
      });
      return result.settled
        ? {
            txHash: row.payment_hash,
            receivedUnits: BigInt(row.units),
            confirmations: 1,
            timestamp: now(),
          }
        : null;
    }
    if (row.coin === "XMR") return null;
    return verifier.checkIntent(
      { ...target(row), scannedThrough: row.scanned_through, scanned },
      usedHashesFor(row),
    );
  }

  async function checkOnce(id: string, force: boolean): Promise<PaymentIntent> {
    const row = getRow(id),
      ts = now();
    if (row.status !== "waiting" && row.status !== "detected")
      return toPublic(row, ts);
    const final = row.status === "waiting" && ts >= row.expires;
    if (
      row.status === "detected" &&
      ts - (row.detected_at ?? row.created) >= 86400000
    )
      return toPublic(finish(row, "review"), ts);
    if (!force && row.attempts > 0 && row.next_check > ts)
      return toPublic(row, ts);
    if (!force && !final && ts - (lastChecked.get(id) ?? -Infinity) < 3000)
      return toPublic(row, ts);
    lastChecked.set(id, ts);
    let scannedThrough = row.scanned_through,
      finalHeight = row.final_height,
      catchingUp = false;
    let match: ChainMatch | null = null,
      failed = false;
    try {
      match = await observe(row, (height, tip) => {
        scannedThrough = height;
        catchingUp = height < tip;
        // Stop chasing blocks produced after the final check.
        if (final) finalHeight = tip;
      });
    } catch {
      failed = true;
    }
    if (match) {
      const updated = commitMatch.immediate(row, match);
      if (
        updated.status !== "waiting" &&
        (row.status === "waiting" || updated.status !== "detected")
      )
        return toPublic(updated, now());
    }
    if (final && ((!failed && !catchingUp) || ts >= row.expires + 300000))
      return toPublic(
        finish(row, failed || catchingUp ? "review" : "expired"),
        now(),
      );
    const attempts = failed ? row.attempts + 1 : 0;
    const delay = failed
      ? Math.min(120000, 5000 * 2 ** Math.min(attempts, 5))
      : catchingUp
        ? 1000
        : 12000;
    const next = now() + delay;
    db.query(
      `UPDATE intents SET next_check=?, attempts=?,scanned_through=?,final_height=? WHERE id=? AND status=? AND tx_hash IS ?`,
    ).run(
      row.status === "waiting" && !final ? Math.min(row.expires, next) : next,
      attempts,
      scannedThrough,
      finalHeight,
      id,
      row.status,
      row.tx_hash,
    );
    return toPublic(getRow(id), now());
  }

  async function submitProof(
    id: string,
    txHash: string,
    txKey?: string,
  ): Promise<PaymentIntent> {
    const row = getRow(id);
    if (
      row.status === "expired" ||
      (row.status === "waiting" && now() >= row.expires)
    )
      error(410, "This payment session has expired.");
    if (row.status !== "waiting") return toPublic(row, now());
    if (row.coin === "LN")
      error(400, "Lightning invoices verify automatically when supported.");
    const hash = typeof txHash === "string" ? txHash.trim() : "";
    if (!hash || hash.length > 128) error(400, "Enter a valid transaction ID.");
    if (
      row.coin === "XMR" &&
      (typeof txKey !== "string" ||
        (process.env.MONERO_PROOF_URL
          ? !/^(In|Out)ProofV[12]/.test(txKey.trim())
          : !/^[0-9a-f]{64}$/i.test(txKey.trim())))
    )
      error(
        400,
        process.env.MONERO_PROOF_URL
          ? "Enter a wallet-generated payment proof."
          : "Enter the 64-character transaction key.",
      );
    const normalized = row.coin === "SOL" ? hash : hash.toLowerCase();
    if (usedHashesFor(row).has(normalized))
      error(409, "This transaction has already been used.");
    let match: ChainMatch | null;
    try {
      match = await verifier.checkTxHash(
        row.coin,
        row.address,
        normalized,
        row.coin === "XMR" ? txKey!.trim() : undefined,
        row.network,
        row.reference,
        row.id,
      );
    } catch {
      error(503, "Could not verify the transaction. Please try again later.");
    }
    if (
      !match ||
      match.txHash !== normalized ||
      !currentTransfer(target(row), match)
    )
      error(400, "No matching transfer was found for this checkout.");
    if (!meetsAmount(match.receivedUnits, BigInt(row.units)))
      error(
        400,
        "The received amount differs from this checkout. Contact the recipient to reconcile it.",
      );
    return toPublic(commitMatch.immediate(row, match), now());
  }

  function listConfirmed(owner: string): ConfirmedTx[] {
    return db
      .query<IntentRow, [string]>(
        `SELECT * FROM intents WHERE owner=? AND status='confirmed' ORDER BY confirmed_at DESC LIMIT 100`,
      )
      .all(owner)
      .map((r) => ({
        id: r.id,
        slug: r.slug,
        coin: r.coin,
        network: r.network,
        amount: r.received_units
          ? fromUnits(r.coin, BigInt(r.received_units))
          : r.amount,
        fiat: r.fiat || "USD",
        usd: r.usd,
        quotedAt: r.quoted_at,
        message: r.message,
        txHash: r.tx_hash!,
        confirmations: r.confirmations,
        explorerUrl: explorerUrl(r.coin, r.tx_hash!, r.network),
        created: r.created,
        confirmedAt: r.confirmed_at || r.created,
      }));
  }
  function listReview(owner: string) {
    return db
      .query<
        {
          id: string;
          slug: string;
          coin: Coin;
          network: string | null;
          amount: string;
          created: number;
        },
        [string]
      >(
        "SELECT id,slug,coin,network,amount,created FROM intents WHERE status='review' AND dismissed=0 AND owner=? ORDER BY created DESC LIMIT 100",
      )
      .all(owner);
  }
  function dismissReview(owner: string, id: string) {
    if (
      !db
        .query(
          "UPDATE intents SET dismissed=1,message='' WHERE id=? AND owner=? AND status='review' AND dismissed=0",
        )
        .run(id, owner).changes
    )
      error(409, "This payment has already been reviewed.");
  }

  // Persist the next deadline, so later records get a turn even across restarts.
  const workers = new Map<string, number>();
  const assigned = new Set<string>();
  const due = db.query<{ id: string; provider: string }, [number]>(`
    WITH queued AS (
      SELECT id,coalesce(network,coin) provider, next_check,created,
        row_number() OVER (PARTITION BY coalesce(network,coin) ORDER BY next_check,created) AS position
      FROM intents WHERE status IN ('waiting','detected') AND next_check<=?
    ) SELECT id,provider FROM queued ORDER BY position,next_check,created LIMIT 32`);
  async function tick() {
    const ts = now();
    db.query("DELETE FROM intents WHERE status='expired' AND expires<?").run(
      ts - 86400000,
    );
    for (const [k, v] of lastChecked) if (ts - v > 60000) lastChecked.delete(k);
    const pending = due.all(ts).filter((row) => !assigned.has(row.id));
    const tasks: Promise<void>[] = [];
    // Overlapping timer ticks may fill idle slots while another RPC is still pending.
    async function worker() {
      while (pending.length) {
        const index = pending.findIndex(
          (row) =>
            (workers.get(row.provider) ?? 0) < 2 && !assigned.has(row.id),
        );
        if (index < 0) return;
        const { id, provider } = pending.splice(index, 1)[0];
        if ((read.get(id)?.next_check ?? Infinity) > now()) continue;
        assigned.add(id);
        workers.set(provider, (workers.get(provider) ?? 0) + 1);
        try {
          await check(id, true);
        } catch {
          db.query(
            "UPDATE intents SET next_check=? WHERE id=? AND status IN ('waiting','detected')",
          ).run(now() + 30000, id);
        } finally {
          assigned.delete(id);
          workers.set(provider, workers.get(provider)! - 1);
        }
      }
    }
    for (let i = assigned.size; i < 6; i++) tasks.push(worker());
    await Promise.all(tasks);
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  function startBackground(intervalMs = 1000) {
    if (timer) return;
    timer = setInterval(() => {
      void tick().catch(() => console.error("Payment queue update failed."));
    }, intervalMs);
    timer.unref?.();
  }
  return {
    create,
    check,
    submitProof,
    listConfirmed,
    listReview,
    dismissReview,
    tick,
    startBackground,
  };
}
