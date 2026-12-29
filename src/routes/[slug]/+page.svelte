<script lang="ts">
  import PublicPayment from "#lib/PublicPayment.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

<PublicPayment profile={data.profile} origin={data.origin} />
