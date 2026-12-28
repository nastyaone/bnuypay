<script lang="ts">
  import { Heart } from "@lucide/svelte";
  import ModelBunny, { hopTiming, type Reaction } from "./ModelBunny.svelte";
  let mascot: HTMLDivElement;
  let effects: Animation[] = [];
  function sparkle(reaction: Reaction) {
    const stars = [...mascot.querySelectorAll<HTMLElement>(".star")];
    const starts = stars.map((star) => getComputedStyle(star).transform);
    effects.forEach((effect) => effect.cancel());
    effects = [];
    const shy = reaction.kind === "wiggle";
    const size = mascot.offsetWidth / 100;
    stars.forEach((star, i) => {
      const side = i < 2 ? -1 : 1;
      if (shy) {
        effects.push(
          star.animate(
            [
              { transform: starts[i] },
              {
                transform: `translate(${-side * 10}px,-8px) rotate(${side * 26}deg) scale(1.35)`,
                backgroundColor: "#ff89ad",
                offset: 0.4,
              },
              {
                transform: `translate(${side * 5}px,-3px) rotate(${-side * 12}deg) scale(.8)`,
                backgroundColor: "#ff89ad",
                offset: 0.74,
              },
              { transform: "none" },
            ],
            { duration: 1040, delay: i * 38, easing: "ease-in-out" },
          ),
        );
        return;
      }

      // Follow the same arc as the bunny, with extra travel for the small stars.
      const small = i === 1 || i === 3;
      const x = size * (reaction.drift * 0.55 + side * (small ? 8 : 5));
      const y = size * reaction.height * (small ? 0.95 : 0.8);
      const twist = side * (reaction.kind === "leap" ? 65 : 38);
      const transforms = [
        starts[i],
        `translate(${-side * 5}px,5px) rotate(${-side * 12}deg) scale(.72)`,
        `translateY(-${size * 9}px) scale(.9,1.4)`,
        `translate(${x}px,-${y}px) rotate(${twist}deg) scale(${small ? 1.65 : 1.24})`,
        `translateY(-${size * 6}px) rotate(${side * 12}deg) scale(.9,1.18)`,
        `translate(${side * 7}px,6px) scale(1.25,.78)`,
        `translateY(-4px) rotate(${-side * 9}deg) scale(1.08)`,
        "none",
      ];
      effects.push(
        star.animate(
          hopTiming.map((timing, j) => ({
            ...timing,
            transform: transforms[j],
          })),
          reaction.duration,
        ),
      );
    });
    mascot
      .querySelectorAll<HTMLElement>(shy ? ".heart" : ".glint")
      .forEach((particle, i) => {
        const side = i % 2 ? 1 : -1;
        const spread = side * (i < 2 ? 12 : 28);
        const lift = shy ? 20 : size * reaction.height * 0.85;
        effects.push(
          particle.animate(
            [
              {
                opacity: 0,
                transform: "scale(.2)",
                offset: shy ? 0 : 0.14,
                easing: "ease-out",
              },
              {
                opacity: 1,
                transform: `translate(${spread / 2}px,-${lift}px) rotate(${side * 15}deg) scale(1.18)`,
                offset: shy ? 0.35 : 0.43,
              },
              {
                opacity: 0,
                transform: `translate(${spread}px,-${lift + 36}px) rotate(${-side * 22}deg) scale(.5)`,
                offset: shy ? 1 : 0.75,
              },
            ],
            shy
              ? { duration: 940, delay: 90 + i * 80, easing: "ease-out" }
              : { duration: reaction.duration },
          ),
        );
      });
  }
</script>

