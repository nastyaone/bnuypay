<script lang="ts">
  import {
    backgroundFor,
    fontFamily,
    paymentMethods,
    assets,
    fiats,
    evmNetworks,
    defaultPresets,
    isEvmCoin,
    activeNetworks,
    receiverAddress,
    networkLabel,
    tokenInfo,
    networkFee,
    detectSocialIcon,
    post,
    toUnits,
    uri,
    validUSD,
    type Quote,
    type PaymentIntent,
    type Profile,
    type Coin,
    type EvmNetwork,
    type Fiat,
  } from "./pay";
  import {
    ChevronRight,
    ArrowLeft,
    ArrowUpRight,
    ArrowRight,
    Copy,
    Check,
    Clock3,
    MessageCircle,
    X,
    ShieldCheck,
  } from "@lucide/svelte";
  import { page } from "$app/state";
  import { tick } from "svelte";
  import { confirmationSound } from "./chime";
  import Recommended from "./Recommended.svelte";
  import AmountInput from "./AmountInput.svelte";
  import SocialIcon from "./SocialIcon.svelte";
  import FeeMeter from "./FeeMeter.svelte";
  import ModelBunny from "./ModelBunny.svelte";
  type Step = "methods" | "network" | "amount" | "pay" | "receipt";
  const sound = confirmationSound();
  let noteOpen = $state(false),
    expanded = $state(false);
  let { p, preview = false }: { p: Profile; preview?: boolean } = $props();
  let opening = $state(true),
    step = $state<Step>("methods"),
    coin = $state<Coin>("BTC"),
    network = $state<EvmNetwork>("base"),
    usd = $state(""),
    message = $state(""),
    qr = $state(""),
    error = $state(""),
    copied = $state(false),
    copiedAmount = $state(false),
    copiedLn = $state(false),
    loading = $state(false),
    verifying = $state(false),
    manualOpen = $state(false),
    txHash = $state(""),
    txKey = $state("");
  let quote = $state<Quote | null>(null),
    intent = $state<PaymentIntent | null>(null),
    retry = $state(0),
    expires = $state(0),
    now = $state(Date.now());

  let theme = $derived(backgroundFor(p));
  let fiat = $derived<Fiat>(p.fiat && p.fiat in fiats ? p.fiat : "USD");
  let fiatSym = $derived(fiats[fiat].symbol);
  let presets = $derived(
    p.presets && p.presets.length ? p.presets : defaultPresets,
  );
  let links = $derived(p.links || []);
  let coinNetworks = $derived(activeNetworks(p, coin));
  let activeNetwork = $derived(
    isEvmCoin(coin)
      ? coinNetworks.includes(network)
        ? network
        : (coinNetworks[0] ?? null)
      : null,
  );
  let address = $derived(
    intent?.address || receiverAddress(p, coin, activeNetwork) || "",
  );
  let copyTarget = $derived(
    intent?.coin === "LN" && intent.invoice ? intent.invoice : address,
  );
  let link = $derived(
    intent
      ? uri(
          intent.coin,
          intent.address,
          intent.amount,
          intent.reference,
          intent.network,
          intent.invoice,
        )
      : quote
        ? uri(coin, address, quote.amount, null, activeNetwork)
        : "",
  );
  let methods = $derived(paymentMethods(p));
  let lightningHandle = $derived(
    p.slug && page.data.host ? `${p.slug}@${page.data.host}` : "",
  );
  const remaining = $derived(Math.max(0, Math.ceil((expires - now) / 1000)));

  function formatSats(btcAmount: string): string {
    try {
      const sats = toUnits("LN", btcAmount);
      return `${sats.toLocaleString("en-US")} sats`;
    } catch {
      return `${btcAmount} BTC`;
    }
  }

  function methodSubtitle(c: Coin): string {
    if (isEvmCoin(c)) {
      const nets = activeNetworks(p, c);
      const names = nets.map((net) => evmNetworks[net].name);
      return (
        names.slice(0, 2).join(" · ") +
        (names.length > 2 ? " + " + (names.length - 2) + " more" : "")
      );
    }
    if (c === "LN") return "";
    return assets[c][1] !== assets[c][0] ? assets[c][1] : "";
  }

  $effect(() => {
    if (step !== "amount") return;
    const input = usd,
      selected = coin,
      selectedFiat = fiat,
      version = p.version,
      slug = p.slug;
    void retry;
    quote = null;
    error = "";
    if (!validUSD(input)) {
      if (input)
        error = `Enter a positive ${selectedFiat} amount with up to two decimals.`;
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const started = Date.now();
      try {
        const result: Quote = await post("quote", {
          slug,
          version,
          coin: selected,
          usd: input,
          fiat: selectedFiat,
        });
        if (cancelled) return;
        now = Date.now();
        expires = started + result.ttl;
        if (expires <= now) throw Error("Quote expired. Please try again.");
        quote = result;
      } catch (e) {
        if (!cancelled) error = (e as Error).message;
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });

  $effect(() => {
    if (step !== "amount" && step !== "pay") return;
    function update() {
      now = Date.now();
      if (step === "amount" && quote && expires <= now && !loading && !error)
        retry++;
    }
    const timer = setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  });

  function receive(updated: PaymentIntent) {
    if (updated.id !== intent?.id || intent.status === "confirmed") return;
    const confirmed = updated.status === "confirmed";
    intent = { ...updated, access: intent.access };
    if (
      confirmed ||
      updated.status === "detected" ||
      updated.status === "review"
    ) {
      step = "receipt";
      error = "";
      txKey = "";
      if (confirmed) void sound.play();
    }
  }

  $effect(() => {
    const session = intent;
    if (!session || verifying) return;
    const detected = step === "receipt" && session.status === "detected";
    if (
      !detected &&
      !(step === "pay" && session.canAutoVerify && session.status === "waiting")
    )
      return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let inFlight = false;
    const delay = detected ? 10000 : 4000;
    async function poll() {
      if (inFlight || controller.signal.aborted) return;
      if (!detected && Date.now() >= expires) return;
      inFlight = true;
      try {
        const r = await fetch("/api/intent-status", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: session!.id, access: session!.access }),
          cache: "no-store",
          signal: controller.signal,
        });
        if (r.status === 403) {
          error = "Tracking expired. Check your wallet for the final status.";
          return;
        }
        if (!r.ok) throw Error();
        const updated: PaymentIntent = await r.json();
        if (!controller.signal.aborted) receive(updated);
      } catch {
        if (!controller.signal.aborted) timer = setTimeout(poll, delay);
      } finally {
        inFlight = false;
      }
    }
    function onVisible() {
      if (!document.hidden && !inFlight) {
        clearTimeout(timer);
        void poll();
      }
    }
    timer = setTimeout(poll, delay);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      controller.abort();
    };
  });

  async function next(e: SubmitEvent) {
    e.preventDefault();
    if (!quote || loading) return;
    sound.prepare();
    if (Date.now() >= expires) {
      retry++;
      return;
    }
    error = "";
    loading = true;
    try {
      const created: PaymentIntent = await post("intent", {
        slug: p.slug,
        version: p.version,
        coin,
        network: activeNetwork,
        fiat: quote.fiat,
        usd: quote.usd,
        rateId: quote.rateId,
        message,
      });
      const payLink = uri(
        created.coin,
        created.address,
        created.amount,
        created.reference,
        created.network,
        created.invoice,
      );
      const QRCode = await import("qrcode");
      const qrData = created.coin === "LN" ? payLink.toUpperCase() : payLink;
      qr = await QRCode.toDataURL(qrData, { width: 520, margin: 4 });
      intent = created;
      now = Date.now();
      expires = Math.min(created.expires, now + created.ttl);
      txHash = "";
      txKey = "";
      manualOpen = false;
      expanded = false;
      copied = false;
      copiedAmount = false;
      copiedLn = false;
      if (
        document.startViewTransition &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        const transition = document.startViewTransition(() => {
          step = "pay";
          return tick();
        });
        await transition.updateCallbackDone;
      } else {
        step = "pay";
      }
    } catch (e) {
      now = Date.now();
      if (now >= expires) quote = null;
      error = (e as Error).message || "Couldn’t start payment. Try again.";
    } finally {
      loading = false;
    }
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(copyTarget);
      copied = true;
      setTimeout(() => (copied = false), 1700);
    } catch {
      error = "Select the value above to copy it.";
    }
  }

  async function copyAmount() {
    if (!intent) return;
    try {
      await navigator.clipboard.writeText(intent.amount);
      copiedAmount = true;
      setTimeout(() => (copiedAmount = false), 1700);
    } catch {
      error = "Copy the amount shown above.";
    }
  }

  async function copyLightningAddress() {
    if (!lightningHandle) return;
    try {
      await navigator.clipboard.writeText(lightningHandle);
      copiedLn = true;
      setTimeout(() => (copiedLn = false), 1700);
    } catch {
      error = "Copy the Lightning address shown above.";
    }
  }

  async function submitProof(e: SubmitEvent) {
    e.preventDefault();
    if (!intent || verifying) return;
    error = "";
    sound.prepare();
    verifying = true;
    try {
      const updated: PaymentIntent = await post("intent-proof", {
        id: intent.id,
        access: intent.access,
        txHash,
        txKey: intent.coin === "XMR" ? txKey : undefined,
      });
      receive(updated);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      txKey = "";
      verifying = false;
    }
  }
  const token = $derived(tokenInfo(coin, intent?.network ?? null));
