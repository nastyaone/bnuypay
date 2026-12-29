<script lang="ts">
  import { page } from "$app/state";
  import {
    ArrowRight,
    Fingerprint,
    ArrowLeft,
    Eye,
    EyeOff,
  } from "@lucide/svelte";
  import Brand from "./Brand.svelte";
  import ModelBunny from "./ModelBunny.svelte";
  import Verify from "./Verify.svelte";
  import { post } from "./pay";
  let { signup = false } = $props();
  let username = $state(""),
    password = $state(""),
    verifying = $state(false),
    busy = $state(false),
    visible = $state(false),
    error = $state("");
  let slug = $derived(page.url.searchParams.get("slug") || "");
  async function send(token: string) {
    busy = true;
    try {
      const r = await post(signup ? "signup" : "login", {
        username,
        password,
        slug,
        token,
      });
      location.assign("/dashboard" + (r.lost ? "?lost=1" : ""));
    } catch (e) {
      verifying = false;
      error = (e as Error).message;
      busy = false;
    }
  }
  async function pass() {
    busy = true;
    error = "";
    try {
      const { client } = await import("./client");
      const result = await client.signIn.passkey();
      if (result.error) throw Error();
      location.assign("/dashboard");
    } catch {
      error = "Passkey sign-in was cancelled or unavailable.";
      busy = false;
    }
  }
</script>

<div class="sky">
  <header class="top">
    <Brand />{#if signup || page.data.signups}<a
        class="soft"
        href={signup ? "/login" : "/signup"}
      >
        {signup ? "Log in" : "Claim a link"}
      </a>{/if}
  </header>
  <main class="px-4 py-8">
    <div class="sheet mx-auto max-w-[430px] reveal">
      {#key verifying}
        <div class="reveal grid gap-5">
          <div class="mascot">
            <ModelBunny pose={signup ? "Waving" : "Sitting"} />
          </div>
          {#if verifying}
            <h2 class="text-center">One quick check</h2>
            <p class="text-center muted">
              {busy
                ? "Checking your details…"
                : "Complete verification to continue."}
            </p>
            <Verify action={signup ? "signup" : "login"} done={send} />
            <button
              class="flex items-center justify-center gap-2 min-h-11"
              disabled={busy}
              onclick={() => (verifying = false)}
            >
              <ArrowLeft /> Back
            </button>
          {:else}
            <div class="text-center">
              <h2>{signup ? "Create your account" : "Welcome back"}</h2>
              <p class="muted mt-2">
                {signup
                  ? page.data.host + "/" + slug
                  : "Log in to manage your payment page."}
              </p>
            </div>
            <form
              class="grid gap-4"
              onsubmit={(e) => {
                e.preventDefault();
                error = "";
                if (page.data.siteKey) verifying = true;
                else void send("");
              }}
            >
              <label class="field">
                Username<input
                  required
                  autocomplete="username"
                  autocapitalize="off"
                  bind:value={username}
                  pattern={"[a-zA-Z0-9_\\-]{3,32}"}
                  title={signup
                    ? "3–32 letters, numbers, underscores or hyphens"
                    : undefined}
                />
              </label>
              <label class="field">
                Password
                <div class="relative">
                  <input
                    style="padding-right:48px"
                    type={visible ? "text" : "password"}
                    required
                    minlength="10"
                    maxlength="128"
                    placeholder={signup ? "At least 10 characters" : ""}
                    autocomplete={signup ? "new-password" : "current-password"}
                    bind:value={password}
                  /><button
                    type="button"
                    aria-label="Toggle password"
                    class="absolute right-0 top-0 h-full w-12 grid place-items-center"
                    onclick={() => (visible = !visible)}
                  >
                    {#if visible}<EyeOff />{:else}<Eye />{/if}
                  </button>
                </div>
              </label>
              {#if signup}<p class="muted">
                  Publish within 24 hours to keep your link.
                </p>{/if}
              {#if error}<p class="error" role="alert">{error}</p>{/if}
              <button class="btn min-h-12" disabled={busy}>
                {signup ? "Create account & claim" : "Continue"}<ArrowRight />
              </button>
            </form>
            {#if !signup}<button class="soft" disabled={busy} onclick={pass}>
                <Fingerprint />Log in with a passkey
              </button>{/if}
          {/if}
        </div>
      {/key}
    </div>
  </main>
</div>

<style>
  main {
    display: grid;
    align-items: center;
    min-height: calc(100svh - 145px);
  }
  .sheet {
    width: 100%;
  }
  .mascot {
    width: 96px;
    height: 96px;
    margin: 0 auto;
    filter: drop-shadow(0 10px 10px #33579820) drop-shadow(0 1px 2px #29449312);
  }
</style>
