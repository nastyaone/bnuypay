<script lang="ts" generics="T extends string">
  import { tick } from "svelte";
  import { Check, ChevronDown } from "@lucide/svelte";

  let {
    label,
    options,
    value,
    onchange,
  }: {
    label: string;
    options: readonly T[];
    value: T;
    onchange: (value: T) => void;
  } = $props();

  const id = $props.id();
  let trigger: HTMLButtonElement;
  let menu = $state<HTMLDivElement>();
  let open = $state(false);
  let above = $state(false);

  function focusItem(index: number) {
    menu
      ?.querySelectorAll("button")
      [(index + options.length) % options.length]?.focus();
  }

  async function show(index = options.indexOf(value)) {
    const rect = trigger.getBoundingClientRect();
    above =
      window.innerHeight - rect.bottom < options.length * 40 + 24 &&
      rect.top > window.innerHeight - rect.bottom;
    open = true;
    await tick();
    if (open) focusItem(index);
  }

  function dismiss(event: Event) {
    if (
      open &&
      !event.composedPath().includes(trigger) &&
      (!menu || !event.composedPath().includes(menu))
    )
      open = false;
  }

  function close() {
    open = false;
    trigger.focus({ preventScroll: true });
  }

  function navigate(event: KeyboardEvent, index: number) {
    switch (event.key) {
      case "Escape":
        close();
        break;
      case "ArrowDown":
        focusItem(index + 1);
        break;
      case "ArrowUp":
        focusItem(index - 1);
        break;
      case "Home":
        focusItem(0);
        break;
      case "End":
        focusItem(options.length - 1);
        break;
      case "Tab":
        close();
        return;
      default: {
        if (event.key.length !== 1 || event.key === " ") return;
        const match = options.findIndex((item) =>
          item.toLowerCase().startsWith(event.key.toLowerCase()),
        );
        if (match < 0) return;
        focusItem(match);
      }
    }
    event.preventDefault();
  }
</script>

<svelte:window onpointerdown={dismiss} onfocusin={dismiss} />

<div class="choice-menu">
  <button
    bind:this={trigger}
    type="button"
    class="trigger"
    aria-label={label + ", " + value}
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls={open ? id : undefined}
    onclick={() => (open ? close() : show())}
    onkeydown={(event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      show(event.key === "ArrowDown" ? 0 : options.length - 1);
    }}
  >
    {value}<ChevronDown />
  </button>
  {#if open}
    <div
      bind:this={menu}
      {id}
      class={["options", { above }]}
      role="menu"
      aria-label={label}
    >
      {#each options as option, i}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={option === value}
          tabindex="-1"
          onkeydown={(event) => navigate(event, i)}
          onclick={() => {
            close();
            onchange(option);
          }}
        >
          {option}{#if option === value}<Check />{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .choice-menu {
    position: relative;
    font-size: 13px;
    font-weight: 510;
    color: #363e4b;
  }
  button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .trigger {
    min-height: 34px;
    padding: 0 10px 0 13px;
    border-radius: 18px;
    background: #f1f3f6;
  }
  .trigger[aria-expanded="true"] {
    background: #e7ebf0;
  }
  .choice-menu :global(svg.lucide) {
    width: 14px;
    height: 14px;
    stroke-width: 2;
  }
  .trigger[aria-expanded="true"] :global(svg) {
    rotate: 180deg;
  }
  .options {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 5;
    width: 138px;
    background: white;
    padding: 5px;
    border-radius: 16px;
    box-shadow:
      0 0 0 1px #1724380c,
      0 8px 26px #1724381c;
  }
  .above {
    top: auto;
    bottom: calc(100% + 6px);
  }
  .options button {
    width: 100%;
    min-height: 40px;
    padding: 0 10px;
    border-radius: 11px;
  }
  .options button:is(:hover, :focus-visible) {
    transform: none;
    background: #f1f3f6;
    outline-offset: -2px;
  }
  .options button[aria-checked="true"] {
    color: #121621;
    font-weight: 600;
  }
</style>
