<script lang="ts">
  import { tick, onDestroy } from "svelte";
  import { invalidate } from "$app/navigation";
  import {
    Check,
    LogOut,
    Fingerprint,
    KeyRound,
    Monitor,
    Smartphone,
    ChevronDown,
    X,
  } from "@lucide/svelte";
  import { post } from "#lib/pay";
  import { hop } from "#lib/hop";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  let changing = $state(false),
    expanded = $state(false),
    busy = $state(false);
  let currentPassword = $state(""),
    newPassword = $state("");
  let notice = $state(""),
    error = $state("");
  let currentField = $state<HTMLInputElement>(),
    changeButton = $state<HTMLButtonElement>();
  let timer: ReturnType<typeof setTimeout>;
  onDestroy(() => clearTimeout(timer));
  // Group adjacent autosaves in the compact view. Expanding shows each recorded change.
  const activity = $derived.by(() => {
    const rows: { action: string; at: number; count: number }[] = [];
    for (const event of data.activity) {
      const previous = rows.at(-1);
      if (
        !expanded &&
        previous?.action === event.action &&
        Math.floor(previous.at / 60000) === Math.floor(event.at / 60000)
      ) {
        previous.count++;
      } else {
        rows.push({ ...event, count: 1 });
      }
    }
    return expanded ? rows : rows.slice(0, 5);
  });
  const stamp = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });

  async function togglePassword() {
    changing = !changing;
    currentPassword = newPassword = error = "";
    await tick();
    (changing ? currentField : changeButton)?.focus();
  }

  async function perform(task: () => Promise<void>, success: string) {
    if (busy) return;
    busy = true;
    notice = error = "";
    clearTimeout(timer);
    try {
      await task();
      if (!success) return;
      await invalidate("app:account");
      notice = success;
      timer = setTimeout(() => (notice = ""), 3500);
    } catch (e) {
      error =
        e instanceof Error
          ? e.message
          : "Something went wrong. Please try again.";
    } finally {
      busy = false;
    }
  }

  async function changePassword() {
    await perform(async () => {
      await post("change-password", { currentPassword, newPassword });
      await togglePassword();
    }, "Password changed. Other sessions closed.");
  }

  function addPasskey() {
    return perform(async () => {
      const { client } = await import("#lib/client");
      const result = await client.passkey.addPasskey({ name: "Bnuy Pay" });
      if (result.error)
        throw Error("Passkey setup was cancelled or unavailable.");
    }, "Passkey connected");
  }

  function removePasskey(id: string) {
    return perform(async () => {
      const { client } = await import("#lib/client");
      const response = await client.passkey.deletePasskey({ id });
      if (response.error) throw Error("Could not remove the passkey.");
    }, "Passkey removed");
  }

  function logout() {
    return perform(async () => {
      await post("auth/sign-out");
      location.assign("/");
    }, "");
  }
</script>

