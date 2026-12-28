export type RollSlot = {
  key: string;
  kind: "digit" | "dot";
  pos: number;
  vel: number;
  target: number;
  presence: number;
  presenceVel: number;
  exiting: boolean;
  stagger: number;
};

type Token = {
  key: string;
  kind: "digit" | "dot";
  digit: number;
};

export function mod10(n: number): number {
  return ((n % 10) + 10) % 10;
}

export function isRollableAmount(value: string): boolean {
  return /^\d*\.?\d*$/.test(value) && /\d/.test(value);
}

export function parseTokens(value: string): Token[] {
  if (!isRollableAmount(value)) return [];
  const dotIdx = value.indexOf(".");
  const intPart = dotIdx === -1 ? value : value.slice(0, dotIdx);
  const fracPart = dotIdx === -1 ? "" : value.slice(dotIdx + 1);
  const tokens: Token[] = [];
  for (let i = 0; i < intPart.length; i++) {
    const place = intPart.length - 1 - i;
    tokens.push({ key: `i${place}`, kind: "digit", digit: Number(intPart[i]) });
  }
  if (dotIdx !== -1) {
    tokens.push({ key: "dot", kind: "dot", digit: 0 });
  }
  for (let i = 0; i < fracPart.length; i++) {
    tokens.push({ key: `f${i}`, kind: "digit", digit: Number(fracPart[i]) });
  }
  return tokens;
}

export function slotRank(key: string): number {
  if (key === "dot") return 0;
  if (key.startsWith("i")) return -1 - Number(key.slice(1));
  return 1 + Number(key.slice(1));
}

export function nextTarget(
  pos: number,
  currentTarget: number,
  digit: number,
  down: boolean,
): number {
  if (mod10(currentTarget) === digit) return currentTarget;
  if (down) {
    const top = Math.ceil(pos) - 1;
    const diff = (mod10(top) - digit + 10) % 10;
    return top - diff;
  }
  const bot = Math.floor(pos) + 1;
  const diff = (digit - mod10(bot) + 10) % 10;
  return bot + diff;
}

export function seedSlots(value: string): RollSlot[] {
  return parseTokens(value).map((token, index) => ({
    key: token.key,
    kind: token.kind,
    pos: token.digit,
    vel: 0,
    target: token.digit,
    presence: 1,
    presenceVel: 0,
    exiting: false,
    stagger: index,
  }));
}

export function reconcileSlots(
  current: RollSlot[],
  fromValue: string,
  toValue: string,
): RollSlot[] {
  const base = current.length ? current : seedSlots(fromValue);
  const existing = new Map(base.map((slot) => [slot.key, { ...slot }]));
  const desired = parseTokens(toValue);
  const desiredKeys = new Set(desired.map((t) => t.key));

  const fromNum = Number(fromValue || 0);
  const toNum = Number(toValue || 0);
  const down =
    toNum < fromNum || (toNum === fromNum && toValue.length < fromValue.length);

  const next: RollSlot[] = [];

  for (const token of desired) {
    const slot = existing.get(token.key);
    if (slot) {
      slot.exiting = false;
      if (slot.kind === "digit") {
        slot.target = nextTarget(slot.pos, slot.target, token.digit, down);
      }
      next.push(slot);
    } else if (token.kind === "dot") {
      next.push({
        key: "dot",
        kind: "dot",
        pos: 0,
        vel: 0,
        target: 0,
        presence: 0,
        presenceVel: 0,
        exiting: false,
        stagger: 0,
      });
    } else {
      const startPos = down
        ? token.digit === 0
          ? 1
          : 10
        : token.digit === 0
          ? -1
          : 0;
      next.push({
        key: token.key,
        kind: "digit",
        pos: startPos,
        vel: 0,
        target: token.digit,
        presence: 0,
        presenceVel: 0,
        exiting: false,
        stagger: 0,
      });
    }
  }

  for (const slot of existing.values()) {
    if (desiredKeys.has(slot.key)) continue;
    const wasExiting = slot.exiting;
    slot.exiting = true;
    if (slot.kind === "digit" && !wasExiting) {
      slot.target = nextTarget(slot.pos, slot.target, 0, down);
    }
    next.push(slot);
  }

  next.sort((a, b) => slotRank(a.key) - slotRank(b.key));
  for (let i = 0; i < next.length; i++) next[i].stagger = i;
  return next;
}

function advanceSpring(
  x: number,
  v: number,
  target: number,
  omega: number,
  zeta: number,
  dt: number,
): [number, number] {
  const steps = 4;
  const h = dt / steps;
  const k = omega * omega;
  const c = 2 * zeta * omega;
  for (let i = 0; i < steps; i++) {
    const a = -k * (x - target) - c * v;
    v += a * h;
    x += v * h;
  }
  return [x, v];
}

export function stepSlots(
  slots: RollSlot[],
  dtSeconds: number,
): { slots: RollSlot[]; settled: boolean } {
  const dt = Math.min(Math.max(dtSeconds, 0), 0.05);
  const kept: RollSlot[] = [];
  let settled = true;

  for (const slot of slots) {
    const presenceTarget = slot.exiting ? 0 : 1;
    let [presence, presenceVel] = advanceSpring(
      slot.presence,
      slot.presenceVel,
      presenceTarget,
      20,
      1,
      dt,
    );
    presence = Math.min(1, Math.max(0, presence));

    let pos = slot.pos;
    let vel = slot.vel;
    if (slot.kind === "digit") {
      const omega = 18.5 - Math.min(3.5, slot.stagger * 0.7);
      [pos, vel] = advanceSpring(pos, vel, slot.target, omega, 0.94, dt);
    }

    if (slot.exiting) {
      if (presence < 0.01 && Math.abs(presenceVel) < 0.05) {
        continue;
      }
      settled = false;
      kept.push({ ...slot, pos, vel, presence, presenceVel });
      continue;
    }

    const posDone =
      slot.kind === "dot" ||
      (Math.abs(pos - slot.target) < 0.004 && Math.abs(vel) < 0.02);
    const presenceDone =
      Math.abs(presence - 1) < 0.004 && Math.abs(presenceVel) < 0.02;

    if (!posDone || !presenceDone) {
      settled = false;
      kept.push({ ...slot, pos, vel, presence, presenceVel });
    } else {
      kept.push({
        ...slot,
        pos: slot.target,
        vel: 0,
        presence: 1,
        presenceVel: 0,
      });
    }
  }

  return { slots: kept, settled };
}

export function hasPendingMotion(slots: RollSlot[]): boolean {
  return slots.some(
    (s) =>
      s.exiting ||
      Math.abs(s.presence - 1) >= 0.004 ||
      Math.abs(s.presenceVel) >= 0.02 ||
      (s.kind === "digit" &&
        (Math.abs(s.pos - s.target) >= 0.004 || Math.abs(s.vel) >= 0.02)),
  );
}
