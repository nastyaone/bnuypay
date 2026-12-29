<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { page } from "$app/state";
  import AddressEditor from "#lib/AddressEditor.svelte";
  import { hop } from "#lib/hop";
  import FeeMeter from "#lib/FeeMeter.svelte";
  import FontPicker from "#lib/FontPicker.svelte";
  import Recommended from "#lib/Recommended.svelte";
  import { typicalFee } from "#lib/fees";
  import Payment from "#lib/Payment.svelte";
  import ChoiceMenu from "#lib/ChoiceMenu.svelte";
  import Claim from "#lib/Claim.svelte";
  import SocialIcon from "#lib/SocialIcon.svelte";
  import {
    post,
    themes,
    palette,
    backgroundFor,
    shapes,
    layouts,
    bunnySizes,
    bunnyPoses,
    intensities,
    assets,
    coins,
    fiats,
    evmNetworks,
    defaultNetworks,
    receiversFor,
    activeNetworks,
    setReceivers,
    paymentMethods,
    type Receiver,
    defaultPresets,
    socialPresets,
    detectSocialIcon,
    isEvmCoin,
    networkLabel,
    tokenInfo,
    type Profile,
    type Coin,
    type Fiat,
  } from "#lib/pay";
  import {
    Palette,
    Wallet,
    UserRound,
    ArrowLeftRight,
    Copy,
    ExternalLink,
    Clock3,
    Check,
    Plus,
    Minus,
    ArrowUpRight,
    Link2,
    Link2Off,
    RefreshCw,
    ChevronDown,
    LoaderCircle,
    X,
  } from "@lucide/svelte";
  import type { PageProps } from "./$types";
  import {
    beforeNavigate,
    goto,
    invalidate,
    replaceState,
  } from "$app/navigation";
  import { confirmationSound } from "#lib/chime";
  type OwnedPage = {
    slug: string;
    profile: Profile;
    expires: number | null;
  };
  let { data }: PageProps = $props();
  const sound = confirmationSound();
  let refreshing = $state(false),
    preferences = $state(false),
    txScope = $state<"all" | "page">("all");
  let latest = untrack(() => data.transactions[0]?.id);
  async function refresh() {
    if (refreshing || document.hidden) return;
    refreshing = true;
    try {
      await invalidate("app:transactions");
      const id = data.transactions[0]?.id;
      if (id && id !== latest && tab === "Transactions") void sound.play();
      latest = id;
    } catch {
      error = "Couldn’t load transactions. Try refreshing.";
    } finally {
      refreshing = false;
    }
  }
  $effect(() => {
    if (tab !== "Transactions") return;
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  });
  function openTransactions() {
    sound.prepare();
    tab = "Transactions";
    void refresh();
  }
  let pagesList = $state<OwnedPage[]>(
      untrack(() =>
        data.pages.map((pg) => ({
          slug: pg.slug,
          profile: structuredClone(pg.profile),
          expires: pg.expires,
        })),
      ),
    ),
    p = $state<Profile | null>(
      untrack(() => (data.profile ? structuredClone(data.profile) : null)),
    ),
    expires = $state<number | null | undefined>(untrack(() => data.expires)),
    now = $state(Date.now()),
    tab = $state("Profile"),
    notice = $state(""),
    error = $state(""),
    busy = $state(false),
    dialog: HTMLDialogElement,
    newPageDialog = $state<HTMLDialogElement>();
  const themeNames = Object.keys(themes) as Profile["theme"][];
  const dark = $derived(p ? palette(p).dark : false);
  const badgeOptions = $derived(
    p ? Array.from(new Set([p.recommended ?? "LN", ...paymentMethods(p)])) : [],
  );
  let openWallet = $state<Coin | null>(null);
  async function changeAddresses(coin: Coin, entries: Receiver[]) {
    if (!p || busy) throw Error("Wait for your changes to finish saving.");
    if (unfinishedLink)
      throw Error(
        "Finish the incomplete social link in Profile before saving.",
      );
    busy = true;
    try {
      while (autoSavePromise) await autoSavePromise;
      const draft = $state.snapshot(p);
      setReceivers(draft, coin, entries);
      if (expires === null && !paymentMethods(draft).length)
        throw Error(
          "Add another receiving address or unpublish before pausing the last one.",
        );
      saveState = "saving";
      const r = await post("save", draft);
      applySavedPage(r.profile, r.expires);
      error = "";
    } catch (e) {
      saveState = "error";
      throw e;
    } finally {
      busy = false;
    }
  }
  let filteredTransactions = $derived(
    txScope === "page" && p
      ? data.transactions.filter((tx) => tx.slug === p!.slug)
      : data.transactions,
  );
  function ensureDefaults(prof: Profile | null = p) {
    if (!prof) return;
    if (!prof.fiat) prof.fiat = "USD";
    if (!prof.presets?.length) prof.presets = [...defaultPresets];
    if (!prof.links) prof.links = [];
    if (!prof.networks?.length) prof.networks = [...defaultNetworks];
  }
  ensureDefaults();
  function syncPageEntry(slug: string, prof: Profile, exp: number | null) {
    pagesList = pagesList.map((pg) =>
      pg.slug === slug
        ? { slug, profile: structuredClone(prof), expires: exp }
        : pg,
    );
  }
  function walletSubtitle(coin: Coin, prof: Profile) {
    const saved = receiversFor(prof, coin);
    if (!saved.length)
      return isEvmCoin(coin) ? "Choose networks" : assets[coin][1];
    if (!saved.some((r) => r.active)) return "Paused";
    if (!isEvmCoin(coin)) return assets[coin][1];
    const supported = activeNetworks(prof, coin);
    return (
      evmNetworks[supported[0]].name +
      (supported.length > 1 ? " + " + (supported.length - 1) + " more" : "")
    );
  }
  async function addLink(label = "") {
    if (!p) return;
    const list = p.links ? [...p.links] : [];
    if (list.length >= 6) return;
    p.links = [...list, { label, url: "" }];
    await tick();
    document
      .getElementById(`link-${list.length}-${label ? "url" : "label"}`)
      ?.focus();
  }
  function removeLink(index: number) {
    if (!p?.links) return;
    p.links = p.links.filter((_, i) => i !== index);
  }
  const tabs = [
    ["Profile", UserRound],
    ["Design", Palette],
    ["Wallets", Wallet],
    ["Transactions", ArrowLeftRight],
  ] as const;
  let bunnyOptions = $derived(
    p?.layout === "Classic"
      ? ["Hidden", "Visible"]
      : ["Hidden", "Left", "Right"],
  );
  let bunnyChoice = $derived(
    !p?.bunny
      ? "Hidden"
      : p.layout === "Classic"
        ? "Visible"
        : (p.bunnySide ?? "Right"),
  );
  let time = $derived(Math.max(0, Math.ceil(((expires || 0) - now) / 1000)));
  let timer: ReturnType<typeof setTimeout>;
  onMount(() => {
    const t = setInterval(() => {
      now = Date.now();
      if (pagesList.some((pg) => pg.expires && now >= pg.expires))
        location.reload();
    }, 1000);
    return () => {
      clearInterval(t);
      clearTimeout(timer);
    };
  });
  function toast(s: string) {
    notice = s;
    clearTimeout(timer);
    timer = setTimeout(() => (notice = ""), 3000);
  }
  function fail(e: unknown) {
    error = (e as Error).message;
  }
  function snapshot(prof: Profile): string {
    return JSON.stringify({ ...prof, version: "" });
  }
  // Keep the draft local while a link is only partly filled in.
  let unfinishedLink = $derived(
    p?.links?.some(
      ({ label, url }) =>
        (label.trim() || url.trim()) &&
        (!label.trim() ||
          !URL.canParse(url) ||
          !url.trim().startsWith("https://")),
    ),
  );
  let savedSnap = $state(untrack(() => (p ? snapshot(p) : "")));
  let saveState = $state<"idle" | "saving" | "saved" | "error">("idle");
  let autoSavePromise: Promise<void> | null = null;
  let queuedSnap: string | null = null;

  async function runAutoSave(targetSnap: string) {
    if (!p || busy) return;
    if (autoSavePromise) {
      queuedSnap = targetSnap;
      return;
    }
    const payload = structuredClone($state.snapshot(p));
    const targetSlug = payload.slug;
    saveState = "saving";
    error = "";
    const req = (async () => {
      try {
        const r = await post("save", payload);
        syncPageEntry(targetSlug, r.profile, r.expires);
        if (p && p.slug === targetSlug) {
          p.version = r.profile.version;
          expires = r.expires;
          savedSnap = targetSnap;
          if (snapshot(p) === savedSnap) {
            saveState = "saved";
          }
        }
      } catch (e) {
        if (p && p.slug === targetSlug) {
          saveState = "error";
          fail(e);
        }
      } finally {
        autoSavePromise = null;
        const nextSnap = queuedSnap;
        queuedSnap = null;
        if (
          nextSnap &&
          !unfinishedLink &&
          p &&
          p.slug === targetSlug &&
          !busy &&
          snapshot(p) !== savedSnap
        ) {
          void runAutoSave(snapshot(p));
        }
      }
    })();
    autoSavePromise = req;
    await req;
  }

  async function selectPage(slug: string) {
    if (!p || p.slug === slug || busy) return;
    if (autoSavePromise) await autoSavePromise;
    if (snapshot(p) !== savedSnap) {
      await runAutoSave(snapshot(p));
      if (saveState === "error") return;
    }
    const next = pagesList.find((pg) => pg.slug === slug);
    if (!next) return;
    const copy = structuredClone($state.snapshot(next.profile));
    ensureDefaults(copy);
    p = copy;
    expires = next.expires;
    openWallet = null;
    savedSnap = snapshot(copy);
    saveState = "idle";
    error = "";
    preferences = false;
    replaceState("/dashboard?page=" + encodeURIComponent(slug), {});
  }

  $effect(() => {
    if (!p || busy) return;
    const current = snapshot(p);
    if (current === savedSnap || unfinishedLink) return;
    const t = setTimeout(() => {
      void runAutoSave(current);
    }, 650);
    return () => clearTimeout(t);
  });

  function applySavedPage(updated: Profile, deadline: number | null) {
    ensureDefaults(updated);
    p = updated;
    expires = deadline;
    syncPageEntry(updated.slug, updated, deadline);
    savedSnap = snapshot(updated);
    saveState = "saved";
  }

  async function save(action: "publish" | "unpublish" | "release") {
    if (!p || busy) return;
    if (autoSavePromise) await autoSavePromise;
    busy = true;
    error = "";
    try {
      const r = await post(action, p);
      if (action === "release") {
        location.assign("/dashboard");
        return;
      }
      applySavedPage(r.profile, r.expires);
      toast(action === "publish" ? "Your page is live" : "Page unpublished");
    } catch (e) {
      fail(e);
    } finally {
      busy = false;
    }
  }
  async function dismissReview(id: string) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await post("dismiss-review", { id });
      await invalidate("app:transactions");
      toast("Review dismissed");
    } catch (e) {
      fail(e);
    } finally {
      busy = false;
    }
  }

  async function copy() {
    if (!p) return;
    try {
      await navigator.clipboard.writeText(page.url.origin + "/" + p.slug);
      toast("Link copied");
    } catch {
      error = "Copy the link from your address bar.";
    }
  }
  // Opening Account can happen before the editor's debounce timer fires.
  beforeNavigate(({ to, cancel }) => {
    if (to?.route.id !== "/dashboard/account" || !p) return;
    if (busy) {
      cancel();
      return;
    }
    if (unfinishedLink) {
      if (!confirm("Leave without saving the incomplete social link?"))
        cancel();
      return;
    }
    if (autoSavePromise || snapshot(p) !== savedSnap) {
      cancel();
      void saveBeforeLeaving(to.url);
    }
  });

  async function saveBeforeLeaving(url: URL) {
    while (autoSavePromise) await autoSavePromise;
    if (!p || busy || unfinishedLink) return;
    if (snapshot(p) !== savedSnap) await runAutoSave(snapshot(p));
    if (snapshot(p) === savedSnap) await goto(url);
  }
