<script lang="ts">
  import Brand from "#lib/Brand.svelte";
  import Claim from "#lib/Claim.svelte";
  import Bunny from "#lib/Bunny.svelte";
  import SocialIcon from "#lib/SocialIcon.svelte";
  import { coins, assets } from "#lib/pay";
  import { ArrowUpRight, X, Link2, Wallet, Send } from "@lucide/svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props(),
    dialog: HTMLDialogElement,
    privacy = $state(false);
  function show(flag = false) {
    privacy = flag;
    dialog.showModal();
  }
</script>

<div class="sky home">
  <a href="#claim" class="sr-only focus:not-sr-only">Skip to claim</a>
  <header class="top reveal">
    <Brand />
    <nav class="flex items-center gap-4 sm:gap-8">
      {#if data.signups || data.user}<button class="how" onclick={() => show()}
          >How it works</button
        >{/if}<a class="btn" href={data.user ? "/dashboard" : "/login"}>
        {data.user
          ? data.isAdmin
            ? "My pages"
            : "My page"
          : "Log in"}<ArrowUpRight />
      </a>
    </nav>
  </header>
  <main>
    <section class="hero" data-enter>
      <Bunny />
      <h1>
        <span>Get</span> <span>paid</span> <span>in</span> <span>crypto.</span>
      </h1>
      <p class="reveal">One payment link for all your wallets.</p>
      <div id="claim" class="reveal">
        {#if !data.signups && !data.user}<p>
            Signups are closed.
          </p>{:else if data.ownsPage && !data.isAdmin}<a
            class="btn"
            href="/dashboard"
          >
            Manage my page <ArrowUpRight />
          </a>{:else}<Claim user={!!data.user} />{/if}
      </div>
      <div class="tokens">
        {#each coins as c, i}<img
            style:--index={i - (coins.length - 1) / 2}
            src={"/" + c + ".svg"}
            alt={c}
            title={assets[c][0]}
          />{/each}
      </div>
    </section>
  </main>
  <footer>
    <div class="footer-left">
      <span>© {new Date().getFullYear()} {data.host}</span
      >{#if data.githubLink}<a
          class="repo-link"
          href="https://github.com/nastyaone/bnuypay"
          target="_blank"
          rel="noreferrer"
          aria-label="GitHub"
          title="GitHub"
        >
          <SocialIcon kind="github" size={17} />
        </a>{/if}
    </div>
    <button onclick={() => show(true)}>Privacy</button>
  </footer>
</div>
<dialog bind:this={dialog} class="sheet">
  <div class="flex items-center justify-between mb-6">
    <h2>{privacy ? "Privacy" : "How it works"}</h2>
    <button class="icon" aria-label="Close" onclick={() => dialog.close()}>
      <X />
    </button>
  </div>
  {#if privacy}
    <div class="grid gap-4 muted">
      <p>
        Sign up with a username and password. Your login stays off your public
        page.
      </p>
      <p>
        Anyone with your link can see your profile and wallet addresses. Public
        blockchains can reveal transaction history.
      </p>
      <p>
        This site keeps account details, session cookies, page settings and
        payment history. Confirmed payments include your note. Keep personal
        details out of messages.
      </p>
      <p>
        Network providers may see payment addresses and transaction IDs.
        Lightning providers issue invoices. Monero verification sends your proof
        or transaction key to this site for a one-time check. Cloudflare may
        process connection data for verification.
      </p>
    </div>
  {:else}
    {#each [[Link2, "Pick your link", "Create an account to hold your name for 24 hours."], [Wallet, "Add your wallets", "Choose your layout, add receiving addresses and publish your page."], [Send, "Share it anywhere", "People choose a coin, scan a code or open a wallet, and pay you directly."]] as const as [Icon, title, desc]}
      <div class="flex gap-4 my-5">
        <div class="icon"><Icon /></div>
        <div>
          <h3>{title}</h3>
          <p class="muted mt-1">{desc}</p>
        </div>
      </div>
    {/each}
    <button
      class="btn w-full"
      onclick={() => {
        dialog.close();
        document.querySelector("input")?.focus();
      }}
    >
      Choose my link
    </button>
  {/if}
</dialog>

<style>
  .home {
    display: flex;
    flex-direction: column;
  }
  .how,
  footer button {
    min-height: 44px;
    font-weight: 510;
  }
  main {
    flex: 1;
    display: grid;
    place-items: center;
    padding: 30px 20px 60px;
  }
  .hero {
    text-align: center;
    width: min(100%, 850px);
    min-width: 0;
  }
  h1 {
    font-size: clamp(58px, 6.4vw, 98px);
    letter-spacing: -0.063em;
    line-height: 1.04;
    font-weight: 590;
    clip-path: inset(-25% -10% -18%);
  }
  h1 span {
    display: inline-block;
    transform-origin: center bottom;
    animation: title-rise 0.74s 0.16s cubic-bezier(0.16, 0.88, 0.25, 1.08) both;
  }
  h1 span:nth-child(2) {
    animation-delay: 0.22s;
  }
  h1 span:nth-child(3) {
    animation-delay: 0.28s;
  }
  h1 span:nth-child(4) {
    animation-delay: 0.34s;
  }
  @keyframes title-rise {
    from {
      opacity: 0;
      transform: perspective(450px) translateY(125%) rotateX(-62deg);
    }
  }
  .home::before {
    transform-origin: center bottom;
    animation: clouds 1.85s cubic-bezier(0.17, 0.72, 0.24, 1);
  }
  @keyframes clouds {
    from {
      transform: scale(1.25) translateY(12%);
      opacity: 0.25;
    }
  }
  .hero p {
    font-size: clamp(17px, 1.55vw, 23px);
    color: #545e6d;
    letter-spacing: -0.035em;
    margin: 15px auto 36px;
    animation-delay: 0.41s;
  }
  #claim {
    animation-delay: 0.5s;
  }
  .tokens {
    margin: 55px auto 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    --pitch: 43px;
  }
  .tokens img {
    width: 29px;
    border-radius: 50%;
    box-shadow: 0 2px 6px #19396412;
    animation: fan 0.72s cubic-bezier(0.2, 0.8, 0.24, 1.12) both;
    animation-delay: calc(0.54s + abs(var(--index)) * 45ms);
    transition: scale 0.3s ease;
  }
  @keyframes fan {
    from {
      opacity: 0;
      transform: translateX(calc(-1 * var(--index) * var(--pitch)))
        translateY(-20px) rotate(calc(-50deg * var(--index))) scale(0.45);
    }
    55% {
      opacity: 1;
    }
    to {
      transform: none;
    }
  }
  .tokens img:hover {
    scale: 1.22;
  }
  footer {
    padding: 10px clamp(22px, 4.2vw, 80px) 20px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 14px;
    color: #303f54;
  }
  .footer-left {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .repo-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 36px;
    min-height: 44px;
    color: inherit;
    opacity: 0.78;
  }
  .repo-link:hover {
    opacity: 1;
  }
  @media (max-width: 640px) {
    .how {
      font-size: 13px;
    }
    nav {
      gap: 12px;
    }
    .top .btn {
      font-size: 13px;
      padding: 0 14px;
      gap: 4px;
    }
    h1 {
      font-size: 10.2vw;
    }
    .hero p {
      font-size: 4.1vw;
      margin: 14px auto 28px;
    }
    .tokens {
      --pitch: 35px;
      gap: 10px;
    }
    .tokens img {
      width: 25px;
    }
    main {
      padding: 26px 16px 60px;
    }
  }
  @media (max-width: 360px) {
    .how {
      font-size: 12px;
    }
    nav {
      gap: 8px;
    }
    .top {
      padding: 12px;
    }
    .top .btn {
      padding: 0 10px;
    }
  }
</style>