</script>

<div
  role="region"
  aria-label="Payment page"
  class={[
    "payment",
    p.theme,
    p.layout,
    {
      preview,
      opening: opening && !preview,
      dark: theme.dark,
      original: theme.original,
    },
  ]}
  style:--bunny-size={p.bunnySize === "Small"
    ? "54px"
    : p.bunnySize === "Large"
      ? "104px"
      : "78px"}
  style:--art-opacity={theme.opacity}
  style:--art-filter={theme.filter}
  style:--bg={theme.base}
  style:--ink={theme.ink}
  style:--paper={theme.paper}
  style:--art={`url("${theme.art}")`}
  style:--curve={p.shape === "Round"
    ? "32px"
    : p.shape === "Soft"
      ? "15px"
      : "3px"}
  style:--face={fontFamily(p.font)}
  style:font-family={p.uiFont ? fontFamily(p.font) : undefined}
  onpointermove={(event) => {
    if (
      event.pointerType !== "mouse" ||
      !matchMedia("(prefers-reduced-motion: no-preference)").matches
    )
      return;
    const el = event.currentTarget,
      rect = el.getBoundingClientRect();
    el.style.setProperty(
      "--dx",
      (0.5 - (event.clientX - rect.left) / rect.width) * 24 + "px",
    );
    el.style.setProperty(
      "--dy",
      (0.5 - (event.clientY - rect.top) / rect.height) * 18 + "px",
    );
  }}
