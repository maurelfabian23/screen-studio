import { AspectRatioOption, CursorSample, CursorStyleOption, RecordingData, StudioSettings, ZoomSegment } from '../types/studio';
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

function drawCustomCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scaleFactor: number,
  style: CursorStyleOption,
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
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#111827';
    ctx.stroke();
  } else if (style === 'modern') {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 22);
    ctx.lineTo(6.2, 16.8);
    ctx.lineTo(10.5, 25.5);
    ctx.lineTo(13.8, 24);
    ctx.lineTo(9.4, 15.2);
    ctx.lineTo(16.8, 15.2);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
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
          cursor.opacity * (0.18 / i) * blurStrength
        );
      }
    }

    const pt = projectPoint(cursor.x, cursor.y);
    drawCustomCursor(ctx, pt.px, pt.py, cursorScale, settings.cursorStyle, cursor.opacity);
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
