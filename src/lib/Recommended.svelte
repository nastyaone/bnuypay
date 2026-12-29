<script lang="ts">
  import { Star } from "@lucide/svelte";
  let { title }: { title?: string } = $props();
</script>

<span class="recommendation" {title}>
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
    font-size: 11px;
    font-weight: 600;
    line-height: 1.35;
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