>
  <div class="stage">
    {#key step}
      {#if step === "methods"}
        <div
          class={[
            "identity reveal",
            {
              beside: p.bunny && p.layout !== "Classic",
              right: p.bunnySide !== "Left",
            },
          ]}
        >
          {#if p.bunny}
            <div class="mascot"><ModelBunny pose={p.bunnyPose} /></div>
          {/if}
          <div>
            <h1>{p.name || p.slug}</h1>
            {#if p.bio}<p>{p.bio}</p>{/if}
            {#if links.length}
              <div class="social-links">
                {#each links as item}
                  <a
                    class="social-link"
                    href={preview ? undefined : item.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {#if detectSocialIcon(item)}<SocialIcon
                        kind={detectSocialIcon(item)!}
                        size={14}
                      />{/if}{item.label}{#if !detectSocialIcon(item)}<ArrowUpRight
                        class="size-3.5"
                      />{/if}
                  </a>
                {/each}
              </div>
            {/if}
          </div>
        </div>
        <div class="methods">
          {#each methods as c, i}
            <button
              type="button"
              class="method reveal"
              style:--order={i}
              disabled={preview}
              onclick={() => {
                opening = false;
                coin = c;
                usd = "";
                quote = null;
                intent = null;
                error = "";
                if (isEvmCoin(c)) {
                  const nets = activeNetworks(p, c);
                  if (!nets.length) return;
                  network = nets[0];
                  step = nets.length > 1 ? "network" : "amount";
                } else {
                  step = "amount";
                }
              }}
            >
              <img src={"/" + c + ".svg"} alt="" /><span class="grow text-left">
                {#if c === (p.recommended ?? "LN") && p.showRecommended !== false}<span
                    class="recommended-method"
                  >
                    {assets[c][0]}
                    <Recommended />
                  </span>{:else}{assets[c][0]}{/if}{#if methodSubtitle(c)}<small
                    class="block"
                  >
                    {methodSubtitle(c)}
                  </small>{/if}
              </span><small>{c}</small><ChevronRight />
            </button>
          {:else}
            <div class="placeholder">Add a wallet to receive payments.</div>
          {/each}
        </div>
      {:else}
        <div
          class={[
            "checkout",
            { reveal: step !== "pay", handoff: step === "pay" },
          ]}
        >
          <header class="checkout-head">
            {#if step !== "receipt"}
              <button
                class="back"
                aria-label="Go back"
                disabled={loading || verifying}
                onclick={() => {
                  if (manualOpen) {
                    manualOpen = false;
                    txKey = "";
                  } else if (step === "pay") {
                    step = "amount";
                    intent = null;
                  } else if (step === "amount" && coinNetworks.length > 1) {
                    step = "network";
                  } else {
                    step = "methods";
                  }
                  error = "";
                }}
              >
                <ArrowLeft />
              </button>
            {:else}<span></span>{/if}
            <div class="chain">
              <img width="22" src={"/" + coin + ".svg"} alt="" />
              {coin === "LN" ? "BTC" : coin}
              {#if step !== "network"}
                <span class="divider"></span>
                {coin === "LN"
                  ? "Lightning"
                  : networkLabel(coin, intent?.network || activeNetwork)}
              {/if}
            </div>
          </header>
          {#if step === "network"}
            <div class="network-step">
              <h2>Choose a network</h2>
              <p class="payee">Send {coin} to {p.name}</p>
              <div class="network-list">
                {#each coinNetworks as net}
                  <button
                    type="button"
                    class="network-option"
                    data-network={net}
                    onclick={() => {
                      network = net;
                      step = "amount";
                      error = "";
                    }}
                  >
                    <img
                      src={"/networks/" +
                        net +
                        ".svg" +
                        (net === "base" ? "?v=2" : "")}
                      width="32"
                      height="32"
                      alt=""
                    />
                    <strong
                      >{evmNetworks[net].name}{coin === "USDT"
                        ? " · " + tokenInfo(coin, net)?.name
                        : ""}</strong
                    >
                    <FeeMeter level={networkFee(net)} />
                    <ChevronRight />
                  </button>
                {/each}
              </div>
            </div>
          {:else if step === "amount"}
            <form onsubmit={next} class="grid gap-5">
              <p class="payee">Pay {p.name}</p>
              <div>
                <label class="money">
                  <span>{fiatSym}</span>
                  <AmountInput bind:value={usd} {fiat} disabled={loading} />
                  <span>{fiat}</span>
                </label>
                <div class="conversion" aria-live="polite">
                  {#if quote && (remaining || loading)}
                    <p>
                      {#if coin === "LN"}
                        ≈ {formatSats(quote.amount)} · {quote.amount} BTC
                      {:else}
                        ≈ {quote.amount} {coin}
                      {/if}
                    </p>
                  {:else if validUSD(usd)}
                    {#if error}<button
                        type="button"
                        class="underline min-h-11"
                        onclick={() => retry++}
                      >
                        Retry rate
                      </button>{:else}Getting the exchange rate…{/if}
                  {:else}Enter an amount in {fiat}{/if}
                </div>
              </div>
              <div class="flex gap-2 justify-center flex-wrap">
                {#each presets as value}
                  <button
                    class="preset"
                    type="button"
                    disabled={loading}
                    aria-pressed={usd === value}
                    onclick={() => (usd = value)}
                  >
                    {fiatSym}{value}
                  </button>
                {/each}
              </div>
              <div class="message-area">
                {#if noteOpen || message}
                  <label class="field reveal">
                    <span class="sr-only">Message (optional)</span>
                    <textarea
                      bind:value={message}
                      rows="2"
                      maxlength="280"
                      placeholder={"Leave a note for " + p.name}></textarea>
                  </label>
                  <p class="hint">
                    This site stores your note for the recipient. Leave out
                    sensitive details.
                  </p>
                  {#if !message}<button
                      type="button"
                      class="dismiss"
                      aria-label="Close message"
                      onclick={() => (noteOpen = false)}
                    >
                      <X />
                    </button>{/if}
                {:else}
                  <button
                    type="button"
                    class="subtle"
                    onclick={async (e) => {
                      const area = e.currentTarget.parentElement;
                      noteOpen = true;
                      await tick();
                      area?.querySelector("textarea")?.focus();
                    }}
                  >
                    <MessageCircle />Add a message
                  </button>
                {/if}
              </div>
              <button
                class={["action", { preparing: loading }]}
                disabled={loading || !quote || !remaining}
              >
                {loading ? "Preparing payment…" : "Continue"}
                <ArrowRight />
              </button>
            </form>
          {:else if step === "pay" && intent}
            {#if remaining && intent.status !== "expired"}
              {#if manualOpen}
                <form onsubmit={submitProof} class="proof reveal">
                  <ShieldCheck />
                  <h2>
                    {coin === "XMR" ? "Verify Monero payment" : "Check payment"}
                  </h2>
                  <p>
                    {coin === "XMR"
                      ? intent.moneroProof
                        ? "Generate a payment proof in your wallet with the exact message below. The verification service receives the proof, message, transaction ID and destination."
                        : "This site checks the transaction key on its server without saving it. Never enter your seed phrase or spend key."
                      : "Paste the transaction ID from your wallet."}
                  </p>
                  <label class="field">
                    Transaction ID<input
                      required
                      autocomplete="off"
                      maxlength={coin === "XMR" ? 64 : 128}
                      spellcheck="false"
                      placeholder="Transaction ID"
                      bind:value={txHash}
                    />
                  </label>
                  {#if coin === "XMR"}
                    {#if intent.moneroProof}<code class="break-all"
                        >{intent.id}</code
                      >{/if}
                    <label class="field">
                      {intent.moneroProof
                        ? "Payment proof"
                        : "Transaction key"}<input
                        required
                        type="password"
                        maxlength={intent.moneroProof ? 8050 : 64}
                        autocomplete="off"
                        spellcheck="false"
                        placeholder={intent.moneroProof
                          ? "OutProof…"
                          : "tx_key"}
                        bind:value={txKey}
                      />
                    </label>{/if}
                  <button class="action" disabled={verifying}>
                    {verifying ? "Checking…" : "Verify payment"}
                  </button>
                </form>
              {:else}
                <div class="request">
                  <h2>{fiats[intent.fiat].symbol}{intent.usd}</h2>
                  {#if coin === "LN"}
                    <p class="hint">
                      {formatSats(intent.amount)} · {intent.amount} BTC
                    </p>
                  {:else}
                    <button
                      type="button"
                      class="copy-amount"
                      aria-label="Copy crypto amount"
                      onclick={copyAmount}
                    >
                      {intent.amount}
                      {coin}
                      {#if copiedAmount}<Check class="reveal" />{:else}<Copy
                        />{/if}
                    </button>
                  {/if}
                  <img
                    width="224"
                    height="224"
                    class="qr"
                    src={qr}
                    alt={"Payment QR for " + copyTarget}
                  />
                  {#if intent.network}
                    <p class="hint mb-3">
                      Send {token?.name ?? coin} only on {networkLabel(
                        coin,
                        intent.network,
                      )}.
                      {#if token}<a
                          class="underline"
                          href={token.url}
                          title={token.contract}
                          target="_blank"
                          rel="noreferrer"
                          >Contract {token.contract.slice(
                            0,
                            6,
                          )}…{token.contract.slice(-4)} ↗</a
                        >{/if}
                    </p>
                  {/if}
                  {#if coin === "LN" && lightningHandle}
                    <p class="hint">
                      Only the invoice tracks this payment. The Lightning
                      address starts a separate payment.
                    </p>
                    <div class="destination-stack">
                      <div class="destination-row">
                        <button
                          class="target labeled"
                          aria-expanded={expanded}
                          onclick={() => (expanded = !expanded)}
                          title={expanded ? "Collapse" : "Show full invoice"}
                        >
                          <span class="dest-label">Invoice</span>
                          {#if expanded}<span class="full reveal">
                              {copyTarget}
                            </span>{:else}<span class="dest-mono"
                              >{copyTarget.slice(0, 10)}…{copyTarget.slice(
                                -9,
                              )}</span
                            >{/if}
                        </button>
                        <button
                          aria-label="Copy invoice"
                          class="copy"
                          onclick={copyAddress}
                        >
                          {#if copied}<Check class="reveal" />{:else}<Copy
                            />{/if}
                        </button>
                      </div>
                      <div class="destination-row">
                        <button
                          type="button"
                          class="target labeled"
                          onclick={copyLightningAddress}
                          title="Copy Lightning address"
                        >
                          <span class="dest-label">Lightning address</span>
                          <span class="dest-value">{lightningHandle}</span>
                        </button>
                        <button
                          type="button"
                          aria-label="Copy Lightning address"
                          class="copy"
                          onclick={copyLightningAddress}
                        >
                          {#if copiedLn}<Check class="reveal" />{:else}<Copy
                            />{/if}
                        </button>
                      </div>
                    </div>
                  {:else}
                    <div class="destination">
                      <button
                        class="target"
                        aria-expanded={expanded}
                        onclick={() => (expanded = !expanded)}
                        title={expanded ? "Collapse" : "Show full value"}
                      >
                        {#if expanded}<span class="full reveal">
                            {copyTarget}
                          </span>{:else}{copyTarget.slice(
                            0,
                            10,
                          )}…{copyTarget.slice(-9)}{/if}
                      </button>
                      <button
                        aria-label={coin === "LN"
                          ? "Copy invoice"
                          : "Copy address"}
                        class="copy"
                        onclick={copyAddress}
                      >
                        {#if copied}<Check class="reveal" />{:else}<Copy />{/if}
                      </button>
                    </div>
                  {/if}
                  {#if copiedAmount || copied || copiedLn || coin === "USTC"}
                    <div class="hint" role="status">
                      {#if copiedAmount}Amount copied{:else if copiedLn}Lightning
                        address copied{:else if copied}{coin === "LN"
                          ? "Invoice"
                          : "Address"} copied
                      {:else}Enter the exact USTC amount manually.{/if}
                    </div>
                  {/if}
                  {#if intent.delayed}<p class="hint" role="status">
                      Verification is delayed. Check your wallet before sending
                      again.
                    </p>{/if}
                  {#if coin === "SOL"}<p class="hint">
                      Use the QR code or wallet link to include your payment
                      reference.
                    </p>{/if}
                  {#if coin !== "USTC"}<a class="action mt-4" href={link}>
                      Open in wallet <ArrowUpRight />
                    </a>{/if}
                  {#if coin !== "LN"}
                    <button
                      class="subtle mt-2"
                      onclick={() => {
                        manualOpen = true;
                        error = "";
                      }}
                    >
                      {coin === "XMR"
                        ? "Verify Monero payment"
                        : "Check by transaction ID"}
                      <ChevronRight />
                    </button>
                  {:else if !intent.canAutoVerify}
                    <p class="hint mt-3">
                      Your wallet will confirm once sent — this provider doesn’t
                      report live status.
                    </p>
                    <button
                      type="button"
                      class="subtle mt-2"
                      onclick={() => {
                        intent = null;
                        step = "amount";
                        error = "";
                      }}
                    >
                      Done
                    </button>
                  {/if}
                </div>
              {/if}
            {:else}
              <p class="my-5">
                This session expired. If you already sent payment, check your
                wallet before trying again.
              </p>
              <button
                class="action"
                onclick={() => {
                  intent = null;
                  step = "amount";
                  error = "";
                }}
              >
                Refresh quote
              </button>
            {/if}
          {:else if intent}
            <div class="receipt" role="status">
              {#key intent.status}
                <div class="reveal">
                  <div
                    class={["seal", { settled: intent.status === "confirmed" }]}
                  >
                    {#if intent.status === "confirmed"}
                      <svg class="tick" viewBox="0 0 48 48" aria-hidden="true"
                        ><path
                          d="M10 24.5 20 34 38 14"
                          pathLength="1"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="5.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        /></svg
                      >
                      {#each [0, 1, 2, 3, 4, 5] as i}
                        <i aria-hidden="true" style:--i={i}></i>
                      {/each}
                    {:else}<Clock3 />{/if}
                  </div>
                  <h2>
                    {intent.status === "confirmed"
                      ? "Payment successful"
                      : intent.status === "review"
                        ? "Verify with the recipient"
                        : "Confirming payment"}
                  </h2>
                  {#if intent.status === "review"}<p class="hint">
                      We couldn’t verify this checkout. Check your wallet and
                      contact {p.name} before sending again.
                    </p>{:else}
                    <p
                      title={intent.quotedAt
                        ? new Date(intent.quotedAt).toISOString()
                        : undefined}
                    >
                      ≈ {fiats[intent.fiat].symbol}{intent.usd} to {p.name}
                    </p>
                    <small>
                      {#if coin === "LN"}
                        {formatSats(intent.amount)} · {intent.amount} BTC
                      {:else}
                        {intent.amount}
                        {tokenInfo(coin, intent.network)?.name ?? coin}
                      {/if}
                    </small>
                  {/if}
                  {#if intent.status === "detected"}<p class="hint">
                      {intent.delayed
                        ? "Verification is delayed. Check your wallet before sending again."
                        : "The network is processing your payment. You can close this page."}
                    </p>{/if}
                </div>
              {/key}
            </div>
            {#if intent.explorerUrl}<a
                class="subtle"
                href={intent.explorerUrl}
                target="_blank"
                rel="noreferrer"
              >
                View transaction <ArrowUpRight />
              </a>{/if}
            <button
              class="action mt-5"
              onclick={() => {
                step = "methods";
                message = "";
                noteOpen = false;
                usd = "";
                quote = null;
                intent = null;
                txHash = "";
                txKey = "";
              }}
            >
              Done
            </button>
            {#if intent.status === "confirmed" && page.data.signups}
              <p class="claim-page reveal">
                Want your own page?
                <a href="/#claim">Claim yours <ArrowUpRight /></a>
              </p>
            {/if}
          {/if}
          {#if error}<p class="error mt-3" role="alert">{error}</p>{/if}
        </div>
      {/if}
    {/key}
  </div>
  <a class="powered" href="/">
    <img src="/favicon.svg" alt="" width="17" />Bnuy Pay
  </a>
</div>

<style>
  .payment {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    width: 100%;
    min-height: 100svh;
    position: relative;
    isolation: isolate;
    background: var(--bg);
    --wash: linear-gradient(
      #ffffffda,
      #ffffff80 39%,
      transparent 76%,
      #ffffff73
    );

    color: var(--ink);
    padding: 56px 18px 22px;
    gap: 40px;
    transition:
      background 0.5s,
      color 0.4s;
  }
  .claim-page {
    margin-top: 12px;
    font-size: 14px;
  }
  .claim-page a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    gap: 2px;
    font-weight: 620;
  }
  .claim-page a:hover {
    text-decoration: underline;
  }
  .claim-page :global(svg) {
    width: 15px;
  }
  @media (prefers-reduced-motion: no-preference) {
    .opening {
      position: relative;
      isolation: isolate;
    }
    .opening::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      pointer-events: none;
      background: var(--bg);
      animation: unveil 1.25s ease-out forwards;
    }
    .opening .identity {
      animation: arrive 0.76s cubic-bezier(0.15, 0.83, 0.21, 1) backwards;
    }
    .opening .mascot {
      animation: lift 0.85s cubic-bezier(0.2, 0.8, 0.25, 1.3) backwards;
    }
    .opening .method {
      --delay: calc(0.13s + var(--order) * 62ms);
      transform-origin: center top;
      animation: deal 0.68s var(--delay) cubic-bezier(0.16, 0.85, 0.23, 1.05)
        backwards;
    }
    .opening .method img {
      animation: lift 0.56s calc(var(--delay) + 0.1s)
        cubic-bezier(0.2, 0.8, 0.25, 1.26) backwards;
    }
    .opening .powered {
      animation: arrive 0.7s 0.42s ease-out backwards;
    }
    @keyframes unveil {
      to {
        opacity: 0;
      }
    }
    @keyframes arrive {
      from {
        opacity: 0;
        transform: translateY(22px) scale(0.91);
        filter: blur(6px);
      }
    }
    @keyframes lift {
      from {
        opacity: 0;
        transform: translateY(18px) rotate(-32deg) scale(0.35);
      }
    }
    @keyframes deal {
      from {
        opacity: 0;
        transform: perspective(650px) translateY(-38%) rotateX(-62deg)
          scale(0.88);
      }
      50% {
        opacity: 1;
      }
    }
  }
  .payment::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -2;
    pointer-events: none;
    background:
      var(--wash),
      var(--art) center bottom/var(--art-size, cover) no-repeat,
      var(--bg);
    opacity: var(--art-opacity);
    filter: var(--art-filter);
    transition:
      opacity 0.25s,
      filter 0.25s;
  }
  .payment.dark {
    --wash:
      radial-gradient(
        ellipse 430px 54% at 50% 30%,color-mix(
          in srgb,var(--bg) 82%,transparent
        ),transparent
      ),linear-gradient(
        color-mix(in srgb,var(--bg) 26%,transparent),
        transparent 68%,color-mix(in srgb,var(--bg) 74%,transparent)
      );
  }
  .payment.original {
    --wash: linear-gradient(#ffffffd8,transparent 58%);
  }
  .payment.original.Cloud {
    --wash: linear-gradient(#fff,transparent 90%);
    --art-size: 100% min(65%,480px);
  }
  @media (prefers-reduced-motion: no-preference) {
    .payment::after {
      inset: -14px;
      transform: translate(var(--dx, 0), var(--dy, 0));
      transition:
        transform 0.8s ease-out,
        opacity 0.25s,
        filter 0.25s;
    }
    .payment {
      overflow: clip;
    }
  }
  .payment.dark .method,
  .payment.dark .checkout {
    box-shadow:
      inset 0 0 0 1px #ffffff16,
      0 14px 36px #00000048,
      0 2px 6px #00000030;
  }
  .payment.dark .method:hover:enabled {
    background: color-mix(in srgb, var(--ink) 5%, var(--paper));
    box-shadow:
      inset 0 0 0 1px #ffffff2e,
      0 18px 44px #00000066,
      0 4px 10px #00000040;
  }
  .payment.dark .qr {
    background: #fff;
    padding: 6px;
  }
  .payment.preview {
    min-height: 550px;
    height: 100%;
    padding: 38px 20px 20px;
  }
  .stage {
    margin: auto;
    width: min(410px, 100%);
    text-align: center;
    overflow-wrap: anywhere;
  }
  .identity {
    display: grid;
    justify-items: center;
    margin-bottom: 32px;
  }
  .identity h1 {
    font-family: var(--face);
    font-size: 40px;
  }
  .mascot {
    width: var(--bunny-size);
    aspect-ratio: 1;
    margin: 0 auto 10px;
    object-fit: contain;
  }
  .identity.beside {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .beside > div {
    flex: 1;
    min-width: 0;
  }
  .beside .mascot {
    flex: none;
    width: min(var(--bunny-size), 33%);
    height: auto;
    margin: 0;
  }
  .beside.right .mascot {
    order: 1;
  }
  .identity.beside p {
    margin-left: 0;
  }
  .identity p {
    font-family: var(--face);
    margin: 10px auto 0;
    opacity: 0.76;
    max-width: 330px;
  }
  .social-links {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 7px;
    margin-top: 14px;
  }
  .Compact .social-links,
  .Split .social-links {
    justify-content: flex-start;
  }
  .social-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 0 7px;
    font-size: 14px;
    font-weight: 520;
    opacity: 0.74;
  }
  .social-link:hover {
    opacity: 1;
  }
  .social-link :global(svg.lucide) {
    width: 14px;
  }
  .methods {
    display: grid;
    gap: 10px;
  }
  .method,
  .placeholder {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 13px 20px 13px 15px;
    min-height: 66px;
    background: var(--paper);
    border-radius: var(--curve);
    font-size: 17px;
    font-weight: 550;
    box-shadow:
      inset 0 0 0 1px #1726420a,
      0 3px 12px #20386009,
      0 1px 2px #2038600d;
  }
  .method {
    transition:
      transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
      box-shadow 0.26s cubic-bezier(0.22, 1, 0.36, 1),
      background-color 0.22s ease;
  }
  .recommended-method {
    display: flex;
    align-items: center;
    gap: 4px 9px;
    flex-wrap: wrap;
  }
  .method:hover:enabled {
    transform: translateY(-1.5px) scale(1.006);
    box-shadow:
      inset 0 0 0 1px #17264216,
      0 10px 26px #20386016,
      0 2px 6px #2038600e;
  }
  .method:active:enabled {
    transform: translateY(0) scale(0.985);
    transition-duration: 0.12s;
  }
  .method:disabled {
    opacity: 1;
  }
  .method img,
  header img {
    border-radius: 50%;
  }
  .method img {
    width: 36px;
    transition: transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .method:hover:enabled img {
    transform: scale(1.06);
  }
  .method > :global(svg.lucide) {
    color: color-mix(in srgb, var(--ink) 45%, transparent);
    transition:
      transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
      color 0.22s ease;
  }
  .method:hover:enabled > :global(svg.lucide) {
    transform: translateX(3px);
    color: var(--ink);
  }
  small {
    font-size: 13px;
    font-weight: 450;
    opacity: 0.72;
  }
  .placeholder {
    justify-content: center;
    font-size: 15px;
    font-weight: 400;
  }
  .Compact .identity {
    display: flex;
    text-align: left;
    margin-bottom: 22px;
  }
  .Compact h1 {
    font-size: 28px;
  }
  .Compact p {
    margin-top: 4px;
    font-size: 14px;
  }
  .Compact .method {
    min-height: 52px;
    padding: 9px 16px;
  }
  .Compact .method img {
    width: 27px;
  }
  .Split .identity {
    text-align: left;
    justify-items: start;
  }
  @container (min-width:500px) {
    .Split .stage:has(.identity) {
      width: min(820px, 100%);
      display: grid;
      grid-template-columns: 1fr 1.15fr;
      align-items: center;
      gap: 6%;
    }
    .Split .identity {
      margin: 0;
    }
    .Split .identity p {
      margin-left: 0;
    }
  }
  .powered {
    display: flex;
    align-items: center;
    gap: 5px;
    font-weight: 650;
    letter-spacing: -0.05em;
    min-height: 44px;
  }
  .dark .powered img {
    filter: invert(1);
  }
  .checkout {
    background: var(--paper);
    padding: 26px;
    border-radius: var(--curve);
    box-shadow: 0 18px 60px #10274412;
  }
  @media (prefers-reduced-motion: no-preference) {
    .checkout:has(.money),
    .handoff {
      view-transition-name: payment-card;
    }
    .checkout-head {
      view-transition-name: payment-header;
    }
    .money,
    .request h2 {
      view-transition-name: payment-total;
    }
    :global(::view-transition-group(payment-card)),
    :global(::view-transition-group(payment-header)),
    :global(::view-transition-group(payment-total)) {
      animation-duration: 0.52s;
      animation-timing-function: cubic-bezier(0.2, 0.82, 0.22, 1);
    }
    /* Move the new surfaces from the previous geometry without double text. */
    :global(::view-transition-old(payment-card)),
    :global(::view-transition-old(payment-total)),
    :global(::view-transition-old(payment-header)) {
      display: none;
    }
    :global(::view-transition-new(payment-card)),
    :global(::view-transition-new(payment-total)),
    :global(::view-transition-new(payment-header)) {
      animation: none;
      height: 100%;
    }
    .preparing {
      position: relative;
      overflow: hidden;
      opacity: 1;
    }
    .preparing::after {
      content: "";
      position: absolute;
      inset: 0;
      background: linear-gradient(
        110deg,
        transparent 30%,
        currentColor 50%,
        transparent 70%
      );
      opacity: 0.2;
      animation: sweep 1.1s ease-in-out infinite;
    }
    .request .qr {
      animation: unfold 0.56s 0.06s cubic-bezier(0.18, 0.84, 0.23, 1.08) both;
    }
    .request .destination,
    .request .destination-stack,
    .request .action,
    .request .subtle,
    .request .hint,
    .request .copy-amount {
      animation: arrive 0.48s 0.12s cubic-bezier(0.16, 0.82, 0.24, 1) backwards;
    }
    .request .action,
    .request .subtle {
      animation-delay: 0.19s;
    }
    @keyframes sweep {
      from {
        transform: translateX(-100%);
      }
      to {
        transform: translateX(100%);
      }
    }
    @keyframes unfold {
      from {
        opacity: 0;
        transform: perspective(650px) translateY(28px) rotateX(-40deg)
          scale(0.66);
      }
      55% {
        opacity: 1;
      }
      to {
        transform: none;
      }
    }
  }
  .money {
    display: flex;
    justify-content: center;
    align-items: baseline;
    gap: 8px;
    font-size: 18px;
  }
  .conversion {
    min-height: 24px;
    margin-top: 8px;
    font-size: 15px;
    overflow-wrap: anywhere;
  }
  .preset[aria-pressed="true"] {
    background: var(--ink);
    color: var(--paper);
  }
  .money > span:first-child {
    font-size: 38px;
  }
  .preset {
    min-height: 44px;
    padding: 0 16px;
    background: var(--wash);
    border-radius: var(--curve);
    font-size: 15px;
  }
  .action {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    font-weight: 550;
    border-radius: var(--curve);
    padding: 15px;
    width: 100%;
    background: var(--ink);
    color: var(--paper);
  }
  .checkout {
    --wash: color-mix(in srgb, var(--ink) 5%, var(--paper));
    --fade: color-mix(in srgb, var(--ink) 68%, var(--paper));
    --line: color-mix(in srgb, var(--ink) 10%, var(--paper));
    padding-top: 16px;
  }
  .checkout:has(.request) {
    padding-bottom: 14px;
  }
  .checkout-head {
    display: grid;
    align-items: center;
    grid-template-columns: 44px 1fr 44px;
    margin: 0 -6px 20px;
  }
  .back,
  .copy,
  .dismiss {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
  }
  .back:hover,
  .copy:hover {
    background: var(--wash);
  }
  .chain,
  .subtle,
  .copy-amount,
  .watch-pill {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 44px;
    font-size: 14px;
    font-weight: 510;
  }
  .chain {
    letter-spacing: -0.03em;
  }
  .divider {
    height: 13px;
    width: 1px;
    background: var(--line);
    margin: 0 2px;
  }
  .network-step h2 {
    font-size: 26px;
    letter-spacing: -0.04em;
    margin-bottom: 4px;
  }
  .network-list {
    display: grid;
    gap: 8px;
    margin-top: 18px;
  }
  .network-option {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 60px;
    padding: 0 14px;
    background: var(--wash);
    border-radius: min(18px, var(--curve));
    font-size: 16px;
    text-align: left;
    transition:
      transform 0.22s cubic-bezier(0.22, 1, 0.36, 1),
      background-color 0.2s ease;
  }
  .network-option:hover {
    transform: translateY(-1px);
    background: color-mix(in srgb, var(--ink) 9%, var(--paper));
  }
  .network-option:active {
    transform: scale(0.985);
  }
  .network-option img {
    border-radius: 50%;
    flex: none;
  }
  .network-option[data-network="base"] img {
    border-radius: 0;
  }
  .network-option strong {
    font-weight: 560;
  }
  .network-option > :global(svg.lucide) {
    color: var(--fade);
    width: 18px;
    height: 18px;
    flex: none;
    transition:
      transform 0.22s cubic-bezier(0.22, 1, 0.36, 1),
      color 0.2s ease;
  }
  .network-option:hover > :global(svg.lucide) {
    transform: translateX(3px);
    color: var(--ink);
  }
  .subtle :global(svg.lucide),
  .copy-amount :global(svg.lucide),
  .copy :global(svg.lucide) {
    width: 15px;
    height: 15px;
  }
  .payee,
  .conversion,
  .subtle,
  .hint,
  .proof p,
  .copy-amount,
  .watch-pill {
    color: var(--fade);
  }
  .payee {
    font-size: 15px;
  }
  .message-area {
    position: relative;
  }
  .message-area textarea,
  .proof input {
    background: var(--wash);
    color: var(--ink);
    border-color: transparent;
    border-radius: min(16px, var(--curve));
    font-size: 15px;
  }
  .message-area textarea {
    padding-right: 40px;
  }
  .dismiss {
    position: absolute;
    right: 2px;
    top: 2px;
  }
  .subtle,
  .copy-amount {
    margin: auto;
    min-height: 44px;
  }
  .subtle:hover,
  .copy-amount:hover {
    color: var(--ink);
  }
  .request h2 {
    font-size: 38px;
    letter-spacing: -0.06em;
    font-variant-numeric: tabular-nums;
  }
  .copy-amount {
    margin-top: -2px;
    font-size: 15px;
    font-weight: 450;
  }
  .qr {
    width: min(224px, 100%);
    height: auto;
    margin: 0 auto 10px;
    border-radius: 14px;
  }
  .destination {
    background: var(--wash);
    display: flex;
    align-items: center;
    padding: 2px 4px 2px 16px;
    border-radius: min(16px, var(--curve));
    gap: 4px;
  }
  .destination-stack {
    background: var(--wash);
    border-radius: min(18px, var(--curve));
    overflow: hidden;
  }
  .destination-row {
    display: flex;
    align-items: center;
    padding: 4px 6px 4px 16px;
    gap: 6px;
  }
  .destination-row + .destination-row {
    border-top: 1px solid var(--line);
  }
  .target.labeled {
    display: grid;
    gap: 2px;
    padding: 7px 0;
    font-family: inherit;
    min-width: 0;
  }
  .dest-label {
    font-size: 11.5px;
    font-weight: 500;
    color: var(--fade);
    line-height: 1.2;
    letter-spacing: 0;
  }
  .dest-mono {
    font-family: ui-monospace, monospace;
    font-size: 13.5px;
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dest-value {
    font-size: 14px;
    font-weight: 520;
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .target {
    font: 13px/1.5 monospace;
    letter-spacing: 0;
    text-align: left;
    flex: 1;
    min-width: 0;
    min-height: 44px;
    overflow-wrap: anywhere;
  }
  .full {
    display: block;
    user-select: all;
    max-height: 110px;
    overflow: auto;
    padding: 6px 0;
  }
  .hint {
    font-size: 13px;
    line-height: 1.45;
    margin: 10px auto 4px;
  }
  .proof {
    display: grid;
    gap: 17px;
  }
  .proof :global(svg.lucide) {
    width: 30px;
    height: 30px;
    margin: auto;
  }
  .proof label {
    text-align: left;
  }
  .proof p {
    font-size: 14px;
    margin: -6px 0 4px;
  }
  .seal {
    width: 68px;
    height: 68px;
    display: grid;
    place-items: center;
    margin: 0 auto 24px;
    border-radius: 50%;
    background: var(--wash);
    animation: settle 0.55s cubic-bezier(0.2, 1.35, 0.35, 1);
  }
  .seal :global(svg.lucide) {
    width: 32px;
    height: 32px;
  }
  .settled {
    position: relative;
    margin-top: 12px;
    width: 76px;
    height: 76px;
    background: linear-gradient(155deg, #40d6a0, #0da977 75%);
    color: white;
    box-shadow:
      inset 0 2px 3px #ffffff50,
      inset 0 -2px 3px #046b5426,
      0 0 0 8px #2bc99518,
      0 9px 22px #0eac7329;
  }
  .tick {
    width: 48px;
    height: 48px;
  }
  .tick path {
    stroke-dasharray: 1;
    animation: draw 0.38s 0.19s ease-out both;
  }
  .settled::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    border: 2px solid #23c993;
    opacity: 0;
    animation: ripple 0.75s 0.27s ease-out;
  }
  .settled i {
    position: absolute;
    width: 12px;
    height: 12px;
    background: #39c99f;
    clip-path: polygon(
      50% 0,
      64% 36%,
      100% 50%,
      64% 64%,
      50% 100%,
      36% 64%,
      0 50%,
      36% 36%
    );
    rotate: calc(var(--i) * 60deg + 16deg);
    transform: translateX(65px);
    animation: sparkle 0.75s 0.22s cubic-bezier(0.15, 0.83, 0.36, 1) both;
  }
  .settled i:nth-child(odd) {
    background: #ffc459;
    width: 16px;
    height: 16px;
    animation-delay: 0.31s;
  }
  .settled i:nth-child(3n) {
    background: #8daaff;
    width: 9px;
    height: 9px;
  }
  @keyframes sparkle {
    0% {
      transform: translateX(26px) scale(0);
      opacity: 0;
    }
    55% {
      transform: translateX(76px) scale(1.2) rotate(90deg);
      opacity: 1;
    }
    100% {
      transform: translateX(65px) scale(0.85) rotate(180deg);
    }
  }
  @keyframes ripple {
    from {
      opacity: 0.55;
    }
    to {
      scale: 1.75;
      opacity: 0;
    }
  }
  @keyframes draw {
    from {
      stroke-dashoffset: 1;
    }
    to {
      stroke-dashoffset: 0;
    }
  }
  @keyframes settle {
    from {
      scale: 0.65;
      opacity: 0;
    }
  }
  .receipt h2 {
    margin-bottom: 16px;
  }
  .receipt {
    margin-bottom: 16px;
  }
  @media (max-width: 365px) {
    .chain {
      gap: 4px;
      font-size: 13px;
    }
    .checkout-head {
      margin-inline: -12px;
    }
    .target {
      font-size: 12px;
    }
  }
  .dark .error {
    color: #ff9caa;
  }
  @media (max-width: 420px) {
    .checkout {
      padding: 18px;
    }
    .preset {
      padding: 10px;
      font-size: 14px;
    }
    .payment {
      padding: 32px 13px 12px;
    }
  }
</style>
