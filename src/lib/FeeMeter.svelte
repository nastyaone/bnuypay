<script lang="ts">
  import type { FeeLevel } from "./fees";
  let { level }: { level: FeeLevel } = $props();
</script>

<span class="fee" data-level={level}>
  <span class="meter" aria-hidden="true"><i></i><i></i><i></i></span>
  <span class="sr-only">Typical network fee </span>{level}
</span>

<style>
  .fee {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    color: var(--fade, #4c5667);
    font-size: 12px;
    line-height: 1.4;
    font-weight: 520;
    margin-left: auto;
    min-width: 76px;
  }
  .meter {
    display: inline-flex;
    align-items: end;
    gap: 2px;
    height: 14px;
  }
  i {
    width: 4px;
    height: 6px;
    border-radius: 2px;
    background: var(--line, #e1e6ee);
    transition: background 0.22s;
  }
  i:nth-child(2) {
    height: 10px;
  }
  i:last-child {
    height: 14px;
  }
  [data-level="Low"] i:first-child {
    background: #16a073;
  }
  [data-level="Medium"] i:not(:last-child) {
    background: #dc921f;
  }
  [data-level="High"] i {
    background: #e0615a;
  }
  [data-level="Varies"] i {
    background: #71809a;
  }
  [data-level="Varies"] i:first-child {
    opacity: 0.45;
  }
  [data-level="Varies"] i:nth-child(2) {
    opacity: 0.7;
  }
</style>
