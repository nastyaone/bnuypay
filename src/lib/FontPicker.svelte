<script lang="ts">
  import { Check, ChevronRight, X } from "@lucide/svelte";
  import { typefaces, fontFamily, backgroundFor, type Profile } from "./pay";
  let {
    p,
    onchange,
  }: { p: Profile; onchange: (id: string, ui: boolean) => void } = $props();
  let dialog: HTMLDialogElement;
  let selected = $state("Grotesk"),
    ui = $state(false),
    sample = $state("");
  let current = $derived(typefaces.find((f) => f.id === p.font));
  let theme = $derived(backgroundFor(p));
  function show() {
    selected = p.font;
    ui = !!p.uiFont;
    sample = p.name;
    dialog.showModal();
  }
</script>

<button class="launcher" onclick={show} aria-label="Choose font">
  <span class="glyph" style:font-family={fontFamily(p.font)}>Aa</span>
  <span
    >{current?.name}<small>{p.uiFont ? "Full UI" : "Upper text only"}</small
    ></span
  ><ChevronRight />
</button>
<dialog bind:this={dialog} aria-label="Choose font">
  <header>
    <h2>Choose font</h2>
    <button class="icon" aria-label="Close" onclick={() => dialog.close()}
      ><X /></button
    >
  </header>
  <div
    class="sample"
    style:background-image={theme.gradient
      ? theme.backgroundImage
      : `linear-gradient(${theme.base}cc,${theme.base}66),${theme.backgroundImage}`}
    style:color={theme.ink}
  >
    <input
      aria-label="Preview text"
      maxlength="32"
      placeholder="Type a preview"
      bind:value={sample}
      style:font-family={fontFamily(selected)}
    />
    <span style:font-family={ui ? fontFamily(selected) : undefined}
      >Send payment · $25.00</span
    >
  </div>
  <div class="list">
    {#each typefaces as font}
      <button
        aria-pressed={selected === font.id}
        style:font-family={fontFamily(font.id)}
        onclick={() => (selected = font.id)}
      >
        {font.name}{#if selected === font.id}<Check />{/if}
      </button>
    {/each}
  </div>
  <div class="scope" role="group" aria-label="Apply font to">
    <button aria-pressed={!ui} onclick={() => (ui = false)}
      >Upper text only</button
    >
    <button aria-pressed={ui} onclick={() => (ui = true)}>Full UI</button>
  </div>
  <button
    class="btn w-full"
    onclick={() => {
      onchange(selected, ui);
      dialog.close();
    }}>Apply font</button
  >
</dialog>

<style>
  .launcher,
  header,
  .scope,
  .list button {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .launcher {
    width: 100%;
    border-radius: 20px;
    box-shadow: inset 0 0 0 1px #e1e5eb;
    text-align: left;
    gap: 14px;
    padding: 12px 18px 12px 12px;
    font-weight: 550;
    font-size: 15px;
  }
  .launcher:hover,
  .list button:hover {
    background: #f6f7fa;
  }
  .glyph {
    background: #eff2f7;
    font-size: 28px;
    letter-spacing: -0.05em;
    border-radius: 13px;
    width: 54px;
    height: 50px;
    display: grid;
    place-items: center;
  }
  .launcher span:nth-child(2) {
    flex: 1;
  }
  small {
    display: block;
    color: #606978;
    font-weight: 450;
    margin-top: 3px;
  }
  dialog {
    background: white;
    color: #13151a;
    width: 510px;
    max-width: 94vw;
    border-radius: 30px;
    padding: 24px;
    max-height: 92dvh;
  }
  header {
    margin-bottom: 16px;
  }
  h2 {
    font-size: 24px;
  }
  .sample {
    background-size: cover;
    background-position: center 70%;
    border-radius: 18px;
    padding: 24px 12px;
    text-align: center;
    font-size: 14px;
  }
  input {
    display: block;
    width: 100%;
    font-size: 36px;
    font-weight: 550;
    letter-spacing: -0.045em;
    text-align: center;
    margin-bottom: 4px;
  }
  .list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
    margin-top: 16px;
  }
  .list button {
    min-height: 50px;
    border-radius: 14px;
    padding: 6px 12px;
    box-shadow: inset 0 0 0 1px #e4e6ed;
    font-size: 17px;
    font-weight: 550;
    text-align: left;
    line-height: 1.15;
  }
  .list button[aria-pressed="true"] {
    box-shadow: inset 0 0 0 1.8px #16181d;
    background: #f4f6fa;
  }
  .scope {
    margin: 16px 0;
    padding: 4px;
    background: #f0f2f5;
    border-radius: 26px;
    font-size: 14px;
    font-weight: 550;
    color: #596375;
  }
  .scope button {
    flex: 1;
    min-height: 40px;
    border-radius: 22px;
  }
  .scope button[aria-pressed="true"] {
    color: #121318;
    background: white;
    box-shadow: 0 1px 5px #1c253020;
  }
  @media (max-width: 480px) {
    dialog {
      padding: 16px;
    }
    .list button {
      font-size: 14px;
      padding: 6px 8px;
    }
    .list :global(svg) {
      width: 14px;
    }
  }
</style>
