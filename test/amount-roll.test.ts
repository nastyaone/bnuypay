import { expect, test } from "bun:test";
import {
  hasPendingMotion,
  isRollableAmount,
  mod10,
  reconcileSlots,
  stepSlots,
  type RollSlot,
} from "../src/lib/amount-roll";

function runToSettle(initial: RollSlot[], maxFrames = 180) {
  let slots = initial;
  let frames = 0;
  let settled = false;
  while (frames < maxFrames && !settled) {
    const res = stepSlots(slots, 1 / 60);
    slots = res.slots;
    settled = res.settled;
    frames++;
  }
  return { slots, frames, settled };
}

function renderedText(slots: RollSlot[]): string {
  return slots
    .filter((s) => !s.exiting)
    .map((s) => (s.kind === "dot" ? "." : String(mod10(Math.round(s.pos)))))
    .join("");
}

test("validates rollable amounts including leading decimals", () => {
  expect(isRollableAmount("5")).toBeTrue();
  expect(isRollableAmount("25")).toBeTrue();
  expect(isRollableAmount("12.50")).toBeTrue();
  expect(isRollableAmount("5.")).toBeTrue();
  expect(isRollableAmount(".5")).toBeTrue();
  expect(isRollableAmount("")).toBeFalse();
  expect(isRollableAmount(".")).toBeFalse();
  expect(isRollableAmount("12a")).toBeFalse();
});

test("25 -> 5 animates the exiting tens digit instead of producing zero motion", () => {
  const slots = reconcileSlots([], "25", "5");
  expect(hasPendingMotion(slots)).toBeTrue();
  expect(slots.map((s) => s.key)).toEqual(["i1", "i0"]);
  expect(slots[0].exiting).toBeTrue();
  expect(slots[0].target).toBe(0);
  expect(slots[1].exiting).toBeFalse();
  expect(slots[1].target).toBe(5);

  // Mid-flight: tens digit is visibly rolling down and fading/collapsing
  const mid = stepSlots(
    stepSlots(stepSlots(slots, 1 / 60).slots, 1 / 60).slots,
    1 / 60,
  ).slots;
  expect(mid[0].pos).toBeLessThan(2);
  expect(mid[0].presence).toBeLessThan(1);

  const done = runToSettle(slots);
  expect(done.settled).toBeTrue();
  expect(done.slots.map((s) => s.key)).toEqual(["i0"]);
  expect(renderedText(done.slots)).toBe("5");
});

test("every pair among default presets produces motion and settles accurately", () => {
  const presets = ["5", "10", "25", "50"];
  for (const from of presets) {
    for (const to of presets) {
      if (from === to) continue;
      const slots = reconcileSlots([], from, to);
      expect(hasPendingMotion(slots)).toBeTrue();
      const done = runToSettle(slots);
      expect(done.settled).toBeTrue();
      expect(done.frames).toBeLessThan(90);
      expect(renderedText(done.slots)).toBe(to);
    }
  }
});

test("rapid spamming mid-flight retargets smoothly and always settles to the final value", () => {
  const sequence = [
    "5",
    "10",
    "25",
    "50",
    "5",
    "25",
    "5",
    "10",
    "50",
    "10",
    "5",
    "25",
    "50",
    "25",
    "5",
  ];
  let prev = "";
  let slots: RollSlot[] = [];

  for (const next of sequence) {
    slots = reconcileSlots(slots, prev, next);
    prev = next;
    expect(hasPendingMotion(slots)).toBeTrue();
    // Advance only 2 frames (~33ms) between clicks to simulate frantic spam
    slots = stepSlots(slots, 1 / 60).slots;
    slots = stepSlots(slots, 1 / 60).slots;
  }

  const done = runToSettle(slots);
  expect(done.settled).toBeTrue();
  expect(renderedText(done.slots)).toBe(sequence.at(-1)!);
});

test("reviving an exiting slot during 25 -> 5 -> 25 spam preserves continuity", () => {
  let slots = reconcileSlots([], "25", "5");
  for (let i = 0; i < 4; i++) slots = stepSlots(slots, 1 / 60).slots;
  const partialPresence = slots[0].presence;
  const partialPos = slots[0].pos;
  expect(partialPresence).toBeGreaterThan(0);
  expect(partialPresence).toBeLessThan(1);

  // Spam back to 25 before i1 finishes collapsing
  slots = reconcileSlots(slots, "5", "25");
  expect(slots[0].key).toBe("i1");
  expect(slots[0].exiting).toBeFalse();
  expect(slots[0].presence).toBe(partialPresence);
  expect(slots[0].pos).toBe(partialPos);

  const done = runToSettle(slots);
  expect(done.settled).toBeTrue();
  expect(renderedText(done.slots)).toBe("25");
});

test("decimals enter, update, and exit cleanly in canonical order", () => {
  let slots = reconcileSlots([], "5", "5.25");
  expect(slots.map((s) => s.key)).toEqual(["i0", "dot", "f0", "f1"]);
  const mid = stepSlots(slots, 1 / 30).slots;
  slots = reconcileSlots(mid, "5.25", "50");
  expect(slots.map((s) => s.key)).toEqual(["i1", "i0", "dot", "f0", "f1"]);
  const done = runToSettle(slots);
  expect(done.settled).toBeTrue();
  expect(renderedText(done.slots)).toBe("50");
});