<svelte:head><title>Account • Bnuy Pay</title></svelte:head>
<main class="reveal">
  <div class="identity">
    <img
      src="/bunny-waving.webp"
      alt=""
      width="84"
      height="84"
      {@attach hop()}
    />
    <div>
      <h1>Account</h1>
      <p>@{data.user}</p>
    </div>
    <button class="soft logout" disabled={busy} onclick={logout}
      ><LogOut />Log out</button
    >
  </div>
  <div class="columns">
    <div class="stack">
      <section class="sheet">
        <h2>Sign-in methods</h2>
        <div class="method">
          <div class="item">
            <span class="symbol"><KeyRound /></span>
            <div class="description">
              <h3>Password</h3>
              <p>Log in with your username and password.</p>
            </div>
            <button
              class="soft"
              aria-expanded={changing}
              bind:this={changeButton}
              disabled={busy}
              onclick={togglePassword}
            >
              {changing ? "Cancel" : "Change password"}
            </button>
          </div>
          {#if changing}
            <form
              class="reveal"
              onsubmit={(e) => {
                e.preventDefault();
                void changePassword();
              }}
            >
              <input
                type="hidden"
                name="username"
                autocomplete="username"
                value={data.user}
              />
              <label class="field"
                >Current password
                <input
                  type="password"
                  bind:this={currentField}
                  autocomplete="current-password"
                  maxlength="128"
                  required
                  bind:value={currentPassword}
                />
              </label>
              <label class="field"
                >New password
                <input
                  type="password"
                  placeholder="At least 10 characters"
                  autocomplete="new-password"
                  minlength="10"
                  maxlength="128"
                  required
                  bind:value={newPassword}
                />
              </label>
              <p>Changing your password signs you out on other devices.</p>
              <button class="btn" disabled={busy}>Update password</button>
            </form>
          {/if}
        </div>
        <div class="method">
          <div class="item">
            <span class="symbol"><Fingerprint /></span>
            <div class="description">
              <h3>Passkeys <span class="optional">Optional</span></h3>
              <p>You can always use your password instead.</p>
            </div>
            <button class="soft" disabled={busy} onclick={addPasskey}
              >Add passkey</button
            >
          </div>
          {#each data.passkeys as key (key.id)}
            <div class="item key">
              <div class="description">
                <strong>{key.name || "Passkey"}</strong>
                <p>
                  Added <time datetime={key.createdAt}
                    >{stamp.format(new Date(key.createdAt))} UTC</time
                  >
                </p>
              </div>
              <button
                class="text-action"
                disabled={busy}
                onclick={() => removePasskey(key.id)}>Remove passkey</button
              >
            </div>
          {/each}
        </div>
      </section>
      <section class="sheet">
        <h2>Active sessions</h2>
        {#each data.sessions as session (session.id)}
          <div class="item device">
            <span class="symbol"
              >{#if session.device.mobile}<Smartphone />{:else}<Monitor
                />{/if}</span
            >
            <div class="description">
              <h3>{session.device.label}</h3>
              <p>
                Signed in <time datetime={session.createdAt}
                  >{stamp.format(new Date(session.createdAt))} UTC</time
                >
              </p>
            </div>
            {#if session.current}
              <span class="current">This session</span>
            {:else}
              <button
                class="soft"
                disabled={busy}
                onclick={() =>
                  perform(
                    () => post("revoke-session", { id: session.id }),
                    "Session closed",
                  )}>Sign out</button
              >
            {/if}
          </div>
        {/each}
      </section>
    </div>
    <section class="sheet activity">
      <h2>Recent activity</h2>
      <ol>
        {#each activity as event}
          <li>
            <strong
              >{event.action}{#if event.count > 1}
                <span class="optional">× {event.count}</span>{/if}</strong
            >
            <time datetime={new Date(event.at).toISOString()}
              >{stamp.format(event.at)} UTC</time
            >
          </li>
        {:else}
          <li>No recent activity.</li>
        {/each}
      </ol>
      {#if expanded || data.activity.length > activity.length}
        <button
          class="text-action more"
          aria-expanded={expanded}
          onclick={() => (expanded = !expanded)}
        >
          {expanded ? "Show less" : "Show more"}
          <ChevronDown />
        </button>
      {/if}
    </section>
  </div>
  {#if error}
    <div class="feedback failure reveal" role="alert">
      {error}<button
        class="icon"
        aria-label="Dismiss error"
        onclick={() => (error = "")}><X /></button
      >
    </div>
  {:else if notice}
    <div class="feedback reveal" role="status"><Check />{notice}</div>
  {/if}
</main>

<style>
  main {
    width: min(1120px, 92%);
    margin: 36px auto 0;
    padding-bottom: 64px;
  }
  .identity {
    display: flex;
    align-items: center;
    gap: 20px;
    margin-bottom: 32px;
  }
  .identity img {
    width: 84px;
    height: 84px;
    object-fit: contain;
    filter: drop-shadow(0 6px 6px #1939571a);
  }
  .identity p {
    margin-top: 5px;
    font-weight: 500;
    color: #526179;
  }
  .logout {
    margin-left: auto;
    background: #fff;
    box-shadow: inset 0 0 0 1px #dce3ed;
  }
  .columns,
  .stack {
    display: grid;
    gap: 22px;
    align-items: start;
    grid-template-columns: minmax(0, 1fr);
  }
  .columns {
    grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
  }
  h2 {
    font-size: 25px;
    margin-bottom: 6px;
  }
  h3,
  strong {
    font-weight: 570;
    letter-spacing: -0.025em;
  }
  h3 {
    font-size: 17px;
    line-height: 1.4;
  }
  section p,
  .activity time {
    font-size: 14px;
    color: #5f6979;
    margin-top: 4px;
    line-height: 1.45;
  }
  .item {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) auto;
    align-items: center;
    gap: 15px;
  }
  .method,
  .device {
    padding: 24px 0;
  }
  .method + .method,
  .device + .device {
    border-top: 1px solid #e8ebf1;
  }
  .method:last-child,
  .device:last-child {
    padding-bottom: 0;
  }
  .symbol {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 15px;
    background: #ecf3ff;
    color: #315891;
  }
  .symbol :global(svg) {
    width: 22px;
    height: 22px;
  }
  .optional,
  .current {
    font-size: 12px;
    font-weight: 550;
    letter-spacing: 0;
    border-radius: 99px;
    white-space: nowrap;
  }
  .optional {
    display: inline-block;
    vertical-align: middle;
    margin-left: 4px;
    padding: 3px 8px;
    background: #f0f3f8;
    color: #536073;
  }
  .current {
    padding: 6px 12px;
    color: #106347;
    background: #d7f4e7;
    justify-self: start;
  }
  form {
    display: grid;
    gap: 16px;
    margin: 20px 0 0 59px;
  }
  form p {
    margin: 0;
  }
  form button {
    justify-self: start;
  }
  .key {
    margin: 20px 0 0 59px;
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .text-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    font-weight: 550;
    min-height: 44px;
    color: #35547b;
    gap: 6px;
  }
  .key .text-action {
    color: #a8243a;
  }
  .activity ol {
    padding-top: 20px;
  }
  .activity li {
    position: relative;
    display: grid;
    padding: 0 0 22px 24px;
    font-size: 15px;
    line-height: 1.4;
  }
  .activity li:last-child {
    padding-bottom: 0;
  }
  .activity li::before {
    content: "";
    position: absolute;
    left: 0;
    top: 7px;
    background: #aebfd7;
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
  .activity li:first-child::before {
    background: #3a73c8;
    box-shadow: 0 0 0 4px #edf4ff;
  }
  .activity li:not(:last-child)::after {
    content: "";
    position: absolute;
    left: 3px;
    top: 20px;
    bottom: -2px;
    width: 2px;
    background: #e9eef5;
  }
  .more {
    margin: 15px 0 -10px 24px;
  }
  .more[aria-expanded="true"] :global(svg) {
    rotate: 180deg;
  }
  .feedback {
    position: fixed;
    z-index: 5;
    bottom: 24px;
    left: 50%;
    translate: -50%;
    display: flex;
    align-items: center;
    gap: 10px;
    width: max-content;
    max-width: 92vw;
    padding: 14px 20px;
    background: #17181b;
    color: white;
    font-size: 15px;
    border-radius: 24px;
    box-shadow: 0 10px 35px #0f27441a;
  }
  .failure {
    background: #8c2034;
    padding: 8px 8px 8px 20px;
  }
  .failure button {
    background: transparent;
    color: inherit;
  }
  @media (max-width: 950px) {
    .columns {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 640px) {
    main {
      margin-top: 24px;
    }
    .identity {
      gap: 12px;
      margin-bottom: 22px;
    }
    .identity img {
      width: 58px;
      height: 58px;
    }
    .identity h1 {
      font-size: 30px;
    }
    .identity p {
      font-size: 14px;
    }
    .logout {
      gap: 6px;
    }
    .columns,
    .stack {
      gap: 16px;
    }
    h2 {
      font-size: 23px;
    }
    .item {
      grid-template-columns: 40px minmax(0, 1fr);
      gap: 12px;
    }
    .item > :last-child {
      grid-column: 2;
      justify-self: start;
    }
    .symbol {
      width: 40px;
      height: 40px;
    }
    .method,
    .device {
      padding: 20px 0;
    }
    form,
    .key {
      margin-left: 0;
    }
    .key {
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
      padding-left: 52px;
    }
    .key > :last-child {
      grid-column: 1;
    }
  }
  @media (max-width: 370px) {
    .identity img {
      display: none;
    }
  }
</style>
