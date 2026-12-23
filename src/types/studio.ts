export type CursorShape =
  | 'arrow'
  | 'pointer'
  | 'ibeam'
  | 'crosshair'
  | 'resize-ew'
  | 'resize-ns'
  | 'resize-nwse'
  | 'resize-nesw'
  | 'move'
  | 'not-allowed';

export interface CursorSample {
  wallTime?: number;
  t: number; // seconds
  x: number; // normalized [0..1]
  y: number; // normalized [0..1]
  btn?: number;
  click?: boolean;
  shape?: CursorShape;
  pressed?: number; // bitmask: 0 none, 1 left, 2 right, 3 both
  visible?: boolean;
}

export interface ClickEvent {
  id: string;
  t: number; // seconds
  x: number; // normalized [0..1]
  y: number; // normalized [0..1]
  btn: number; // 1 left, 2 right
}

export interface ZoomSegment {
  id: string;
  startTime: number; // seconds
  endTime: number; // seconds
  scale: number; // e.g., 1.2 .. 3.5
  targetX: number; // normalized [0..1]
  targetY: number; // normalized [0..1]
  transitionDuration: number; // seconds
}

export type AspectRatioOption = '16:9' | '4:3' | '1:1' | '9:16';
export type CursorStyleOption = 'macos' | 'modern' | 'circle';
export type CursorModeOption = 'system-ripples' | 'custom-smooth';
export type WebcamPositionOption = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export type WebcamShapeOption = 'circle' | 'rounded';

export interface StudioSettings {
  aspectRatio: AspectRatioOption;
  backgroundId: string;
  customBgDataUrl: string | null;
  padding: number; // 0 .. 180 (relative to 1080p)
  borderRadius: number; // 0 .. 48
  shadowIntensity: number; // 0 .. 1
  frameBorder: boolean;

  autoZoomEnabled: boolean;
  defaultZoomScale: number; // 1.2 .. 3.5
  zoomTransitionDuration: number; // 0.3 .. 1.5
  followCursorInZoom: number; // 0 .. 1
  motionBlur: number; // 0 .. 1

  cursorMode: CursorModeOption;
  showCustomCursor: boolean;
  cursorSmoothing: number; // 0 .. 1
  cursorSize: number; // 0.5 .. 3.0
  cursorStyle: CursorStyleOption;
  hideIdleCursor: boolean;
  idleHideDelay: number; // seconds
  clickHighlight: boolean;
  clickHighlightColor: string;

  showWebcam: boolean;
  webcamPosition: WebcamPositionOption;
  webcamSize: number; // 0.08 .. 0.30 of output height
  webcamShape: WebcamShapeOption;
  webcamMirror: boolean;
  webcamScaleDownOnZoom: boolean;

  playbackSpeed: number; // 0.5, 1, 1.25, 1.5, 2
  muteAudio: boolean;
  volume: number; // 0 .. 1
}

export interface RecordingData {
  id: string;
  title: string;
  screenUrl: string;
  webcamUrl: string | null;
  screenFilePath: string | null;
  webcamFilePath: string | null;
  hasAudio: boolean;
  duration: number;
  width: number;
  height: number;
  cursorSamples: CursorSample[];
  clicks: ClickEvent[];
  autoZoomEnabled?: boolean;
  systemCursorHidden?: boolean;
}

export interface SourceItem {
  id: string;
  name: string;
  isScreen: boolean;
  displayId: string;
  thumbnail: string;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

export interface ExportConfig {
  outputPath: string;
  width: number;
  height: number;
  fps: 24 | 30 | 60;
  format: 'mp4' | 'webm' | 'mov' | 'gif';
  quality: 'light' | 'balanced' | 'high' | 'max';
  audioSourcePath: string | null;
  trimStart: number;
  duration: number;
  hasAudio: boolean;
  muteAudio: boolean;
  playbackSpeed: number;
}

export interface ScreenStudioAPI {
  listSources: () => Promise<SourceItem[]>;
  selectSource: (config: { sourceId: string; includeSystemAudio: boolean }) => Promise<{ ok: boolean }>;
  startMouseTracker: (config: {
    sourceId?: string;
    bounds: { x: number; y: number; width: number; height: number };
  }) => Promise<{ ok: boolean; startedAt: number }>;
  stopMouseTracker: () => Promise<{ ok: boolean }>;
  onMouseEvent: (cb: (ev: CursorSample) => void) => () => void;
  saveTempRecording: (payload: {
    id: string;
    screenBuffer?: ArrayBuffer;
    webcamBuffer?: ArrayBuffer | null;
  }) => Promise<{ dir: string; screenPath: string | null; webcamPath: string | null }>;
  pickExportPath: (opts: { format: string; defaultName?: string }) => Promise<{ canceled: boolean; filePath?: string }>;
  startExport: (config: ExportConfig) => Promise<{ ok: boolean }>;
  fastMuxExport: (payload: ExportConfig & { tempVideoBuffer: ArrayBuffer; isH264Input: boolean }) => Promise<{ ok: boolean; outputPath?: string }>;
  sendExportFrame: (arrayBuffer: ArrayBuffer) => Promise<{ ok: boolean }>;
  finishExport: () => Promise<{ ok: boolean; outputPath?: string }>;
  cancelExport: () => Promise<{ ok: boolean }>;
  showInFolder: (filePath: string) => Promise<void>;
  openPath: (filePath: string) => Promise<string>;
  onShortcutToggleRecord: (cb: () => void) => () => void;
  onShortcutTogglePause: (cb: () => void) => () => void;
}

declare global {
  interface Window {
    screenStudio: ScreenStudioAPI;
  }
}
