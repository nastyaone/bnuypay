<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import {
    ArrowLeft,
    ArrowUpRight,
    Ban,
    Check,
    ChevronLeft,
    ChevronRight,
    RotateCcw,
    Search,
    Settings,
    ShieldCheck,
    Trash2,
    X,
  } from "@lucide/svelte";
  import Brand from "#lib/Brand.svelte";
  import { post } from "#lib/pay";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
  type Account = PageProps["data"]["accounts"][number];
  type Site = Account["sites"][number];
  let dialog: HTMLDialogElement;
  let pending = $state<{
    account: Account;
    site?: Site;
    action: "delete" | "restore" | "suspend";
  }>();
  let busy = $state(false);
  let failure = $state("");
  let notice = $state("");
  function ask(account: Account, site?: Site) {
    failure = notice = "";
    pending = {
      account,
      site,
      action: site ? "delete" : account.suspended ? "restore" : "suspend",
    };
    dialog.showModal();
  }
  async function confirmAction() {
    if (!pending || busy) return;
    busy = true;
    failure = "";
    const { action, account, site } = pending;
    try {
      await post("admin", {
        action,
        owner: account.id,
        slug: site?.slug,
        version: site?.version,
      });
      dialog.close();
      notice = site
        ? "Deleted /" + site.slug + "."
        : account.name +
          (action === "restore"
            ? " can sign in again."
            : " has been suspended.");
      await invalidateAll();
    } catch (e) {
      failure = e instanceof Error ? e.message : "Please try again.";
    } finally {
      busy = false;
    }
  }
  function link(status: string, page = 1, q = data.search) {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status !== "all") params.set("status", status);
    if (page > 1) params.set("page", String(page));
    return "/admin" + (params.size ? "?" + params : "");
  }
</script>

<svelte:head>
  <title>Admin • Bnuy Pay</title><meta name="robots" content="noindex" />
