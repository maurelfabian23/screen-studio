import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FolderOpen, HardDrive, Play, X, Zap } from 'lucide-react';
import { getOutputDimensions, renderFrame } from '../engine/compositor';
import { CursorSample, RecordingData, StudioSettings, ZoomSegment } from '../types/studio';

interface ExportModalProps {
  recording: RecordingData;
  zoomSegments: ZoomSegment[];
  smoothedCursor: CursorSample[];
  settings: StudioSettings;
  trimStart: number;
  trimEnd: number;
  customBgImage: HTMLImageElement | null;
  onClose: () => void;
}

type ResolutionKey = '480p' | '720p' | '1080p' | '1440p' | '4k' | 'original';
type FormatKey = 'mp4' | 'webm' | 'mov' | 'gif';
type QualityKey = 'light' | 'balanced' | 'high' | 'max';

const RESOLUTION_HEIGHTS: Record<Exclude<ResolutionKey, 'original'>, number> = {
  '480p': 480,
  '720p': 720,
  '1080p': 1080,
  '1440p': 1440,
  '4k': 2160,
};

function estimateFileSizeMB(
  width: number,
  height: number,
  fps: number,
  durationSec: number,
  format: FormatKey,
  quality: QualityKey,
  hasAudio: boolean
): number {
  const pixelsPerSec = width * height * fps;
  const base4k60Pixels = 3840 * 2160 * 60;
  const scaleFactor = pixelsPerSec / base4k60Pixels;

  const base4k60Mbps: Record<QualityKey, number> = {
    light: 12,
    balanced: 22,
    high: 36,
    max: 58,
  };

  let videoMbps = base4k60Mbps[quality] * Math.pow(Math.max(0.04, scaleFactor), 0.78);
  if (format === 'webm') videoMbps *= 0.82;
  if (format === 'gif') videoMbps *= 1.35;

  const audioMbps = hasAudio && format !== 'gif' ? 0.192 : 0;
  const totalMegabits = (videoMbps + audioMbps) * Math.max(0.5, durationSec);
  return Math.max(0.2, totalMegabits / 8);
}

function getTargetVideoBps(width: number, height: number, fps: number, quality: QualityKey): number {
  const scale = (width * height * fps) / (1920 * 1080 * 30);
  const base1080p30: Record<QualityKey, number> = {
    light: 3_500_000,
    balanced: 6_500_000,
    high: 11_000_000,
    max: 18_000_000,
  };
  return Math.round(
    Math.max(1_200_000, Math.min(45_000_000, base1080p30[quality] * Math.pow(Math.max(0.18, scale), 0.78)))
  );
}

