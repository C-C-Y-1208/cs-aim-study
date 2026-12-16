type SwitchAim = { yaw: number; pitch: number };
type SwitchTarget = SwitchAim & {
  id: number;
  radius: number;
  verticalRadius?: number;
};

type Point = SwitchAim & { ms: number };
type Target = Pick<SwitchTarget, "yaw" | "pitch" | "radius" | "verticalRadius">;
export interface OneFlickSample {
  endpoint: "settle" | "reverse" | "push" | "click";
  rightR: number;
  upR: number;
  alongR: number;
  sideR: number;
  reachPercent: number;
  peakProgress: number;
  brakeMs: number;
  brakeDeg: number;
  errorRadii: number;
  landed: boolean;
  secondPush: boolean;
  direct: boolean;
  peakDps: number;
  landingMs: number;
  distanceDeg: number;
}
export interface OneFlickSummary {
  calibration?: { short: number; long: number; side: number; speed10?: number };
  version: 1;
  count: number;
  landed: number;
  direct: number;
  secondPushes: number;
  medianErrorRadii: number;
  medianPeakDps: number;
  medianLandingMs: number;
}
const wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));
const degrees = 180 / Math.PI;
const median = (values: number[]) => {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
};

export function summarizeOneFlick(
  samples: readonly OneFlickSample[],
): OneFlickSummary | undefined {
  if (!samples.length) return;
  const nearTen = samples.filter(
    (s) => s.distanceDeg >= 8 && s.distanceDeg <= 12,
  );
  const calibration = {
    short: 0,
    long: 0,
    side: 0,
    ...(nearTen.length >= 5
      ? { speed10: median(nearTen.map((s) => s.peakDps)) }
      : {}),
  };
  for (const s of samples)
    if (!s.landed) {
      if (Math.abs(s.sideR) > Math.abs(s.alongR)) calibration.side++;
      else if (s.alongR < 0) calibration.short++;
      else calibration.long++;
    }
  return {
    version: 1,
    count: samples.length,
    calibration,
    landed: samples.filter((s) => s.landed).length,
    direct: samples.filter((s) => s.direct).length,
    secondPushes: samples.filter((s) => s.secondPush).length,
    medianErrorRadii: median(samples.map((s) => s.errorRadii)),
    medianPeakDps: median(samples.map((s) => s.peakDps)),
    medianLandingMs: median(samples.map((s) => s.landingMs)),
  };
}

function offset(point: SwitchAim, target: Target) {
  const x = wrap(point.yaw - target.yaw) * Math.cos(target.pitch),
    y = point.pitch - target.pitch;
  return {
    x,
    y,
    error: Math.hypot(
      x / target.radius,
      y / (target.verticalRadius ?? target.radius),
    ),
  };
}

