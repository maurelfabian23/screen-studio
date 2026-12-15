import { ClickEvent, CursorSample, StudioSettings } from '../types/studio';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Applies a crisp, zero-lag bidirectional exponential smoothing pass.
 * Keeps turns and click endpoints tightly anchored with zero laggy drift.
 */
export function smoothCursorTrack(samples: CursorSample[], smoothing: number): CursorSample[] {
  if (samples.length <= 2 || smoothing <= 0.01) {
    return samples;
  }

  const s = clamp(smoothing, 0, 1);
  // Crisp alpha range (0.22..1.0) so smoothing removes micro-jitter without introducing trailing lag
  const alpha = clamp(1 - s * 0.78, 0.22, 1);

  const forward: CursorSample[] = new Array(samples.length);
  forward[0] = { ...samples[0] };
  for (let i = 1; i < samples.length; i++) {
    const prev = forward[i - 1];
    const cur = samples[i];
    if (cur.click) {
      forward[i] = { ...cur };
      continue;
    }
    const dt = Math.max(0.001, cur.t - prev.t);
    const adaptiveAlpha = clamp(1 - Math.pow(1 - alpha, dt * 60), 0.12, 1);
    forward[i] = {
      ...cur,
      x: prev.x + (cur.x - prev.x) * adaptiveAlpha,
      y: prev.y + (cur.y - prev.y) * adaptiveAlpha,
    };
  }

  const result: CursorSample[] = new Array(samples.length);
  result[samples.length - 1] = { ...forward[samples.length - 1] };
  for (let i = samples.length - 2; i >= 0; i--) {
    const next = result[i + 1];
    const cur = forward[i];
    if (cur.click) {
      result[i] = { ...cur };
      continue;
    }
    const dt = Math.max(0.001, next.t - cur.t);
    const adaptiveAlpha = clamp(1 - Math.pow(1 - alpha, dt * 60), 0.12, 1);
    result[i] = {
      ...cur,
      x: next.x + (cur.x - next.x) * adaptiveAlpha,
      y: next.y + (cur.y - next.y) * adaptiveAlpha,
    };
  }

  return result;
}

export function getCursorPositionAt(t: number, samples: CursorSample[]): { x: number; y: number } {
  if (samples.length === 0) return { x: 0.5, y: 0.5 };
  if (t <= samples[0].t) return { x: samples[0].x, y: samples[0].y };
  const last = samples[samples.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(0.0001, b.t - a.t);
  const u = clamp((t - a.t) / span, 0, 1);
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
  };
}

export interface ActiveRipple {
  x: number;
  y: number;
  progress: number; // 0 .. 1
  btn: number;
}

export interface CursorRenderState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  opacity: number;
  clickScale: number;
  ripples: ActiveRipple[];
}

export function evaluateCursor(
  t: number,
  smoothedSamples: CursorSample[],
  clicks: ClickEvent[],
  settings: StudioSettings
): CursorRenderState {
  const pos = getCursorPositionAt(t, smoothedSamples);
  const dt = 1 / 60;
  const prevPos = getCursorPositionAt(Math.max(0, t - dt), smoothedSamples);
  const vx = (pos.x - prevPos.x) / dt;
  const vy = (pos.y - prevPos.y) / dt;

  let opacity = 1;
  if (settings.hideIdleCursor && smoothedSamples.length > 0) {
    const moveThreshold = 0.003;
    let lastActiveTime = smoothedSamples[0].t;

    let idx = 0;
    let lo = 0;
    let hi = smoothedSamples.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (smoothedSamples[mid].t <= t) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    const ref = getCursorPositionAt(t, smoothedSamples);
    for (let i = idx; i >= 0; i--) {
      const s = smoothedSamples[i];
      if (Math.hypot(s.x - ref.x, s.y - ref.y) > moveThreshold) {
        lastActiveTime = s.t;
        break;
      }
      if (t - s.t > settings.idleHideDelay + 1) {
        lastActiveTime = s.t;
        break;
      }
    }

    for (const c of clicks) {
      if (c.t <= t && c.t > lastActiveTime) {
        lastActiveTime = c.t;
      }
    }

    const idleElapsed = t - lastActiveTime;
    if (idleElapsed > settings.idleHideDelay) {
      const fadeProgress = clamp((idleElapsed - settings.idleHideDelay) / 0.35, 0, 1);
      opacity = 1 - fadeProgress;
    }
  }

  let clickScale = 1;
  const ripples: ActiveRipple[] = [];
  const rippleDuration = 0.55;

  for (const c of clicks) {
    const age = t - c.t;
    if (age >= 0 && age <= 0.22) {
      const p = age / 0.22;
      clickScale = Math.min(clickScale, 1 - 0.18 * Math.sin(p * Math.PI));
    }
    if (settings.clickHighlight && age >= 0 && age <= rippleDuration) {
      ripples.push({
        x: c.x,
        y: c.y,
        progress: age / rippleDuration,
        btn: c.btn,
      });
    }
  }

  return {
    x: pos.x,
    y: pos.y,
    vx,
    vy,
    opacity,
    clickScale,
    ripples,
  };
}
