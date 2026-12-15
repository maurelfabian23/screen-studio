export interface BackgroundPreset {
  id: string;
  name: string;
  category: 'macos' | 'dark' | 'light';
  previewCss: string;
  baseStops: [string, string, string?];
  blobs?: Array<{
    x: number;
    y: number;
    r: number;
    color: string;
  }>;
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'sonoma-sunset',
    name: 'Sonoma Sunset',
    category: 'macos',
    previewCss: 'linear-gradient(135deg, #ff7e5f 0%, #feb47b 45%, #7c5cff 100%)',
    baseStops: ['#1b1035', '#7c3aed', '#f97316'],
    blobs: [
      { x: 0.18, y: 0.22, r: 0.65, color: 'rgba(251, 146, 60, 0.78)' },
      { x: 0.82, y: 0.75, r: 0.7, color: 'rgba(139, 92, 246, 0.85)' },
      { x: 0.55, y: 0.35, r: 0.5, color: 'rgba(236, 72, 153, 0.55)' },
    ],
  },
  {
    id: 'sequoia-aurora',
    name: 'Sequoia Aurora',
    category: 'macos',
    previewCss: 'linear-gradient(135deg, #0f2027 0%, #203a43 45%, #2c5364 100%)',
    baseStops: ['#07141e', '#103b49', '#0b2239'],
    blobs: [
      { x: 0.25, y: 0.2, r: 0.68, color: 'rgba(16, 185, 129, 0.58)' },
      { x: 0.78, y: 0.65, r: 0.72, color: 'rgba(56, 189, 248, 0.52)' },
      { x: 0.45, y: 0.85, r: 0.55, color: 'rgba(99, 102, 241, 0.45)' },
    ],
  },
  {
    id: 'ventura-ocean',
    name: 'Ventura Ocean',
    category: 'macos',
    previewCss: 'linear-gradient(135deg, #1e3c72 0%, #2a5298 50%, #00d2ff 100%)',
    baseStops: ['#0f172a', '#1d4ed8', '#06b6d4'],
    blobs: [
      { x: 0.2, y: 0.8, r: 0.65, color: 'rgba(34, 211, 238, 0.68)' },
      { x: 0.82, y: 0.2, r: 0.62, color: 'rgba(96, 165, 250, 0.62)' },
    ],
  },
  {
    id: 'cyber-violet',
    name: 'Violeta Estudio',
    category: 'macos',
    previewCss: 'linear-gradient(135deg, #3b0764 0%, #7c3aed 50%, #ec4899 100%)',
    baseStops: ['#1e0738', '#6d28d9', '#be185d'],
    blobs: [
      { x: 0.15, y: 0.25, r: 0.65, color: 'rgba(167, 139, 250, 0.65)' },
      { x: 0.85, y: 0.8, r: 0.68, color: 'rgba(244, 114, 182, 0.62)' },
    ],
  },
  {
    id: 'midnight-mesh',
    name: 'Medianoche',
    category: 'dark',
    previewCss: 'linear-gradient(135deg, #090d16 0%, #171f36 55%, #27274d 100%)',
    baseStops: ['#07090f', '#13192b', '#1e1b4b'],
    blobs: [
      { x: 0.25, y: 0.25, r: 0.6, color: 'rgba(99, 102, 241, 0.32)' },
      { x: 0.78, y: 0.78, r: 0.6, color: 'rgba(14, 165, 233, 0.26)' },
    ],
  },
  {
    id: 'emerald-mist',
    name: 'Esmeralda',
    category: 'macos',
    previewCss: 'linear-gradient(135deg, #064e3b 0%, #10b981 55%, #a7f3d0 100%)',
    baseStops: ['#042f2e', '#047857', '#065f46'],
    blobs: [
      { x: 0.22, y: 0.3, r: 0.65, color: 'rgba(52, 211, 153, 0.62)' },
      { x: 0.78, y: 0.72, r: 0.62, color: 'rgba(20, 184, 166, 0.55)' },
    ],
  },
  {
    id: 'warm-peach',
    name: 'Durazno Mac',
    category: 'macos',
    previewCss: 'linear-gradient(135deg, #f43f5e 0%, #fb923c 55%, #fde047 100%)',
    baseStops: ['#9f1239', '#ea580c', '#f59e0b'],
    blobs: [
      { x: 0.2, y: 0.2, r: 0.65, color: 'rgba(253, 224, 71, 0.58)' },
      { x: 0.85, y: 0.75, r: 0.7, color: 'rgba(244, 63, 94, 0.65)' },
    ],
  },
  {
    id: 'macos-graphite',
    name: 'Grafito Pro',
    category: 'dark',
    previewCss: 'linear-gradient(135deg, #18181b 0%, #27272a 55%, #3f3f46 100%)',
    baseStops: ['#121215', '#1f1f24', '#2c2c34'],
    blobs: [
      { x: 0.3, y: 0.2, r: 0.65, color: 'rgba(255, 255, 255, 0.08)' },
      { x: 0.75, y: 0.8, r: 0.6, color: 'rgba(161, 161, 170, 0.1)' },
    ],
  },
  {
    id: 'nordic-ice',
    name: 'Hielo Nórdico',
    category: 'light',
    previewCss: 'linear-gradient(135deg, #dbeafe 0%, #e0e7ff 50%, #fae8ff 100%)',
    baseStops: ['#c7d2fe', '#e0f2fe', '#f3e8ff'],
    blobs: [
      { x: 0.25, y: 0.25, r: 0.65, color: 'rgba(147, 197, 253, 0.58)' },
      { x: 0.8, y: 0.75, r: 0.65, color: 'rgba(240, 171, 252, 0.45)' },
    ],
  },
  {
    id: 'crimson-velvet',
    name: 'Carmesí',
    category: 'dark',
    previewCss: 'linear-gradient(135deg, #450a0a 0%, #b91c1c 55%, #f43f5e 100%)',
    baseStops: ['#2a0606', '#7f1d1d', '#9f1239'],
    blobs: [
      { x: 0.25, y: 0.3, r: 0.6, color: 'rgba(244, 63, 94, 0.55)' },
      { x: 0.8, y: 0.75, r: 0.65, color: 'rgba(249, 115, 22, 0.38)' },
    ],
  },
  {
    id: 'obsidian',
    name: 'Obsidiana',
    category: 'dark',
    previewCss: '#0b0c10',
    baseStops: ['#0b0c10', '#0f1117'],
  },
  {
    id: 'snow-minimal',
    name: 'Nieve Minimal',
    category: 'light',
    previewCss: '#f4f4f6',
    baseStops: ['#f4f4f6', '#e5e7eb'],
  },
];