// One accepted hit anchors the next click. A miss ends that attempt as well.
// Use a monotonic clock, including stationary frame samples between input packets.
export function measureOneFlick(
  path: readonly Point[],
  target: Target,
  hit: boolean,
): OneFlickSample | undefined {
  const radius = target.radius;
  if (
    path.length < 4 ||
    !(radius > 0) ||
    !((target.verticalRadius ?? radius) > 0) ||
    path.at(-1)!.ms - path[0].ms < 25
  )
    return;
  if (
    path.some(
      (p, i) =>
        !Number.isFinite(p.ms + p.yaw + p.pitch) ||
        (i > 0 && (p.ms < path[i - 1].ms || p.ms - path[i - 1].ms > 100)),
    )
  )
    return;
  const p = path.map((a) => ({ ...offset(a, target), ms: a.ms }));
  const start = p[0],
    distance = Math.hypot(start.x, start.y);
  if (start.error < 2 || !Number.isFinite(distance) || distance <= 0) return;
  const delta = (i: number, j: number) =>
    Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y);
  const departure = p.findIndex((_, i) => delta(i, 0) >= radius * 0.5);
  if (departure < 0) return;

  // Centred 24 ms velocity reduces sensitivity to packet spacing and display Hz.
  let left = 0,
    right = 0;
  const speed = p.map((point, i) => {
    while (left < i && point.ms - p[left + 1].ms >= 12) left++;
    while (right < p.length - 1 && p[right].ms < point.ms + 12) right++;
    return (delta(left, right) * 1000) / Math.max(1, p[right].ms - p[left].ms);
  });
  let peak = 0,
    landing = p.length - 1,
    valley = -1;
  let endpoint: OneFlickSample["endpoint"] = "click";
  let farthest = 0,
    furthestIndex = departure;
  for (let i = departure; i < p.length; i++) {
    const progress =
      ((start.x - p[i].x) * start.x + (start.y - p[i].y) * start.y) / distance;
    if (progress > farthest) {
      farthest = progress;
      furthestIndex = i;
    }
    // A reversal can precede a sustained stop, especially on fast overshoots.
    if (farthest - progress >= radius * 0.5 && farthest >= radius) {
      landing = furthestIndex;
      endpoint = "reverse";
      break;
    }
    peak = Math.max(peak, speed[i]);
    if (farthest < radius) continue;
    // A continuous deceleration is still one sweep. Require either a real dwell
    // or a new burst after a trough before separating two movements.
    if (speed[i] <= peak * 0.2 && (valley < 0 || speed[i] < speed[valley]))
      valley = i;
    if (valley < 0) continue;
    const rebound =
      speed[i] - speed[valley] >= Math.max(radius * 10, peak * 0.08);
    if (rebound && delta(i, valley) >= radius * 0.5) {
      landing = valley;
      endpoint = "push";
      break;
    }
    if (p[i].ms - p[valley].ms >= 32) {
      let settled = true;
      for (let k = valley + 1; k <= i; k++)
        if (delta(k, valley) > radius * 0.25) {
          settled = false;
          break;
        }
      if (settled) {
        landing = valley;
        endpoint = "settle";
        break;
      }
      if (!rebound) valley = -1;
    }
  }
  const end = p[landing];
  let peakIndex = departure;
  for (let i = departure + 1; i <= landing; i++)
    if (speed[i] > speed[peakIndex]) peakIndex = i;
  const progress = (point: typeof end) =>
    100 * (1 - (point.x * start.x + point.y * start.y) / (distance * distance));
  let secondPush = false,
    exited = false,
    inside = false;
  let trough = landing;
  for (let i = 0; i < p.length; i++) {
    if (p[i].error <= 1) inside = true;
    else if (inside) exited = true;
    if (i <= landing) continue;
    if (speed[i] < speed[trough]) trough = i;
    // Require a measurable speed rebound and travel, rather than a button twitch.
    if (
      speed[i] - speed[trough] >= Math.max(radius * 10, peak * 0.08) &&
      delta(i, trough) >= radius * 0.5
    )
      secondPush = true;
  }
  const landed = end.error <= 1;
  return {
    landed,
    errorRadii: end.error,
    secondPush,
    direct: hit && landed && !secondPush && !exited,
    endpoint,
    rightR: -end.x / radius,
    upR: end.y / (target.verticalRadius ?? radius),
    alongR: -(end.x * start.x + end.y * start.y) / distance / radius,
    sideR: (start.x * end.y - start.y * end.x) / distance / radius,
    reachPercent: progress(end),
    peakProgress: progress(p[peakIndex]),
    brakeMs: end.ms - p[peakIndex].ms,
    brakeDeg: delta(peakIndex, landing) * degrees,
    peakDps: peak * degrees,
    landingMs: end.ms - start.ms,
    distanceDeg: distance * degrees,
  };
}

export class OneFlickTracker {
  private path: Point[] = [];
  readonly samples: OneFlickSample[] = [];
  preview(target: Target) {
    return measureOneFlick(this.path, target, false);
  }
  reset() {
    this.path = [];
  }
  anchor(ms: number, aim: SwitchAim) {
    this.path = [{ ms, yaw: aim.yaw, pitch: aim.pitch }];
  }
  aim(ms: number, aim: SwitchAim) {
    const last = this.path.at(-1);
    if (!last || ms < last.ms) return;
    if (ms - last.ms > 100 || ms - this.path[0].ms > 8000) {
      this.reset();
      return;
    }
    const point = { ms, yaw: aim.yaw, pitch: aim.pitch };
    if (ms === last.ms) this.path[this.path.length - 1] = point;
    else this.path.push(point);
  }
  shot(
    ms: number,
    aim: SwitchAim,
    targets: readonly SwitchTarget[],
    hitId: number | undefined,
  ) {
    this.aim(ms, aim);
    const target =
      hitId === undefined
        ? targets.reduce<SwitchTarget | undefined>(
            (a, t) =>
              !a || offset(aim, t).error < offset(aim, a).error ? t : a,
            undefined,
          )
        : targets.find((t) => t.id === hitId);
    const sample =
      target && measureOneFlick(this.path, target, hitId !== undefined);
    if (sample) this.samples.push(sample);
    if (hitId !== undefined) this.anchor(ms, aim);
    else this.reset();
    return sample;
  }
  summary() {
    return summarizeOneFlick(this.samples);
  }
}