<div class="mascot" bind:this={mascot}>
  <div class="burst" aria-hidden="true">
    {#each Array(16) as _, i}
      <b style:--angle={i * 22.5 + "deg"} style:--lag={(i % 3) * 44 + "ms"}></b>
    {/each}
  </div>
  <div class="figure">
    <ModelBunny hero onreact={sparkle} />
  </div>
  <div aria-hidden="true" class="sparkles">
    {#each [1, 2, 3, 4] as n}
      <i class={"star s" + n}></i>
      <i class={"particle glint p" + n}></i>
      <i class={"particle heart p" + n}><Heart fill="currentColor" /></i>
    {/each}
  </div>
</div>

<style>
  .mascot {
    position: relative;
    width: clamp(154px, 23svh, 240px);
    margin: 0 auto 22px;
  }
  .figure {
    aspect-ratio: 1;
    animation: hop 1.12s both;
    transform-origin: 50% 80%;
    filter: drop-shadow(0 15px 13px #33579829) drop-shadow(0 1px 3px #29449315);
  }
  @keyframes hop {
    0% {
      opacity: 0;
      transform: translateY(36%) rotate(-18deg) scale(0.35);
      animation-timing-function: cubic-bezier(0.16, 0.76, 0.31, 1);
    }
    38% {
      opacity: 1;
      transform: translateY(-12%) rotate(6deg) scale(1.08);
      animation-timing-function: ease-in;
    }
    61% {
      transform: translateY(3%) rotate(-2deg) scale(1.035, 0.95);
      animation-timing-function: ease-out;
    }
    79% {
      transform: translateY(-2%) rotate(1deg);
      animation-timing-function: ease-in-out;
    }
    100% {
      transform: none;
    }
  }
  .burst {
    position: absolute;
    inset: 0;
    clip-path: inset(-65% -65% -7%);
    pointer-events: none;
  }
  .burst b {
    position: absolute;
    inset: 0;
    transform: rotate(var(--angle));
  }
  .burst b::before {
    content: "";
    position: absolute;
    left: 49.5%;
    width: 1%;
    height: 22%;
    top: 28%;
    background: linear-gradient(#74aaff, transparent);
    border-radius: 100%;
    animation: streak 0.78s calc(0.12s + var(--lag))
      cubic-bezier(0.18, 0.65, 0.3, 1) both;
  }
  .burst b:nth-child(even)::before {
    background: #9dc5ff;
    mask: url("/star.svg") center/contain no-repeat;
    width: 6%;
    left: 47%;
  }
  @keyframes streak {
    from {
      opacity: 0;
      transform: scale(0.2);
    }
    28% {
      opacity: 1;
    }
    55% {
      transform: translateY(-260%) scale(1);
    }
    to {
      opacity: 0;
      transform: translateY(-380%) scale(0.1);
    }
  }
  .sparkles {
    pointer-events: none;
  }
  .particle {
    position: absolute;
    width: 9%;
    aspect-ratio: 1;
    opacity: 0;
  }
  .heart {
    color: #ff89ad;
  }
  .heart :global(svg.lucide) {
    width: 100%;
    height: 100%;
  }
  .glint {
    background: #85b4f7;
    mask: url("/star.svg") center/contain no-repeat;
  }
  .p1 {
    left: 7%;
    top: 31%;
  }
  .p2 {
    right: 3%;
    top: 43%;
  }
  .p3 {
    left: 1%;
    top: 68%;
    width: 6%;
  }
  .p4 {
    right: 1%;
    top: 72%;
    width: 6%;
  }
  .star {
    position: absolute;
    background: #85b4f7;
    width: 18%;
    aspect-ratio: 1;
    mask: url("/star.svg") center/contain no-repeat;
    animation: twinkle 3s ease-in-out both;
    pointer-events: none;
  }
  .s1 {
    left: -15%;
    top: 46%;
  }
  .s2 {
    left: -19%;
    top: 36%;
    width: 7%;
    animation-delay: 0.3s;
  }
  .s3 {
    right: -10%;
    top: 18%;
    width: 13%;
    animation-delay: 0.15s;
  }
  .s4 {
    right: -16%;
    bottom: 22%;
    width: 8%;
    animation-delay: 0.6s;
  }
  @keyframes twinkle {
    0% {
      scale: 0;
      rotate: -45deg;
    }
    30% {
      scale: 1.2;
      rotate: 7deg;
    }
    65% {
      scale: 0.68;
      rotate: -8deg;
    }
    100% {
      scale: 1;
    }
  }
</style>
