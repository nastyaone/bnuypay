<script lang="ts">
  import Landing from "#lib/Landing.svelte";
  import PublicPayment from "#lib/PublicPayment.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

{#if data.homepageProfile}
  <PublicPayment profile={data.homepageProfile} origin={data.origin} />
{:else}
  <Landing />
{/if}
