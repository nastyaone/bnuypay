<script lang="ts">
  import { page } from "$app/state";
  import Account from "#lib/Account.svelte";
  import Brand from "#lib/Brand.svelte";
  import Claim from "#lib/Claim.svelte";
</script>

{#if page.url.searchParams.get("slug")}
  <Account signup />
{:else}
  <div class="sky">
    <header class="top">
      <Brand />
      {#if page.data.user}
        <a class="soft" href="/dashboard">
          {page.data.isAdmin ? "My pages" : "My page"}
        </a>
      {:else}
        <a class="soft" href="/login">Log in</a>
      {/if}
    </header>
    <main class="sheet mx-auto mt-10 w-[92%] max-w-lg text-center">
      <h1 class="mb-6">Choose your link</h1>
      <Claim user={!!page.data.user} />
    </main>
  </div>
{/if}
