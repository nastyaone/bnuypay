<script lang="ts">
  import { untrack } from "svelte";
  import {
    hasPendingMotion,
    isRollableAmount,
    mod10,
    reconcileSlots,
    stepSlots,
    type RollSlot,
  } from "./amount-roll";

  const DRUM = ["9", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

  let {
    value = $bindable(),
    fiat,
    disabled,
  }: { value: string; fiat: string; disabled: boolean } = $props();

  let box: HTMLSpanElement;
  let digitProbe: HTMLSpanElement;
  let dotProbe: HTMLSpanElement;

  let previous = untrack(() => value);
  let slots = $state<RollSlot[]>([]);
  let rolling = $state(false);
  let digitWidth = $state(0);
  let dotWidth = $state(0);
  let rollingWidth = $derived(
    slots.reduce(
      (sum, slot) =>
        sum + (slot.kind === "dot" ? dotWidth : digitWidth) * slot.presence,
      0,
    ),
  );

  let raf = 0;
  let lastTime = 0;

  function stopRoll() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    rolling = false;
    slots = [];
  }

  function measureMetrics(): {
    digit: number;
    dot: number;
    maxWidth: number;
  } {
    const digit = digitProbe?.getBoundingClientRect().width || 0;
    const dot = dotProbe?.getBoundingClientRect().width || 0;
    const parentWidth = box?.parentElement?.clientWidth || 0;
    return { digit, dot, maxWidth: parentWidth * 0.65 };
  }

  function fitsWithinMax(
    text: string,
    digit: number,
    dot: number,
    maxWidth: number,
  ): boolean {
    if (!maxWidth || !digit) return true;
    let total = 0;
    for (const ch of text) total += ch === "." ? dot : digit;
    return total <= maxWidth - 2;
  }

  function tickFrame(now: number) {
    const dt = lastTime ? (now - lastTime) / 1000 : 1 / 60;
    lastTime = now;
    const stepped = stepSlots(slots, dt);
    slots = stepped.slots;
    if (stepped.settled) {
      raf = 0;
      rolling = false;
      slots = [];
      return;
    }
    raf = requestAnimationFrame(tickFrame);
  }

  function ensureRunning() {
    if (raf) return;
    lastTime = performance.now();
    raf = requestAnimationFrame(tickFrame);
  }

  $effect(() => {
    const nextValue = value;
    const isDisabled = disabled;

    if (isDisabled) {
      previous = nextValue;
      untrack(() => stopRoll());
      return;
    }

    if (nextValue === previous) return;
    const fromValue = previous;
    previous = nextValue;

    if (
      !isRollableAmount(nextValue) ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      untrack(() => stopRoll());
      return;
    }

    const { digit, dot, maxWidth } = measureMetrics();
    if (!fitsWithinMax(nextValue, digit, dot, maxWidth)) {
      untrack(() => stopRoll());
      return;
    }

    digitWidth = digit;
    dotWidth = dot;

    untrack(() => {
      const seedFrom = fitsWithinMax(fromValue, digit, dot, maxWidth)
        ? fromValue
        : "";
      const nextSlots = reconcileSlots(slots, seedFrom, nextValue);
      if (!hasPendingMotion(nextSlots)) {
        stopRoll();
        return;
      }
      slots = nextSlots;
      rolling = true;
      ensureRunning();
    });
  });

  $effect(() => {
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  });
</script>

<span class="amount" bind:this={box}>
  <span class="probe" aria-hidden="true">
    <span bind:this={digitProbe}>0</span><span bind:this={dotProbe}>.</span>
  </span>
  <span
    class="sizer"
    aria-hidden="true"
    style:width={rolling && rollingWidth ? `${rollingWidth}px` : undefined}
  >
    {#if rolling}&#8203;{:else}{value || "0"}{/if}
  </span>
  <input
    aria-label={"Amount in " + fiat}
    required
    maxlength="12"
    inputmode="decimal"
    placeholder="0"
    {disabled}
    class={{ rolling }}
    {value}
    oninput={(e) => {
      const field = e.currentTarget;
      if (field.value.includes(",")) {
        const caret = field.selectionStart;
        field.value = field.value.replace(",", ".");
        field.setSelectionRange(caret, caret);
      }
      value = field.value;
    }}
  />
  {#if rolling}
    <span class="wheels" aria-hidden="true">
      {#each slots as slot (slot.key)}
        <span
          class="wheel"
          style:width={digitWidth
            ? `${(slot.kind === "dot" ? dotWidth : digitWidth) * slot.presence}px`
            : undefined}
          style:opacity={slot.presence}
        >
          {#if slot.kind === "dot"}
            <span class="dot">.</span>
          {:else}
            <span
              class="strip"
              style:transform={`translate3d(0, ${-(mod10(slot.pos) + 1) * 1.1}em, 0)`}
            >
              {#each DRUM as digit}<span>{digit}</span>{/each}
            </span>
          {/if}
        </span>
      {/each}
    </span>
  {/if}
</span>

<style>
  .amount {
    position: relative;
    display: inline-block;
    min-width: 1ch;
    max-width: 65%;
    font-size: clamp(26px, 11cqw, 48px);
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.055em;
  }
  .probe {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
    white-space: pre;
    height: 0;
    overflow: hidden;
  }
  .sizer {
    display: block;
    min-width: 1ch;
    max-width: 100%;
    height: 1.1em;
    white-space: pre;
    overflow: clip;
    visibility: hidden;
    pointer-events: none;
  }
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    min-width: 1ch;
    text-align: center;
    outline: none;
    caret-color: var(--ink);
    background: transparent;
  }
  input.rolling {
    color: transparent;
    -webkit-text-fill-color: transparent;
  }
  .wheels {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    color: var(--ink);
    white-space: pre;
  }
  .wheel {
    display: inline-flex;
    justify-content: center;
    height: 1.1em;
    overflow: hidden;
    flex: none;
    mask-image: linear-gradient(transparent, black 14%, black 86%, transparent);
  }
  .dot {
    display: block;
    height: 1.1em;
    line-height: 1.1;
  }
  .strip {
    display: grid;
    will-change: transform;
  }
  .strip span {
    height: 1.1em;
    line-height: 1.1;
  }
</style>
