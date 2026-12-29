<script lang="ts">
  import { enhance } from "$app/forms";
  import { ArrowLeft, ArrowUpRight, Check } from "@lucide/svelte";
  import { hop } from "#lib/hop";
  import { onMount } from "svelte";
  import Brand from "#lib/Brand.svelte";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  let ready = $state(false);
  onMount(() => {
    ready = true;
  });
  let saving = $state(false);
  let chosen = $derived(data.selected);
  const active = $derived(
    data.pages.find((page) => page.slug === data.selected),
  );
</script>

<svelte:head>
  <title>Self-hosting • Bnuy Pay</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="instance">
  <header class="top">
    <Brand />
    <a class="btn" href="/admin"><ArrowLeft /> Admin</a>
  </header>

  <main class="reveal">
    <div class="heading" data-enter>
      <img
        src="/bunny-waving.webp"
        alt=""
        width="84"
        height="84"
        {@attach hop()}
      />
      <div>
        <h1>Self-hosting</h1>
        <p>{data.origin}</p>
      </div>
      <a class="soft" href="/" target="_blank" rel="noopener"
        >Open homepage <ArrowUpRight /></a
      >
    </div>

    <div class="panels">
      <section class="sheet" aria-labelledby="homepage-heading">
        <h2 id="homepage-heading">Homepage</h2>

        <form
          method="POST"
          {@attach enhance(() => {
            saving = true;
            return async ({ update }) => {
              try {
                await update({ reset: false });
              } finally {
                saving = false;
              }
            };
          })}
        >
          <label class="field">
            Show visitors
            <select
              name="homepage"
              bind:value={chosen}
              disabled={saving}
              aria-describedby="homepage-help"
            >
              <option value="">Bnuy Pay landing page</option>
              {#if data.selected && !active}
                <option value={data.selected} disabled
                  >/{data.selected} (unavailable)</option
                >
              {/if}
              {#if data.pages.length}
                <optgroup label="Published payment pages">
                  {#each data.pages as page (page.slug)}
                    <option value={page.slug}
                      >{page.name || page.slug} · /{page.slug}</option
                    >
                  {/each}
                </optgroup>
              {/if}
            </select>
          </label>
          <p class="muted help" id="homepage-help">
            {#if chosen && data.pages.some((page) => page.slug === chosen)}
              The original link stays active at <a
                href="/{chosen}"
                target="_blank"
                rel="noopener">{data.origin}/{chosen}</a
              >.
            {:else if data.pages.length}
              Choose the Bnuy Pay landing page or a published payment page.
            {:else}
              Publish a payment page to use it as your homepage.
            {/if}
          </p>
          {#if data.selected && !active}
            <p class="error mt-2">
              /{data.selected} is unavailable. Visitors see the Bnuy Pay landing page.
            </p>
          {/if}
          <div class="actions">
            <button
              type="submit"
              class="btn"
              disabled={saving || (ready && chosen === data.selected)}
            >
              {saving ? "Saving…" : "Save homepage"}
            </button>
            {#if !saving && form?.message}
              <span class="error" role="alert">{form.message}</span>
            {:else if !saving && form?.saved && chosen === data.selected}
              <span class="saved" role="status"><Check /> Homepage saved</span>
            {:else if !saving && chosen !== data.selected}
              <span class="muted" role="status">Unsaved changes</span>
            {/if}
          </div>
        </form>
      </section>

      <aside class="sheet" aria-labelledby="instance-heading">
        <h2 id="instance-heading">Instance details</h2>
        <dl>
          <div>
            <dt>Live homepage</dt>
            <dd>
              {active
                ? active.name || "/" + active.slug
                : "Bnuy Pay landing page"}
            </dd>
          </div>
          <div>
            <dt>Public signups</dt>
            <dd>{data.signups ? "Open" : "Closed"}</dd>
          </div>
        </dl>
      </aside>
    </div>
  </main>
</div>

<style>
  .instance {
    min-height: 100svh;
    background: linear-gradient(#eff5fe, #f7f8fa 560px);
    overflow-wrap: anywhere;
  }
  main {
    width: min(1120px, 92%);
    margin: 36px auto 0;
    padding-bottom: 60px;
  }
  .heading,
  .actions,
  .saved {
    display: flex;
    align-items: center;
  }
  .heading {
    gap: 20px;
    margin-bottom: 32px;
  }
  .heading img {
    flex: none;
    object-fit: contain;
    filter: drop-shadow(0 6px 6px #1939571a);
  }
  .heading p {
    margin-top: 5px;
    font-weight: 500;
    color: #526179;
  }
  .heading .soft {
    margin-left: auto;
    background: white;
    box-shadow: inset 0 0 0 1px #dce3ed;
  }
  .panels {
    display: grid;
    grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
    gap: 22px;
    align-items: start;
  }
  h2 {
    font-size: 25px;
  }
  form {
    margin-top: 24px;
  }
  .help {
    margin-top: 10px;
  }
  .help a {
    color: #315891;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .actions {
    flex-wrap: wrap;
    gap: 14px;
    margin-top: 24px;
  }
  .saved {
    gap: 6px;
    color: #276247;
    font-size: 14px;
  }
  dl {
    margin-top: 8px;
  }
  dl div {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 4px 12px;
    padding: 18px 0;
    font-size: 15px;
  }
  dl div + div {
    border-top: 1px solid #e8edf4;
    padding-bottom: 0;
  }
  dt {
    color: #626976;
  }
  dd {
    font-weight: 550;
  }
  @media (max-width: 820px) {
    .panels {
      grid-template-columns: minmax(0, 1fr);
      gap: 16px;
    }
  }
  @media (max-width: 600px) {
    main {
      margin-top: 16px;
    }
    .heading {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 16px;
      margin-bottom: 20px;
    }
    .heading img {
      width: 64px;
      height: 64px;
    }
    .heading p {
      font-size: 14px;
    }
    .heading .soft {
      grid-column: 1/-1;
      margin: 0;
    }
    .actions {
      justify-content: center;
    }
    .actions button {
      width: 100%;
    }
  }
</style>
