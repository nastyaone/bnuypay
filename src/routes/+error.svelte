<script lang="ts">
  import { page } from "$app/state";
  import Brand from "#lib/Brand.svelte";
  import { hop } from "#lib/hop";
</script>

<div class="sky">
  <header class="top"><Brand /></header>
  <main class="text-center mt-36 reveal">
    <img src="/bnuy.webp" class="size-36 mx-auto mb-6" alt="" {@attach hop()} />
    <h1>
      {page.status === 404
        ? "This page isn’t public."
        : "Something went wrong."}
    </h1>
    <a class="btn mt-8" href="/">Go home</a>
  </main>
</div>
