import { providerJson, readBytes } from "./limits";
import { base58 } from "@scure/base";
import { evmNetworks, type Coin, type EvmNetwork } from "../pay";
import {
  checkWalletProof,
  fetchMoneroTx,
  verifyMoneroTxKey,
  type FetchLike,
} from "./monero";

export type ChainMatch = {
  txHash: string;
  receivedUnits: bigint;
  confirmations: number;
  timestamp: number;
  blockHeight?: number;
  ambiguous?: boolean;
};

export type IntentTarget = {
  coin: Coin;
  network?: string | null;
  address: string;
  expectedUnits: bigint;
  created: number;
  startBlock: number | null;
  reference: string | null;
  scannedThrough?: number | null;
  now?: () => number;
  detectedHash?: string | null;
  finalHeight?: number | null;
  scanned?: (height: number, tip: number) => void;
};

const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export function meetsAmount(received: bigint, expected: bigint): boolean {
  return received > 0n && received === expected;
}

// Use chain evidence consistently for automatic checks, submitted proofs and rechecks.
// A pending transaction can be observed before its block has a timestamp.
export function currentTransfer(target: IntentTarget, match: ChainMatch) {
  if (!Number.isSafeInteger(match.confirmations) || match.confirmations < 0)
    return false;
  const evm =
    target.coin === "ETH" || target.coin === "USDT" || target.coin === "USDC";
  if (evm && (!target.startBlock || !match.blockHeight)) return false;
  if (
    match.blockHeight &&
    target.startBlock &&
    match.blockHeight <= target.startBlock
  )
    return false;
  if (!match.timestamp)
    return (
      match.timestamp === 0 &&
      match.confirmations === 0 &&
      !match.blockHeight &&
      ["BTC", "LTC", "XMR"].includes(target.coin)
    );
  if (!Number.isSafeInteger(match.timestamp) || match.timestamp <= 0)
    return false;
  const anchored = !!target.startBlock && !!match.blockHeight;
  const pinned = !!target.detectedHash && target.detectedHash === match.txHash;
  const mining = ["BTC", "LTC", "XMR"].includes(target.coin);
  // A miner's clock can differ substantially from the time we saw this hash.
  // Never extend the window for an unanchored proof on a shared address.
  const skew =
    mining && (pinned || anchored)
      ? 7200000
      : anchored || (target.coin === "SOL" && target.reference)
        ? 30000
        : 0;
  return (
    match.timestamp >= Math.floor(target.created / 1000) * 1000 - skew &&
    match.timestamp <= (target.now ?? Date.now)() + Math.max(skew, 30000)
  );
}

function unique(matches: ChainMatch[]) {
  if (!matches.length) return null;
  return matches.length === 1 ? matches[0] : { ...matches[0], ambiguous: true };
}

function padAddressTopic(address: string): string {
  return "0x" + address.toLowerCase().replace(/^0x/, "").padStart(64, "0");
}

function splitUrls(envVal: string | undefined, defaults: string[]): string[] {
  const custom = (envVal || "")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);
  return custom.length ? custom : defaults;
}

function resolveEvmNetwork(network?: string | null): EvmNetwork {
  return network && network in evmNetworks
    ? (network as EvmNetwork)
    : "ethereum";
}

