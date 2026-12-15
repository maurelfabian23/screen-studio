import { ClickEvent, CursorSample, StudioSettings, ZoomSegment } from '../types/studio';
import { getCursorPositionAt } from './cursorSmoothing';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Generates intelligent auto-zoom segments by clustering nearby clicks.
 * Zooms smoothly into click zones and zooms out when the user moves away or finishes interacting.
 */
export function generateAutoZoom(
  clicks: ClickEvent[],
  duration: number,
  defaultScale = 2.0,
  transitionDuration = 0.65
): ZoomSegment[] {
  if (!clicks.length || duration <= 0.6) return [];

  const sorted = [...clicks].sort((a, b) => a.t - b.t);
  const clusters: ClickEvent[][] = [];

  for (const click of sorted) {
    const lastCluster = clusters[clusters.length - 1];
    if (!lastCluster) {
      clusters.push([click]);
      continue;
    }
    const lastClick = lastCluster[lastCluster.length - 1];
    const dt = click.t - lastClick.t;
    const dist = Math.hypot(click.x - lastClick.x, click.y - lastClick.y);

    if (dt <= 2.3 && dist <= 0.28) {
      lastCluster.push(click);
    } else {
      clusters.push([click]);
    }
  }

  const segments: ZoomSegment[] = [];
  for (let i = 0; i < clusters.length; i++) {
    const cluster = clusters[i];
    const first = cluster[0];
    const last = cluster[cluster.length - 1];

    const avgX = cluster.reduce((sum, c) => sum + c.x, 0) / cluster.length;
    const avgY = cluster.reduce((sum, c) => sum + c.y, 0) / cluster.length;

    const leadIn = Math.min(0.45, transitionDuration * 0.7);
    const holdAfter = 1.65;

    let startTime = Math.max(0, first.t - leadIn);
    let endTime = Math.min(duration, last.t + holdAfter);

    // Ensure minimum comfortable segment duration
    if (endTime - startTime < 1.8) {
      endTime = Math.min(duration, startTime + 1.8);
    }

    // Prevent overlap with previous segment (merge or trim)
    if (segments.length > 0) {
      const prev = segments[segments.length - 1];
      if (startTime < prev.endTime + 0.15) {
        const distPrev = Math.hypot(avgX - prev.targetX, avgY - prev.targetY);
        if (distPrev < 0.22 && startTime - prev.endTime < 0.1) {
          // Merge into previous segment
          prev.endTime = Math.max(prev.endTime, endTime);
          prev.targetX = (prev.targetX + avgX) / 2;
          prev.targetY = (prev.targetY + avgY) / 2;
          continue;
        } else {
          const mid = (prev.endTime + startTime) / 2;
          prev.endTime = Math.max(prev.startTime + 0.8, mid - 0.05);
          startTime = Math.max(prev.endTime + 0.08, mid + 0.05);
        }
      }
    }

    if (endTime - startTime >= 0.7) {
      segments.push({
        id: `zoom-${i}-${Math.round(startTime * 1000)}`,
        startTime,
        endTime,
        scale: defaultScale,
        targetX: clamp(avgX, 0.05, 0.95),
        targetY: clamp(avgY, 0.05, 0.95),
        transitionDuration,
      });
    }
  }

  return segments;
}

export interface CameraState {
  scale: number;
  centerX: number; // normalized [0..1]
  centerY: number; // normalized [0..1]
  vx: number; // normalized units/sec
  vy: number;
  vScale: number; // scale units/sec
}

function sampleCameraInstant(
  t: number,
  segments: ZoomSegment[],
  smoothedCursor: CursorSample[],
  settings: StudioSettings
): { scale: number; centerX: number; centerY: number } {
  if (!settings.autoZoomEnabled || segments.length === 0) {
    return { scale: 1, centerX: 0.5, centerY: 0.5 };
  }

  let bestWeight = 0;
  let activeSeg: ZoomSegment | null = null;

  for (const seg of segments) {
    if (t < seg.startTime || t > seg.endTime) continue;
    const dur = seg.endTime - seg.startTime;
    const trans = Math.min(seg.transitionDuration || settings.zoomTransitionDuration, dur * 0.45);

    let weight = 1;
    if (t - seg.startTime < trans && trans > 0) {
      weight = easeInOutCubic((t - seg.startTime) / trans);
    } else if (seg.endTime - t < trans && trans > 0) {
      weight = easeInOutCubic((seg.endTime - t) / trans);
    }

    if (weight > bestWeight) {
      bestWeight = weight;
      activeSeg = seg;
    }
  }

  if (!activeSeg || bestWeight <= 0.0001) {
    return { scale: 1, centerX: 0.5, centerY: 0.5 };
  }

  const scale = 1 + (activeSeg.scale - 1) * bestWeight;

  // Gently pan toward cursor while zoomed in so pointer doesn't leave zoomed viewport
  const cursorPos = getCursorPositionAt(t, smoothedCursor);
  const follow = clamp(settings.followCursorInZoom, 0, 1);
  const desiredX = activeSeg.targetX * (1 - follow * 0.55) + cursorPos.x * (follow * 0.55);
  const desiredY = activeSeg.targetY * (1 - follow * 0.55) + cursorPos.y * (follow * 0.55);

  const halfW = 0.5 / scale;
  const halfH = 0.5 / scale;
  const clampedTargetX = clamp(desiredX, halfW, 1 - halfW);
  const clampedTargetY = clamp(desiredY, halfH, 1 - halfH);

  const centerX = 0.5 + (clampedTargetX - 0.5) * bestWeight;
  const centerY = 0.5 + (clampedTargetY - 0.5) * bestWeight;

  return { scale, centerX, centerY };
}

export function evaluateCamera(
  t: number,
  segments: ZoomSegment[],
  smoothedCursor: CursorSample[],
  settings: StudioSettings
): CameraState {
  const cur = sampleCameraInstant(t, segments, smoothedCursor, settings);
  const dt = 1 / 60;
  const prev = sampleCameraInstant(Math.max(0, t - dt), segments, smoothedCursor, settings);

  return {
    scale: cur.scale,
    centerX: cur.centerX,
    centerY: cur.centerY,
    vx: (cur.centerX - prev.centerX) / dt,
    vy: (cur.centerY - prev.centerY) / dt,
    vScale: (cur.scale - prev.scale) / dt,
  };
}
