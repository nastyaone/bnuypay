import { onDestroy } from "svelte";

export function confirmationSound() {
  let context: AudioContext | undefined,
    clip: Promise<AudioBuffer | null> | undefined;
  onDestroy(() => {
    void context?.close().catch(() => {});
    context = undefined;
  });
  // Start the context during a user gesture, before the asynchronous status update.
  function prepare() {
    if (typeof AudioContext === "undefined") return;
    try {
      const ctx = (context ??= new AudioContext());
      if (ctx.state !== "running") void ctx.resume().catch(() => {});
      clip ??= fetch("/confirmed.wav")
        .then((r) => r.arrayBuffer())
        .then((raw) => ctx.decodeAudioData(raw))
        .catch(() => null);
    } catch {
      /* Playback is optional. */
    }
  }
  async function play() {
    const buffer = await clip;
    if (!buffer || !context || context.state !== "running" || document.hidden)
      return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
  }
  return {
    prepare,
    play,
  };
}