export async function withFallback<T>(
  urls: string[],
  runner: (url: string) => Promise<T>,
): Promise<T> {
  let lastErr: unknown;
  for (const url of urls) {
    try {
      return await runner(url);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? Error("All RPC endpoints failed.");
}

export function createVerifier(fetchFn: FetchLike = fetch) {
  const btcApis = splitUrls(process.env.BTC_API_URL, [
    "https://mempool.space/api",
    "https://blockstream.info/api",
  ]);
  const ltcApis = splitUrls(process.env.LTC_API_URL, [
    "https://litecoinspace.org/api",
  ]);
  const evmRpcs: Record<EvmNetwork, string[]> = {
    ethereum: splitUrls(process.env.ETH_RPC_URL, [
      "https://ethereum-rpc.publicnode.com",
      "https://eth.llamarpc.com",
      "https://cloudflare-eth.com",
    ]),
    base: splitUrls(process.env.BASE_RPC_URL, [
      "https://base-rpc.publicnode.com",
      "https://mainnet.base.org",
      "https://base.llamarpc.com",
    ]),
    arbitrum: splitUrls(process.env.ARBITRUM_RPC_URL, [
      "https://arbitrum-one-rpc.publicnode.com",
      "https://arb1.arbitrum.io/rpc",
    ]),
    optimism: splitUrls(process.env.OPTIMISM_RPC_URL, [
      "https://optimism-rpc.publicnode.com",
      "https://mainnet.optimism.io",
    ]),
    polygon: splitUrls(process.env.POLYGON_RPC_URL, [
      "https://polygon-bor-rpc.publicnode.com",
      "https://polygon-rpc.com",
    ]),
  };
  const solRpcs = splitUrls(process.env.SOL_RPC_URL, [
    "https://api.mainnet-beta.solana.com",
    "https://solana-rpc.publicnode.com",
  ]);
  const ustcLcds = splitUrls(process.env.USTC_LCD_URL, [
    "https://terra-classic-lcd.publicnode.com",
    "https://lcd.terra-classic.hexxagon.io",
  ]);
  const xmrRpcs = splitUrls(process.env.MONERO_RPC_URL, [
    "https://xmr-node.cakewallet.com:18081",
    "https://node.sethforprivacy.com:443",
    "https://nodes.hashvault.pro:18081",
  ]);

  const tipCache = new Map<string, { value: number; at: number }>();

  const verifiedChains = new Map<string, number>();
  async function rpc(
    source: string[] | EvmNetwork,
    method: string,
    params: unknown[],
  ) {
    const net = typeof source === "string" ? source : null;
    const urls = typeof source === "string" ? evmRpcs[source] : source;
    return withFallback(urls, async (url) => {
      if (net && (verifiedChains.get(net + ":" + url) ?? 0) <= Date.now()) {
        const chain = await rpc([url], "eth_chainId", []);
        if (Number(BigInt(chain)) !== evmNetworks[net].chainId)
          throw Error("Unexpected RPC network");
        verifiedChains.set(net + ":" + url, Date.now() + 60000);
      }
      const res = await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) throw Error(`RPC HTTP ${res.status}`);
      const data = await providerJson(res);
      if (data.error) throw Error(data.error.message || "RPC error");
      return data.result;
    });
  }

  async function cachedTip(
    key: string,
    loader: () => Promise<number>,
    fresh = false,
  ) {
    const hit = tipCache.get(key);
    if (!fresh && hit && Date.now() - hit.at < 12000) return hit.value;
    const value = await loader();
    tipCache.set(key, { value, at: Date.now() });
    return value;
  }

  async function getEvmBlockNumber(
    net: EvmNetwork,
    fresh = false,
  ): Promise<number> {
    async function readTip() {
      const value = Number(BigInt(await rpc(net, "eth_blockNumber", [])));
      if (!Number.isSafeInteger(value) || value < 1)
        throw Error("Invalid network height");
      return value;
    }
    return cachedTip("EVM:" + net, readTip, fresh);
  }

  async function getEsploraTip(
    urls: string[],
    key: string,
    fresh = false,
  ): Promise<number> {
    return cachedTip(
      key,
      () =>
        withFallback(urls, async (baseUrl) => {
          const res = await fetchFn(`${baseUrl}/blocks/tip/height`, {
            signal: AbortSignal.timeout(6000),
          });
          if (!res.ok) throw Error("Explorer unavailable");
          return Number((await readBytes(res, 128)).toString().trim());
        }),
      fresh,
    );
  }

  async function getUstcHeight(fresh = false): Promise<number> {
    return cachedTip(
      "USTC",
      () =>
        withFallback(ustcLcds, async (base) => {
          const res = await fetchFn(
            `${base}/cosmos/base/tendermint/v1beta1/blocks/latest`,
            { signal: AbortSignal.timeout(6000) },
          );
          if (!res.ok) throw Error("Terra Classic LCD unavailable");
          const data = await providerJson(res);
          return Number(data?.block?.header?.height || 0);
        }),
      fresh,
    );
  }

  async function getStartBlock(
    coin: Coin,
    network?: string | null,
  ): Promise<number | null> {
    try {
      if (coin === "ETH" || coin === "USDT" || coin === "USDC") {
        return await getEvmBlockNumber(resolveEvmNetwork(network), true);
      }
      if (coin === "USTC") return await getUstcHeight(true);
      if (coin === "BTC") return await getEsploraTip(btcApis, "BTC", true);
      if (coin === "LTC") return await getEsploraTip(ltcApis, "LTC", true);
      return null;
    } catch {
      return null;
    }
  }

  async function checkEsplora(
    urls: string[],
    key: string,
    target: IntentTarget,
    usedHashes: Pick<Set<string>, "has">,
  ): Promise<ChainMatch | null> {
    const [txs, tip] = await Promise.all([
      withFallback(urls, async (baseUrl) => {
        const res = await fetchFn(
          `${baseUrl}/address/${encodeURIComponent(target.address)}/txs`,
          { signal: AbortSignal.timeout(7000) },
        );
        if (!res.ok) throw Error(`HTTP ${res.status}`);
        return (await providerJson(res)) as Array<{
          txid: string;
          status?: {
            confirmed?: boolean;
            block_height?: number;
            block_time?: number;
          };
          vout?: Array<{ scriptpubkey_address?: string; value?: number }>;
        }>;
      }),
      getEsploraTip(urls, key),
    ]);
    const matches: ChainMatch[] = [];
    for (const tx of txs) {
      const hash = tx?.txid?.toLowerCase();
      if (!hash || usedHashes.has(hash)) continue;
      const confirmed = Boolean(tx.status?.confirmed);
      const blockHeight = tx.status?.block_height || 0;
      const blockTime = confirmed ? Number(tx.status?.block_time) * 1000 : 0;
      if (confirmed && (!blockTime || !blockHeight)) continue;
      let sum = 0n;
      for (const out of tx.vout || []) {
        if (out.scriptpubkey_address === target.address && out.value) {
          sum += BigInt(out.value);
        }
      }
      if (!meetsAmount(sum, target.expectedUnits)) continue;
      const confirmations =
        confirmed && blockHeight > 0 ? Math.max(1, tip - blockHeight + 1) : 0;
      const match = {
        txHash: hash,
        blockHeight,
        receivedUnits: sum,
        confirmations,
        timestamp: blockTime,
      };
      if (currentTransfer(target, match)) matches.push(match);
    }
    return unique(matches);
  }

  async function checkEsploraTx(
    urls: string[],
    key: string,
    address: string,
    txHash: string,
  ): Promise<ChainMatch | null> {
    if (!/^[0-9a-fA-F]{64}$/.test(txHash)) return null;
    const [tx, tip] = await Promise.all([
      withFallback(urls, async (baseUrl) => {
        const res = await fetchFn(`${baseUrl}/tx/${txHash}`, {
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) throw Error(`HTTP ${res.status}`);
        return providerJson(res);
      }),
      getEsploraTip(urls, key),
    ]);
    if (tx.txid?.toLowerCase() !== txHash.toLowerCase()) return null;
    let sum = 0n;
    for (const out of tx.vout || []) {
      if (out.scriptpubkey_address === address && out.value) {
        sum += BigInt(out.value);
      }
    }
    const confirmed = Boolean(tx.status?.confirmed);
    const blockHeight = tx.status?.block_height || 0;
    const confirmations =
      confirmed && blockHeight > 0 ? Math.max(1, tip - blockHeight + 1) : 0;
    return {
      txHash: txHash.toLowerCase(),
      blockHeight,
      receivedUnits: sum,
      confirmations,
      timestamp: confirmed ? Number(tx.status.block_time) * 1000 : 0,
    };
  }

  async function checkSolana(
    target: IntentTarget,
    usedHashes: Pick<Set<string>, "has">,
  ): Promise<ChainMatch | null> {
    if (!target.reference) return null;
    const signatures = await rpc(solRpcs, "getSignaturesForAddress", [
      target.reference,
      { limit: 10, commitment: "confirmed" },
    ]);
    const matches: ChainMatch[] = [];
    for (const item of signatures.slice(0, 10)) {
      if (item.err || !item.signature || usedHashes.has(item.signature))
        continue;
      const match = await checkSolanaTx(
        target.address,
        item.signature,
        target.reference,
      );
      if (
        match &&
        currentTransfer(target, match) &&
        meetsAmount(match.receivedUnits, target.expectedUnits)
      )
        matches.push(match);
    }
    return unique(matches);
  }

  async function checkSolanaTx(
    address: string,
    signature: string,
    reference?: string | null,
  ): Promise<ChainMatch | null> {
    if (
      !reference ||
      !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature) ||
      base58.decode(signature).length !== 64
    )
      return null;
    // Raw instructions preserve the extra non-signer reference that jsonParsed can omit.
    const [tx, statusRes] = await Promise.all([
      rpc(solRpcs, "getTransaction", [
        signature,
        {
          encoding: "json",
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed",
        },
      ]),
      rpc(solRpcs, "getSignatureStatuses", [[signature]]),
    ]);
    const status = statusRes?.value?.[0];
    if (
      !tx ||
      tx.meta?.err !== null ||
      !tx.blockTime ||
      status?.err !== null ||
      tx.transaction?.signatures?.[0] !== signature
    )
      return null;
    const msg = tx.transaction.message;
    const loaded = tx.meta.loadedAddresses;
    const keys: string[] = [
      ...msg.accountKeys,
      ...(loaded?.writable ?? []),
      ...(loaded?.readonly ?? []),
    ];
    const dest = keys.indexOf(address),
      ref = keys.indexOf(reference);
    const staticCount = msg.accountKeys.length;
    const readonly =
      ref < staticCount
        ? ref >= msg.header.numRequiredSignatures &&
          ref >= staticCount - msg.header.numReadonlyUnsignedAccounts
        : ref >= staticCount + (loaded?.writable?.length ?? 0);
    if (dest < 0 || ref < 0 || !readonly) return null;
    let units = 0n;
    for (const ix of msg.instructions) {
      if (
        keys[ix.programIdIndex] !== "11111111111111111111111111111111" ||
        ix.accounts[1] !== dest ||
        !ix.accounts.slice(2).includes(ref)
      )
        continue;
      const data = Buffer.from(base58.decode(ix.data));
      if (data.length === 12 && data.readUInt32LE(0) === 2)
        units += data.readBigUInt64LE(4);
    }
    const before = tx.meta.preBalances[dest],
      after = tx.meta.postBalances[dest];
    if (
      !Number.isSafeInteger(before) ||
      !Number.isSafeInteger(after) ||
      units <= 0n ||
      BigInt(after) - BigInt(before) !== units
    )
      return null;
    return {
      txHash: signature,
      receivedUnits: units,
      confirmations: status.confirmationStatus === "finalized" ? 1 : 0,
      timestamp: tx.blockTime * 1000,
    };
  }

  async function checkErc20(
    coin: "USDT" | "USDC",
    net: EvmNetwork,
    target: IntentTarget,
    usedHashes: Pick<Set<string>, "has">,
  ): Promise<ChainMatch | null> {
    const tip = await getEvmBlockNumber(net, true);
    if (!target.startBlock || tip <= target.startBlock) return null;
    const fromBlock = target.startBlock + 1;
    const logs = (await rpc(net, "eth_getLogs", [
      {
        address: evmNetworks[net].contracts[coin],
        fromBlock: "0x" + fromBlock.toString(16),
        toBlock: "0x" + tip.toString(16),
        topics: [ERC20_TRANSFER_TOPIC, null, padAddressTopic(target.address)],
      },
    ])) as Array<{
      transactionHash: string;
      blockNumber: string;
      data: string;
      removed?: boolean;
    }>;
    const candidates = new Set<string>();
    for (const log of logs || []) {
      const hash = log.transactionHash?.toLowerCase();
      if (
        !log.removed &&
        hash &&
        !usedHashes.has(hash) &&
        /^0x[0-9a-f]+$/i.test(log.data) &&
        BigInt(log.data) > 0n &&
        BigInt(log.data) <= target.expectedUnits
      )
        candidates.add(hash);
      if (candidates.size > 16) throw Error("Too many candidate transfers");
    }
    const matches: ChainMatch[] = [];
    for (const hash of candidates) {
      const match = await checkEthTx(coin, net, target.address, hash);
      if (
        match &&
        currentTransfer(target, match) &&
        meetsAmount(match.receivedUnits, target.expectedUnits)
      )
        matches.push(match);
    }
    return unique(matches);
  }

  async function checkNativeEth(
    net: EvmNetwork,
    target: IntentTarget,
    usedHashes: Pick<Set<string>, "has">,
  ): Promise<ChainMatch | null> {
    const tip = target.finalHeight ?? (await getEvmBlockNumber(net, true));
    if (!target.startBlock || tip <= target.startBlock) return null;
    // Scan forward across polls, including time spent offline. Never skip a gap on fast L2s.
    const fromBlock =
      Math.max(target.scannedThrough ?? 0, target.startBlock) + 1;
    const through = Math.min(tip, fromBlock + 79);
    const matches: ChainMatch[] = [];
    const toAddr = target.address.toLowerCase();
    // Limit both concurrent requests and total work. Advance only after a complete batch.
    for (let start = fromBlock; start <= through; start += 4) {
      const blocks = await Promise.all(
        Array.from(
          { length: Math.min(4, through - start + 1) },
          async (_, offset) => {
            const height = start + offset;
            const block = await rpc(net, "eth_getBlockByNumber", [
              "0x" + height.toString(16),
              true,
            ]);
            if (
              !Array.isArray(block?.transactions) ||
              Number(block.number) !== height
            )
              throw Error("Incomplete network block");
            return block;
          },
        ),
      );
      for (const block of blocks) {
        for (const tx of block.transactions) {
          if (!tx?.to || tx.to.toLowerCase() !== toAddr) continue;
          const hash = String(tx.hash).toLowerCase();
          if (usedHashes.has(hash)) continue;
          const val = BigInt(tx.value || "0x0");
          if (!meetsAmount(val, target.expectedUnits)) continue;
          const match = await checkEthTx("ETH", net, target.address, hash);
          if (
            match &&
            currentTransfer(target, match) &&
            meetsAmount(match.receivedUnits, target.expectedUnits)
          )
            matches.push(match);
        }
      }
    }
    if (!matches.length) target.scanned?.(through, tip);
    return unique(matches);
  }

  async function checkEthTx(
    coin: "ETH" | "USDT" | "USDC",
    net: EvmNetwork,
    address: string,
    txHash: string,
  ): Promise<ChainMatch | null> {
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return null;
    const [tx, receipt, cachedHeight] = await Promise.all([
      rpc(net, "eth_getTransactionByHash", [txHash]),
      rpc(net, "eth_getTransactionReceipt", [txHash]),
      getEvmBlockNumber(net),
    ]);
    if (!tx || !receipt || receipt.status !== "0x1") return null;
    const hash = txHash.toLowerCase();
    if (
      tx.hash?.toLowerCase() !== hash ||
      receipt.transactionHash?.toLowerCase() !== hash ||
      !receipt.blockHash ||
      tx.blockHash !== receipt.blockHash ||
      tx.blockNumber !== receipt.blockNumber
    )
      return null;
    const blockNum = Number(BigInt(receipt.blockNumber));
    if (!Number.isSafeInteger(blockNum) || blockNum <= 0) return null;
    const tip =
      blockNum > cachedHeight
        ? await getEvmBlockNumber(net, true)
        : cachedHeight;
    if (blockNum > tip) return null;
    // Resolve by height so that the receipt must still be on the canonical chain.
    const block = await rpc(net, "eth_getBlockByNumber", [
      receipt.blockNumber,
      false,
    ]);
    if (
      block?.hash !== receipt.blockHash ||
      block.number !== receipt.blockNumber ||
      !block.timestamp
    )
      return null;
    const timestamp = Number(BigInt(block.timestamp)) * 1000;
    const confirmations = tip - blockNum + 1;
    const targetAddr = address.toLowerCase();
    if (coin === "ETH") {
      if (!tx.to || tx.to.toLowerCase() !== targetAddr) return null;
      return {
        txHash: txHash.toLowerCase(),
        receivedUnits: BigInt(tx.value || "0x0"),
        confirmations,
        timestamp,
        blockHeight: blockNum,
      };
    }
    const contract = evmNetworks[net].contracts[coin].toLowerCase();
    const padded = padAddressTopic(address);
    let total = 0n;
    for (const log of receipt.logs || []) {
      if (
        !log.removed &&
        log.address?.toLowerCase() === contract &&
        log.topics?.[0]?.toLowerCase() === ERC20_TRANSFER_TOPIC &&
        log.topics?.[2]?.toLowerCase() === padded
      ) {
        if (!/^0x[0-9a-f]+$/i.test(log.data)) return null;
        total += BigInt(log.data);
      }
    }
    if (total === 0n) return null;
    return {
      txHash: txHash.toLowerCase(),
      receivedUnits: total,
      confirmations,
      timestamp,
      blockHeight: blockNum,
    };
  }

  async function checkUstc(
    target: IntentTarget,
    usedHashes: Pick<Set<string>, "has">,
  ): Promise<ChainMatch | null> {
    const query = encodeURIComponent(`transfer.recipient='${target.address}'`);
    const [data, tip] = await Promise.all([
      withFallback(ustcLcds, async (base) => {
        const res = await fetchFn(
          `${base}/cosmos/tx/v1beta1/txs?events=${query}&order_by=ORDER_BY_DESC&pagination.limit=10`,
          { signal: AbortSignal.timeout(7000) },
        );
        if (!res.ok) throw Error(`HTTP ${res.status}`);
        return providerJson(res);
      }),
      getUstcHeight(true),
    ]);
    const matches: ChainMatch[] = [];
    for (const tx of data?.tx_responses || []) {
      if (tx.code !== 0 || !tx.txhash) continue;
      if (usedHashes.has(tx.txhash.toLowerCase())) continue;
      const ts = Date.parse(tx.timestamp);
      if (ts < target.created - 120_000) continue;
      const received = extractUstcAmount(tx, target.address);
      if (!meetsAmount(received, target.expectedUnits)) continue;
      const height = Number(tx.height || 0);
      if (!height || height > tip) continue;
      const match = {
        txHash: tx.txhash.toLowerCase(),
        blockHeight: height,
        receivedUnits: received,
        confirmations: height > 0 ? Math.max(1, tip - height + 1) : 1,
        timestamp: ts,
      };
      if (currentTransfer(target, match)) matches.push(match);
    }
    return unique(matches);
  }

  async function checkUstcTx(
    address: string,
    txHash: string,
  ): Promise<ChainMatch | null> {
    if (!/^[0-9a-fA-F]{64}$/.test(txHash)) return null;
    const [data, cachedHeight] = await Promise.all([
      withFallback(ustcLcds, async (base) => {
        const res = await fetchFn(`${base}/cosmos/tx/v1beta1/txs/${txHash}`, {
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) throw Error(`HTTP ${res.status}`);
        return providerJson(res);
      }),
      getUstcHeight(),
    ]);
    const tx = data?.tx_response;
    const tip =
      Number(tx?.height) > cachedHeight
        ? await getUstcHeight(true)
        : cachedHeight;
    if (
      !tx ||
      tx.code !== 0 ||
      tx.txhash?.toLowerCase() !== txHash.toLowerCase() ||
      !(Number(tx.height) > 0 && Number(tx.height) <= tip)
    )
      return null;
    const received = extractUstcAmount(tx, address);
    const height = Number(tx.height || 0);
    return {
      txHash: txHash.toLowerCase(),
      blockHeight: height,
      receivedUnits: received,
      confirmations: height > 0 ? Math.max(1, tip - height + 1) : 1,
      timestamp: Date.parse(tx.timestamp),
    };
  }

  return {
    getStartBlock,
    providerHeights() {
      return {
        BTC: getEsploraTip(btcApis, "BTC"),
        LTC: getEsploraTip(ltcApis, "LTC"),
        Ethereum: getEvmBlockNumber("ethereum"),
        Base: getEvmBlockNumber("base"),
        Arbitrum: getEvmBlockNumber("arbitrum"),
        Optimism: getEvmBlockNumber("optimism"),
        Polygon: getEvmBlockNumber("polygon"),
        SOL: rpc(solRpcs, "getSlot", []).then(Number),
        USTC: getUstcHeight(),
        XMR: withFallback(xmrRpcs, async (url) => {
          const res = await fetchFn(url.replace(/\/$/, "") + "/get_info", {
            signal: AbortSignal.timeout(6000),
          });
          if (!res.ok) throw Error("Monero node unavailable");
          const height = Number((await providerJson(res)).height);
          if (!Number.isSafeInteger(height) || height < 1)
            throw Error("Invalid Monero height");
          return height;
        }),
      };
    },
    async checkIntent(
      target: IntentTarget,
      usedHashes: Pick<Set<string>, "has">,
    ): Promise<ChainMatch | null> {
      switch (target.coin) {
        case "BTC":
          return await checkEsplora(btcApis, "BTC", target, usedHashes);
        case "LTC":
          return await checkEsplora(ltcApis, "LTC", target, usedHashes);
        case "SOL":
          return await checkSolana(target, usedHashes);
        case "USDT":
        case "USDC":
          return await checkErc20(
            target.coin,
            resolveEvmNetwork(target.network),
            target,
            usedHashes,
          );
        case "ETH":
          return await checkNativeEth(
            resolveEvmNetwork(target.network),
            target,
            usedHashes,
          );
        case "USTC":
          return await checkUstc(target, usedHashes);
        case "XMR":
        case "LN":
          return null;
      }
    },
    async checkTxHash(
      coin: Coin,
      address: string,
      txHash: string,
      txKey?: string,
      network?: string | null,
      reference?: string | null,
      proofMessage?: string,
    ): Promise<ChainMatch | null> {
      const clean = txHash.trim();
      switch (coin) {
        case "BTC":
          return checkEsploraTx(btcApis, "BTC", address, clean);
        case "LTC":
          return checkEsploraTx(ltcApis, "LTC", address, clean);
        case "SOL":
          return checkSolanaTx(address, clean, reference);
        case "ETH":
        case "USDT":
        case "USDC":
          return checkEthTx(coin, resolveEvmNetwork(network), address, clean);
        case "USTC":
          return checkUstcTx(address, clean);
        case "LN":
          return null;
        case "XMR": {
          const fetched = await withFallback(xmrRpcs, (rpcUrl) =>
            fetchMoneroTx(clean, fetchFn, rpcUrl),
          );
          if (!fetched) return null;
          if (txKey !== undefined && process.env.MONERO_PROOF_URL) {
            if (!proofMessage) return null;
            const units = await checkWalletProof(
              process.env.MONERO_PROOF_URL,
              clean.toLowerCase(),
              address,
              proofMessage,
              txKey,
              fetchFn,
            );
            return units
              ? {
                  txHash: clean.toLowerCase(),
                  receivedUnits: units,
                  confirmations: fetched.confirmations,
                  timestamp: fetched.timestamp,
                }
              : null;
          }
          if (txKey !== undefined) {
            const verified = verifyMoneroTxKey(
              address,
              txKey.trim(),
              fetched.txJson,
            );
            if (verified.matchedOutputs === 0 || verified.totalPiconero <= 0n) {
              return null;
            }
            return {
              txHash: clean.toLowerCase(),
              receivedUnits: verified.totalPiconero,
              confirmations: fetched.confirmations,
              timestamp: fetched.timestamp,
            };
          }
          return {
            txHash: clean.toLowerCase(),
            receivedUnits: 0n,
            confirmations: fetched.confirmations,
            timestamp: fetched.timestamp,
          };
        }
      }
    },
  };
}

function extractUstcAmount(tx: any, recipient: string): bigint {
  let total = 0n;
  const events: Array<{
    type?: string;
    attributes?: Array<{ key?: string; value?: string }>;
  }> = tx?.events || [];
  for (const ev of events) {
    if (ev.type !== "transfer") continue;
    const attrs = ev.attributes || [];
    let to = "";
    let amountStr = "";
    for (const a of attrs) {
      if (a.key === "recipient") to = a.value || "";
      if (a.key === "amount") amountStr = a.value || "";
    }
    if (to === recipient && amountStr) {
      for (const part of amountStr.split(",")) {
        const m = part.trim().match(/^(\d+)uusd$/);
        if (m) total += BigInt(m[1]);
      }
    }
  }
  return total;
}
