import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CircleDot,
  Mic,
  MicOff,
  Monitor,
  MousePointer,
  Pause,
  Play,
  RefreshCw,
  Square,
  Timer,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';
import { ClickEvent, CursorSample, RecordingData, SourceItem } from '../types/studio';

interface RecorderViewProps {
  onRecordingComplete: (data: RecordingData) => void;
}

function formatClock(sec: number): string {
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const RecorderView: React.FC<RecorderViewProps> = ({ onRecordingComplete }) => {
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [loadingSources, setLoadingSources] = useState<boolean>(true);

  const [useWebcam, setUseWebcam] = useState<boolean>(false);
  const [useMic, setUseMic] = useState<boolean>(true);
  const [useSystemAudio, setUseSystemAudio] = useState<boolean>(true);
  const [useCountdown, setUseCountdown] = useState<boolean>(true);
  const [useAutoZoom, setUseAutoZoom] = useState<boolean>(true);
  const [hideSystemCursor, setHideSystemCursor] = useState<boolean>(false);

  const [countdown, setCountdown] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [clickCount, setClickCount] = useState<number>(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [webcamPreviewEpoch, setWebcamPreviewEpoch] = useState<number>(0);

  const webcamPreviewRef = useRef<HTMLVideoElement | null>(null);
  const webcamPreviewStreamRef = useRef<MediaStream | null>(null);

  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const webcamRecorderRef = useRef<MediaRecorder | null>(null);
  const activeStreamsRef = useRef<MediaStream[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const cursorSamplesRef = useRef<CursorSample[]>([]);
  const clicksRef = useRef<ClickEvent[]>([]);
  const mouseUnsubRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);
  const recStartWallRef = useRef<number>(0);
  const pausedDurationRef = useRef<number>(0);
  const pauseStartWallRef = useRef<number>(0);
  const isPausedRef = useRef<boolean>(false);
  const isRecordingRef = useRef<boolean>(false);

  const loadSources = async () => {
    setLoadingSources(true);
    try {
      const list = await window.screenStudio.listSources();
      setSources(list);
      if (list.length > 0 && !list.some((s) => s.id === selectedSourceId)) {
        const primaryScreen = list.find((s) => s.isScreen) || list[0];
        setSelectedSourceId(primaryScreen.id);
      }
    } catch (err: any) {
      setStatusMsg(`Error al listar pantallas: ${err?.message || err}`);
    } finally {
      setLoadingSources(false);
    }
  };

  useEffect(() => {
    loadSources();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const stopPreview = () => {
      if (webcamPreviewRef.current) {
        webcamPreviewRef.current.srcObject = null;
      }
      if (webcamPreviewStreamRef.current) {
        webcamPreviewStreamRef.current.getTracks().forEach((t) => t.stop());
        webcamPreviewStreamRef.current = null;
      }
    };

    if (useWebcam && !isRecording) {
      navigator.mediaDevices
        .getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30, max: 30 },
          },
          audio: false,
        })
        .then((stream) => {
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          webcamPreviewStreamRef.current = stream;
          if (webcamPreviewRef.current) {
            webcamPreviewRef.current.srcObject = stream;
          }
        })
        .catch(() => {
          setUseWebcam(false);
          setStatusMsg('No se pudo acceder a la cámara web.');
        });
    } else {
      stopPreview();
    }

    return () => {
      cancelled = true;
      stopPreview();
    };
  }, [useWebcam, isRecording, webcamPreviewEpoch]);

  useEffect(() => {
    const unsubRec = window.screenStudio.onShortcutToggleRecord(() => {
      if (isRecordingRef.current) {
        stopRecording();
      } else if (countdown === null) {
        handleStartClick();
      }
    });
    const unsubPause = window.screenStudio.onShortcutTogglePause(() => {
      if (isRecordingRef.current) {
        togglePause();
      }
    });
    return () => {
      unsubRec();
      unsubPause();
    };
  });

  const handleStartClick = async () => {
    setStatusMsg(null);
    if (!selectedSourceId) {
      setStatusMsg('Selecciona una pantalla o ventana para grabar.');
      return;
    }

    if (useCountdown) {
      for (let i = 3; i >= 1; i--) {
        setCountdown(i);
        await new Promise((r) => setTimeout(r, 850));
      }
      setCountdown(null);
    }

    await beginRecording();
  };

  const beginRecording = async () => {
    try {
      const selected = sources.find((s) => s.id === selectedSourceId) || sources[0];
      await window.screenStudio.selectSource({
        sourceId: selected.id,
        includeSystemAudio: useSystemAudio,
      });

      const videoConstraints: any = {
        frameRate: { ideal: 60, max: 60 },
      };
      if (hideSystemCursor) {
        videoConstraints.cursor = 'never';
      }

      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: videoConstraints,
        audio: useSystemAudio,
      });

      const streamsToStop: MediaStream[] = [displayStream];
      let combinedStream = displayStream;

      let micStream: MediaStream | null = null;
      if (useMic) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: false,
          });
          streamsToStop.push(micStream);
        } catch {
          setStatusMsg('Micrófono no disponible; se grabará sin micrófono.');
        }
      }

      const sysAudioTracks = displayStream.getAudioTracks();
      const micAudioTracks = micStream ? micStream.getAudioTracks() : [];

      if (sysAudioTracks.length > 0 && micAudioTracks.length > 0) {
        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        const dest = audioCtx.createMediaStreamDestination();
        const sysSrc = audioCtx.createMediaStreamSource(new MediaStream(sysAudioTracks));
        const micSrc = audioCtx.createMediaStreamSource(new MediaStream(micAudioTracks));
        sysSrc.connect(dest);
        micSrc.connect(dest);

        combinedStream = new MediaStream([
          ...displayStream.getVideoTracks(),
          ...dest.stream.getAudioTracks(),
        ]);
      } else if (micAudioTracks.length > 0) {
        combinedStream = new MediaStream([
          ...displayStream.getVideoTracks(),
          ...micAudioTracks,
        ]);
      }

      const hasAudio = combinedStream.getAudioTracks().length > 0;

      let webcamStream: MediaStream | null = null;
      if (useWebcam) {
        const existingPreview = webcamPreviewStreamRef.current;
        const hasLiveTrack =
          existingPreview &&
          existingPreview.getVideoTracks().some((t) => t.readyState === 'live');

        if (hasLiveTrack && existingPreview) {
          // Reuse the already warmed-up preview stream so the camera driver does not
          // renegotiate or stutter when recording begins.
          webcamStream = existingPreview;
          webcamPreviewStreamRef.current = null;
          if (webcamPreviewRef.current) {
            webcamPreviewRef.current.srcObject = null;
          }
          streamsToStop.push(webcamStream);
        } else {
          try {
            webcamStream = await navigator.mediaDevices.getUserMedia({
              video: {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30, max: 30 },
              },
              audio: false,
            });
            streamsToStop.push(webcamStream);
          } catch {
            webcamStream = null;
          }
        }
      }

      activeStreamsRef.current = streamsToStop;

      const mimeCandidates = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

      const screenChunks: BlobPart[] = [];
      const webcamChunks: BlobPart[] = [];

      const screenRecorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 18_000_000,
      });
      screenRecorderRef.current = screenRecorder;
      screenRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) screenChunks.push(e.data);
      };

      let webcamRecorder: MediaRecorder | null = null;
      if (webcamStream) {
        const webcamMimeCandidates = [
          'video/webm;codecs=vp8',
          'video/webm;codecs=vp9',
          'video/webm',
        ];
        const webcamMime =
          webcamMimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
        webcamRecorder = new MediaRecorder(webcamStream, {
          mimeType: webcamMime,
          videoBitsPerSecond: 2_500_000,
        });
        webcamRecorderRef.current = webcamRecorder;
        webcamRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) webcamChunks.push(e.data);
        };
      }

      cursorSamplesRef.current = [];
      clicksRef.current = [];
      setClickCount(0);
      pausedDurationRef.current = 0;
      isPausedRef.current = false;
      setIsPaused(false);

      // Start & await tracker readiness BEFORE starting MediaRecorder so zero frames are missed
      await window.screenStudio.startMouseTracker({
        sourceId: selected.id,
        bounds: selected.bounds,
      });

      const unsubMouse = window.screenStudio.onMouseEvent((ev) => {
        if (isPausedRef.current || recStartWallRef.current === 0) return;
        const wallMs = ev.wallTime || Date.now();
        const adjustedT = Math.max(
          0,
          (wallMs - recStartWallRef.current) / 1000 - pausedDurationRef.current
        );
        cursorSamplesRef.current.push({
          t: adjustedT,
          x: ev.x,
          y: ev.y,
          btn: ev.btn,
          click: ev.click,
          shape: ev.shape || 'arrow',
          pressed: ev.pressed || 0,
          visible: ev.visible !== false,
        });
        if (ev.click) {
          clicksRef.current.push({
            id: `clk-${clicksRef.current.length}-${Math.round(adjustedT * 1000)}`,
            t: adjustedT,
            x: ev.x,
            y: ev.y,
            btn: ev.btn || 1,
          });
          setClickCount(clicksRef.current.length);
        }
      });
      mouseUnsubRef.current = unsubMouse;

      const screenStopPromise = new Promise<Blob>((resolve) => {
        screenRecorder.onstop = () => resolve(new Blob(screenChunks, { type: mimeType }));
      });
      const webcamStopPromise = webcamRecorder
        ? new Promise<Blob>((resolve) => {
            webcamRecorder!.onstop = () => resolve(new Blob(webcamChunks, { type: 'video/webm' }));
          })
        : Promise.resolve(null);

      displayStream.getVideoTracks()[0].onended = () => {
        if (isRecordingRef.current) {
          stopRecording();
        }
      };

      // Synchronize wall-clock anchor exactly when MediaRecorder begins capturing frames
      recStartWallRef.current = Date.now();
      screenRecorder.onstart = () => {
        const now = Date.now();
        const driftMs = now - recStartWallRef.current;
        if (recStartWallRef.current > 0 && driftMs > 0 && driftMs < 1000) {
          recStartWallRef.current = now;
          const driftSec = driftMs / 1000;
          for (const s of cursorSamplesRef.current) {
            s.t = Math.max(0, s.t - driftSec);
          }
          for (const c of clicksRef.current) {
            c.t = Math.max(0, c.t - driftSec);
          }
        }
      };
      screenRecorder.start(500);
      if (webcamRecorder) webcamRecorder.start(500);

      isRecordingRef.current = true;
      setIsRecording(true);
      setElapsedSec(0);

      timerRef.current = window.setInterval(() => {
        if (!isPausedRef.current) {
          const secs = (Date.now() - recStartWallRef.current) / 1000 - pausedDurationRef.current;
          setElapsedSec(Math.max(0, secs));
        }
      }, 200);

      const [screenBlob, webcamBlob] = await Promise.all([screenStopPromise, webcamStopPromise]);

      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (mouseUnsubRef.current) {
        mouseUnsubRef.current();
        mouseUnsubRef.current = null;
      }
      await window.screenStudio.stopMouseTracker();
      activeStreamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      activeStreamsRef.current = [];
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }

      isRecordingRef.current = false;
      setIsRecording(false);
      recStartWallRef.current = 0;

      const recId = `rec-${Date.now()}`;
      const screenUrl = URL.createObjectURL(screenBlob);
      const webcamUrl = webcamBlob ? URL.createObjectURL(webcamBlob) : null;

      const screenBuf = await screenBlob.arrayBuffer();
      const webcamBuf = webcamBlob ? await webcamBlob.arrayBuffer() : null;
      const saved = await window.screenStudio.saveTempRecording({
        id: recId,
        screenBuffer: screenBuf,
        webcamBuffer: webcamBuf,
      });

      const probe = await new Promise<{ duration: number; width: number; height: number }>((resolve) => {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.muted = true;
        v.src = screenUrl;
        v.onloadedmetadata = async () => {
          if (!Number.isFinite(v.duration) || v.duration === Infinity) {
            v.currentTime = 1e7;
            await new Promise((r) => {
              v.ontimeupdate = () => r(null);
              setTimeout(() => r(null), 800);
            });
          }
          const finalDur =
            Number.isFinite(v.duration) && v.duration > 0 ? v.duration : Math.max(1, elapsedSec);
          resolve({
            duration: finalDur,
            width: v.videoWidth || selected.bounds.width || 1920,
            height: v.videoHeight || selected.bounds.height || 1080,
          });
        };
        v.onerror = () =>
          resolve({
            duration: Math.max(1, elapsedSec),
            width: selected.bounds.width || 1920,
            height: selected.bounds.height || 1080,
          });
      });

      const now = new Date();
      const title = `Grabación ${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;

      onRecordingComplete({
        id: recId,
        title,
        screenUrl,
        webcamUrl,
        screenFilePath: saved.screenPath,
        webcamFilePath: saved.webcamPath,
        hasAudio,
        duration: probe.duration,
        width: probe.width,
        height: probe.height,
        cursorSamples: cursorSamplesRef.current,
        clicks: clicksRef.current,
        autoZoomEnabled: useAutoZoom,
        systemCursorHidden: hideSystemCursor,
      });
    } catch (err: any) {
      isRecordingRef.current = false;
      setIsRecording(false);
      recStartWallRef.current = 0;
      await window.screenStudio.stopMouseTracker().catch(() => {});
      activeStreamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      activeStreamsRef.current = [];
      if (useWebcam) {
        setWebcamPreviewEpoch((n) => n + 1);
      }
      setStatusMsg(`No se pudo iniciar la grabación: ${err?.message || err}`);
    }
  };

  const togglePause = () => {
    const sr = screenRecorderRef.current;
    const wr = webcamRecorderRef.current;
    if (!sr) return;

    if (isPausedRef.current) {
      pausedDurationRef.current += (Date.now() - pauseStartWallRef.current) / 1000;
      if (sr.state === 'paused') sr.resume();
      if (wr && wr.state === 'paused') wr.resume();
      isPausedRef.current = false;
      setIsPaused(false);
    } else {
      pauseStartWallRef.current = Date.now();
      if (sr.state === 'recording') sr.pause();
      if (wr && wr.state === 'recording') wr.pause();
      isPausedRef.current = true;
      setIsPaused(true);
    }
  };

  const stopRecording = () => {
    if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
      screenRecorderRef.current.stop();
    }
    if (webcamRecorderRef.current && webcamRecorderRef.current.state !== 'inactive') {
      webcamRecorderRef.current.stop();
    }
  };

  const screenSources = sources.filter((s) => s.isScreen);
  const windowSources = sources.filter((s) => !s.isScreen);
  const selectedSource = sources.find((s) => s.id === selectedSourceId);

  return (
    <div className="recorder-shell">
      {statusMsg && (
        <div className="status-banner" role="alert">
          <span>{statusMsg}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar aviso"
            onClick={() => setStatusMsg(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="recorder-columns">
        {/* Left Floating Card: Capture Settings */}
        <div className="floating-card">
          <div className="card-header">
            <span>Configuración de captura</span>
          </div>
          <div className="card-body">
            {useWebcam && (
              <div className="webcam-preview-box">
                <video ref={webcamPreviewRef} autoPlay muted playsInline />
              </div>
            )}

            <div className="option-tile">
              <div className="option-tile-left">
                {useWebcam ? <Camera size={16} color="#8b5cf6" /> : <CameraOff size={16} />}
                <span>Cámara web</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={useWebcam}
                aria-label="Cámara web"
                className={`switch ${useWebcam ? 'on' : ''}`}
                onClick={() => setUseWebcam((v) => !v)}
              />
            </div>

            <div className="option-tile">
              <div className="option-tile-left">
                {useMic ? <Mic size={16} color="#22d3ee" /> : <MicOff size={16} />}
                <span>Micrófono</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={useMic}
                aria-label="Micrófono"
                className={`switch ${useMic ? 'on' : ''}`}
                onClick={() => setUseMic((v) => !v)}
              />
            </div>

            <div className="option-tile">
              <div className="option-tile-left">
                {useSystemAudio ? <Volume2 size={16} color="#22d3ee" /> : <VolumeX size={16} />}
                <span>Audio del sistema</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={useSystemAudio}
                aria-label="Audio del sistema"
                className={`switch ${useSystemAudio ? 'on' : ''}`}
                onClick={() => setUseSystemAudio((v) => !v)}
              />
            </div>

            <div className="option-tile">
              <div className="option-tile-left">
                <Timer size={16} color="#ff6b2b" />
                <span>Cuenta regresiva (3s)</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={useCountdown}
                aria-label="Cuenta regresiva de 3 segundos"
                className={`switch ${useCountdown ? 'on' : ''}`}
                onClick={() => setUseCountdown((v) => !v)}
              />
            </div>

            <div className="option-tile">
              <div className="option-tile-left">
                <ZoomIn size={16} color={useAutoZoom ? '#22a6f2' : undefined} />
                <span>Zoom automático</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={useAutoZoom}
                aria-label="Zoom automático"
                className={`switch ${useAutoZoom ? 'on' : ''}`}
                onClick={() => setUseAutoZoom((v) => !v)}
              />
            </div>

            <div className="option-tile" title="Actívalo solo si deseas usar el cursor vectorial suavizado sin mostrar el puntero nativo de Windows">
              <div className="option-tile-left">
                <MousePointer size={16} />
                <div>
                  <div>Ocultar cursor nativo</div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    Para modo Cursor Personalizado
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={hideSystemCursor}
                aria-label="Ocultar cursor nativo"
                className={`switch ${hideSystemCursor ? 'on' : ''}`}
                onClick={() => setHideSystemCursor((v) => !v)}
              />
            </div>

            <div
              style={{
                marginTop: 'auto',
                padding: '10px 12px',
                borderRadius: 12,
                background: 'rgba(139, 92, 246, 0.08)',
                border: '1px solid rgba(139, 92, 246, 0.22)',
                fontSize: 11.5,
                color: 'var(--text-secondary)',
                lineHeight: 1.45,
              }}
            >
              {useAutoZoom
                ? 'El rastreo de clics y posición se sincroniza automáticamente con tu pantalla para el Auto-Zoom y las ondas de clic.'
                : 'El Auto-Zoom está desactivado. El rastreo de posición seguirá activo para las ondas de clic y el cursor personalizado.'}
            </div>
          </div>
        </div>

        {/* Center/Right Floating Card: Screen & Window Picker */}
        <div className="floating-card">
          <div className="card-header">
            <span>Selecciona pantalla o ventana</span>
            <button className="btn btn-sm" onClick={loadSources} disabled={loadingSources}>
              <RefreshCw size={13} />
              Actualizar
            </button>
          </div>
          <div className="card-body">
            {loadingSources && sources.length === 0 ? (
              <div className="empty-state-box" role="status" aria-live="polite">
                Buscando pantallas y ventanas disponibles...
              </div>
            ) : sources.length === 0 ? (
              <div className="empty-state-box">
                No se detectaron pantallas ni ventanas disponibles. Pulsa «Actualizar» para volver a buscar.
              </div>
            ) : (
              <>
                <div>
                  <div className="sources-section-title">Pantallas completas</div>
                  <div className="sources-grid">
                    {screenSources.map((src) => (
                      <button
                        type="button"
                        key={src.id}
                        aria-pressed={selectedSourceId === src.id}
                        className={`source-card ${selectedSourceId === src.id ? 'selected' : ''}`}
                        onClick={() => setSelectedSourceId(src.id)}
                      >
                        <img src={src.thumbnail} alt={src.name} className="source-thumb" />
                        <div className="source-meta">
                          <span className="source-name">{src.name}</span>
                          <span className="badge">
                            {src.bounds.width}×{src.bounds.height}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {windowSources.length > 0 && (
                  <div>
                    <div className="sources-section-title">Ventanas de aplicaciones</div>
                    <div className="sources-grid">
                      {windowSources.map((src) => (
                        <button
                          type="button"
                          key={src.id}
                          aria-pressed={selectedSourceId === src.id}
                          className={`source-card ${selectedSourceId === src.id ? 'selected' : ''}`}
                          onClick={() => setSelectedSourceId(src.id)}
                        >
                          <img src={src.thumbnail} alt={src.name} className="source-thumb" />
                          <div className="source-meta">
                            <span className="source-name">{src.name}</span>
                            <span className="badge">Ventana</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Floating Action Bar */}
      <div className="recorder-footer-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, color: 'var(--text-secondary)' }}>
          <Monitor size={15} />
          <span>
            Fuente: <strong style={{ color: 'var(--text-primary)' }}>{selectedSource?.name || 'Ninguna'}</strong>
          </span>
          <span className="badge">Atajo: Ctrl+Shift+R</span>
        </div>

        <button type="button" className="btn-record" onClick={handleStartClick} disabled={!selectedSourceId}>
          <CircleDot size={17} />
          <span>Iniciar grabación</span>
        </button>
      </div>

      {countdown !== null && (
        <div className="overlay-backdrop" role="status" aria-live="assertive" aria-label={`Iniciando grabación en ${countdown}`}>
          <div className="countdown-circle">{countdown}</div>
        </div>
      )}

      {isRecording && (
        <div className="overlay-backdrop">
          <div className="recording-hud" role="dialog" aria-modal="true" aria-label="Grabación en curso">
            <div className="rec-indicator" aria-live="polite">
              <span className={`rec-pulse ${isPaused ? 'paused' : ''}`} aria-hidden="true" />
              {isPaused ? 'Grabación en pausa' : 'Grabando pantalla'}
            </div>
            <div className="rec-timer" aria-live="off">{formatClock(elapsedSec)}</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {useAutoZoom ? (
                <>
                  Clics capturados para Auto-Zoom: <strong>{clickCount}</strong>
                </>
              ) : (
                <>Auto-Zoom desactivado</>
              )}
            </div>
            <div style={{ display: 'flex', gap: 12, marginTop: 4 }}>
              <button type="button" className="btn" onClick={togglePause}>
                {isPaused ? <Play size={15} /> : <Pause size={15} />}
                {isPaused ? 'Reanudar' : 'Pausar'}
              </button>
              <button type="button" className="btn-record" style={{ padding: '9px 20px' }} onClick={stopRecording}>
                <Square size={14} fill="#fff" />
                Detener y editar
              </button>
            </div>
            <div className="kbd-hint">
              <span><kbd className="kbd-key">Ctrl+Shift+R</kbd> detener</span>
              <span><kbd className="kbd-key">Ctrl+Shift+P</kbd> pausar</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
