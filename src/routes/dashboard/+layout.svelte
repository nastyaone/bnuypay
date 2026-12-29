<script lang="ts">
  import { page } from "$app/state";
  import { PanelsTopLeft, UserRound, Shield } from "@lucide/svelte";
  import Brand from "#lib/Brand.svelte";
  import type { LayoutProps } from "./$types";

  let { children, data }: LayoutProps = $props();
  const account = $derived(page.route.id === "/dashboard/account");
  const selected = $derived(page.url.searchParams.get("page"));
  const query = $derived(
    selected ? "?page=" + encodeURIComponent(selected) : "",
  );
</script>

<svelte:head>
  <meta name="robots" content="noindex" />
</svelte:head>
<div class="dash">
  <header>
    <Brand />
    <nav aria-label="Main navigation">
      <a
        href={"/dashboard" + query}
        aria-current={!account ? "page" : undefined}
      >
        <PanelsTopLeft />{data.isAdmin ? "My pages" : "My page"}
      </a>
      <a
        href={"/dashboard/account" + query}
        aria-current={account ? "page" : undefined}
        data-sveltekit-preload-data="false"
      >
        <UserRound />Account
      </a>
      {#if data.isAdmin}<a href="/admin"><Shield />Admin</a>{/if}
    </nav>
  </header>
  {@render children()}
</div>

<style>
  .dash {
    min-height: 100svh;
    background: linear-gradient(180deg, #eff5fe, #f7f8fa min(550px, 70svh));
    overflow-wrap: anywhere;
  }
  header {
    margin: 0 auto;
    width: min(1120px, 92%);
    padding: 26px 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 1px solid #dfe7f1;
  }
  nav,
  nav a {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  nav a {
    min-height: 44px;
    padding: 0 16px;
    font-size: 15px;
    font-weight: 550;
    color: #515e72;
    border-radius: 99px;
    justify-content: center;
  }
  nav a:hover {
    background: #ffffff85;
  }
  nav a[aria-current] {
    color: #121318;
    background: white;
    box-shadow:
      0 2px 6px #1939570e,
      0 0 0 1px #1623420a;
  }
  @media (max-width: 640px) {
    header {
      padding: 14px 0;
    }
    nav {
      gap: 2px;
    }
    nav a {
      font-size: 14px;
      padding: 0 11px;
    }
    nav a :global(svg) {
      display: none;
    }
  }
  @media (max-width: 460px) {
    header:has(nav a:nth-child(3)) {
      flex-direction: column;
      gap: 4px;
    }
    nav:has(a:nth-child(3)) {
      width: 100%;
      justify-content: space-around;
    }
    nav:has(a:nth-child(3)) a {
      flex: 1;
    }
  }
  @media (max-width: 360px) {
    header {
      flex-direction: column;
      gap: 4px;
    }
    nav {
      width: 100%;
    }
    nav a {
      flex: 1;
    }
  }
</style>
