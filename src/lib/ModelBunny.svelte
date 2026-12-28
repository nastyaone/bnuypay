<script module lang="ts">
  const hops = {
    peek: { height: 28, tilt: 6, drift: 3, duration: 610 },
    skip: { height: 41, tilt: 15, drift: 17, duration: 750 },
    leap: { height: 62, tilt: 9, drift: 6, duration: 910 },
  };
  export type Reaction =
    | { kind: "wiggle" }
    | {
        kind: keyof typeof hops;
        duration: number;
        height: number;
        drift: number;
      };
  export const hopTiming: Keyframe[] = [
    { offset: 0, easing: "ease-in-out" },
    { offset: 0.14, easing: "ease-in" },
    { offset: 0.22, easing: "cubic-bezier(.15,.64,.42,1)" },
    { offset: 0.46, easing: "ease-in" },
    { offset: 0.68, easing: "ease-out" },
    { offset: 0.75, easing: "ease-out" },
    { offset: 0.87, easing: "ease-in-out" },
    { offset: 1 },
  ];
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { bunnyModel } from "./bunny-model";
  import type { Profile } from "./pay";

  let {
    pose = "Sitting",
    hero = false,
    onreact,
  }: {
    pose?: Profile["bunnyPose"];
    hero?: boolean;
    onreact?: (reaction: Reaction) => void;
  } = $props();
  let canvas: HTMLCanvasElement;
  let figure: HTMLSpanElement;
  let ready = $state(false);
  let animation: Animation | undefined;
  let tapped = -Infinity;
  let streak = 0;
  let direction = 1;

  let clicks = 0;
  let previous: keyof typeof hops | undefined;
  let wiggling = false;

  function react() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const now = performance.now();
    streak = now - tapped < 950 ? Math.min(streak + 1, 3) : 0;
    tapped = now;
    direction *= -1;
    const start = getComputedStyle(figure).transform;
    animation?.cancel();
    // Make the quiet reaction easy to discover without consecutive wiggles.
    wiggling = ++clicks % 4 === 3;
    if (wiggling) {
      animation = figure.animate(
        [
          { transform: start },
          { transform: "rotate(-5deg) scale(1.05,.94)" },
          { transform: "rotate(6deg) scale(1.07,.92)" },
          { transform: "rotate(-6deg) scale(1.05,.94)" },
          { transform: "rotate(5deg) scale(1.07,.92)" },
          { transform: "rotate(-3deg) scale(1.04,.96)" },
          { transform: "none" },
        ],
        { duration: 1080, easing: "ease-in-out" },
      );
      onreact?.({ kind: "wiggle" });
      return;
    }
    const choices = (Object.keys(hops) as (keyof typeof hops)[]).filter(
      (key) => key !== previous,
    );
    const kind = choices[Math.floor(Math.random() * choices.length)];
    previous = kind;
    const style = hops[kind];
    const bounds = figure.parentElement!.getBoundingClientRect();
    const headerBottom = hero
      ? (document.querySelector("header")?.getBoundingClientRect().bottom ?? 0)
      : 0;
    const clearance = Math.max(
      12,
      (100 * (bounds.top - Math.max(0, headerBottom))) / bounds.height - 4,
    );
    const height = Math.min(clearance, style.height + streak * 4);
    const tilt = direction * style.tilt;
    const drift = direction * style.drift;
    const transforms = [
      start,
      `translateY(3%) rotate(${-tilt * 0.3}deg) scale(1.16,.78)`,
      `translateY(-8%) rotate(${tilt * 0.2}deg) scale(.86,1.18)`,
      `translate(${drift}%,-${height}%) rotate(${tilt}deg) scale(1.04,.98)`,
      `translateY(-5%) rotate(${-tilt * 0.22}deg) scale(.93,1.09)`,
      "translateY(3%) scale(1.17,.8)",
      `rotate(${-tilt * 0.22}deg) scale(.98,1.02)`,
      "none",
    ];
    animation = figure.animate(
      hopTiming.map((timing, i) => ({ ...timing, transform: transforms[i] })),
      style.duration,
    );
    onreact?.({ kind, duration: style.duration, height, drift });
  }

  onMount(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const model = bunnyModel(canvas);
    if (!model) return;
    let lost = false;
    function contextLost() {
      lost = true;
      cancelAnimationFrame(frame);
      ready = false;
    }
    canvas.addEventListener("webglcontextlost", contextLost);
    const start = performance.now();
    let frame = 0,
      last = -Infinity,
      visible = false;
    let nextFlick = start + 3200,
      flickStart = -Infinity;
    let left = true,
      rare = false;
    function draw(now: number) {
      frame = requestAnimationFrame(draw);
      if (now - last < 32) return;
      last = now;
      const elapsed = now - start;
      // Sample the same timeline for the face, ears and body.
      const phase = animation?.effect?.getComputedTiming().progress ?? 0;
      const progress = wiggling ? 0 : phase;
      const cuddle = wiggling ? Math.min(1, phase * 7, (1 - phase) * 7) : 0;
      const sway = 0.15 * Math.sin(phase * 6 * Math.PI) * cuddle;
      const jump = Math.max(0, Math.sin((Math.PI * (progress - 0.16)) / 0.56));
      const blink = Math.max(
        Math.max(0, 1 - Math.abs((elapsed % 10000) - 9880) / 116),
        Math.max(0, 1 - Math.abs(progress - 0.22) / 0.16),
      );
      if (now >= nextFlick) {
        flickStart = now;
        left = Math.random() < 0.5;
        rare = Math.random() < 0.16;
        nextFlick = now + 3800 + Math.random() * 5000;
      }
      const twitch = (delay: number) => {
        const f = (now - flickStart - delay) / 460;
        return f >= 0 && f < 1
          ? -0.22 * Math.sin(2 * Math.PI * f) * (1 - f)
          : 0;
      };
      const flick = twitch(0) + (rare ? twitch(350) : 0);
      const other = rare ? twitch(150) : 0;
      const bounce = 0.12 * Math.sin(progress * Math.PI * 4) * jump * direction;
      const fold =
        0.21 * Math.exp(-(((progress - 0.75) / 0.08) ** 2)) -
        0.17 * Math.exp(-(((progress - 0.22) / 0.08) ** 2));
      model!.draw(
        elapsed / 1000,
        pose,
        blink,
        jump,
        (left ? flick : other) + bounce + fold + sway,
        (left ? other : flick) - bounce + fold - sway,
        cuddle,
      );
      ready = true;
    }
    function sync() {
      cancelAnimationFrame(frame);
      if (reduced.matches) {
        animation?.cancel();
        ready = false;
      } else if (!lost && visible && !document.hidden)
        frame = requestAnimationFrame(draw);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(canvas);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", contextLost);
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      model.destroy();
    };
  });
</script>

<button type="button" aria-label="Make bunny hop" onclick={react}>
  <span bind:this={figure}>
    {#if !ready}<img src={`/bunny-${pose.toLowerCase()}.webp`} alt="" />{/if}
    <canvas
      bind:this={canvas}
      width={hero ? 384 : 208}
      height={hero ? 384 : 208}
      aria-hidden="true"
      style:visibility={ready ? "visible" : "hidden"}
    ></canvas>
  </span>
</button>

<style>
  button:hover:not(:disabled),
  button:active:not(:disabled) {
    transform: none;
  }
  button,
  span {
    display: block;
    position: relative;
    width: 100%;
    height: 100%;
    transform-origin: 50% 85%;
    touch-action: manipulation;
  }
  span {
    pointer-events: none;
  }
  canvas,
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
</style>
