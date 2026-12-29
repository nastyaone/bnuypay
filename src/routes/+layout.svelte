<script lang="ts">
  import "./app.css";
  import { page } from "$app/state";
  let { children } = $props();
</script>

<svelte:head>
  {#if page.status !== 200 || (page.route.id !== "/[slug]" && !page.data.homepageProfile)}
    <title>Bnuy Pay • Get paid in crypto</title><meta
      name="description"
      content="Create a personal payment link for crypto tips. Payments go directly to your wallet."
    /><meta property="og:title" content="Bnuy Pay" /><meta
      property="og:description"
      content="One link for your crypto wallets."
    /><meta property="og:image" content={page.url.origin + "/bnuy.webp"} /><meta
      name="twitter:card"
      content="summary"
    />
  {/if}
</svelte:head>
{#key page.url.pathname}{@render children()}{/key}