</script>

<svelte:head
  ><title>{data.isAdmin ? "My pages" : "My page"} • Bnuy Pay</title
  ></svelte:head
>
<main class="reveal">
  {#if p}
    {#if data.isAdmin || pagesList.length > 1}
      <div class="page-bar" role="region" aria-label="Your pages">
        {#each pagesList as pg (pg.slug)}
          <button
            type="button"
            class={["page-pill", { selected: pg.slug === p.slug }]}
            aria-current={pg.slug === p.slug ? "page" : undefined}
            disabled={busy}
            onclick={() => selectPage(pg.slug)}
          >
            <span class={["page-dot", { live: pg.expires === null }]}
            ></span>/{pg.slug}
          </button>
        {/each}
        {#if data.isAdmin}
          <button
            type="button"
            class="page-pill new-page-btn"
            disabled={busy}
            onclick={() => newPageDialog?.showModal()}
          >
            <Plus />New page
          </button>
        {/if}
      </div>
    {/if}
    <div class="summary">
      <div>
        <div class="flex items-center gap-3">
          <h1>/{p.slug}</h1>
          {#if expires}<span class="status">
              <Clock3 />{[
                Math.floor(time / 3600),
                Math.floor(time / 60) % 60,
                time % 60,
              ]
                .map((n) => String(n).padStart(2, "0"))
                .join(":")}
            </span>
          {:else if expires === 0}<span class="status">Unpublished</span>
          {:else}<span class="status live">Published</span>{/if}
        </div>
        {#if expires}<p class="muted mt-2">
            Publish before the timer ends to keep your link.
          </p>
        {:else if expires === 0}<p class="muted mt-2">
            Your link and Lightning address are reserved while this page is
            offline.
          </p>
        {:else}<div class="flex items-center gap-3 mt-1 muted">
            <a
              class="flex items-center gap-2"
              href={"/" + p.slug}
              target="_blank"
              rel="noreferrer"
            >
              {page.data.host}/{p.slug}<ExternalLink />
            </a><button aria-label="Copy link" onclick={copy}>
              <Copy />
            </button>
          </div>
          {#if p.wallets.LN}<p class="muted">
              Unpublishing also disables this page’s Lightning address for saved
              contacts.
            </p>{/if}
        {/if}
      </div>
      <div class="flex items-center gap-3">
        {#if unfinishedLink}<span class="save-state">
            Link incomplete
          </span>{:else if saveState !== "idle"}
          <span
            class={["save-state", saveState]}
            role="status"
            aria-live="polite"
          >
            {#if saveState === "saving"}<LoaderCircle
                class="animate-spin"
              />Saving…{:else if saveState === "saved"}<Check />Saved{:else}Not
              saved{/if}
          </span>
        {/if}
        {#if expires != null}
          <button class="btn" disabled={busy} onclick={() => save("publish")}>
            Publish page<ArrowUpRight />
          </button>
        {:else}
          <button
            class="soft"
            disabled={busy}
            onclick={() => save("unpublish")}
          >
            Unpublish
          </button>
        {/if}
      </div>
    </div>
    <nav aria-label="Payment page">
      {#each tabs as [name, Icon]}<button
          class={tab === name ? "selected" : ""}
          aria-pressed={tab === name}
          onclick={() => {
            if (name === "Transactions") openTransactions();
            else tab = name;
            error = "";
          }}
        >
          <Icon />{name}
        </button>{/each}
    </nav>
  {:else}
    <div class="mx-auto max-w-xl text-center py-16">
      <img src="/bnuy.webp" class="size-32 mx-auto" alt="" {@attach hop()} />
      <h1 class="my-6">Choose your link</h1>
      {#if page.url.searchParams.has("lost")}<p class="mb-5">
          Your account is ready. That link was just claimed.
        </p>{/if}
      <Claim user />
      <div class="mt-14 flex gap-2 justify-center">
        <button class="soft" onclick={openTransactions}> Transactions </button>
      </div>
    </div>
  {/if}
  {#if error}<p class="error my-4" role="alert">{error}</p>{/if}
  {#key tab}
    <div class="reveal">
      {#if tab === "Transactions"}
        <div class="sheet">
          <div class="flex items-center justify-between gap-3 flex-wrap">
            <h2>Transactions</h2>
            <div class="flex items-center gap-2">
              {#if pagesList.length > 1 && p}
                <div class="choices tx-scope">
                  <button
                    type="button"
                    class={txScope === "all" ? "selected" : ""}
                    onclick={() => (txScope = "all")}
                  >
                    All pages
                  </button>
                  <button
                    type="button"
                    class={txScope === "page" ? "selected" : ""}
                    onclick={() => (txScope = "page")}
                  >
                    /{p.slug}
                  </button>
                </div>
              {/if}
              <button
                class="icon"
                aria-label="Refresh transactions"
                disabled={refreshing}
                onclick={refresh}
              >
                <RefreshCw class={refreshing ? "animate-spin" : ""} />
              </button>
            </div>
          </div>
          <p class="muted mt-2">
            Check receipt in your wallet before delivering goods. Fiat values
            are estimates.
          </p>
          {#each data.review.filter((r) => txScope === "all" || !p || r.slug === p.slug) as item}
            <div class="row">
              <div>
                <strong>Needs review · /{item.slug}</strong>
                <p class="muted">
                  Requested {item.amount}
                  {item.coin === "LN" ? "BTC" : item.coin} on {networkLabel(
                    item.coin,
                    item.network,
                  )} · {new Date(item.created).toISOString()}
                </p>
                <p>Check your wallet. This checkout hasn’t been credited.</p>
              </div>
              <button
                class="soft"
                disabled={busy}
                onclick={() => dismissReview(item.id)}>Dismiss</button
              >
            </div>
          {/each}
          {#each filteredTransactions as tx (tx.id)}
            <article class="transfer reveal">
              <img
                width="36"
                src={"/" + tx.coin + ".svg"}
                alt=""
                class="rounded-full"
              />
              <div class="min-w-0">
                <strong>
                  {tx.amount}
                  {tx.coin === "LN"
                    ? "BTC"
                    : (tokenInfo(tx.coin, tx.network)?.name ?? tx.coin)}
                </strong>
                <div class="meta">
                  {#if pagesList.length > 1 || (p && tx.slug !== p.slug)}
                    <span class="tx-slug">/{tx.slug}</span>
                  {/if}
                  {networkLabel(tx.coin, tx.network)}
                  {#if tx.explorerUrl}
                    <a
                      href={tx.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="View transaction in explorer"
                      title={tx.txHash}
                    >
                      {tx.txHash.slice(0, 6)}…{tx.txHash.slice(-4)}<ExternalLink
                      />
                    </a>
                  {/if}
                </div>
              </div>
              <div class="text-right">
                <strong
                  class="total"
                  title={tx.quotedAt
                    ? "Exchange rate at " + new Date(tx.quotedAt).toISOString()
                    : "Original quote"}
                >
                  <Check />≈ {fiats[tx.fiat || "USD"].symbol}{tx.usd}
                </strong>
                <time
                  class="meta"
                  title={new Date(tx.confirmedAt).toISOString()}
                >
                  {new Date(tx.confirmedAt).toLocaleString("en-GB", {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "UTC",
                  })} UTC
                </time>
              </div>
              {#if tx.message}<p class="whitespace-pre-wrap">
                  {tx.message}
                </p>{/if}
            </article>
          {:else}<div class="text-center py-20">
              <ArrowLeftRight class="mx-auto mb-4" />
              <h3>No confirmed transactions yet</h3>
            </div>{/each}
        </div>
      {:else if p}
        <div class="workspace">
          <fieldset
            disabled={busy}
            class="sheet min-w-0 grid gap-6 content-start"
          >
            {#if tab === "Profile"}
              <h2>Profile</h2>
              <label class="field">
                Display name<input maxlength="32" bind:value={p.name} />
              </label>
              <label class="field">
                Bio<textarea
                  rows="3"
                  maxlength="120"
                  placeholder="A little about you"
                  bind:value={p.bio}></textarea>
              </label>
              <div class="preferences">
                <button
                  class="disclosure"
                  aria-expanded={preferences}
                  onclick={() => (preferences = !preferences)}
                >
                  Payment options<span>{p.fiat} <ChevronDown /></span>
                </button>
                <div class="fold" inert={!preferences}>
                  <div>
                    <div class="grid gap-4 pb-5 pt-1">
                      <div>
                        <h4>Currency</h4>
                        <div class="choices">
                          {#each Object.keys(fiats) as code}
                            <button
                              type="button"
                              class={(p.fiat || "USD") === code
                                ? "selected"
                                : ""}
                              onclick={() => {
                                if (p) p.fiat = code as Fiat;
                              }}
                            >
                              {fiats[code as Fiat].symbol}
                              {code}
                            </button>
                          {/each}
                        </div>
                      </div>
                      <div>
                        <h4>
                          Preset amounts ({fiats[p.fiat || "USD"].symbol})
                        </h4>
                        <div class="grid grid-cols-4 gap-2">
                          {#each [0, 1, 2, 3] as idx}
                            <input
                              class="box text-center px-1!"
                              aria-label={`Preset ${idx + 1}`}
                              inputmode="decimal"
                              maxlength="8"
                              value={p.presets?.[idx] ?? defaultPresets[idx]}
                              oninput={(e) => {
                                if (!p) return;
                                const next = p.presets
                                  ? [...p.presets]
                                  : [...defaultPresets];
                                next[idx] = e.currentTarget.value.replace(
                                  ",",
                                  ".",
                                );
                                p.presets = next;
                              }}
                            />
                          {/each}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div>
                <div class="flex items-center justify-between mb-3">
                  <h4 class="mb-0!">Social links</h4>
                  <span class="muted text-sm">
                    {p.links?.length || 0} / 6
                  </span>
                </div>
                {#if (p.links?.length || 0) < 6}
                  <div class="social-presets">
                    {#each socialPresets as preset}
                      <button
                        type="button"
                        class="social-preset"
                        onclick={() => addLink(preset.label)}
                      >
                        <SocialIcon kind={preset.id} size={14} /><span
                          class={{ "sr-only": preset.id === "x" }}
                        >
                          {preset.label}
                        </span>
                      </button>
                    {/each}
                    <button
                      type="button"
                      class="social-preset"
                      onclick={() => addLink()}
                    >
                      <Plus />Custom link
                    </button>
                  </div>
                {/if}
                {#if unfinishedLink}
                  <p class="muted text-sm mb-2">
                    Enter a label and an https:// URL to save your changes.
                  </p>
                {/if}
                <div class="grid gap-2">
                  {#each p.links || [] as item, idx}
                    <div class="link-row reveal">
                      <span class="link-badge" aria-hidden="true">
                        {#if detectSocialIcon(item)}<SocialIcon
                            kind={detectSocialIcon(item)!}
                            size={16}
                          />{:else}<Link2 />{/if}
                      </span>
                      <label>
                        Label
                        <input
                          id={`link-${idx}-label`}
                          aria-label={`Link ${idx + 1} label`}
                          placeholder="Link name"
                          maxlength="24"
                          bind:value={item.label}
                        />
                      </label>
                      <label>
                        URL
                        <input
                          id={`link-${idx}-url`}
                          aria-label={`Link ${idx + 1} URL`}
                          placeholder={socialPresets.find(
                            (choice) => choice.label === item.label,
                          )?.placeholder ?? "https://example.com"}
                          inputmode="url"
                          autocapitalize="off"
                          spellcheck="false"
                          maxlength="200"
                          bind:value={item.url}
                        />
                      </label>
                      <button
                        type="button"
                        class="remove"
                        aria-label="Remove link"
                        onclick={() => removeLink(idx)}
                      >
                        <X />
                      </button>
                    </div>
                  {/each}
                </div>
              </div>
              <div class="page-actions">
                <button class="soft" onclick={() => (tab = "Wallets")}>
                  <Wallet />Manage wallets
                </button>
                <button class="release" onclick={() => dialog.showModal()}>
                  <Link2Off />Release link
                </button>
              </div>
            {:else if tab === "Design"}
              <div class="design-heading">
                <h2 class="text-black">Design</h2>
                <div class="modes" role="group" aria-label="Theme mode">
                  <button
                    aria-pressed={!dark}
                    onclick={() => {
                      if (p) p.dark = false;
                    }}>Light</button
                  >
                  <button
                    aria-pressed={dark}
                    onclick={() => {
                      if (p) p.dark = true;
                    }}>Dark</button
                  >
                </div>
              </div>
              <div>
                <div class="design-heading">
                  <h4>Theme</h4>
                  <div class="inline-choice">
                    Background
                    <ChoiceMenu
                      label="Background intensity"
                      options={intensities}
                      value={p.intensity ?? "Normal"}
                      onchange={(value) => {
                        if (p) p.intensity = value;
                      }}
                    />
                  </div>
                </div>
                <div
                  class={["swatches", { night: dark }]}
                  role="group"
                  aria-label="Theme"
                >
                  {#each themeNames as name}
                    {const swatch = $derived(
                      backgroundFor({
                        theme: name,
                        dark,
                        intensity: p.intensity,
                      }),
                    )}
                    <button
                      onclick={() => {
                        if (p) {
                          p.dark = dark;
                          p.theme = name;
                        }
                      }}
                      aria-pressed={p.theme === name}
                    >
                      <span
                        style:background-image={swatch.gradient
                          ? swatch.backgroundImage
                          : undefined}
                      >
                        {#if !swatch.gradient}
                          <img
                            src={swatch.thumbnailUrl}
                            style:filter={swatch.filter}
                            alt=""
                          />
                        {/if}
                      </span>
                      <strong>{name}</strong>
                      {#if p.theme === name}<i><Check /></i>{/if}
                    </button>
                  {/each}
                </div>
              </div>
              <div>
                <h4>Typeface</h4>
                <FontPicker
                  {p}
                  onchange={(id, ui) => {
                    if (p) {
                      p.font = id;
                      p.uiFont = ui;
                    }
                  }}
                />
              </div>
              {#each [["Layout", "layout", layouts], ["Corners", "shape", shapes]] as const as [label, key, values] (label)}
                <div>
                  <h4>{label}</h4>
                  <div class="choices">
                    {#each values as value}<button
                        class={p[key] === value ? "selected" : ""}
                        onclick={() => {
                          if (p) p[key] = value;
                        }}
                      >
                        {value}
                      </button>{/each}
                  </div>
                </div>
              {/each}
              <div>
                <div class="design-heading">
                  <h4>Bunny</h4>
                  {#if p.bunny}
                    <ChoiceMenu
                      label="Bunny size"
                      options={bunnySizes}
                      value={p.bunnySize ?? "Medium"}
                      onchange={(value) => {
                        if (p) p.bunnySize = value;
                      }}
                    />
                    <ChoiceMenu
                      label="Bunny pose"
                      options={bunnyPoses}
                      value={p.bunnyPose ?? "Sitting"}
                      onchange={(value) => {
                        if (p) p.bunnyPose = value;
                      }}
                    />
                  {/if}
                </div>
                <div class="choices" role="group" aria-label="Bunny">
                  {#each bunnyOptions as option}
                    <button
                      type="button"
                      class={option === bunnyChoice ? "selected" : ""}
                      aria-pressed={option === bunnyChoice}
                      onclick={() => {
                        if (!p) return;
                        p.bunny = option !== "Hidden";
                        if (option === "Left" || option === "Right")
                          p.bunnySide = option;
                      }}
                    >
                      {option}
                    </button>
                  {/each}
                </div>
              </div>
              <button
                type="button"
                class="badge-switch"
                role="switch"
                aria-checked={p.showRecommended !== false}
                aria-label="Show Recommended badge"
                onclick={() => {
                  if (p) p.showRecommended = p.showRecommended === false;
                }}
              >
                <span>
                  Show Recommended badge<small>
                    {paymentMethods(p).includes(p.recommended ?? "LN")
                      ? "Next to " +
                        assets[p.recommended ?? "LN"][0] +
                        " on your payment page"
                      : "Add an active wallet to show the badge"}
                  </small>
                </span>
                <span class="track" aria-hidden="true"></span>
              </button>
              {#if p.showRecommended !== false}
                <div class="design-heading">
                  <h4>Recommended method</h4>
                  <ChoiceMenu
                    label="Recommended method"
                    options={badgeOptions}
                    value={p.recommended ?? "LN"}
                    onchange={(value) => {
                      if (p) p.recommended = value;
                    }}
                  />
                </div>
              {/if}
            {:else}
              <div>
                <div class="flex items-center justify-between gap-2">
                  <h2>Wallets</h2>
                  {#if unfinishedLink}<span class="save-state">
                      Link incomplete
                    </span>{:else if saveState !== "idle"}
                    <span
                      class={["save-state", saveState]}
                      role="status"
                      aria-live="polite"
                    >
                      {#if saveState === "saving"}<LoaderCircle
                          class="animate-spin"
                        />Saving…{:else if saveState === "saved"}<Check
                        />Saved{:else}Not saved{/if}
                    </span>
                  {/if}
                </div>
                <p class="muted mt-2">
                  Choose an asset to manage its receiving addresses. Payments
                  stay on the selected network.
                </p>
              </div>
              <div>
                <div class="wallet-heading">
                  <span>Payment method</span><span>Typical fee</span>
                </div>
                {#each coins as c}
                  <div class="wallet">
                    <button
                      class="wallet-toggle"
                      data-coin={c}
                      aria-expanded={openWallet === c}
                      onclick={() => {
                        openWallet = openWallet === c ? null : c;
                      }}
                    >
                      <img
                        src={"/" + c + ".svg"}
                        width="30"
                        class="rounded-full"
                        alt=""
                      />
                      <span class="wallet-label">
                        <span class="wallet-coin">
                          {#if c === "LN"}<span>
                              LN<span class="ln-name"> · Lightning</span>
                            </span><Recommended
                              title="Recommended for small Bitcoin tips with a Lightning wallet"
                            />{:else}{c}{/if}
                        </span>
                        <small>{walletSubtitle(c, p)}</small>
                      </span>
                      <FeeMeter
                        level={typicalFee(
                          c,
                          p.wallets[c] ? activeNetworks(p, c) : undefined,
                        )}
                      />
                      {#if openWallet === c}<Minus
                        />{:else if receiversFor(p, c).length}<ChevronDown
                        />{:else}<Plus />{/if}
                    </button>
                    {#if openWallet === c}
                      {#key p.slug}
                        <AddressEditor
                          coin={c}
                          entries={receiversFor(p, c)}
                          lastMethod={expires === null &&
                            paymentMethods(p).length === 1}
                          slug={p.slug}
                          change={(entries) => changeAddresses(c, entries)}
                          close={() => (openWallet = null)}
                        />
                      {/key}
                    {/if}
                  </div>
                {/each}
                <p class="fee-note">
                  Fee levels are estimates. Senders can check the final fee in
                  their wallet.
                </p>
              </div>
            {/if}
          </fieldset>
          <div class="preview"><Payment {p} preview /></div>
        </div>
      {/if}
    </div>
  {/key}
</main>
{#if notice}<div class="toast btn reveal" role="status">
    <Check />{notice}
  </div>{/if}
<dialog class="sheet" bind:this={dialog}>
  <h2>Release /{p?.slug}?</h2>
  <p class="muted my-5">
    Your page and its settings will be deleted. {expires
      ? "Anyone can claim this draft link afterward."
      : "This link and its Lightning address can never be claimed again. Unpublish instead to keep them."}
  </p>
  <div class="flex gap-3">
    <button class="soft" onclick={() => dialog.close()}>Cancel</button><button
      class="btn"
      onclick={() => {
        dialog.close();
        save("release");
      }}
    >
      Release link
    </button>
  </div>
</dialog>
{#if data.isAdmin}
  <dialog class="sheet new-page" bind:this={newPageDialog}>
    <div class="flex items-center justify-between mb-2">
      <h2>Create a new page</h2>
      <button
        type="button"
        class="icon"
        aria-label="Close"
        onclick={() => newPageDialog?.close()}
      >
        <X />
      </button>
    </div>
    <p class="muted mb-6">
      Choose a link for your new payment page. Drafts expire after 24 hours
      unless published.
    </p>
    <div class="claim-wrap">
      <Claim user />
    </div>
  </dialog>
{/if}

<style>
  main {
    width: min(1120px, 92%);
    margin: 30px auto 0;
    padding-bottom: 60px;
  }
  .summary,
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 15px;
    flex-wrap: wrap;
  }
  .status {
    background: white;
    border-radius: 24px;
    padding: 6px 12px;
    display: flex;
    gap: 6px;
    align-items: center;
    font-size: 14px;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0;
  }
  .live {
    color: #106347;
    background: #d7f4e7;
  }
  .page-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
  }
  .release {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-height: 44px;
    color: #a8243a;
    font-weight: 520;
    font-size: 14px;
    padding: 0 6px;
  }
  .page-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 20px;
    overflow: auto;
    scrollbar-width: none;
    padding: 4px 2px;
  }
  .page-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-height: 38px;
    padding: 0 14px;
    border-radius: 99px;
    font-size: 14px;
    font-weight: 520;
    color: #5c6574;
    background: #eef1f6;
    white-space: nowrap;
    flex: none;
  }
  .page-pill:hover:not(:disabled) {
    background: #e6eaf1;
  }
  .page-pill.selected {
    background: #fff;
    color: #111 !important;
    box-shadow: 0 1px 5px #1c253018;
  }
  .page-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #b5bcc8;
    flex: none;
  }
  .page-dot.live {
    background: #179b6c;
  }
  .new-page-btn {
    background: transparent;
    color: #364152;
    box-shadow: inset 0 0 0 1px #d6dce6;
  }
  .new-page-btn:hover:not(:disabled) {
    background: #fff;
  }
  .new-page-btn :global(svg) {
    width: 15px;
    height: 15px;
  }
  dialog.new-page {
    max-width: min(560px, 92vw);
    width: 100%;
    overflow: visible;
  }
  .claim-wrap {
    padding-bottom: 36px;
  }
  .tx-scope {
    padding: 3px;
  }
  .tx-scope button {
    min-height: 36px;
    padding: 0 12px;
    font-size: 13px;
    flex: none;
  }
  .tx-slug {
    font-weight: 550;
    color: #394457;
    background: #eef1f6;
    padding: 2px 8px;
    border-radius: 99px;
  }
  .save-state {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
    font-weight: 520;
    color: #5b6370;
    white-space: nowrap;
  }
  .save-state :global(svg) {
    width: 15px;
    height: 15px;
  }
  .save-state.saved {
    color: #106347;
  }
  .save-state.error {
    color: #b11d3c;
  }
  nav {
    display: flex;
    gap: 6px;
    margin: 30px 0 22px;
    overflow: auto;
    scrollbar-width: none;
    padding: 4px 0;
  }
  nav button,
  .choices button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 44px;
    padding: 0 16px;
    font-weight: 510;
    color: #606978;
    border-radius: 40px;
    font-size: 15px;
  }
  .selected {
    background: #fff;
    box-shadow: 0 1px 5px #1c253018;
    color: #111 !important;
  }
  .workspace {
    display: grid;
    grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
    gap: 24px;
    align-items: start;
  }
  .preview {
    border-radius: 30px;
    overflow: hidden;
    position: sticky;
    top: 24px;
    box-shadow: 0 0 0 1px #17243809;
  }
  h4 {
    font-size: 14px;
    font-weight: 550;
    margin-bottom: 10px;
  }
  .design-heading,
  .inline-choice {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #606978;
    font-size: 13px;
  }
  .design-heading {
    flex-wrap: wrap;
    margin: -6px 0 4px;
    min-height: 34px;
  }
  .design-heading h4 {
    margin: 0 auto 0 0;
    color: #191b20;
  }
  .badge-switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 54px;
    font-size: 14px;
    font-weight: 550;
    text-align: left;
  }
  .badge-switch small {
    display: block;
    margin-top: 3px;
    color: #616b7b;
    font-size: 12px;
    font-weight: 450;
  }
  .track {
    width: 44px;
    height: 26px;
    border-radius: 20px;
    flex: none;
    padding: 3px;
    background: #d5dae3;
    transition: background 0.22s;
  }
  .track::after {
    content: "";
    display: block;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: white;
    box-shadow: 0 1px 3px #0002;
    transition: transform 0.23s;
  }
  .badge-switch[aria-checked="true"] .track {
    background: #191b20;
  }
  .badge-switch[aria-checked="true"] .track::after {
    transform: translateX(18px);
  }
  .choices {
    display: flex;
    gap: 3px;
    padding: 4px;
    background: #f1f3f6;
    border-radius: 28px;
  }
  .choices button {
    flex: 1;
    padding: 0 4px;
    font-size: 14px;
  }

  .preferences {
    border-block: 1px solid #edf0f4;
  }
  .disclosure,
  .remove,
  .total,
  .meta a {
    display: flex;
    align-items: center;
    font-size: 14px;
    font-weight: 520;
    gap: 6px;
  }
  .disclosure {
    width: 100%;
    min-height: 54px;
    justify-content: space-between;
  }
  .disclosure span {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #666f7b;
    font-weight: 430;
  }
  .disclosure :global(svg) {
    transition: rotate 0.35s cubic-bezier(0.2, 1, 0.3, 1);
  }
  .disclosure[aria-expanded="true"] :global(svg) {
    rotate: 180deg;
  }
  .fold {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    transition:
      grid-template-rows 0.42s cubic-bezier(0.2, 1, 0.3, 1),
      opacity 0.25s;
  }
  .fold > div {
    overflow: hidden;
    min-height: 0;
  }
  .disclosure[aria-expanded="true"] + .fold {
    grid-template-rows: 1fr;
    opacity: 1;
  }
  .meta :global(svg.lucide) {
    width: 14px;
    height: 14px;
  }
  .remove {
    min-height: 44px;
    color: #535d70;
  }
  .remove {
    width: 42px;
    justify-content: center;
  }
  .social-presets {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 10px;
  }
  .social-preset {
    display: inline-flex;
    justify-content: center;
    min-width: 44px;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 12px;
    border-radius: 99px;
    background: #f1f3f6;
    color: #252b36;
    font-size: 13px;
    font-weight: 520;
  }
  @media (max-width: 480px) {
    .social-presets {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .social-preset {
      padding: 0 4px;
    }
  }
  .social-preset:hover:not(:disabled) {
    background: #e6eaf1;
  }
  .link-row {
    display: grid;
    grid-template-columns: 38px minmax(0, 1fr) 44px;
    align-items: center;
    background: #f8f9fb;
    border: 1px solid #e6e9ef;
    border-radius: 16px;
  }
  .link-badge {
    display: grid;
    place-items: center;
    color: #4b5565;
  }
  .link-row label {
    display: grid;
    grid-template-columns: 50px minmax(0, 1fr);
    align-items: center;
    color: #616b7b;
    font-size: 13px;
    font-weight: 510;
  }
  .link-row label + label {
    grid-column: 2 / -1;
    border-top: 1px solid #e6e9ef;
    margin-right: 12px;
  }
  .link-row .remove {
    grid-area: 1 / 3;
  }
  .link-row input {
    min-width: 0;
    height: 46px;
    padding: 0 6px;
    color: #15181d;
    font-size: 16px;
    font-weight: 430;
    border-radius: 10px;
  }
  .link-row input:focus {
    outline-offset: -2px;
    background: white;
  }
  .transfer {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 10px 14px;
    padding: 22px 0;
    border-top: 1px solid #edf0f4;
    align-items: center;
  }
  .transfer:first-of-type {
    margin-top: 24px;
  }
  .transfer:last-child {
    padding-bottom: 0;
  }
  .transfer strong {
    font-weight: 560;
    font-size: 16px;
    letter-spacing: -0.03em;
  }
  .total {
    justify-content: flex-end;
  }
  .total :global(svg) {
    color: #13865d;
  }
  .transfer p {
    grid-column: 2/-1;
    font-size: 15px;
  }
  .meta,
  .meta a {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    font-size: 13px;
    font-weight: 420;
    color: #646b78;
  }
  .meta a {
    gap: 4px;
  }
  .meta a:hover {
    color: #141519;
  }
  @media (max-width: 540px) {
    .transfer {
      grid-template-columns: 1fr auto;
      gap: 8px;
    }
    .transfer img {
      display: none;
    }
    .transfer p {
      grid-column: 1/-1;
    }
    .meta {
      font-size: 12px;
      gap: 4px;
    }
    .transfer strong {
      font-size: 14px;
    }
    .transfer time {
      max-width: 108px;
      justify-content: end;
    }
  }
  .modes {
    display: flex;
    gap: 2px;
    margin-left: auto;
    border-radius: 24px;
    background: #f1f3f6;
    padding: 4px;
  }
  .modes button {
    min-width: 64px;
    font-weight: 550;
    border-radius: 24px;
    padding: 8px 11px;
  }
  .modes button[aria-pressed="true"] {
    color: #121318;
    background: white;
    box-shadow: 0 1px 5px #1c253020;
  }
  .swatches {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
    margin-top: 14px;
    container-type: inline-size;
  }
  .swatches button {
    position: relative;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    isolation: isolate;
    overflow: hidden;
    height: 76px;
    border-radius: 14px;
    padding: 10px 12px;
    color: #141519;
    background: #f1f3f6;
  }
  .swatches.night button {
    color: white;
    background: #141519;
  }
  .swatches strong {
    font-size: 12px;
    font-weight: 550;
    letter-spacing: -0.2px;
  }
  .swatches span {
    position: absolute;
    inset: 0;
    z-index: -1;
  }
  .swatches img {
    width: 100%;
    height: 100%;
  }
  @media (prefers-reduced-motion: no-preference) {
    .swatches img {
      transition: transform 0.28s;
    }
    .swatches button:hover img {
      transform: scale(1.055);
    }
  }
  .swatches [aria-pressed="true"] {
    outline: 2px solid #191b20;
    outline-offset: 2px;
  }
  .swatches i {
    display: grid;
    place-items: center;
    width: 17px;
    height: 17px;
    border-radius: 50%;
    color: white;
    background: #141519;
  }
  .swatches.night i {
    color: #141519;
    background: white;
  }
  .swatches :global(svg.lucide) {
    width: 12px;
    height: 12px;
    stroke-width: 2.6;
  }
  @container (max-width: 360px) {
    .swatches button {
      padding: 8px;
      border-radius: 11px;
    }
    .swatches strong {
      font-size: 11px;
    }
  }
  @container (max-width: 300px) {
    .swatches i {
      position: absolute;
      bottom: 6px;
      right: 6px;
    }
  }
  .wallet-toggle,
  .wallet-heading {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 10px;
    text-align: left;
  }
  .wallet-toggle[aria-expanded="true"] {
    color: #265aa2;
  }
  .wallet-toggle {
    min-height: 68px;
    container-type: inline-size;
  }
  .wallet-heading,
  .fee-note {
    font-size: 12px;
    color: #616b7b;
  }
  .wallet-heading {
    justify-content: space-between;
    padding: 0 28px 8px 0;
    font-weight: 550;
    border-bottom: 1px solid #edf0f4;
  }
  .wallet-heading span:last-child {
    width: 76px;
  }
  .wallet-label {
    min-width: 0;
  }
  .wallet-coin {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px 8px;
    font-weight: 580;
  }
  .wallet-label small {
    display: block;
    font-size: 12px;
    color: #616b7b;
  }
  .wallet-toggle > :global(svg) {
    flex: none;
    color: #596377;
  }
  .ln-name {
    display: none;
  }
  @container (max-width: 290px) {
    .ln-name {
      display: inline;
    }
    .wallet-toggle[data-coin="LN"] .wallet-label small {
      display: none;
    }
    .wallet-toggle[data-coin="LN"] .wallet-coin {
      flex-direction: column;
      align-items: flex-start;
      font-size: 14px;
    }
    .wallet-toggle[data-coin="LN"] .wallet-coin :global(.recommendation) {
      font-size: 10px;
      padding-inline: 4px;
    }
  }
  .fee-note {
    margin-top: 14px;
    line-height: 1.55;
  }
  .wallet,
  .row {
    border-bottom: 1px solid #eef0f4;
  }
  .row {
    padding-bottom: 22px;
  }
  .toast {
    position: fixed;
    bottom: 32px;
    left: 50%;
    translate: -50%;
  }
  @media (max-width: 850px) {
    .summary > div > div,
    .summary > div {
      flex-wrap: wrap;
    }
    .summary h1 {
      font-size: clamp(24px, 7vw, 36px);
      min-width: 0;
    }
    .summary a {
      min-width: 0;
    }
    .workspace {
      grid-template-columns: 100%;
    }
    main {
      margin-top: 12px;
    }
    .summary {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }
    nav {
      margin: 18px 0 12px;
      display: grid;
      grid-template-columns: 1fr 1fr 1fr 1.4fr;
      gap: 2px;
    }
    nav button {
      flex-direction: column;
      gap: 5px;
      border-radius: 15px;
      flex: 1;
      font-size: clamp(11px, 3.2vw, 13px);
      padding: 6px 0;
      min-width: 0;
    }
    .choices button {
      font-size: 13px;
    }
    .preview {
      position: static;
    }
    .swatches {
      gap: 9px;
    }
  }
</style>
