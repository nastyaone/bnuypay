<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    Plus,
    Check,
    ChevronDown,
    Trash2,
    ArrowLeft,
    ChevronRight,
    X,
  } from "@lucide/svelte";
  import { page } from "$app/state";
  import {
    evmNetworks,
    tokenInfo,
    evmNetworkIds,
    networkFee,
    isEvmCoin,
    networksForCoin,
    type Receiver,
    type Coin,
    type EvmNetwork,
  } from "./pay";
  import { readReceiver } from "./receive-link";
  import FeeMeter from "./FeeMeter.svelte";

  let {
    coin,
    entries,
    slug,
    change,
    close,
    lastMethod,
  }: {
    coin: Coin;
    entries: Receiver[];
    slug: string;
    change: (entries: Receiver[]) => Promise<void>;
    close: () => void;
    lastMethod: boolean;
  } = $props();
  let adding = $state(false),
    raw = $state(""),
    selected = $state<EvmNetwork | null>(null),
    busy = $state(false),
    error = $state(""),
    expanded = $state(-1);
  let input = $state<HTMLInputElement>();
  const evm = $derived(isEvmCoin(coin));
  const parsed = $derived(readReceiver(coin, raw));
  const options = $derived(networksForCoin(coin, evmNetworkIds));
  let dialog = $state<HTMLDialogElement>();
  onMount(() => {
    dialog?.showModal();
  });
  const mismatch = $derived(
    parsed.network && parsed.network !== selected
      ? "This link is for " +
          evmNetworks[parsed.network].name +
          ". Go back and choose that network or paste a different link."
      : "",
  );
  const onNetwork = $derived(entries.filter((e) => e.network === selected));
  const existing = $derived(onNetwork.some((e) => e.active));
  const active = $derived(entries.filter((e) => e.active));
  const normalized = (address: string) =>
    evm || coin === "LN" ? address.toLowerCase() : address;
  const duplicate = $derived(
    entries.some(
      (e) =>
        e.network === selected &&
        normalized(e.address) === normalized(parsed.address),
    ),
  );
  function reset() {
    raw = "";
    selected = null;
    error = "";
    adding = false;
    expanded = -1;
  }
  async function choose(net: EvmNetwork) {
    reset();
    selected = net;
    await tick();
    input?.focus();
  }
  async function persist(next: Receiver[], returnToList = false) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await change(next);
      expanded = -1;
      if (returnToList) reset();
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }
  function toggle(index: number) {
    const row = entries[index];
    const previous = entries.findIndex(
      (r) => r.network === row.network && r.active,
    );
    const next = entries.map((r, i) =>
      r.network === row.network
        ? { ...r, active: i === index && !row.active }
        : r,
    );
    // Keep the previous network position when swapping addresses.
    if (previous >= 0 && previous !== index)
      [next[index], next[previous]] = [next[previous], next[index]];
    void persist(next, evm);
  }
  function add() {
    if (
      !parsed.address ||
      parsed.error ||
      mismatch ||
      duplicate ||
      (evm && !selected)
    )
      return;
    const address =
      coin === "LN" ? parsed.address.toLowerCase() : parsed.address;
    void persist(
      [...entries, { address, network: selected, active: !existing }],
      true,
    );
  }
  const token = $derived(tokenInfo(coin, selected));
</script>