let cachedBgCanvas: HTMLCanvasElement | null = null;
let cachedBgKey = '';

export function drawBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  backgroundId: string,
  customImage: HTMLImageElement | null
) {
  const customReady = Boolean(
    backgroundId === 'custom' && customImage && customImage.complete && customImage.naturalWidth > 0
  );
  const key = `${width}x${height}:${backgroundId}:${customReady ? customImage!.src.slice(0, 64) + ':' + customImage!.src.length : ''}`;

  if (cachedBgCanvas && cachedBgKey === key) {
    ctx.drawImage(cachedBgCanvas, 0, 0);
    return;
  }

  if (!cachedBgCanvas) {
    cachedBgCanvas = document.createElement('canvas');
  }
  if (cachedBgCanvas.width !== width || cachedBgCanvas.height !== height) {
    cachedBgCanvas.width = width;
    cachedBgCanvas.height = height;
  }
  const bctx = cachedBgCanvas.getContext('2d');
  if (!bctx) return;

  if (customReady && customImage) {
    const imgRatio = customImage.naturalWidth / customImage.naturalHeight;
    const canvasRatio = width / height;
    let dw = width;
    let dh = height;
    let dx = 0;
    let dy = 0;
    if (imgRatio > canvasRatio) {
      dh = height;
      dw = height * imgRatio;
      dx = (width - dw) / 2;
    } else {
      dw = width;
      dh = width / imgRatio;
      dy = (height - dh) / 2;
    }
    bctx.drawImage(customImage, dx, dy, dw, dh);
    cachedBgKey = key;
    ctx.drawImage(cachedBgCanvas, 0, 0);
    return;
  }

  const preset = BACKGROUND_PRESETS.find((b) => b.id === backgroundId) || BACKGROUND_PRESETS[0];
  const grad = bctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, preset.baseStops[0]);
  if (preset.baseStops[2]) {
    grad.addColorStop(0.5, preset.baseStops[1]);
    grad.addColorStop(1, preset.baseStops[2]);
  } else {
    grad.addColorStop(1, preset.baseStops[1]);
  }
  bctx.fillStyle = grad;
  bctx.fillRect(0, 0, width, height);

  if (preset.blobs) {
    const diag = Math.hypot(width, height);
    for (const blob of preset.blobs) {
      const cx = blob.x * width;
      const cy = blob.y * height;
      const r = blob.r * diag * 0.55;
      const radGrad = bctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      radGrad.addColorStop(0, blob.color);
      radGrad.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = radGrad;
      bctx.fillRect(0, 0, width, height);
    }
  }

  cachedBgKey = key;
  ctx.drawImage(cachedBgCanvas, 0, 0);
}
