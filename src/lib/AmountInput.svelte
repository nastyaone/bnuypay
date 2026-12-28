<script lang="ts">
  import { untrack } from "svelte";
  let {
    value = $bindable(),
    fiat,
    disabled,
  }: { value: string; fiat: string; disabled: boolean } = $props();
  let input: HTMLInputElement;
  let previous = untrack(() => value);
  let roll = $state<{ columns: string[]; down: boolean } | null>(null);

  // Align by decimal place, so 9 → 10 and 1.2 → 1.25 keep the right wheels.
  function columns(from: string, to: string, down: boolean) {
    const shift = from.split(".")[0].length - to.split(".")[0].length;
    return [...to].map((digit, i) => {
      const old = from[i + shift];
      if (digit === "." || digit === old) return digit;
      const start = Number(old ?? 0);
      const direction = down ? -1 : 1;
      const distance = ((Number(digit) - start) * direction + 10) % 10;
      let strip = String(start);
      for (let j = 1; j <= (distance || 10); j++)
        strip += (start + direction * j + 10) % 10;
      return down ? [...strip].reverse().join("") : strip;
    });
  }

  $effect(() => {
    const from = previous;
    previous = value;
    roll = null;
    if (
      disabled ||
      !value ||
      value === from ||
      !/^\d+\.?\d*$/.test(value) ||
      !/^\d*\.?\d*$/.test(from) ||
      input.scrollWidth > input.clientWidth ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const down = Number(value) < Number(from);
    roll = { columns: columns(from, value, down), down };
    const timer = setTimeout(() => (roll = null), 460);
    return () => clearTimeout(timer);
  });
</script>

<span class="amount">
  <input
    bind:this={input}
    aria-label={"Amount in " + fiat}
    required
    maxlength="12"
    inputmode="decimal"
    placeholder="0"
    {disabled}
    class={{ rolling: !!roll }}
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
  {#if roll}
    {#key roll}
      <span class="wheels" aria-hidden="true">
        {#each roll.columns as strip, i}
          <span class="wheel">
            <span
              class={["strip", { down: roll.down }]}
              style:animation-duration={Math.min(
                430,
                230 + strip.length * 16 + i * 10,
              ) + "ms"}
            >
              {#each [...strip] as digit}<span>{digit}</span>{/each}
            </span>
          </span>
        {/each}
      </span>
    {/key}
  {/if}
</span>

<style>
  .amount {
    position: relative;
    min-width: 1ch;
    max-width: 65%;
    font-size: clamp(26px, 11cqw, 48px);
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.055em;
  }
  input {
    display: block;
    field-sizing: content;
    width: auto;
    min-width: 1ch;
    max-width: 100%;
    text-align: center;
    outline: none;
    caret-color: var(--ink);
  }
  input.rolling {
    color: transparent;
    -webkit-text-fill-color: transparent;
  }
  .wheels {
    position: absolute;
    inset: 0;
    display: flex;
    justify-content: center;
    pointer-events: none;
    color: var(--ink);
  }
  .wheel {
    height: 1.1em;
    overflow: hidden;
    mask-image: linear-gradient(transparent, black 14%, black 86%, transparent);
  }
  .strip {
    display: grid;
    animation: spin-up cubic-bezier(0.16, 0.72, 0.24, 1) both;
  }
  .strip.down {
    animation-name: spin-down;
  }
  .strip span {
    height: 1.1em;
  }
  @keyframes spin-up {
    to {
      transform: translateY(calc(1.1em - 100%));
    }
  }
  @keyframes spin-down {
    from {
      transform: translateY(calc(1.1em - 100%));
    }
  }
</style>
