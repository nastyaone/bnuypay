<script lang="ts">
  import { Star } from "@lucide/svelte";
</script>

<span
  class="recommendation"
  title="Recommended for small Bitcoin tips with a Lightning wallet"
>
  <Star fill="currentColor" aria-hidden="true" />Recommended
</span>

<style>
  .recommendation {
    display: inline-flex;
    white-space: nowrap;
    align-items: center;
    gap: 4px;
    padding: 3px 7px;
    background: #f0eaff;
    border-radius: 99px;
    color: #6935c1;
    font:
      600 11px/1.35 "Inter Variable",
      sans-serif;
    letter-spacing: -0.02em;
  }
  .recommendation :global(svg.lucide) {
    width: 11px;
    height: 11px;
  }
  :global(.payment.dark) .recommendation {
    background: #37295c;
    color: #d9c7ff;
  }
</style>