</svelte:head>
<div class="admin">
  <header class="top">
    <Brand />
    <div class="flex flex-wrap justify-end gap-2">
      <a href="/admin/self-host" class="soft"><Settings />Self-hosting</a>
      <a href="/dashboard" class="btn"><ArrowLeft />My pages</a>
    </div>
  </header>
  <main class="reveal">
    <div class="overview">
      <h1>Admin dashboard</h1>
      <dl>
        {#each [["Users", data.stats.users], ["Pages", data.stats.pages], ["Published", data.stats.live], ["Suspended", data.stats.suspended]] as stat}
          <div>
            <dt>{stat[0]}</dt>
            <dd>{stat[1]}</dd>
          </div>
        {/each}
      </dl>
      <img alt="" src="/bunny-sitting.webp" />
    </div>
    <p class="muted">
      Payment checks due {data.queue.due} · Retries {data.queue.retries} · Longest
      wait {data.queue.seconds}s
    </p>
    <section class="sheet" aria-label="Users and pages">
      <div class="tools">
        <nav aria-label="Account status">
          {#each ["all", "suspended"] as status}
            <a
              href={link(status)}
              aria-current={data.filter === status ? "page" : undefined}
            >
              {status === "all" ? "All users" : "Suspended"}
            </a>
          {/each}
        </nav>
        <form method="GET" action="/admin" role="search">
          {#if data.filter !== "all"}<input
              type="hidden"
              name="status"
              value={data.filter}
            />{/if}
          <input
            type="search"
            class="box"
            name="q"
            value={data.search}
            maxlength="64"
            placeholder="Search users or pages"
            aria-label="Search users or pages"
          />
          <button aria-label="Search"><Search /></button>
        </form>
      </div>
      {#if notice}<div class="notice" role="status">
          <Check />{notice}<button
            aria-label="Dismiss"
            onclick={() => (notice = "")}
          >
            <X />
          </button>
        </div>{/if}
      <div class="gridrow labels">
        <span>User</span><span>Payment pages</span><span>Account</span>
      </div>
      {#each data.accounts as account (account.id)}
        <article class="gridrow">
          <h2>
            <span>
              {account.name}{#if account.role === "admin"}<small>
                  <ShieldCheck />Admin
                </small>{:else if account.suspended}<small class="red">
                  Suspended
                </small>{/if}
            </span>
          </h2>
          <div class="pages">
            {#each account.sites as site (site.slug)}
              {const live = $derived(
                !account.suspended && site.expires === null,
              )}
              <div class="site">
                {#if live}<a
                    href={"/" + site.slug}
                    target="_blank"
                    rel="noreferrer"
                  >
                    /{site.slug}<ArrowUpRight />
                  </a>
                {:else}<span>/{site.slug}</span>{/if}
                <span class={["state", { live }]}>
                  {site.expires === 0
                    ? "Unpublished"
                    : site.expires !== null
                      ? "Draft"
                      : live
                        ? "Published"
                        : "Hidden"}
                </span>
                <button
                  class="remove"
                  aria-label={"Delete /" + site.slug}
                  title="Delete page"
                  onclick={() => ask(account, site)}
                >
                  <Trash2 />
                </button>
              </div>
            {:else}<p class="muted">No pages</p>{/each}
          </div>
          <div class="action">
            {#if account.role !== "admin"}
              <button
                class="soft"
                onclick={() => ask(account)}
                aria-label={(account.suspended ? "Restore " : "Suspend ") +
                  account.name}
              >
                {#if account.suspended}<RotateCcw />Restore{:else}<Ban
                  />Suspend{/if}
              </button>
            {/if}
          </div>
        </article>
      {:else}
        <div class="empty">
          <img src="/bunny-sleeping.webp" alt="" width="110" />
          <h3>
            {data.search ? "No matching users or pages" : "No suspended users"}
          </h3>
          <a class="soft" href="/admin">Show all users</a>
        </div>
      {/each}
      <footer>
        <span>{data.count} {data.count === 1 ? "user" : "users"}</span>
        {#if data.last > 1}
          {#if data.page > 1}<a
              class="icon"
              aria-label="Previous page"
              href={link(data.filter, data.page - 1)}
            >
              <ChevronLeft />
            </a>{/if}
          {data.page} of {data.last}
          {#if data.page < data.last}<a
              class="icon"
              aria-label="Next page"
              href={link(data.filter, data.page + 1)}
            >
              <ChevronRight />
            </a>{/if}
        {/if}
      </footer>
    </section>
  </main>
</div>

<dialog
  class="sheet"
  bind:this={dialog}
  aria-labelledby="confirm-title"
  oncancel={(e) => {
    if (busy) e.preventDefault();
  }}
>
  {#if pending}
    <h2 id="confirm-title">
      {pending.site
        ? "Delete /" + pending.site.slug
        : (pending.action === "restore" ? "Restore " : "Suspend ") +
          pending.account.name}?
    </h2>
    <p class="muted my-5">
      {#if pending.site}This permanently deletes {pending.account.name}’s page
        and its settings. {pending.site.expires
          ? "The draft link will become available."
          : "The link and Lightning address will be retired forever."} This can’t
        be undone.
      {:else if pending.action === "restore"}They can sign in again. Their
        previously published pages will go live immediately.
      {:else}They’ll be signed out on every device and blocked from signing in.
        Their published pages will stay hidden until you restore the account.
        Drafts still expire as usual.{/if}
    </p>
    {#if failure}<p class="error mb-4" role="alert">{failure}</p>{/if}
    <div class="flex justify-end gap-2">
      <button class="soft" disabled={busy} onclick={() => dialog.close()}>
        Cancel
      </button>
      <button
        class={["btn", { danger: pending.action !== "restore" }]}
        disabled={busy}
        onclick={confirmAction}
      >
        {busy
          ? "Saving…"
          : pending.site
            ? "Delete page"
            : pending.action === "restore"
              ? "Restore"
              : "Suspend"}
      </button>
    </div>
  {/if}
</dialog>

<style>
  .admin {
    min-height: 100svh;
    background: linear-gradient(#eff5fe, #f7f8fa 560px);
    overflow-wrap: anywhere;
  }
  main {
    width: min(1120px, 92%);
    margin: 24px auto 0;
    padding-bottom: 60px;
  }
  .overview {
    isolation: isolate;
    position: relative;
    padding: 14px 0 40px;
  }
  .overview:before {
    content: "";
    position: absolute;
    inset: -20% -3% 0 30%;
    background: url(/sky.webp) center 85% / cover;
    mask-image: radial-gradient(ellipse 52% 54% at 55% 60%, black, transparent);
    z-index: -1;
  }
  .overview img {
    position: absolute;
    width: 196px;
    bottom: 0;
    right: 9%;
    z-index: -1;
  }
  dl,
  .tools,
  nav,
  form,
  h2,
  small,
  .site,
  .site a,
  footer,
  .notice {
    display: flex;
    align-items: center;
  }
  dl {
    margin-top: 30px;
  }
  dl div {
    display: flex;
    flex-direction: column-reverse;
    gap: 4px;
    padding: 0 clamp(20px, 3vw, 48px);
    border-left: 1px solid #d5dfed;
  }
  dl div:first-child {
    padding-left: 0;
    border: none;
  }
  dt,
  .labels,
  footer {
    font-size: 14px;
    color: #596476;
  }
  dd {
    font-size: 30px;
    letter-spacing: -0.05em;
    line-height: 1.1;
    font-weight: 560;
  }
  section.sheet {
    position: relative;
    margin-top: -16px;
    padding: 0 clamp(20px, 3vw, 38px);
  }
  .tools {
    justify-content: space-between;
    gap: 14px;
    padding: 26px 0;
    flex-wrap: wrap;
  }
  nav {
    background: #f1f3f7;
    padding: 4px;
    border-radius: 99px;
    color: #566071;
    font-weight: 530;
    font-size: 14px;
  }
  nav a {
    padding: 10px 18px;
    border-radius: 99px;
  }
  nav a[aria-current] {
    background: white;
    color: #121318;
    box-shadow: 0 2px 6px #19395716;
  }
  form {
    position: relative;
    width: min(100%, 328px);
  }
  .box {
    padding: 12px 16px 12px 44px;
    border-radius: 99px;
    font-size: 15px;
  }
  form button,
  .remove,
  .notice button {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    color: #687484;
    border-radius: 50%;
    flex: none;
  }
  form button {
    position: absolute;
    left: 2px;
  }
  .gridrow {
    display: grid;
    align-items: center;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.65fr) 130px;
    gap: 5%;
  }
  .labels {
    padding: 8px 0 14px;
    font-weight: 500;
  }
  .labels span:last-child {
    text-align: right;
    padding-right: 24px;
  }
  article,
  footer {
    border-top: 1px solid #eaeef3;
    padding: 18px 0;
  }
  h2 {
    gap: 12px;
    font-size: 16px;
    letter-spacing: -0.025em;
    font-weight: 580;
    line-height: 1.4;
  }
  small {
    font-size: 12px;
    color: #34588c;
    gap: 4px;
    letter-spacing: 0;
    margin-top: 3px;
  }
  small :global(svg.lucide) {
    width: 14px;
    height: 14px;
  }
  .red,
  .remove:hover {
    color: #b11d3c;
  }
  .remove:hover {
    background: #fff0f2;
  }
  .site {
    gap: 10px;
    font-size: 15px;
    font-weight: 510;
  }
  .site + .site {
    border-top: 1px solid #eff2f6;
  }
  .site a {
    gap: 4px;
  }
  .site a:hover {
    color: #254b86;
  }
  .site a :global(svg) {
    color: #72839c;
  }
  .state {
    flex: none;
    margin-left: auto;
    font-size: 12px;
    padding: 4px 10px;
    border-radius: 30px;
    background: #f1f3f7;
    color: #566071;
  }
  .live,
  .notice {
    background: #ddf7eb;
    color: #106347;
  }
  .notice {
    padding-left: 16px;
    gap: 8px;
    font-size: 14px;
    border-radius: 16px;
  }
  footer span {
    margin-right: auto;
  }
  .notice button {
    margin: 0 0 0 auto;
  }
  .action {
    text-align: right;
  }
  .action button {
    font-size: 14px;
    padding: 0 15px;
  }
  .danger {
    background: #bd2342;
  }
  dialog {
    overflow-wrap: anywhere;
  }
  dialog h2 {
    display: block;
    font-size: 26px;
    letter-spacing: -0.045em;
  }
  footer {
    gap: 12px;
  }
  .empty {
    display: grid;
    justify-items: center;
    gap: 22px;
    padding: 30px 0 54px;
  }
  @media (max-width: 900px) {
    .overview img {
      right: 1%;
      width: 164px;
    }
    .gridrow {
      gap: 3%;
    }
  }
  @media (max-width: 740px) {
    main {
      margin-top: 6px;
    }
    header .btn {
      font-size: 13px;
      padding: 0 12px;
      gap: 5px;
    }
    .overview img,
    .labels {
      display: none;
    }
    .overview:before {
      opacity: 0.35;
    }
    dl {
      justify-content: space-between;
      margin-top: 24px;
    }
    dl div {
      padding: 0;
      border: none;
    }
    dt {
      font-size: 12px;
    }
    dd {
      font-size: 24px;
    }
    .tools {
      padding: 18px 0;
    }
    nav,
    form {
      width: 100%;
    }
    nav a {
      flex: 1;
      text-align: center;
      padding: 10px 4px;
    }
    article.gridrow {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 12px;
    }
    .pages {
      grid-area: 2/1/3/3;
    }
    .site {
      gap: 6px;
      font-size: 14px;
    }
    .remove {
      margin-right: -10px;
    }
    h2 {
      font-size: 15px;
      gap: 8px;
    }
    .action button {
      padding: 0 11px;
      font-size: 13px;
      gap: 5px;
    }
  }
  @media (max-width: 380px) {
    .action :global(svg) {
      display: none;
    }
    h1 {
      font-size: 29px;
    }
    section.sheet {
      padding: 0 15px;
    }
  }
</style>
