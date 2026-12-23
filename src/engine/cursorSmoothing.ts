import { ClickEvent, CursorSample, CursorShape, StudioSettings } from '../types/studio';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

function isInteractionAnchor(prev: CursorSample, cur: CursorSample): boolean {
  if (cur.click) return true;
  if (Boolean(cur.pressed) !== Boolean(prev.pressed)) return true;
  if ((cur.shape || 'arrow') !== (prev.shape || 'arrow')) return true;
  if ((cur.visible !== false) !== (prev.visible !== false)) return true;
  return false;
}

/**
 * Velocity-adaptive zero-lag bidirectional smoothing pass.
 * - Slow aiming movements, hovers over buttons, and clicks stay locked tightly to the exact system cursor pixel.
 * - Fast sweeps across the screen receive silky cinematic smoothing with zero trailing drift.
 */
export function smoothCursorTrack(samples: CursorSample[], smoothing: number): CursorSample[] {
  if (samples.length <= 2 || smoothing <= 0.01) {
    return samples;
  }

  const s = clamp(smoothing, 0, 1);
  const baseAlpha = clamp(1 - s * 0.78, 0.2, 1);

  const forward: CursorSample[] = new Array(samples.length);
  forward[0] = { ...samples[0] };
  for (let i = 1; i < samples.length; i++) {
    const prev = forward[i - 1];
    const cur = samples[i];
    if (isInteractionAnchor(samples[i - 1], cur)) {
      forward[i] = { ...cur };
      continue;
    }
    const dt = Math.max(0.001, cur.t - prev.t);
    const speed = Math.hypot(cur.x - prev.x, cur.y - prev.y) / dt;
    // Preserve high accuracy on slow aiming movements (< 0.08 screen/s); smooth smoothly on fast sweeps (> 0.45 screen/s)
    const velT = clamp((speed - 0.08) / 0.37, 0, 1);
    const effAlpha = 0.94 + (baseAlpha - 0.94) * velT;
    const adaptiveAlpha = clamp(1 - Math.pow(1 - effAlpha, dt * 60), 0.005, 1);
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
    if (isInteractionAnchor(samples[i], samples[i + 1]) || cur.click) {
      result[i] = { ...cur };
      continue;
    }
    const dt = Math.max(0.001, next.t - cur.t);
    const speed = Math.hypot(cur.x - next.x, cur.y - next.y) / dt;
    const velT = clamp((speed - 0.08) / 0.37, 0, 1);
    const effAlpha = 0.94 + (baseAlpha - 0.94) * velT;
    const adaptiveAlpha = clamp(1 - Math.pow(1 - effAlpha, dt * 60), 0.005, 1);
    result[i] = {
      ...cur,
      x: next.x + (cur.x - next.x) * adaptiveAlpha,
      y: next.y + (cur.y - next.y) * adaptiveAlpha,
    };
  }

  return result;
}

interface SampleLookup {
  x: number;
  y: number;
  shape: CursorShape;
  pressed: boolean;
  visible: boolean;
  loIndex: number;
}

function lookupCursorAt(t: number, samples: CursorSample[]): SampleLookup {
  if (samples.length === 0) {
    return { x: 0.5, y: 0.5, shape: 'arrow', pressed: false, visible: true, loIndex: -1 };
  }
  if (t <= samples[0].t) {
    const s = samples[0];
    return {
      x: s.x,
      y: s.y,
      shape: s.shape || 'arrow',
      pressed: Boolean(s.pressed && s.pressed > 0),
      visible: s.visible !== false,
      loIndex: 0,
    };
  }
  const lastIdx = samples.length - 1;
  const last = samples[lastIdx];
  if (t >= last.t) {
    return {
      x: last.x,
      y: last.y,
      shape: last.shape || 'arrow',
      pressed: Boolean(last.pressed && last.pressed > 0),
      visible: last.visible !== false,
      loIndex: lastIdx,
    };
  }

  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(0.0001, b.t - a.t);
  const u = clamp((t - a.t) / span, 0, 1);
  const nearest = u < 0.5 ? a : b;

  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    shape: nearest.shape || 'arrow',
    pressed: Boolean(nearest.pressed && nearest.pressed > 0),
    visible: nearest.visible !== false,
    loIndex: lo,
  };
}

export function getCursorPositionAt(t: number, samples: CursorSample[]): { x: number; y: number } {
  const res = lookupCursorAt(t, samples);
  return { x: res.x, y: res.y };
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
  pressAmount: number; // 0 .. 1 tactile physical press depth
  shape: CursorShape;
  pressed: boolean;
  ripples: ActiveRipple[];
}

export function evaluateCursor(
  t: number,
  smoothedSamples: CursorSample[],
  clicks: ClickEvent[],
  settings: StudioSettings
): CursorRenderState {
  const cur = lookupCursorAt(t, smoothedSamples);
  const dt = 1 / 60;
  const prevPos = getCursorPositionAt(Math.max(0, t - dt), smoothedSamples);
  const vx = (cur.x - prevPos.x) / dt;
  const vy = (cur.y - prevPos.y) / dt;

  let opacity = cur.visible ? 1 : 0;
  if (opacity > 0 && settings.hideIdleCursor && smoothedSamples.length > 0 && !cur.pressed) {
    const moveThreshold = 0.003;
    let lastActiveTime = smoothedSamples[0].t;
    const idx = Math.max(0, cur.loIndex);

    for (let i = idx; i >= 0; i--) {
      const s = smoothedSamples[i];
      if (
        Math.hypot(s.x - cur.x, s.y - cur.y) > moveThreshold ||
        Boolean(s.pressed && s.pressed > 0) ||
        (s.shape || 'arrow') !== cur.shape
      ) {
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

  // Physical press/hold envelope from real mouse button state
  let holdPress = 0;
  if (smoothedSamples.length > 0 && cur.loIndex >= 0) {
    if (cur.pressed) {
      let pressStartT = smoothedSamples[cur.loIndex].t;
      for (let i = cur.loIndex; i >= 0; i--) {
        const s = smoothedSamples[i];
        if (!s.pressed) break;
        pressStartT = s.t;
        if (t - s.t > 0.08) break;
      }
      holdPress = easeOutCubic((t - pressStartT) / 0.035);
    } else {
      for (let i = cur.loIndex; i >= 0; i--) {
        const s = smoothedSamples[i];
        const age = t - s.t;
        if (age > 0.11) break;
        if (s.pressed && s.pressed > 0) {
          holdPress = 1 - easeOutCubic(age / 0.1);
          break;
        }
      }
    }
  }

  // Tactile click press-and-release impulse (ensures even ultra-fast taps feel crisp)
  let clickImpulse = 0;
  const ripples: ActiveRipple[] = [];
  const rippleDuration = 0.55;

  for (const c of clicks) {
    const age = t - c.t;
    if (age >= 0 && age <= 0.19) {
      const impulse =
        age < 0.045
          ? easeOutCubic(age / 0.045)
          : 1 - easeOutCubic((age - 0.045) / 0.145);
      if (impulse > clickImpulse) clickImpulse = impulse;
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

  const pressAmount = clamp(Math.max(holdPress, clickImpulse), 0, 1);
  const clickScale = 1 - 0.15 * pressAmount;

  return {
    x: cur.x,
    y: cur.y,
    vx,
    vy,
    opacity,
    clickScale,
    pressAmount,
    shape: cur.shape,
    pressed: cur.pressed,
    ripples,
  };
}
