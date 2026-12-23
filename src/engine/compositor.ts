import {
  AspectRatioOption,
  CursorSample,
  CursorShape,
  CursorStyleOption,
  RecordingData,
  StudioSettings,
  ZoomSegment,
} from '../types/studio';
import { evaluateCamera } from './autoZoom';
import { drawBackground } from './backgrounds';
import { evaluateCursor } from './cursorSmoothing';

export function getOutputDimensions(
  aspectRatio: AspectRatioOption,
  baseHeight: number
): { width: number; height: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  switch (aspectRatio) {
    case '16:9':
      return { width: even((baseHeight * 16) / 9), height: even(baseHeight) };
    case '4:3':
      return { width: even((baseHeight * 4) / 3), height: even(baseHeight) };
    case '1:1':
      return { width: even(baseHeight), height: even(baseHeight) };
    case '9:16':
      return { width: even((baseHeight * 9) / 16), height: even(baseHeight) };
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawPointerHand(
  ctx: CanvasRenderingContext2D,
  style: CursorStyleOption,
  pressAmount: number
) {
  const strokeColor = style === 'modern' ? '#09090b' : '#0f172a';
  const fillColor = pressAmount > 0.15 ? '#f1f5f9' : '#ffffff';
  const pressDip = pressAmount * 1.4;
  const fingerFlex = pressAmount * 1.3;

  ctx.save();
  // Fingertip presses slightly downward and pitches naturally on click
  ctx.translate(0, pressDip);
  ctx.rotate(-pressAmount * 0.085);

  // Authentic pointing hand path with index fingertip hotspot anchored at (0, 0)
  ctx.beginPath();
  ctx.moveTo(-2.1, 2.3 + fingerFlex * 0.25);
  ctx.bezierCurveTo(-2.1, 0.3, -1.1, 0, 0, 0);
  ctx.bezierCurveTo(1.1, 0, 2.1, 0.3, 2.1, 2.3 + fingerFlex * 0.25);
  ctx.lineTo(2.1, 9.8);
  // Middle finger
  ctx.quadraticCurveTo(4.0, 8.1, 5.9, 9.8);
  ctx.lineTo(5.9, 11.2);
  // Ring finger
  ctx.quadraticCurveTo(7.7, 9.1, 9.4, 10.8);
  ctx.lineTo(9.4, 12.4);
  // Pinky finger & outer right palm
  ctx.quadraticCurveTo(11.1, 10.8, 12.5, 12.5);
  ctx.bezierCurveTo(13.0, 15.6, 12.6, 19.2, 10.6, 22.0);
  ctx.quadraticCurveTo(9.7, 23.1, 8.1, 23.1);
  // Wrist / palm base
  ctx.lineTo(2.5, 23.1);
  ctx.quadraticCurveTo(0.8, 23.1, -0.4, 21.8);
  // Thumb curving outward to the left
  ctx.bezierCurveTo(-2.3, 19.6, -4.6, 16.8, -6.6, 14.2);
  ctx.bezierCurveTo(-7.6, 12.8, -6.8, 11.0, -5.2, 11.3);
  ctx.bezierCurveTo(-3.9, 11.5, -2.8, 12.6, -2.1, 13.7);
  ctx.closePath();

  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = strokeColor;
  ctx.stroke();

  // Crisp knuckle/finger separator lines without drop shadow
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.beginPath();
  ctx.moveTo(2.1, 10.1);
  ctx.lineTo(2.1, 14.5);
  ctx.moveTo(5.9, 10.9);
  ctx.lineTo(5.9, 15.1);
  ctx.moveTo(9.4, 11.9);
  ctx.lineTo(9.4, 15.7);
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.stroke();

  ctx.restore();
}

function drawIBeam(ctx: CanvasRenderingContext2D) {
  const path = () => {
    ctx.beginPath();
    // Vertical stem
    ctx.moveTo(0, -9.5);
    ctx.lineTo(0, 9.5);
    // Top serifs
    ctx.moveTo(-4.2, -10);
    ctx.quadraticCurveTo(-1.4, -10, 0, -8.5);
    ctx.quadraticCurveTo(1.4, -10, 4.2, -10);
    // Bottom serifs
    ctx.moveTo(-4.2, 10);
    ctx.quadraticCurveTo(-1.4, 10, 0, 8.5);
    ctx.quadraticCurveTo(1.4, 10, 4.2, 10);
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  path();
  ctx.lineWidth = 3.6;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  path();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();
}

function drawResizeArrow(ctx: CanvasRenderingContext2D, angleRad: number) {
  ctx.save();
  ctx.rotate(angleRad);
  ctx.beginPath();
  ctx.moveTo(-10.5, 0);
  ctx.lineTo(-5.2, -4.6);
  ctx.lineTo(-5.2, -1.7);
  ctx.lineTo(5.2, -1.7);
  ctx.lineTo(5.2, -4.6);
  ctx.lineTo(10.5, 0);
  ctx.lineTo(5.2, 4.6);
  ctx.lineTo(5.2, 1.7);
  ctx.lineTo(-5.2, 1.7);
  ctx.lineTo(-5.2, 4.6);
  ctx.closePath();
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();
}

function drawMoveArrows(ctx: CanvasRenderingContext2D) {
  ctx.beginPath();
  ctx.moveTo(0, -10.5);
  ctx.lineTo(3.8, -6);
  ctx.lineTo(1.5, -6);
  ctx.lineTo(1.5, -1.5);
  ctx.lineTo(6, -1.5);
  ctx.lineTo(6, -3.8);
  ctx.lineTo(10.5, 0);
  ctx.lineTo(6, 3.8);
  ctx.lineTo(6, 1.5);
  ctx.lineTo(1.5, 1.5);
  ctx.lineTo(1.5, 6);
  ctx.lineTo(3.8, 6);
  ctx.lineTo(0, 10.5);
  ctx.lineTo(-3.8, 6);
  ctx.lineTo(-1.5, 6);
  ctx.lineTo(-1.5, 1.5);
  ctx.lineTo(-6, 1.5);
  ctx.lineTo(-6, 3.8);
  ctx.lineTo(-10.5, 0);
  ctx.lineTo(-6, -3.8);
  ctx.lineTo(-6, -1.5);
  ctx.lineTo(-1.5, -1.5);
  ctx.lineTo(-1.5, -6);
  ctx.lineTo(-3.8, -6);
  ctx.closePath();
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
}

function drawCrosshair(ctx: CanvasRenderingContext2D) {
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.lineTo(9, 0);
    ctx.moveTo(0, -9);
    ctx.lineTo(0, 9);
  };
  ctx.lineCap = 'round';
  path();
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  path();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();
}

function drawNotAllowed(ctx: CanvasRenderingContext2D) {
  const path = () => {
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.moveTo(-5.8, -5.8);
    ctx.lineTo(5.8, 5.8);
  };
  ctx.lineCap = 'round';
  path();
  ctx.lineWidth = 3.8;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  path();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = '#ef4444';
  ctx.stroke();
}

function drawCustomCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scaleFactor: number,
  style: CursorStyleOption,
  shape: CursorShape,
  pressAmount: number,
  opacity: number
) {
  if (opacity <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(x, y);
  ctx.scale(scaleFactor, scaleFactor);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 1.5;
  ctx.shadowOffsetY = 2.5;

  if (style === 'circle') {
    const isPointer = shape === 'pointer';
    const r = isPointer ? 13 : 11.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle =
      pressAmount > 0.15
        ? 'rgba(255, 255, 255, 0.98)'
        : isPointer
          ? 'rgba(255, 255, 255, 0.84)'
          : 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.lineWidth = isPointer ? 2.8 : 2.3;
    ctx.strokeStyle = isPointer ? '#38bdf8' : '#111827';
    ctx.stroke();

    if (isPointer || pressAmount > 0.05) {
      ctx.shadowColor = 'transparent';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2 + pressAmount * 1.4, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Replicate real system cursor shapes for macOS & Modern vector styles
  if (shape === 'pointer') {
    drawPointerHand(ctx, style, pressAmount);
    ctx.restore();
    return;
  }
  if (shape === 'ibeam') {
    drawIBeam(ctx);
    ctx.restore();
    return;
  }
  if (shape === 'crosshair') {
    drawCrosshair(ctx);
    ctx.restore();
    return;
  }
  if (shape === 'resize-ew') {
    drawResizeArrow(ctx, 0);
    ctx.restore();
    return;
  }
  if (shape === 'resize-ns') {
    drawResizeArrow(ctx, Math.PI / 2);
    ctx.restore();
    return;
  }
  if (shape === 'resize-nwse') {
    drawResizeArrow(ctx, Math.PI / 4);
    ctx.restore();
    return;
  }
  if (shape === 'resize-nesw') {
    drawResizeArrow(ctx, -Math.PI / 4);
    ctx.restore();
    return;
  }
  if (shape === 'move') {
    drawMoveArrows(ctx);
    ctx.restore();
    return;
  }
  if (shape === 'not-allowed') {
    drawNotAllowed(ctx);
    ctx.restore();
    return;
  }

  // Default Arrow with tactile physical press tilt & dip
  if (pressAmount > 0.01) {
    ctx.translate(0, pressAmount * 0.9);
    ctx.rotate(-pressAmount * 0.055);
  }

  if (style === 'modern') {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 22);
    ctx.lineTo(6.2, 16.8);
    ctx.lineTo(10.5, 25.5);
    ctx.lineTo(13.8, 24);
    ctx.lineTo(9.4, 15.2);
    ctx.lineTo(16.8, 15.2);
    ctx.closePath();
    ctx.fillStyle = pressAmount > 0.2 ? '#e2e8f0' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#09090b';
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 24);
    ctx.lineTo(5.6, 18.4);
    ctx.lineTo(9.6, 27);
    ctx.lineTo(13.2, 25.3);
    ctx.lineTo(9.2, 16.8);
    ctx.lineTo(17.2, 16.8);
    ctx.closePath();
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  ctx.restore();
}

export interface MediaInputs {
  screenVideo: HTMLVideoElement;
  webcamVideo: HTMLVideoElement | null;
  customBgImage: HTMLImageElement | null;
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  t: number,
  media: MediaInputs,
  recording: RecordingData,
  zoomSegments: ZoomSegment[],
  smoothedCursor: CursorSample[],
  settings: StudioSettings
) {
  const uiScale = outH / 1080;

  // 1. Background
  drawBackground(ctx, outW, outH, settings.backgroundId, media.customBgImage);

  // 2. Compute video frame rect respecting padding and video aspect ratio
  const pad = settings.padding * uiScale;
  const availW = Math.max(64, outW - pad * 2);
  const availH = Math.max(64, outH - pad * 2);

  const srcW = media.screenVideo.videoWidth || recording.width || 1920;
  const srcH = media.screenVideo.videoHeight || recording.height || 1080;
  const srcRatio = srcW / srcH;
  const availRatio = availW / availH;

  let frameW = availW;
  let frameH = availH;
  if (srcRatio > availRatio) {
    frameW = availW;
    frameH = availW / srcRatio;
  } else {
    frameH = availH;
    frameW = availH * srcRatio;
  }

  const frameX = (outW - frameW) / 2;
  const frameY = (outH - frameH) / 2;
  const radius = settings.borderRadius * uiScale;

  // 3. Soft drop shadow
  if (settings.shadowIntensity > 0.01) {
    ctx.save();
    roundRectPath(ctx, frameX, frameY, frameW, frameH, radius);
    ctx.shadowColor = `rgba(0, 0, 0, ${0.58 * settings.shadowIntensity})`;
    ctx.shadowBlur = 65 * uiScale * settings.shadowIntensity;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 26 * uiScale * settings.shadowIntensity;
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.restore();
  }

  // 4. Evaluate camera & cursor
  const cam = evaluateCamera(t, zoomSegments, smoothedCursor, settings);
  const cursor = evaluateCursor(t, smoothedCursor, recording.clicks, settings);

  // 5. Clip to rounded frame and render zoomed screen + motion blur + ripples + optional custom cursor
  ctx.save();
  roundRectPath(ctx, frameX, frameY, frameW, frameH, radius);
  ctx.clip();

  ctx.fillStyle = '#09090b';
  ctx.fillRect(frameX, frameY, frameW, frameH);

  const drawScreenAtCamera = (cScale: number, cX: number, cY: number, alpha: number) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    const drawW = frameW * cScale;
    const drawH = frameH * cScale;
    const drawX = frameX + frameW / 2 - cX * drawW;
    const drawY = frameY + frameH / 2 - cY * drawH;

    if (media.screenVideo.readyState >= 2) {
      ctx.drawImage(media.screenVideo, drawX, drawY, drawW, drawH);
    }
    ctx.restore();
  };

  const camSpeed = Math.hypot(cam.vx, cam.vy) + Math.abs(cam.vScale) * 0.35;
  const blurStrength = settings.motionBlur;

  if (blurStrength > 0.05 && camSpeed > 0.14) {
    const samples = 5;
    const spread = Math.min(0.032, 0.022 * blurStrength * Math.min(2.2, camSpeed));
    drawScreenAtCamera(cam.scale, cam.centerX, cam.centerY, 1);
    for (let i = 1; i < samples; i++) {
      const f = (i / (samples - 1)) * spread;
      const sx = Math.max(0, Math.min(1, cam.centerX - cam.vx * f));
      const sy = Math.max(0, Math.min(1, cam.centerY - cam.vy * f));
      const ss = Math.max(1, cam.scale - cam.vScale * f);
      drawScreenAtCamera(ss, sx, sy, 0.24 * blurStrength);
    }
  } else {
    drawScreenAtCamera(cam.scale, cam.centerX, cam.centerY, 1);
  }

  const projectPoint = (nx: number, ny: number) => {
    const drawW = frameW * cam.scale;
    const drawH = frameH * cam.scale;
    const drawX = frameX + frameW / 2 - cam.centerX * drawW;
    const drawY = frameY + frameH / 2 - cam.centerY * drawH;
    return {
      px: drawX + nx * drawW,
      py: drawY + ny * drawH,
    };
  };

  // Click highlight ripples (active in both system-ripples and custom-smooth modes)
  if (settings.clickHighlight && cursor.ripples.length > 0) {
    for (const ripple of cursor.ripples) {
      const pt = projectPoint(ripple.x, ripple.y);
      const easeOut = 1 - Math.pow(1 - ripple.progress, 3);
      const maxR = 46 * uiScale * Math.sqrt(cam.scale);
      const r = 6 * uiScale + easeOut * maxR;
      const alpha = (1 - ripple.progress) * 0.82;

      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, r, 0, Math.PI * 2);
      ctx.strokeStyle = settings.clickHighlightColor;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(2, 4 * uiScale * (1 - ripple.progress * 0.5));
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pt.px, pt.py, r * 0.65, 0, Math.PI * 2);
      ctx.fillStyle = settings.clickHighlightColor;
      ctx.globalAlpha = alpha * 0.22;
      ctx.fill();
      ctx.restore();
    }
  }

  // Custom smoothed vector cursor ONLY when user selects 'custom-smooth' mode
  if (settings.cursorMode === 'custom-smooth' && settings.showCustomCursor && cursor.opacity > 0.01) {
    const cursorScale = settings.cursorSize * uiScale * cursor.clickScale * (0.9 + 0.1 * cam.scale);
    const cursorSpeed = Math.hypot(cursor.vx, cursor.vy);

    if (blurStrength > 0.1 && cursorSpeed > 0.45) {
      const trailCount = 3;
      for (let i = trailCount; i >= 1; i--) {
        const dtBack = i * 0.006 * blurStrength;
        const tx = Math.max(0, Math.min(1, cursor.x - cursor.vx * dtBack));
        const ty = Math.max(0, Math.min(1, cursor.y - cursor.vy * dtBack));
        const tPt = projectPoint(tx, ty);
        drawCustomCursor(
          ctx,
          tPt.px,
          tPt.py,
          cursorScale,
          settings.cursorStyle,
          cursor.shape,
          cursor.pressAmount,
          cursor.opacity * (0.18 / i) * blurStrength
        );
      }
    }

    const pt = projectPoint(cursor.x, cursor.y);
    drawCustomCursor(
      ctx,
      pt.px,
      pt.py,
      cursorScale,
      settings.cursorStyle,
      cursor.shape,
      cursor.pressAmount,
      cursor.opacity
    );
  }

  ctx.restore();

  // 6. Optional glass border
  if (settings.frameBorder) {
    ctx.save();
    roundRectPath(ctx, frameX, frameY, frameW, frameH, radius);
    ctx.lineWidth = Math.max(1.5, 2 * uiScale);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.stroke();
    ctx.restore();
  }

  // 7. Optional Webcam Overlay
  if (
    settings.showWebcam &&
    media.webcamVideo &&
    media.webcamVideo.readyState >= 2 &&
    media.webcamVideo.videoWidth > 0
  ) {
    const zoomShrink = settings.webcamScaleDownOnZoom ? 1 - (cam.scale - 1) * 0.12 : 1;
    const camSize = outH * settings.webcamSize * Math.max(0.65, zoomShrink);
    const margin = 34 * uiScale;

    const wRatio = media.webcamVideo.videoWidth / media.webcamVideo.videoHeight;
    const camW = settings.webcamShape === 'circle' ? camSize : camSize * Math.min(1.45, Math.max(1, wRatio));
    const camH = camSize;

    let camX = outW - camW - margin;
    let camY = outH - camH - margin;
    if (settings.webcamPosition === 'bottom-left') {
      camX = margin;
      camY = outH - camH - margin;
    } else if (settings.webcamPosition === 'top-right') {
      camX = outW - camW - margin;
      camY = margin;
    } else if (settings.webcamPosition === 'top-left') {
      camX = margin;
      camY = margin;
    }

    const camRadius = settings.webcamShape === 'circle' ? camH / 2 : 22 * uiScale;

    ctx.save();
    roundRectPath(ctx, camX, camY, camW, camH, camRadius);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
    ctx.shadowBlur = 28 * uiScale;
    ctx.shadowOffsetY = 10 * uiScale;
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, camX, camY, camW, camH, camRadius);
    ctx.clip();

    if (settings.webcamMirror) {
      ctx.translate(camX + camW, camY);
      ctx.scale(-1, 1);
      ctx.translate(-camX, -camY);
    }

    const targetRatio = camW / camH;
    let drawW = camW;
    let drawH = camH;
    let drawX = camX;
    let drawY = camY;
    if (wRatio > targetRatio) {
      drawH = camH;
      drawW = camH * wRatio;
      drawX = camX - (drawW - camW) / 2;
    } else {
      drawW = camW;
      drawH = camW / wRatio;
      drawY = camY - (drawH - camH) / 2;
    }
    ctx.drawImage(media.webcamVideo, drawX, drawY, drawW, drawH);
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, camX, camY, camW, camH, camRadius);
    ctx.lineWidth = Math.max(2, 2.5 * uiScale);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.stroke();
    ctx.restore();
  }
}