{#if evm}
  <dialog
    bind:this={dialog}
    class="picker"
    aria-labelledby="network-title"
    oncancel={(e) => {
      if (busy) e.preventDefault();
    }}
    onclose={close}
  >
    <header>
      {#if selected}
        <button
          type="button"
          class="round"
          disabled={busy}
          onclick={reset}
          aria-label="Back to networks"
        >
          <ArrowLeft />
        </button>
      {:else}
        <img src={"/" + coin + ".svg"} width="32" height="32" alt="" />
      {/if}
      <h2 id="network-title">
        {selected
          ? coin + " on " + evmNetworks[selected].name
          : "Choose a network"}
      </h2>
      <button
        type="button"
        class="round"
        disabled={busy}
        onclick={() => dialog?.close()}
        aria-label="Close"
      >
        <X />
      </button>
    </header>
    {#if !selected}
      <p>Where can you receive {coin}?</p>
      <div class="networks">
        {#each options as net}
          <button type="button" data-network={net} onclick={() => choose(net)}>
            <img
              src={"/networks/" + net + ".svg" + (net === "base" ? "?v=2" : "")}
              width="32"
              height="32"
              alt=""
            />
            <strong>{evmNetworks[net].name}</strong>
            <FeeMeter level={networkFee(net)} />
            {#if active.some((e) => e.network === net)}
              <span class="check">
                <Check /><span class="sr-only">Enabled</span>
              </span>
            {:else}
              <ChevronRight />
            {/if}
          </button>
        {/each}
      </div>
      <button type="button" class="btn done" onclick={() => dialog?.close()}>
        Done
      </button>
    {:else}
      {@render editor()}
    {/if}
  </dialog>
{:else}
  {@render editor()}
{/if}

{#snippet editor()}
  <div class="editor">
    {#if token}<p>
        {token.name} on {evmNetworks[selected!].name} ·
        <a
          class="underline"
          href={token.url}
          title={token.contract}
          target="_blank"
          rel="noreferrer"
          >Token contract {token.contract.slice(0, 6)}…{token.contract.slice(
            -4,
          )} ↗</a
        >
      </p>{/if}
    {#if !adding && onNetwork.length}
      {#each entries as entry, i}
        {#if entry.network === selected}
          <div class="saved">
            <button
              type="button"
              class="address"
              aria-expanded={expanded === i}
              onclick={() => (expanded = expanded === i ? -1 : i)}
            >
              <span class="line">
                <strong>
                  {entry.network ? evmNetworks[entry.network].name : coin}
                </strong>
                {#if entry.active}<span class="live">
                    {active.length > 1 && active[0] === entry
                      ? "Default"
                      : "Active"}
                  </span>{:else}<span> Saved </span>{/if}
                <ChevronDown />
              </span>
              <code>
                {expanded === i || entry.address.length <= 24
                  ? entry.address
                  : entry.address.slice(0, 10) + "…" + entry.address.slice(-8)}
              </code>
            </button>
            {#if expanded === i}
              <div class="actions">
                {#if lastMethod && active.length === 1 && entry.active}
                  <p>
                    Add another address or unpublish before pausing your last
                    payment method.
                  </p>
                {:else}
                  <button type="button" class="soft" onclick={() => toggle(i)}>
                    {entry.active ? "Pause" : "Use address"}
                  </button>
                {/if}
                {#if entry.active && active[0] !== entry}
                  <button
                    type="button"
                    class="soft"
                    onclick={() => {
                      void persist(
                        [entry, ...entries.filter((_, idx) => idx !== i)],
                        true,
                      );
                    }}
                  >
                    Make default
                  </button>
                {/if}
                {#if !entry.active}
                  <button
                    type="button"
                    class="delete"
                    onclick={() => {
                      void persist(
                        entries.filter((_, idx) => idx !== i),
                        true,
                      );
                    }}
                  >
                    <Trash2 /> Remove
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        {/if}
      {/each}
      {#if onNetwork.length > 1}<p>
          Tap an address to view it or change where payments go.
        </p>{/if}
      {#if coin === "LN" && active.length}<p>
          <strong>{slug}@{page.url.host}</strong> forwards to your active address
          when published.
        </p>{/if}
      <button
        class="soft add"
        type="button"
        onclick={async () => {
          adding = true;
          await tick();
          input?.focus();
        }}
      >
        <Plus />Add address
      </button>
    {:else}
      <label class="field">
        {evm ? "Receiving URL or address" : "Receiving address"}
        <input
          bind:this={input}
          aria-label={evm
            ? coin + " receiving URL or address"
            : coin + " address"}
          type="text"
          inputmode={evm ? "url" : coin === "LN" ? "email" : "text"}
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder={evm
            ? "Paste URL or 0x address"
            : coin === "LN"
              ? "name@provider.com"
              : coin + " receiving address"}
          disabled={busy}
          value={raw}
          oninput={(e) => {
            raw = e.currentTarget.value;
            error = "";
          }}
        />
      </label>
      {#if selected && !parsed.error && !mismatch}
        {#if parsed.network}
          <p class="detected"><Check />{evmNetworks[selected].name} detected</p>
          <code>{parsed.address}</code>
        {:else}
          <p>
            Use a {coin} receiving address on {evmNetworks[selected].name}.
          </p>
        {/if}
      {/if}
      {#if parsed.error || mismatch || duplicate}
        <p class="error" role="alert">
          {parsed.error || mismatch || "Already saved on this network."}
        </p>
      {:else if existing}
        <p>
          This will be saved as an alternative. Your active address will stay
          the same.
        </p>
      {/if}
      <div class="actions">
        {#if onNetwork.length}<button
            class="soft"
            type="button"
            disabled={busy}
            onclick={() => {
              raw = "";
              adding = false;
              error = "";
            }}
          >
            Cancel
          </button>{/if}
        <button
          class="btn"
          type="button"
          onclick={add}
          disabled={busy ||
            !!mismatch ||
            !parsed.address ||
            duplicate ||
            !!parsed.error}
        >
          {busy ? "Saving…" : evm ? "Save address" : "Add address"}
        </button>
      </div>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </div>
{/snippet}

<style>
  .picker {
    width: 420px;
    max-height: 92dvh;
    padding: 22px 24px 24px;
    border-radius: 28px;
    color: #15181d;
    background: white;
    box-shadow: 0 22px 80px #13284929;
    overscroll-behavior: contain;
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
  }
  .picker img {
    border-radius: 50%;
    flex: none;
  }
  [data-network="base"] img {
    border-radius: 0;
  }
  h2 {
    font:
      620 21px/1.2 "Inter Variable",
      sans-serif;
    letter-spacing: -0.045em;
  }
  .round {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    flex: none;
    color: #515c6b;
    background: #f4f6f9;
  }
  .round:last-child {
    margin-left: auto;
  }
  .picker > p {
    font-size: 15px;
    margin-bottom: 12px;
  }
  .picker .editor {
    padding-bottom: 0;
    gap: 14px;
  }
  .done {
    width: 100%;
    margin-top: 16px;
  }
  @media (max-width: 540px) {
    .picker {
      width: 100%;
      max-width: none;
      margin: auto 0 0;
      border-radius: 26px 26px 0 0;
      padding: 18px 18px calc(18px + env(safe-area-inset-bottom));
    }
    .picker[open] {
      animation: slide-in 0.32s cubic-bezier(0.16, 0.85, 0.25, 1);
    }
    h2 {
      font-size: 19px;
    }
  }
  @keyframes slide-in {
    from {
      transform: translateY(45%);
      opacity: 0;
    }
  }
  .editor {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    padding: 4px 0 18px;
    font-size: 14px;
  }
  .field {
    gap: 6px;
  }
  .field input {
    height: 48px;
    padding: 0 14px;
    font-size: 17px;
    line-height: 1.3;
    border-radius: 12px;
  }
  .field input::placeholder {
    color: #707b8b;
    opacity: 1;
  }
  p {
    color: #576276;
    font-size: 13px;
  }
  .detected,
  .live {
    color: #087553;
  }
  .detected,
  .line,
  .actions,
  .delete,
  .networks button {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .detected,
  .line strong {
    font-weight: 600;
  }
  .saved {
    border: 1px solid #e6eaf0;
    border-radius: 16px;
    overflow: hidden;
  }
  .networks button {
    width: 100%;
    min-height: 62px;
    padding: 0 4px;
    gap: 12px;
    font-size: 15px;
  }
  .networks strong {
    font-weight: 550;
  }
  .networks button > :global(svg.lucide) {
    color: #8c95a3;
    width: 22px;
  }
  .networks button + button {
    border-top: 1px solid #edf0f4;
  }
  .networks button:hover,
  .address:hover {
    transform: none;
    background: #f8faff;
  }
  .check {
    display: grid;
    place-items: center;
    background: #11845e;
    color: white;
    width: 22px;
    height: 22px;
    border-radius: 50%;
  }
  .check :global(svg.lucide) {
    width: 14px;
    height: 14px;
    stroke-width: 3;
  }
  .editor .error {
    color: #b11d3c;
  }
  .editor :global(svg.lucide) {
    width: 15px;
    height: 15px;
  }
  .address {
    display: grid;
    gap: 5px;
    width: 100%;
    text-align: left;
    padding: 12px;
  }
  .address:focus-visible,
  .networks button:focus-visible {
    outline-offset: -3px;
  }
  .line > span {
    font-size: 12px;
    color: #697284;
  }
  .line .live {
    color: #087553;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .live::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #20b37e;
  }
  .line :global(svg) {
    margin-left: auto;
    color: #606b80;
  }
  [aria-expanded="true"] .line :global(svg) {
    transform: rotate(180deg);
  }
  code {
    overflow-wrap: anywhere;
    white-space: normal;
    color: #4e596c;
    font-size: 13px;
    letter-spacing: 0;
  }
  .actions {
    flex-wrap: wrap;
  }
  .saved .actions {
    padding: 0 10px 10px;
  }
  .actions button,
  .add {
    flex: 1;
    min-height: 44px;
    padding: 0 12px;
    font-size: 14px;
    justify-content: center;
  }
  .delete {
    color: #ad3343;
  }
</style>
