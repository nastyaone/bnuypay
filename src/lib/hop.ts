export function hop(onHop?: () => void) {
  return (node: HTMLElement) => {
    let streak = 0;
    let lastTap = 0;
    let dir = -1;
    let anim: Animation | null = null;

    node.style.cursor = "pointer";
    node.style.touchAction = "manipulation";
    node.style.userSelect = "none";
    node.style.transformOrigin = "50% 85%";
    node.style.setProperty("-webkit-tap-highlight-color", "transparent");
    node.setAttribute("draggable", "false");

    function jump(e: PointerEvent) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const now = performance.now();
      streak = now - lastTap < 700 ? Math.min(streak + 1, 3) : 1;
      lastTap = now;
      dir = -dir;

      const boost = 1 + (streak - 1) * 0.14;
      const peak = Math.round(-25 * boost);
      const tilt = dir * (6 + streak * 1.5);

      anim?.cancel();
      anim = node.animate(
        [
          {
            transform: "translateY(0) scale(1, 1) rotate(0deg)",
            offset: 0,
            easing: "cubic-bezier(0.3, 0, 0.7, 1)",
          },
          {
            transform: "translateY(6%) scale(1.13, 0.85) rotate(0deg)",
            offset: 0.13,
            easing: "cubic-bezier(0.16, 0.84, 0.28, 1)",
          },
          {
            transform: `translateY(${peak}%) scale(0.9, 1.13) rotate(${tilt}deg)`,
            offset: 0.44,
            easing: "cubic-bezier(0.25, 0.46, 0.45, 0.94)",
          },
          {
            transform: `translateY(${peak - 2}%) scale(0.98, 1.04) rotate(${tilt * 0.6}deg)`,
            offset: 0.56,
            easing: "cubic-bezier(0.55, 0.06, 0.82, 0.45)",
          },
          {
            transform: `translateY(5%) scale(1.1, 0.89) rotate(${-tilt * 0.35}deg)`,
            offset: 0.75,
            easing: "cubic-bezier(0.2, 0.7, 0.3, 1)",
          },
          {
            transform: `translateY(-5%) scale(0.97, 1.04) rotate(${tilt * 0.2}deg)`,
            offset: 0.89,
            easing: "ease-in-out",
          },
          {
            transform: "translateY(0) scale(1, 1) rotate(0deg)",
            offset: 1,
          },
        ],
        { duration: 640 },
      );
      onHop?.();
    }

    node.addEventListener("pointerdown", jump);
    return () => {
      anim?.cancel();
      node.removeEventListener("pointerdown", jump);
    };
  };
}
