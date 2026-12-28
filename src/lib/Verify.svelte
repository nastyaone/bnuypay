<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  let { action, done }: { action: string; done: (token: string) => void } =
    $props();
  let box = $state<HTMLDivElement>(),
    failed = $state(false);
  onMount(() => {
    if (!page.data.siteKey) return;
    let disposed = false,
      id: string;
    const w = window as any;
    function render() {
      if (disposed) return;
      id = w.turnstile.render(box, {
        sitekey: page.data.siteKey,
        action,
        callback: done,
        "error-callback": () => (failed = true),
        "expired-callback": () => w.turnstile.reset(id),
        size: "flexible",
      });
    }
    if (w.turnstile) render();
    else {
      const tag = document.createElement("script");
      tag.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      tag.onload = render;
      tag.onerror = () => (failed = true);
      document.head.append(tag);
    }
    return () => {
      disposed = true;
      if (id) w.turnstile.remove(id);
    };
  });
</script>

<div bind:this={box}></div>
{#if failed}<p class="error">
    Verification couldn’t load. Reload to try again.
  </p>{/if}
