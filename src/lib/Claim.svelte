<script lang="ts">
  import { page } from "$app/state";
  import { ArrowRight, LoaderCircle, Check } from "@lucide/svelte";
  import { post } from "./pay";
  let { user = false } = $props();
  let slug = $state(""),
    status = $state(""),
    shown = $state(false),
    busy = $state(false),
    offset = $state(0);
  let input: HTMLInputElement;
  $effect(() => {
    const s = slug;
    if (!s) {
      status = "";
      shown = false;
      return;
    }
    status = "checking";
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch("/api/available?slug=" + encodeURIComponent(s), {
          signal: ctrl.signal,
        });
        if (!r.ok) throw Error();
        const { free } = await r.json();
        if (slug === s) {
          status = free
            ? "free"
            : /^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/.test(s)
              ? "That link is taken or reserved."
              : "Use 2–32 letters, numbers or internal hyphens.";
          if (free) shown = true;
        }
      } catch {
        if (!ctrl.signal.aborted)
          status = "Couldn’t check your link. Try again.";
      }
    }, 1000);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  });
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (status !== "free" || busy) {
      input.focus();
      return;
    }
    busy = true;
    try {
      if (user) {
        await post("claim", { slug });
        location.assign("/dashboard?page=" + encodeURIComponent(slug));
      } else location.assign("/signup?slug=" + encodeURIComponent(slug));
    } catch (e) {
      status = (e as Error).message;
      busy = false;
    }
  }
</script>

<form onsubmit={submit} class="claim">
  <label>
    <span>{page.data.host}/</span><span class="entry">
      <span
        aria-hidden="true"
        class="letters"
        style:transform={"translateX(-" + offset + "px)"}
      >
        {#each [...slug] as letter}<b>{letter}</b>{/each}
      </span>
      <input
        aria-label="Your payment link"
        placeholder="yourname"
        autocomplete="off"
        spellcheck="false"
        maxlength="32"
        bind:this={input}
        value={slug}
        oninput={() => {
          slug = input.value.toLowerCase();
          input.value = slug;
          offset = input.scrollLeft;
        }}
        onscroll={() => (offset = input.scrollLeft)}
        readonly={busy}
      />
    </span>
  </label>
  <button
    class={["btn", { expanded: shown }]}
    aria-label="Claim link"
    disabled={(!!slug && status !== "free") || busy}
  >
    {#if shown}<span>
        Claim link
      </span>{/if}{#if status === "checking" || busy}<LoaderCircle
        class="animate-spin"
      />{:else}<ArrowRight />{/if}
  </button>
  <small aria-live="polite">
    {#if status === "free"}<Check /> Available{:else if status !== "checking"}{status}{/if}
  </small>
</form>

<style>
  .claim {
    position: relative;
    display: flex;
    align-items: center;
    width: min(100%, 510px);
    margin-inline: auto;
    padding: 8px 8px 8px 24px;
    border-radius: 99px;
    background: white;
    color: #121318;
    color-scheme: light;
    box-shadow:
      0 0 0 1px #17203812,
      0 3px 4px #13274b08,
      0 12px 32px #24497914;
    transition: box-shadow 0.35s;
  }
  .claim:focus-within {
    box-shadow:
      0 0 0 3px #8bb9fb55,
      0 14px 40px #24497920;
  }
  label {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    color: #121318;
    font-size: 22px;
    letter-spacing: -0.045em;
    font-weight: 520;
    cursor: text;
  }
  .entry {
    position: relative;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    margin-right: 6px;
    text-align: left;
  }
  input {
    position: relative;
    z-index: 0;
    display: block;
    width: 100%;
    background: transparent;
    color: transparent;
    -webkit-text-fill-color: transparent;
    caret-color: #191c21;
    outline: none;
  }
  input:-webkit-autofill {
    -webkit-text-fill-color: transparent;
    box-shadow: 0 0 0 100px white inset;
  }
  input::placeholder {
    color: #9ba1ab;
    -webkit-text-fill-color: #9ba1ab;
    opacity: 1;
  }
  .letters {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 1;
    color: #121318;
    white-space: pre;
    pointer-events: none;
  }
  input,
  .letters {
    font-kerning: none;
    font-variant-ligatures: none;
  }
  b {
    display: inline-block;
    font-weight: inherit;
    animation: appear 0.34s cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  button.btn {
    width: 50px;
    height: 50px;
    padding: 0;
    transition:
      width 0.38s cubic-bezier(0.25, 0.9, 0.3, 1),
      transform 0.25s;
  }
  button.btn.expanded {
    width: 142px;
  }
  button span {
    animation: appear 0.38s both;
  }
  button:disabled {
    background: #777d86;
    color: #fff;
    opacity: 0.75;
  }
  small {
    display: flex;
    gap: 5px;
    align-items: center;
    justify-content: center;
    position: absolute;
    top: calc(100% + 10px);
    left: 0;
    width: 100%;
    font-size: 14px;
    font-weight: 500;
    color: #304767;
  }
  @media (max-width: 540px) {
    label {
      font-size: 18px;
    }
    .claim {
      padding: 6px 6px 6px 16px;
    }
    button.btn {
      height: 44px;
      width: 44px;
    }
    button.btn.expanded {
      width: 108px;
      gap: 4px;
      font-size: 13px;
    }
  }
  @media (max-width: 370px) {
    label {
      font-size: 16px;
    }
    .claim {
      padding-left: 12px;
    }
    button.btn.expanded {
      width: 93px;
    }
  }
</style>