export const ExportModal: React.FC<ExportModalProps> = ({
  recording,
  zoomSegments,
  smoothedCursor,
  settings,
  trimStart,
  trimEnd,
  customBgImage,
  onClose,
}) => {
  const [resolution, setResolution] = useState<ResolutionKey>('original');
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [format, setFormat] = useState<FormatKey>('mp4');
  const [quality, setQuality] = useState<QualityKey>('high');

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [frameStatus, setFrameStatus] = useState('');
  const [etaText, setEtaText] = useState('');
  const [donePath, setDonePath] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cancelledRef = useRef(false);
  const activeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exporting, onClose]);

  const baseHeight =
    resolution === 'original' ? Math.max(480, recording.height || 1080) : RESOLUTION_HEIGHTS[resolution];

  const dims = useMemo(
    () => getOutputDimensions(settings.aspectRatio, baseHeight),
    [settings.aspectRatio, baseHeight]
  );

  const speed = Math.max(0.5, Math.min(2, settings.playbackSpeed || 1));
  const rawTrimDur = Math.max(0.2, trimEnd - trimStart);
  const outputDur = rawTrimDur / speed;
  const effectiveFps = format === 'gif' ? Math.min(fps, 20) : fps;

  // Use ultra-fast continuous GPU pipeline for all standard resolutions & MP4/MOV/WebM;
  // reserve deterministic frame-by-frame only for 4K UHD or GIF
  const useFastGpuMode = resolution !== '4k' && format !== 'gif';

  const estimatedMB = useMemo(
    () =>
      estimateFileSizeMB(
        dims.width,
        dims.height,
        effectiveFps,
        outputDur,
        format,
        quality,
        recording.hasAudio && !settings.muteAudio
      ),
    [dims.width, dims.height, effectiveFps, outputDur, format, quality, recording.hasAudio, settings.muteAudio]
  );

  const seekVideo = (video: HTMLVideoElement, targetTime: number): Promise<void> => {
    return new Promise((resolve) => {
      const clamped = Math.max(0, Math.min(video.duration || targetTime, targetTime));
      if (Math.abs(video.currentTime - clamped) < 0.002 && video.readyState >= 2) {
        resolve();
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        video.removeEventListener('seeked', done);
        resolve();
      };
      video.addEventListener('seeked', done);
      video.currentTime = clamped;
      setTimeout(done, 400);
    });
  };

  /**
   * Fast continuous GPU export: plays source videos forward without per-frame seeking,
   * captures rendered canvas via Chromium hardware MediaRecorder, then instant-muxes via FFmpeg.
   */
  const runFastGpuExport = async (
    outputPath: string,
    screenVid: HTMLVideoElement,
    webcamVid: HTMLVideoElement | null,
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D
  ) => {
    await seekVideo(screenVid, trimStart);
    if (webcamVid) await seekVideo(webcamVid, trimStart);

    // Render first frame before starting stream
    renderFrame(
      ctx,
      dims.width,
      dims.height,
      trimStart,
      { screenVideo: screenVid, webcamVideo: webcamVid, customBgImage },
      recording,
      zoomSegments,
      smoothedCursor,
      settings
    );

    const stream = canvas.captureStream(effectiveFps);
    const candidates =
      format === 'webm'
        ? ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm']
        : ['video/webm;codecs=h264', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
    const isH264Input = mimeType.includes('h264');

    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: getTargetVideoBps(dims.width, dims.height, effectiveFps, quality),
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const stopPromise = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    screenVid.playbackRate = speed;
    if (webcamVid) webcamVid.playbackRate = speed;

    let rafId = 0;
    const startWall = performance.now();

    const finishPlayback = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      screenVid.pause();
      if (webcamVid) webcamVid.pause();
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      stream.getTracks().forEach((t) => t.stop());
    };

    activeCleanupRef.current = finishPlayback;

    const tick = () => {
      if (cancelledRef.current) {
        finishPlayback();
        return;
      }
      const curT = screenVid.currentTime;
      renderFrame(
        ctx,
        dims.width,
        dims.height,
        Math.min(curT, trimEnd),
        { screenVideo: screenVid, webcamVideo: webcamVid, customBgImage },
        recording,
        zoomSegments,
        smoothedCursor,
        settings
      );

      const ratio = Math.max(0, Math.min(1, (curT - trimStart) / rawTrimDur));
      // Reserve last 8% for fast FFmpeg muxing
      setProgress(Math.min(92, Math.round(ratio * 92)));
      setFrameStatus(
        `Grabando flujo GPU (${dims.width}×${dims.height} · ${effectiveFps}fps) — ${Math.max(0, curT - trimStart).toFixed(1)}s / ${rawTrimDur.toFixed(1)}s`
      );
      const elapsedSec = (performance.now() - startWall) / 1000;
      const remSec = Math.max(0, outputDur - elapsedSec);
      setEtaText(`Restante aprox.: ${Math.ceil(remSec)}s`);

      if (curT >= trimEnd - 0.03 || screenVid.ended) {
        finishPlayback();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    recorder.start(250);
    await screenVid.play();
    if (webcamVid) webcamVid.play().catch(() => {});
    rafId = requestAnimationFrame(tick);

    const renderedBlob = await stopPromise;
    activeCleanupRef.current = null;

    if (cancelledRef.current) {
      setExporting(false);
      return;
    }

    setProgress(95);
    setFrameStatus('Empaquetando video y audio con aceleración GPU...');
    setEtaText('Casi listo...');

    const tempVideoBuffer = await renderedBlob.arrayBuffer();
    const res = await window.screenStudio.fastMuxExport({
      tempVideoBuffer,
      isH264Input,
      outputPath,
      width: dims.width,
      height: dims.height,
      fps: effectiveFps as 24 | 30 | 60,
      format,
      quality,
      audioSourcePath: recording.screenFilePath,
      trimStart,
      duration: outputDur,
      hasAudio: recording.hasAudio,
      muteAudio: settings.muteAudio,
      playbackSpeed: speed,
    });

    setProgress(100);
    setExporting(false);
    if (res.ok && res.outputPath) {
      setDonePath(res.outputPath);
    } else {
      setErrorMsg('No se pudo completar la exportación.');
    }
  };

  /**
   * Frame-by-frame deterministic export for 4K UHD & GIF
   */
  const runFrameByFrameExport = async (
    outputPath: string,
    screenVid: HTMLVideoElement,
    webcamVid: HTMLVideoElement | null,
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D
  ) => {
    const totalFrames = Math.max(1, Math.round(outputDur * effectiveFps));

    await window.screenStudio.startExport({
      outputPath,
      width: dims.width,
      height: dims.height,
      fps: effectiveFps as 24 | 30 | 60,
      format,
      quality,
      audioSourcePath: recording.screenFilePath,
      trimStart,
      duration: outputDur,
      hasAudio: recording.hasAudio,
      muteAudio: settings.muteAudio,
      playbackSpeed: speed,
    });

    const jpegQuality =
      quality === 'max' ? 0.95 : quality === 'high' ? 0.91 : quality === 'balanced' ? 0.85 : 0.78;
    const startTimeMs = performance.now();

    for (let i = 0; i < totalFrames; i++) {
      if (cancelledRef.current) break;

      const sourceT = Math.min(trimEnd, trimStart + (i / effectiveFps) * speed);
      await seekVideo(screenVid, sourceT);
      if (webcamVid) {
        await seekVideo(webcamVid, sourceT);
      }
      if (cancelledRef.current) break;

      renderFrame(
        ctx,
        dims.width,
        dims.height,
        sourceT,
        { screenVideo: screenVid, webcamVideo: webcamVid, customBgImage },
        recording,
        zoomSegments,
        smoothedCursor,
        settings
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', jpegQuality)
      );
      if (!blob || cancelledRef.current) break;

      const ab = await blob.arrayBuffer();
      if (cancelledRef.current) break;

      await window.screenStudio.sendExportFrame(ab);

      const pct = Math.round(((i + 1) / totalFrames) * 100);
      setProgress(pct);
      setFrameStatus(`Fotograma ${i + 1} / ${totalFrames} (${dims.width}×${dims.height})`);

      if (i > 4) {
        const elapsed = (performance.now() - startTimeMs) / 1000;
        const remaining = (elapsed / (i + 1)) * (totalFrames - i - 1);
        setEtaText(`Restante aprox.: ${Math.ceil(remaining)}s`);
      }
    }

    if (cancelledRef.current) {
      await window.screenStudio.cancelExport().catch(() => {});
      setExporting(false);
      return;
    }

    setFrameStatus('Finalizando codificación con FFmpeg...');
    const res = await window.screenStudio.finishExport();
    setExporting(false);
    if (res.ok && res.outputPath) {
      setDonePath(res.outputPath);
    } else {
      setErrorMsg('No se pudo completar la exportación.');
    }
  };

  const handleStartExport = async () => {
    setErrorMsg(null);
    const pick = await window.screenStudio.pickExportPath({
      format,
      defaultName: `Screen-Studio-${resolution}-${effectiveFps}fps`,
    });
    if (pick.canceled || !pick.filePath) return;

    cancelledRef.current = false;
    setExporting(true);
    setProgress(0);
    setEtaText('');
    setDonePath(null);

    const screenVid = document.createElement('video');
    screenVid.muted = true;
    screenVid.playsInline = true;
    screenVid.src = recording.screenUrl;
    await new Promise<void>((res) => {
      screenVid.onloadeddata = () => res();
      screenVid.onerror = () => res();
    });

    let webcamVid: HTMLVideoElement | null = null;
    if (recording.webcamUrl && settings.showWebcam) {
      webcamVid = document.createElement('video');
      webcamVid.muted = true;
      webcamVid.playsInline = true;
      webcamVid.src = recording.webcamUrl;
      await new Promise<void>((res) => {
        webcamVid!.onloadeddata = () => res();
        webcamVid!.onerror = () => res();
      });
    }

    const canvas = document.createElement('canvas');
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      setErrorMsg('No se pudo crear el contexto de renderizado 2D.');
      setExporting(false);
      return;
    }

    try {
      if (useFastGpuMode) {
        await runFastGpuExport(pick.filePath, screenVid, webcamVid, canvas, ctx);
      } else {
        await runFrameByFrameExport(pick.filePath, screenVid, webcamVid, canvas, ctx);
      }
    } catch (err: any) {
      if (activeCleanupRef.current) {
        activeCleanupRef.current();
        activeCleanupRef.current = null;
      }
      await window.screenStudio.cancelExport().catch(() => {});
      setExporting(false);
      if (!cancelledRef.current) {
        setErrorMsg(err?.message || String(err));
      }
    }
  };

  const handleCancel = async () => {
    cancelledRef.current = true;
    if (activeCleanupRef.current) {
      activeCleanupRef.current();
      activeCleanupRef.current = null;
    }
    await window.screenStudio.cancelExport().catch(() => {});
    setExporting(false);
  };

  return (
    <div
      className="overlay-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !exporting) {
          onClose();
        }
      }}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Download size={18} color="#8b5cf6" aria-hidden="true" />
            <h2 id="export-modal-title" style={{ fontSize: 17, fontWeight: 700 }}>
              Exportar grabación
            </h2>
          </div>
          {!exporting && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Cerrar ventana de exportación"
              title="Cerrar"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          )}
        </div>

        {!exporting && !donePath && (
          <>
            <div className="control-group">
              <div className="control-row">
                <span>Resolución de salida</span>
                <span className="value-pill">
                  {dims.width} × {dims.height}
                </span>
              </div>
              <div className="segmented">
                {(['480p', '720p', '1080p', '1440p', '4k', 'original'] as ResolutionKey[]).map((res) => (
                  <button
                    key={res}
                    className={resolution === res ? 'active' : ''}
                    onClick={() => setResolution(res)}
                  >
                    {res === 'original' ? 'Original' : res === '4k' ? '4K' : res}
                  </button>
                ))}
              </div>
            </div>

            <div className="control-group">
              <div className="control-row">
                <span>Fotogramas por segundo (FPS)</span>
                <span className="value-pill">{effectiveFps} fps</span>
              </div>
              <div className="segmented">
                {([24, 30, 60] as const).map((f) => (
                  <button key={f} className={fps === f ? 'active' : ''} onClick={() => setFps(f)}>
                    {f} fps
                  </button>
                ))}
              </div>
            </div>

            <div className="control-group">
              <div className="control-row">
                <span>Formato</span>
              </div>
              <div className="segmented">
                <button className={format === 'mp4' ? 'active' : ''} onClick={() => setFormat('mp4')}>
                  MP4
                </button>
                <button className={format === 'webm' ? 'active' : ''} onClick={() => setFormat('webm')}>
                  WebM
                </button>
                <button className={format === 'mov' ? 'active' : ''} onClick={() => setFormat('mov')}>
                  MOV
                </button>
                <button className={format === 'gif' ? 'active' : ''} onClick={() => setFormat('gif')}>
                  GIF
                </button>
              </div>
            </div>

            <div className="control-group">
              <div className="control-row">
                <span>Perfil de calidad / compresión</span>
              </div>
              <div className="segmented">
                <button className={quality === 'light' ? 'active' : ''} onClick={() => setQuality('light')}>
                  Web ligero
                </button>
                <button className={quality === 'balanced' ? 'active' : ''} onClick={() => setQuality('balanced')}>
                  Equilibrado
                </button>
                <button className={quality === 'high' ? 'active' : ''} onClick={() => setQuality('high')}>
                  Alta
                </button>
                <button className={quality === 'max' ? 'active' : ''} onClick={() => setQuality('max')}>
                  Máxima
                </button>
              </div>
            </div>

            <div className="estimate-banner">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <HardDrive size={18} color="#22d3ee" />
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                    <span>Peso aproximado estimado</span>
                    <span
                      className="badge"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        color: useFastGpuMode ? '#10b981' : '#fbbf24',
                      }}
                    >
                      <Zap size={10} />
                      {useFastGpuMode ? 'GPU Rápido' : 'Precisión 4K/GIF'}
                    </span>
                  </div>
                  <div className="meta-inline-list">
                    <span>Duración: {outputDur.toFixed(1)}s</span>
                    <span>Velocidad: {speed}x</span>
                    <span>{dims.width}×{dims.height}</span>
                  </div>
                </div>
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#22d3ee', fontVariantNumeric: 'tabular-nums' }}>
                ~{estimatedMB >= 100 ? estimatedMB.toFixed(0) : estimatedMB.toFixed(1)} MB
              </div>
            </div>

            {errorMsg && (
              <div className="status-banner" role="alert">
                <span>{errorMsg}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              <button type="button" className="btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="button" className="btn-white-pill" onClick={handleStartExport}>
                <FolderOpen size={14} />
                Elegir ubicación y exportar
              </button>
            </div>
          </>
        )}

        {exporting && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '8px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
              <span>{useFastGpuMode ? 'Exportando con aceleración GPU...' : 'Renderizando fotogramas...'}</span>
              <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{progress}%</strong>
            </div>
            <div
              className="progress-bar-bg"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progreso de exportación"
            >
              <div
                className="progress-bar-fill"
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})` }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-secondary)' }}>
              <span>{frameStatus}</span>
              <span>{etaText}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
              <button type="button" className="btn btn-danger" onClick={handleCancel}>
                Cancelar exportación
              </button>
            </div>
          </div>
        )}

        {donePath && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: '10px 0' }}>
            <CheckCircle2 size={44} color="#10b981" aria-hidden="true" />
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>Grabación exportada correctamente</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4, wordBreak: 'break-all' }}>
                {donePath}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
              <button type="button" className="btn" onClick={() => window.screenStudio.showInFolder(donePath)}>
                <FolderOpen size={15} />
                Mostrar en carpeta
              </button>
              <button type="button" className="btn-white-pill" onClick={() => window.screenStudio.openPath(donePath)}>
                <Play size={14} />
                Abrir video
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
