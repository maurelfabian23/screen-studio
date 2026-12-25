import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  Gauge,
  Image as ImageIcon,
  Lock,
  MousePointer,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { generateAutoZoom } from '../engine/autoZoom';
import { BACKGROUND_PRESETS } from '../engine/backgrounds';
import { getOutputDimensions, renderFrame } from '../engine/compositor';
import { smoothCursorTrack } from '../engine/cursorSmoothing';
import { AspectRatioOption, RecordingData, StudioSettings, ZoomSegment } from '../types/studio';
import { ExportModal } from './ExportModal';

interface EditorViewProps {
  recording: RecordingData;
  exportTrigger: number;
}

const DEFAULT_SETTINGS: StudioSettings = {
  aspectRatio: '16:9',
  backgroundId: 'sonoma-sunset',
  customBgDataUrl: null,
  padding: 90,
  borderRadius: 20,
  shadowIntensity: 0.78,
  frameBorder: true,

  autoZoomEnabled: true,
  defaultZoomScale: 2.0,
  zoomTransitionDuration: 0.6,
  followCursorInZoom: 0.55,
  motionBlur: 0.65,

  cursorMode: 'system-ripples',
  showCustomCursor: true,
  cursorSmoothing: 0.6,
  cursorSize: 1.35,
  cursorStyle: 'macos',
  hideIdleCursor: true,
  idleHideDelay: 2.2,
  clickHighlight: true,
  clickHighlightColor: '#ff6b2b',

  showWebcam: true,
  webcamPosition: 'bottom-right',
  webcamSize: 0.19,
  webcamShape: 'circle',
  webcamMirror: true,
  webcamScaleDownOnZoom: true,

  playbackSpeed: 1,
  muteAudio: false,
  volume: 1,
};

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ms}`;
}

function formatRulerTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const EditorView: React.FC<EditorViewProps> = ({ recording, exportTrigger }) => {
  const [settings, setSettings] = useState<StudioSettings>(() => ({
    ...DEFAULT_SETTINGS,
    showWebcam: Boolean(recording.webcamUrl),
    autoZoomEnabled: recording.autoZoomEnabled ?? DEFAULT_SETTINGS.autoZoomEnabled,
    cursorMode: recording.systemCursorHidden ? 'custom-smooth' : DEFAULT_SETTINGS.cursorMode,
  }));

  const [zoomSegments, setZoomSegments] = useState<ZoomSegment[]>(() =>
    recording.autoZoomEnabled === false
      ? []
      : generateAutoZoom(
          recording.clicks,
          recording.duration,
          DEFAULT_SETTINGS.defaultZoomScale,
          DEFAULT_SETTINGS.zoomTransitionDuration
        )
  );
  const [selectedZoomId, setSelectedZoomId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'bg' | 'zoom' | 'cursor' | 'cam'>('bg');
  const [bgFilter, setBgFilter] = useState<'all' | 'macos' | 'dark' | 'light'>('all');
  const [showExport, setShowExport] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(recording.duration);

  const [videoLocked, setVideoLocked] = useState(false);
  const [audioLocked, setAudioLocked] = useState(false);
  const [zoomLocked, setZoomLocked] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const customBgImageRef = useRef<HTMLImageElement | null>(null);
  const timelineLanesRef = useRef<HTMLDivElement | null>(null);

  const dragStateRef = useRef<{
    type: 'playhead' | 'zoom-move' | 'zoom-left' | 'zoom-right';
    zoomId?: string;
    startClientX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  useEffect(() => {
    if (exportTrigger > 0) {
      setShowExport(true);
    }
  }, [exportTrigger]);

  const smoothedCursor = useMemo(
    () => smoothCursorTrack(recording.cursorSamples, settings.cursorSmoothing),
    [recording.cursorSamples, settings.cursorSmoothing]
  );

  useEffect(() => {
    if (!settings.customBgDataUrl) {
      customBgImageRef.current = null;
      return;
    }
    const img = new Image();
    img.src = settings.customBgDataUrl;
    customBgImageRef.current = img;
  }, [settings.customBgDataUrl]);

  // Sync playbackRate, volume, and mute to <video> element
  useEffect(() => {
    const sv = screenVideoRef.current;
    const wv = webcamVideoRef.current;
    if (sv) {
      sv.playbackRate = settings.playbackSpeed;
      sv.volume = settings.volume;
      sv.muted = settings.muteAudio;
    }
    if (wv) {
      wv.playbackRate = settings.playbackSpeed;
    }
  }, [settings.playbackSpeed, settings.volume, settings.muteAudio]);

  const stateRef = useRef({
    settings,
    zoomSegments,
    smoothedCursor,
    trimStart,
    trimEnd,
    isPlaying,
  });
  stateRef.current = { settings, zoomSegments, smoothedCursor, trimStart, trimEnd, isPlaying };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !showExport) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'BUTTON') return;
        e.preventDefault();
        togglePlayPause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    let rafId = 0;

    const loop = () => {
      const { settings: st, zoomSegments: zs, smoothedCursor: sc, trimStart: tStart, trimEnd: tEnd } =
        stateRef.current;
      const canvas = canvasRef.current;
      const screenVid = screenVideoRef.current;
      const webcamVid = webcamVideoRef.current;

      if (canvas && screenVid) {
        const dims = getOutputDimensions(st.aspectRatio, 720);
        if (canvas.width !== dims.width || canvas.height !== dims.height) {
          canvas.width = dims.width;
          canvas.height = dims.height;
        }

        const t = screenVid.currentTime;
        if (!screenVid.paused && t >= tEnd) {
          screenVid.pause();
          if (webcamVid) webcamVid.pause();
          screenVid.currentTime = tStart;
          if (webcamVid) webcamVid.currentTime = tStart;
          setIsPlaying(false);
        }

        setCurrentTime(screenVid.currentTime);

        const ctx = canvas.getContext('2d');
        if (ctx) {
          renderFrame(
            ctx,
            canvas.width,
            canvas.height,
            screenVid.currentTime,
            {
              screenVideo: screenVid,
              webcamVideo: webcamVid,
              customBgImage: customBgImageRef.current,
            },
            recording,
            zs,
            sc,
            st
          );
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [recording]);

  // Global mouse move/up for timeline scrubbing & zoom segment drag/resize
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const drag = dragStateRef.current;
      const lanes = timelineLanesRef.current;
      if (!drag || !lanes) return;

      const rect = lanes.getBoundingClientRect();
      const dur = Math.max(0.1, recording.duration);

      if (drag.type === 'playhead') {
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        seekTo(ratio * dur);
        return;
      }

      const dxSec = ((e.clientX - drag.startClientX) / Math.max(1, rect.width)) * dur;

      if (drag.type === 'zoom-move' && drag.zoomId) {
        const len = drag.origEnd - drag.origStart;
        const newStart = Math.max(0, Math.min(dur - len, drag.origStart + dxSec));
        setZoomSegments((prev) =>
          prev.map((z) =>
            z.id === drag.zoomId ? { ...z, startTime: newStart, endTime: newStart + len } : z
          )
        );
      } else if (drag.type === 'zoom-left' && drag.zoomId) {
        const newStart = Math.max(0, Math.min(drag.origEnd - 0.5, drag.origStart + dxSec));
        setZoomSegments((prev) =>
          prev.map((z) => (z.id === drag.zoomId ? { ...z, startTime: newStart } : z))
        );
      } else if (drag.type === 'zoom-right' && drag.zoomId) {
        const newEnd = Math.min(dur, Math.max(drag.origStart + 0.5, drag.origEnd + dxSec));
        setZoomSegments((prev) =>
          prev.map((z) => (z.id === drag.zoomId ? { ...z, endTime: newEnd } : z))
        );
      }
    };

    const onMouseUp = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        setZoomSegments((prev) => [...prev].sort((a, b) => a.startTime - b.startTime));
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [recording.duration]);

  const togglePlayPause = () => {
    const sv = screenVideoRef.current;
    const wv = webcamVideoRef.current;
    if (!sv) return;

    if (sv.paused) {
      if (sv.currentTime < trimStart || sv.currentTime >= trimEnd - 0.05) {
        sv.currentTime = trimStart;
        if (wv) wv.currentTime = trimStart;
      } else if (wv) {
        wv.currentTime = sv.currentTime;
      }
      sv.playbackRate = settings.playbackSpeed;
      sv.volume = settings.volume;
      sv.muted = settings.muteAudio;
      sv.play().catch(() => {});
      if (wv) {
        wv.playbackRate = settings.playbackSpeed;
        wv.play().catch(() => {});
      }
      setIsPlaying(true);
    } else {
      sv.pause();
      if (wv) wv.pause();
      setIsPlaying(false);
    }
  };

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(recording.duration, t));
    if (screenVideoRef.current) screenVideoRef.current.currentTime = clamped;
    if (webcamVideoRef.current) webcamVideoRef.current.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const handleLanesMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = timelineLanesRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(ratio * recording.duration);
    dragStateRef.current = {
      type: 'playhead',
      startClientX: e.clientX,
      origStart: 0,
      origEnd: 0,
    };
  };

  const updateSetting = <K extends keyof StudioSettings>(key: K, val: StudioSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: val }));
    if (key === 'autoZoomEnabled' && val === true && zoomSegments.length === 0 && recording.clicks.length > 0) {
      const segs = generateAutoZoom(
        recording.clicks,
        recording.duration,
        settings.defaultZoomScale,
        settings.zoomTransitionDuration
      );
      setZoomSegments(segs);
    }
  };

  const regenerateAutoZoom = () => {
    const segs = generateAutoZoom(
      recording.clicks,
      recording.duration,
      settings.defaultZoomScale,
      settings.zoomTransitionDuration
    );
    setZoomSegments(segs);
    setSelectedZoomId(segs[0]?.id || null);
  };

  const addManualZoom = () => {
    const start = Math.max(0, currentTime - 0.25);
    const end = Math.min(recording.duration, start + 2.2);
    const pt = smoothedCursor.find((s) => s.t >= currentTime) || { x: 0.5, y: 0.5 };
    const newSeg: ZoomSegment = {
      id: `zoom-manual-${Date.now()}`,
      startTime: start,
      endTime: end,
      scale: settings.defaultZoomScale,
      targetX: pt.x,
      targetY: pt.y,
      transitionDuration: settings.zoomTransitionDuration,
    };
    setZoomSegments((prev) => [...prev, newSeg].sort((a, b) => a.startTime - b.startTime));
    setSelectedZoomId(newSeg.id);
    setActiveTab('zoom');
  };

  const selectedZoom = zoomSegments.find((z) => z.id === selectedZoomId) || null;

  const updateSelectedZoom = (patch: Partial<ZoomSegment>) => {
    if (!selectedZoomId) return;
    setZoomSegments((prev) => prev.map((z) => (z.id === selectedZoomId ? { ...z, ...patch } : z)));
  };

  const deleteSelectedZoom = () => {
    if (!selectedZoomId) return;
    setZoomSegments((prev) => prev.filter((z) => z.id !== selectedZoomId));
    setSelectedZoomId(null);
  };

  const handleCustomBgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSettings((prev) => ({
          ...prev,
          customBgDataUrl: reader.result as string,
          backgroundId: 'custom',
        }));
      }
    };
    reader.readAsDataURL(file);
  };

  const filteredBackgrounds =
    bgFilter === 'all'
      ? BACKGROUND_PRESETS
      : BACKGROUND_PRESETS.filter((b) => b.category === bgFilter);

  // Decorative waveform bars for Audio lane
  const waveformBars = useMemo(() => {
    const count = 68;
    return Array.from({ length: count }, (_, i) => {
      const h = 24 + Math.abs(Math.sin(i * 0.65) * 45 + Math.cos(i * 1.4) * 28);
      return Math.min(92, Math.round(h));
    });
  }, []);

  // Ruler marks
  const rulerTicks = useMemo(() => {
    const dur = Math.max(1, recording.duration);
    const step = dur <= 15 ? 2 : dur <= 45 ? 5 : dur <= 120 ? 10 : 20;
    const ticks: Array<{ t: number; major: boolean }> = [];
    for (let t = 0; t <= dur; t += step / 2) {
      ticks.push({ t, major: Math.abs(t % step) < 0.01 });
    }
    return ticks;
  }, [recording.duration]);

  const tabTitles = {
    bg: 'Fondos y Marco',
    zoom: 'Auto-Zoom',
    cursor: 'Cursor y Clics',
    cam: 'Cámara Web',
  };

  return (
    <div className="editor-shell">
      <video ref={screenVideoRef} src={recording.screenUrl} playsInline style={{ display: 'none' }} />
      {recording.webcamUrl && (
        <video ref={webcamVideoRef} src={recording.webcamUrl} muted playsInline style={{ display: 'none' }} />
      )}

      {/* 3-Column Obsidian Floating Workspace */}
      <div className="editor-workspace">
        {/* LEFT COLUMN: Vertical Rail + Library Drawer */}
        <div className="left-panel">
          <div className="left-rail" role="tablist" aria-label="Herramientas de edición">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'bg'}
              className={`rail-btn ${activeTab === 'bg' ? 'active' : ''}`}
              onClick={() => setActiveTab('bg')}
            >
              <ImageIcon size={17} />
              <span>Fondo</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'zoom'}
              className={`rail-btn ${activeTab === 'zoom' ? 'active' : ''}`}
              onClick={() => setActiveTab('zoom')}
            >
              <ZoomIn size={17} />
              <span>Zoom</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'cursor'}
              className={`rail-btn ${activeTab === 'cursor' ? 'active' : ''}`}
              onClick={() => setActiveTab('cursor')}
            >
              <MousePointer size={17} />
              <span>Cursor</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'cam'}
              className={`rail-btn ${activeTab === 'cam' ? 'active' : ''}`}
              onClick={() => setActiveTab('cam')}
            >
              <Camera size={17} />
              <span>Cámara</span>
            </button>
          </div>

          <div className="left-drawer">
            <div className="drawer-header">
              <span>{tabTitles[activeTab]}</span>
            </div>
            <div className="drawer-scroll">
              {activeTab === 'bg' && (
                <>
                  <div className="pill-filters">
                    {[
                      { id: 'all', label: 'Todos' },
                      { id: 'macos', label: 'macOS' },
                      { id: 'dark', label: 'Oscuros' },
                      { id: 'light', label: 'Claros' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        className={`pill-filter ${bgFilter === f.id ? 'active' : ''}`}
                        onClick={() => setBgFilter(f.id as any)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="bg-grid">
                    {filteredBackgrounds.map((bg) => (
                      <button
                        type="button"
                        key={bg.id}
                        className={`bg-swatch ${settings.backgroundId === bg.id ? 'active' : ''}`}
                        style={{ background: bg.previewCss }}
                        title={bg.name}
                        aria-label={`Fondo ${bg.name}`}
                        aria-pressed={settings.backgroundId === bg.id}
                        onClick={() => updateSetting('backgroundId', bg.id)}
                      />
                    ))}
                  </div>

                  <label className="btn btn-sm btn-file-label">
                    <Upload size={13} />
                    Subir imagen de fondo
                    <input type="file" accept="image/*" onChange={handleCustomBgUpload} className="sr-only" />
                  </label>
                </>
              )}

              {activeTab === 'zoom' && (
                <>
                  <button type="button" className="btn btn-sm" onClick={regenerateAutoZoom}>
                    <RefreshCw size={13} color="#22a6f2" />
                    Regenerar Auto-Zoom ({recording.clicks.length})
                  </button>
                  <button type="button" className="btn btn-sm" onClick={addManualZoom}>
                    <Plus size={13} />
                    Añadir Zoom en playhead
                  </button>

                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                    Zonas de zoom ({zoomSegments.length})
                  </div>

                  {zoomSegments.length === 0 && (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      No hay zonas de zoom. Haz clic en «Añadir Zoom» para crear una.
                    </div>
                  )}

                  {zoomSegments.map((z, idx) => (
                    <button
                      key={z.id}
                      className={`mode-card ${selectedZoomId === z.id ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedZoomId(z.id);
                        seekTo(z.startTime + 0.25);
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
                        <span>Zoom #{idx + 1}</span>
                        <span style={{ color: '#22a6f2' }}>{z.scale.toFixed(1)}x</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {formatTime(z.startTime)} → {formatTime(z.endTime)}
                      </div>
                    </button>
                  ))}
                </>
              )}

              {activeTab === 'cursor' && (
                <>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Modo de cursor</div>
                  <button
                    className={`mode-card ${settings.cursorMode === 'system-ripples' ? 'active' : ''}`}
                    onClick={() => updateSetting('cursorMode', 'system-ripples')}
                  >
                    <strong style={{ fontSize: 12 }}>Cursor del sistema + Ondas</strong>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                      Usa el puntero nativo capturado (cero retraso, sin doble cursor) + ondas al hacer clic.
                    </span>
                  </button>

                  <button
                    className={`mode-card ${settings.cursorMode === 'custom-smooth' ? 'active' : ''}`}
                    onClick={() => updateSetting('cursorMode', 'custom-smooth')}
                  >
                    <strong style={{ fontSize: 12 }}>Cursor cinematográfico</strong>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                      Puntero vectorial de alta precisión que replica la forma del sistema (flecha, dedo/mano, texto) y se acciona al hacer clic.
                    </span>
                  </button>
                </>
              )}

              {activeTab === 'cam' && (
                <>
                  {!recording.webcamUrl ? (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      No se grabó cámara web en esta sesión. Activa «Cámara web» antes de iniciar una nueva grabación.
                    </div>
                  ) : (
                    <>
                      <div className="switch-row">
                        <span>Mostrar cámara</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.showWebcam}
                          aria-label="Mostrar cámara"
                          className={`switch ${settings.showWebcam ? 'on' : ''}`}
                          onClick={() => updateSetting('showWebcam', !settings.showWebcam)}
                        />
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Posición rápida</div>
                      <div className="segmented">
                        <button
                          className={settings.webcamPosition === 'bottom-left' ? 'active' : ''}
                          onClick={() => updateSetting('webcamPosition', 'bottom-left')}
                        >
                          Inf. Izq
                        </button>
                        <button
                          className={settings.webcamPosition === 'bottom-right' ? 'active' : ''}
                          onClick={() => updateSetting('webcamPosition', 'bottom-right')}
                        >
                          Inf. Der
                        </button>
                      </div>
                      <div className="segmented">
                        <button
                          className={settings.webcamPosition === 'top-left' ? 'active' : ''}
                          onClick={() => updateSetting('webcamPosition', 'top-left')}
                        >
                          Sup. Izq
                        </button>
                        <button
                          className={settings.webcamPosition === 'top-right' ? 'active' : ''}
                          onClick={() => updateSetting('webcamPosition', 'top-right')}
                        >
                          Sup. Der
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* CENTER COLUMN: Floating Preview Card with Overlaid HUD & Vertical Volume */}
        <div className="center-preview-card">
          <canvas ref={canvasRef} className="preview-canvas" />

          {/* Right Vertical Volume Pill */}
          <div className="preview-volume-pill">
            <button
              type="button"
              className="icon-btn"
              disabled={audioLocked || !recording.hasAudio}
              onClick={() => updateSetting('muteAudio', !settings.muteAudio)}
              title={settings.muteAudio ? 'Activar audio' : 'Silenciar'}
              aria-label={settings.muteAudio ? 'Activar audio' : 'Silenciar audio'}
            >
              {settings.muteAudio || settings.volume === 0 || !recording.hasAudio ? (
                <VolumeX size={15} />
              ) : (
                <Volume2 size={15} />
              )}
            </button>
            <input
              type="range"
              className="volume-slider-vertical"
              aria-label="Volumen de reproducción"
              disabled={audioLocked || !recording.hasAudio}
              min={0}
              max={1}
              step={0.05}
              value={settings.muteAudio || !recording.hasAudio ? 0 : settings.volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                updateSetting('volume', v);
                if (v > 0 && settings.muteAudio) updateSetting('muteAudio', false);
              }}
            />
          </div>

          {/* Bottom Overlaid Preview HUD Bar */}
          <div className="preview-hud-bar">
            <div className="aspect-pills" role="group" aria-label="Relación de aspecto">
              {(['16:9', '4:3', '1:1', '9:16'] as AspectRatioOption[]).map((ar) => (
                <button
                  type="button"
                  key={ar}
                  aria-pressed={settings.aspectRatio === ar}
                  className={`aspect-pill ${settings.aspectRatio === ar ? 'active' : ''}`}
                  onClick={() => updateSetting('aspectRatio', ar)}
                >
                  {ar}
                </button>
              ))}
            </div>

            <div className="hud-transport">
              <button
                type="button"
                className="icon-btn"
                onClick={() => seekTo(currentTime - 5)}
                title="Retroceder 5 segundos"
                aria-label="Retroceder 5 segundos"
              >
                <RotateCcw size={14} />
              </button>
              <button
                type="button"
                className="btn-white-pill"
                style={{ width: 30, height: 30, padding: 0 }}
                onClick={togglePlayPause}
                title={isPlaying ? 'Pausar' : 'Reproducir'}
                aria-label={isPlaying ? 'Pausar reproducción' : 'Reproducir'}
              >
                {isPlaying ? <Pause size={13} /> : <Play size={13} />}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => seekTo(currentTime + 5)}
                title="Avanzar 5 segundos"
                aria-label="Avanzar 5 segundos"
              >
                <RotateCw size={14} />
              </button>
              <input
                type="range"
                aria-label="Posición de reproducción"
                min={0}
                max={recording.duration}
                step={0.05}
                value={currentTime}
                onChange={(e) => seekTo(Number(e.target.value))}
                style={{ flex: 1 }}
              />
              <span className="timecode">
                {formatTime(currentTime)} / {formatTime(recording.duration)}
              </span>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Contextual Settings Panel */}
        <div className="right-panel">
          <div className="drawer-header">
            <span>Ajustes de {tabTitles[activeTab]}</span>
          </div>
          <div className="settings-body">
            {activeTab === 'bg' && (
              <>
                <div className="control-group">
                  <div className="control-row">
                    <span>Margen (Padding)</span>
                    <span className="value-pill">{settings.padding}px</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Margen del marco"
                    min={0}
                    max={180}
                    value={settings.padding}
                    onChange={(e) => updateSetting('padding', Number(e.target.value))}
                  />
                </div>

                <div className="control-group">
                  <div className="control-row">
                    <span>Bordes redondeados</span>
                    <span className="value-pill">{settings.borderRadius}px</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Bordes redondeados"
                    min={0}
                    max={48}
                    value={settings.borderRadius}
                    onChange={(e) => updateSetting('borderRadius', Number(e.target.value))}
                  />
                </div>

                <div className="control-group">
                  <div className="control-row">
                    <span>Sombra del marco</span>
                    <span className="value-pill">{Math.round(settings.shadowIntensity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Sombra del marco"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.shadowIntensity}
                    onChange={(e) => updateSetting('shadowIntensity', Number(e.target.value))}
                  />
                </div>

                <div className="switch-row">
                  <span>Borde de cristal macOS</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.frameBorder}
                    aria-label="Borde de cristal macOS"
                    className={`switch ${settings.frameBorder ? 'on' : ''}`}
                    onClick={() => updateSetting('frameBorder', !settings.frameBorder)}
                  />
                </div>
              </>
            )}

            {activeTab === 'zoom' && (
              <>
                <div className="switch-row">
                  <span>Auto-Zoom inteligente</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.autoZoomEnabled}
                    aria-label="Auto-Zoom inteligente"
                    className={`switch ${settings.autoZoomEnabled ? 'on' : ''}`}
                    onClick={() => updateSetting('autoZoomEnabled', !settings.autoZoomEnabled)}
                  />
                </div>

                <div className="control-group">
                  <div className="control-row">
                    <span>Zoom por defecto</span>
                    <span className="value-pill">{settings.defaultZoomScale.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Zoom por defecto"
                    min={1.2}
                    max={3.5}
                    step={0.1}
                    value={settings.defaultZoomScale}
                    onChange={(e) => updateSetting('defaultZoomScale', Number(e.target.value))}
                  />
                </div>

                <div className="control-group">
                  <div className="control-row">
                    <span>Motion Blur (Desenfoque)</span>
                    <span className="value-pill">{Math.round(settings.motionBlur * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.motionBlur}
                    onChange={(e) => updateSetting('motionBlur', Number(e.target.value))}
                  />
                </div>

                <div className="control-group">
                  <div className="control-row">
                    <span>Seguimiento de cursor</span>
                    <span className="value-pill">{Math.round(settings.followCursorInZoom * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.followCursorInZoom}
                    onChange={(e) => updateSetting('followCursorInZoom', Number(e.target.value))}
                  />
                </div>

                {selectedZoom && (
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      background: 'var(--bg-card-alt)',
                      border: '1px solid var(--border-strong)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 12 }}>Zoom seleccionado</strong>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        aria-label="Eliminar zona de zoom seleccionada"
                        title="Eliminar zona de zoom"
                        onClick={deleteSelectedZoom}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    <div className="control-group">
                      <div className="control-row">
                        <span>Nivel de zoom</span>
                        <span className="value-pill">{selectedZoom.scale.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Nivel de zoom seleccionado"
                        min={1.2}
                        max={3.5}
                        step={0.1}
                        value={selectedZoom.scale}
                        onChange={(e) => updateSelectedZoom({ scale: Number(e.target.value) })}
                      />
                    </div>

                    <div className="control-group">
                      <div className="control-row">
                        <span>Objetivo X / Y</span>
                        <span className="value-pill">
                          {Math.round(selectedZoom.targetX * 100)}%, {Math.round(selectedZoom.targetY * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Objetivo horizontal X del zoom"
                        min={0.05}
                        max={0.95}
                        step={0.02}
                        value={selectedZoom.targetX}
                        onChange={(e) => updateSelectedZoom({ targetX: Number(e.target.value) })}
                      />
                      <input
                        type="range"
                        aria-label="Objetivo vertical Y del zoom"
                        min={0.05}
                        max={0.95}
                        step={0.02}
                        value={selectedZoom.targetY}
                        onChange={(e) => updateSelectedZoom({ targetY: Number(e.target.value) })}
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            {activeTab === 'cursor' && (
              <>
                <div className="switch-row">
                  <span>Resaltado de clics (Ondas)</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.clickHighlight}
                    aria-label="Resaltado de clics con ondas"
                    className={`switch ${settings.clickHighlight ? 'on' : ''}`}
                    onClick={() => updateSetting('clickHighlight', !settings.clickHighlight)}
                  />
                </div>

                {settings.clickHighlight && (
                  <div className="control-row">
                    <span>Color de onda</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="color"
                        aria-label="Color de onda de clic"
                        value={settings.clickHighlightColor}
                        onChange={(e) => updateSetting('clickHighlightColor', e.target.value)}
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 6,
                          border: 'none',
                          background: 'transparent',
                          cursor: 'pointer',
                        }}
                      />
                      <span className="value-pill">{settings.clickHighlightColor.toUpperCase()}</span>
                    </div>
                  </div>
                )}

                {settings.cursorMode === 'custom-smooth' && (
                  <>
                    <div className="control-group">
                      <div className="control-row">
                        <span>Suavizado de trayectoria</span>
                        <span className="value-pill">{Math.round(settings.cursorSmoothing * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Suavizado de trayectoria"
                        min={0}
                        max={1}
                        step={0.05}
                        value={settings.cursorSmoothing}
                        onChange={(e) => updateSetting('cursorSmoothing', Number(e.target.value))}
                      />
                    </div>

                    <div className="control-group">
                      <div className="control-row">
                        <span>Tamaño del puntero</span>
                        <span className="value-pill">{settings.cursorSize.toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Tamaño del puntero"
                        min={0.6}
                        max={2.8}
                        step={0.05}
                        value={settings.cursorSize}
                        onChange={(e) => updateSetting('cursorSize', Number(e.target.value))}
                      />
                    </div>

                    <div className="control-group">
                      <div className="control-row">
                        <span>Estilo</span>
                      </div>
                      <div className="segmented">
                        <button
                          type="button"
                          className={settings.cursorStyle === 'macos' ? 'active' : ''}
                          onClick={() => updateSetting('cursorStyle', 'macos')}
                        >
                          macOS
                        </button>
                        <button
                          type="button"
                          className={settings.cursorStyle === 'modern' ? 'active' : ''}
                          onClick={() => updateSetting('cursorStyle', 'modern')}
                        >
                          Moderno
                        </button>
                        <button
                          type="button"
                          className={settings.cursorStyle === 'circle' ? 'active' : ''}
                          onClick={() => updateSetting('cursorStyle', 'circle')}
                        >
                          Círculo
                        </button>
                      </div>
                    </div>

                    <div className="switch-row">
                      <span>Ocultar si está inactivo</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.hideIdleCursor}
                        aria-label="Ocultar cursor si está inactivo"
                        className={`switch ${settings.hideIdleCursor ? 'on' : ''}`}
                        onClick={() => updateSetting('hideIdleCursor', !settings.hideIdleCursor)}
                      />
                    </div>

                    {settings.hideIdleCursor && (
                      <div className="control-group">
                        <div className="control-row">
                          <span>Espera de inactividad</span>
                          <span className="value-pill">{settings.idleHideDelay.toFixed(1)}s</span>
                        </div>
                        <input
                          type="range"
                          aria-label="Espera de inactividad del cursor"
                          min={0.8}
                          max={6.0}
                          step={0.2}
                          value={settings.idleHideDelay}
                          onChange={(e) => updateSetting('idleHideDelay', Number(e.target.value))}
                        />
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {activeTab === 'cam' && (
              <>
                <div className="control-group">
                  <div className="control-row">
                    <span>Forma de burbuja</span>
                  </div>
                  <div className="segmented">
                    <button
                      type="button"
                      className={settings.webcamShape === 'circle' ? 'active' : ''}
                      onClick={() => updateSetting('webcamShape', 'circle')}
                    >
                      Círculo
                    </button>
                    <button
                      type="button"
                      className={settings.webcamShape === 'rounded' ? 'active' : ''}
                      onClick={() => updateSetting('webcamShape', 'rounded')}
                    >
                      Redondeado
                    </button>
                  </div>
                </div>

                <div className="control-group">
                  <div className="control-row">
                    <span>Tamaño</span>
                    <span className="value-pill">{Math.round(settings.webcamSize * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Tamaño de la cámara web"
                    min={0.1}
                    max={0.32}
                    step={0.01}
                    value={settings.webcamSize}
                    onChange={(e) => updateSetting('webcamSize', Number(e.target.value))}
                  />
                </div>

                <div className="switch-row">
                  <span>Efecto espejo</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.webcamMirror}
                    aria-label="Efecto espejo en cámara web"
                    className={`switch ${settings.webcamMirror ? 'on' : ''}`}
                    onClick={() => updateSetting('webcamMirror', !settings.webcamMirror)}
                  />
                </div>

                <div className="switch-row">
                  <span>Reducir al hacer zoom</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.webcamScaleDownOnZoom}
                    aria-label="Reducir cámara web al hacer zoom"
                    className={`switch ${settings.webcamScaleDownOnZoom ? 'on' : ''}`}
                    onClick={() => updateSetting('webcamScaleDownOnZoom', !settings.webcamScaleDownOnZoom)}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* BOTTOM TIMELINE CARD */}
      <div className="timeline-card">
        <div className="timeline-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
              <Gauge size={14} />
              <span>Velocidad:</span>
              <div className="aspect-pills">
                {[0.5, 1, 1.25, 1.5, 2].map((spd) => (
                  <button
                    key={spd}
                    className={`aspect-pill ${settings.playbackSpeed === spd ? 'active' : ''}`}
                    onClick={() => updateSetting('playbackSpeed', spd)}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            <button className="btn btn-sm" onClick={addManualZoom} disabled={zoomLocked}>
              <Plus size={13} />
              Añadir Zoom
            </button>

            {selectedZoom && (
              <button className="btn btn-danger btn-sm" onClick={deleteSelectedZoom} disabled={zoomLocked}>
                <Trash2 size={13} />
                Quitar Zoom
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 11.5, color: 'var(--text-secondary)' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              Inicio:
              <input
                type="range"
                style={{ width: 82 }}
                min={0}
                max={Math.max(0, trimEnd - 0.5)}
                step={0.1}
                disabled={videoLocked}
                value={trimStart}
                onChange={(e) => setTrimStart(Number(e.target.value))}
              />
              <span className="value-pill">{formatTime(trimStart)}</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              Fin:
              <input
                type="range"
                style={{ width: 82 }}
                min={Math.min(recording.duration, trimStart + 0.5)}
                max={recording.duration}
                step={0.1}
                disabled={videoLocked}
                value={trimEnd}
                onChange={(e) => setTrimEnd(Number(e.target.value))}
              />
              <span className="value-pill">{formatTime(trimEnd)}</span>
            </label>
          </div>
        </div>

        <div className="timeline-body">
          {/* Left Track Headers with Eye & Lock */}
          <div className="timeline-headers">
            <div className="ruler-corner">Línea de tiempo</div>
            <div className="track-header-row">
              <span>Video</span>
              <div style={{ display: 'flex', gap: 2 }}>
                <button
                  type="button"
                  className="icon-btn"
                  aria-pressed={videoLocked}
                  aria-label={videoLocked ? 'Desbloquear recorte de video' : 'Bloquear recorte de video'}
                  onClick={() => setVideoLocked((v) => !v)}
                  title={videoLocked ? 'Desbloquear recorte' : 'Bloquear recorte'}
                >
                  {videoLocked ? <Lock size={12} color="#ff6b2b" /> : <Unlock size={12} />}
                </button>
              </div>
            </div>
            <div className="track-header-row">
              <span>Audio</span>
              <div style={{ display: 'flex', gap: 2 }}>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={audioLocked || !recording.hasAudio}
                  aria-pressed={settings.muteAudio}
                  aria-label={settings.muteAudio ? 'Activar audio' : 'Silenciar audio'}
                  onClick={() => updateSetting('muteAudio', !settings.muteAudio)}
                  title={settings.muteAudio ? 'Activar audio' : 'Silenciar audio'}
                >
                  {settings.muteAudio || !recording.hasAudio ? (
                    <EyeOff size={12} color="#ef4444" />
                  ) : (
                    <Eye size={12} />
                  )}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-pressed={audioLocked}
                  aria-label={audioLocked ? 'Desbloquear pista de audio' : 'Bloquear pista de audio'}
                  title={audioLocked ? 'Desbloquear pista Audio' : 'Bloquear pista Audio'}
                  onClick={() => setAudioLocked((v) => !v)}
                >
                  {audioLocked ? <Lock size={12} color="#ff6b2b" /> : <Unlock size={12} />}
                </button>
              </div>
            </div>
            <div className="track-header-row">
              <span>Zoom</span>
              <div style={{ display: 'flex', gap: 2 }}>
                <button
                  type="button"
                  className="icon-btn"
                  aria-pressed={settings.autoZoomEnabled}
                  aria-label={settings.autoZoomEnabled ? 'Desactivar zoom en vista previa' : 'Activar zoom en vista previa'}
                  onClick={() => updateSetting('autoZoomEnabled', !settings.autoZoomEnabled)}
                  title={settings.autoZoomEnabled ? 'Ocultar zoom' : 'Mostrar zoom'}
                >
                  {settings.autoZoomEnabled ? <Eye size={12} color="#22a6f2" /> : <EyeOff size={12} />}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-pressed={zoomLocked}
                  aria-label={zoomLocked ? 'Desbloquear pista de zoom' : 'Bloquear pista de zoom'}
                  onClick={() => setZoomLocked((v) => !v)}
                  title={zoomLocked ? 'Desbloquear pista Zoom' : 'Bloquear pista Zoom'}
                >
                  {zoomLocked ? <Lock size={12} color="#ff6b2b" /> : <Unlock size={12} />}
                </button>
              </div>
            </div>
          </div>

          {/* Right Lanes */}
          <div className="timeline-lanes" ref={timelineLanesRef} onMouseDown={handleLanesMouseDown}>
            {/* Ruler */}
            <div className="timeline-ruler">
              {rulerTicks.map((tk, i) => {
                const leftPct = (tk.t / Math.max(0.01, recording.duration)) * 100;
                return (
                  <React.Fragment key={i}>
                    <div
                      className="ruler-tick"
                      style={{ left: `${leftPct}%`, height: tk.major ? 10 : 5 }}
                    />
                    {tk.major && (
                      <span className="ruler-label" style={{ left: `${leftPct}%` }}>
                        {formatRulerTime(tk.t)}
                      </span>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* VIDEO Lane (Purple bar) */}
            <div className="lane-row">
              <div
                className="video-clip-bar"
                style={{
                  left: `${(trimStart / Math.max(0.01, recording.duration)) * 100}%`,
                  width: `${((trimEnd - trimStart) / Math.max(0.01, recording.duration)) * 100}%`,
                }}
              >
                {recording.title}.webm ({recording.width}×{recording.height})
              </div>
            </div>

            {/* AUDIO & CLICKS Lane (Cyan waveform + Click dots) */}
            <div className="lane-row">
              {recording.hasAudio ? (
                <div
                  className="audio-clip-bar"
                  aria-label="Pista de audio"
                  style={{
                    left: `${(trimStart / Math.max(0.01, recording.duration)) * 100}%`,
                    width: `${((trimEnd - trimStart) / Math.max(0.01, recording.duration)) * 100}%`,
                    opacity: settings.muteAudio ? 0.25 : 1,
                  }}
                >
                  {waveformBars.map((h, idx) => (
                    <span key={idx} className="wave-bar" style={{ height: `${h}%` }} />
                  ))}
                </div>
              ) : (
                <div className="no-audio-track-label">Sin pista de audio</div>
              )}
              {recording.clicks.map((c) => (
                <div
                  key={c.id}
                  className="click-dot"
                  style={{ left: `${(c.t / Math.max(0.01, recording.duration)) * 100}%` }}
                  title={`Clic en ${c.t.toFixed(2)}s`}
                />
              ))}
            </div>

            {/* ZOOM Lane (Sky-blue draggable/resizable blocks) */}
            <div className="lane-row" style={{ opacity: settings.autoZoomEnabled ? 1 : 0.35 }}>
              {zoomSegments.map((z, idx) => {
                const leftPct = (z.startTime / Math.max(0.01, recording.duration)) * 100;
                const widthPct = ((z.endTime - z.startTime) / Math.max(0.01, recording.duration)) * 100;
                return (
                  <div
                    key={z.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Zoom ${idx + 1}, ${z.scale.toFixed(1)}x, de ${formatTime(z.startTime)} a ${formatTime(z.endTime)}`}
                    aria-pressed={selectedZoomId === z.id}
                    className={`zoom-block ${selectedZoomId === z.id ? 'selected' : ''}`}
                    style={{ left: `${leftPct}%`, width: `${Math.max(2, widthPct)}%` }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedZoomId(z.id);
                        setActiveTab('zoom');
                        seekTo(z.startTime + 0.2);
                      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !zoomLocked) {
                        e.preventDefault();
                        setZoomSegments((prev) => prev.filter((item) => item.id !== z.id));
                        if (selectedZoomId === z.id) setSelectedZoomId(null);
                      }
                    }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setSelectedZoomId(z.id);
                      setActiveTab('zoom');
                      seekTo(z.startTime + 0.2);
                      if (zoomLocked) return;
                      dragStateRef.current = {
                        type: 'zoom-move',
                        zoomId: z.id,
                        startClientX: e.clientX,
                        origStart: z.startTime,
                        origEnd: z.endTime,
                      };
                    }}
                  >
                    {!zoomLocked && (
                      <div
                        className="zoom-handle left"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setSelectedZoomId(z.id);
                          dragStateRef.current = {
                            type: 'zoom-left',
                            zoomId: z.id,
                            startClientX: e.clientX,
                            origStart: z.startTime,
                            origEnd: z.endTime,
                          };
                        }}
                      />
                    )}
                    <span>{z.scale.toFixed(1)}x</span>
                    {!zoomLocked && (
                      <div
                        className="zoom-handle right"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setSelectedZoomId(z.id);
                          dragStateRef.current = {
                            type: 'zoom-right',
                            zoomId: z.id,
                            startClientX: e.clientX,
                            origStart: z.startTime,
                            origEnd: z.endTime,
                          };
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Vibrant Orange Playhead */}
            <div
              className="playhead-orange"
              style={{ left: `${(currentTime / Math.max(0.01, recording.duration)) * 100}%` }}
            />
          </div>
        </div>
      </div>

      {showExport && (
        <ExportModal
          recording={recording}
          zoomSegments={zoomSegments}
          smoothedCursor={smoothedCursor}
          settings={settings}
          trimStart={trimStart}
          trimEnd={trimEnd}
          customBgImage={customBgImageRef.current}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  );
};
