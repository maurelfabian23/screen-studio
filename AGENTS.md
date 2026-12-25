# AGENTS.md — Screen Studio para Windows

Contexto arquitectónico, reglas de diseño y flujo de trabajo obligatorio para trabajar en **Screen Studio** (`screen-studio`).

## 1. Resumen del proyecto

**Screen Studio** es una aplicación de escritorio para Windows (Electron + React + TypeScript + Vite) para grabar pantalla y cámara web con estilo cinematográfico: auto-zoom inteligente basado en clics, suavizado de cursor a 60 Hz, fondos estilo macOS, línea de tiempo interactiva y exportación acelerada con FFmpeg (`ffmpeg-static`).

- **Idioma de la interfaz y mensajes al usuario**: Español.
- **Repositorio**: `https://github.com/maurelfabian23/screen-studio` (rama principal: `main`).
- **Ruta de instalación local en Windows**: `C:\Users\Admin\AppData\Local\Programs\ScreenStudio\Screen Studio.exe`.

## 2. Arquitectura y estructura de archivos

```text
screen-studio/
├── electron/
│   ├── main.cjs           # Proceso principal de Electron, IPC, desktopCapturer, ventanas e icono
│   ├── preload.cjs        # Puente contextBridge seguro (window.screenStudio)
│   ├── mouseTracker.cjs   # Rastreador nativo Win32 a 120 Hz (posición física DPI, forma del cursor y presión/clics)
│   └── exporter.cjs       # Pipeline de exportación con ffmpeg-static (MP4, WebM, MOV, GIF)
├── src/
│   ├── App.tsx            # Shell principal, barra de título personalizada con logo de 3 puntos
│   ├── components/
│   │   ├── RecorderView.tsx  # Vista de captura (fuentes, cámara, audio, auto-zoom, HUD)
│   │   ├── EditorView.tsx    # Editor con canvas en vivo, pestañas y línea de tiempo
│   │   └── ExportModal.tsx   # Modal de exportación (resolución, FPS, formato, calidad)
│   ├── engine/
│   │   ├── autoZoom.ts       # Agrupación de clics y evaluación suave de cámara (easing)
│   │   ├── compositor.ts     # Renderizado de frames en Canvas 2D (fondo, sombra, webcam, cursor, blur)
│   │   ├── cursorSmoothing.ts# Suavizado de trayectoria y posición del cursor
│   │   └── backgrounds.ts    # Presets de fondos (macOS, dark, light)
│   ├── styles/app.css     # Sistema de diseño Obsidian (tarjetas flotantes, variables CSS)
│   └── types/studio.ts    # Tipos compartidos (StudioSettings, RecordingData, ZoomSegment, API)
├── assets/
│   ├── icon.ico           # Icono oficial de la app (3 puntos: azul, naranja, morado)
│   └── icon.png           # Versión PNG 256×256 del mismo icono oficial
├── scripts/
│   └── generate-icon.cjs  # Generador determinista de assets/icon.png y assets/icon.ico
└── .agents/skills/        # Skills del proyecto para desarrollo, diseño, releases y mantenimiento
```

## 3. Reglas críticas del proyecto

### Icono oficial de la aplicación
- El icono principal de Screen Studio es el **emblema de 3 puntos sobre fondo oscuro redondeado (`#14151a`)**:
  - Superior: Azul cielo (`#38bdf8`)
  - Inferior izquierdo: Naranja (`#f97316`)
  - Inferior derecho: Morado (`#a855f7`)
- Se genera con `node scripts/generate-icon.cjs` en `assets/icon.ico` y `assets/icon.png`.
- **NUNCA** usar `"signAndEditExecutable": false` en `package.json`, porque desactiva la incrustación del icono en `Screen Studio.exe` y deja el icono genérico de Electron. Usar siempre `"signExecutable": false` para omitir solo la firma digital manteniendo el icono y los metadatos del `.exe`.

### Captura de cámara web sin tirones
- La vista previa y la grabación de la webcam deben usar exactamente las mismas restricciones (`1280×720`, `30 fps`).
- Al iniciar grabación en `RecorderView.tsx`, **reutilizar** el `MediaStream` activo de vista previa (`webcamPreviewStreamRef.current`) en lugar de llamar a `getUserMedia` por segunda vez.
- Codificar la webcam con `video/webm;codecs=vp8` (~`2.5 Mbps`) para evitar doble codificación VP9 por software al arrancar.

### Auto-Zoom, cursor cinematográfico y editor
- `RecorderView.tsx` permite activar o desactivar el **Zoom automático** antes de grabar y pasa `autoZoomEnabled` y `systemCursorHidden` dentro de `RecordingData`.
- `mouseTracker.cjs` ejecuta un trabajador nativo Win32 precalentado en segundo plano (`mouseTracker.warmup()` al iniciar la app) que muestrea a **120 Hz** en píxeles físicos (Per-Monitor DPI-Aware v2, con soporte de `HWND` para captura de ventanas), detecta la forma real del cursor del sistema (`GetCursorInfo`: flecha, mano con dedo índice `IDC_HAND`, texto `IDC_IBEAM`, redimensionar, cruz, mover, prohibido) y el estado físico de botón presionado/suelto (`pressed`).
- El rastreo de cursor/clics sigue activo incluso con Auto-Zoom desactivado para que funcionen las ondas de clic, el cursor cinematográfico (con suavizado adaptativo por velocidad y animación física de clic/presión) y la activación posterior en `EditorView.tsx`.

## 4. Comandos clave

- `npm run dev` — Servidor de desarrollo Vite.
- `npm run build` — Verificación TypeScript (`tsc --noEmit`) + compilación Vite (`dist/`).
- `npm run dist:win` — Compila y genera el instalador NSIS en `release/Screen-Studio-Setup-<version>-Windows-x64.exe`.
- `node scripts/generate-icon.cjs` — Regenera `assets/icon.png` y `assets/icon.ico`.

## 5. Skills del workspace (`.agents/skills/`)

Usa estas skills según la tarea:
- **`screen-studio-dev`**: Arquitectura, buenas prácticas técnicas y verificación de cambios en Electron/React/Canvas.
- **`screen-studio-ui`**: Reglas de diseño visual Obsidian, branding de 3 puntos y consistencia de controles en español.
- **`release-manager`**: Flujo obligatorio de versionado, compilación NSIS, reinstalación local, git push/tag y publicación en GitHub Releases.
- **`release-changelog`**: Redacción obligatoria y estructurada de la lista de cambios/correcciones en español en cada release publicado.
- **`maintain-agents-md`**: Mantenimiento continuo de este archivo `AGENTS.md` cada vez que cambie la arquitectura, funciones o procesos.

## 6. Historial reciente de versiones

- **v1.0.4**: Pulido integral de interfaz y accesibilidad (`unslop-anything`): foco visible por teclado (`:focus-visible`), roles ARIA y tamaño mínimo en interruptores, confirmación en línea al descartar grabación, bloqueo real de pista de audio y estado honesto sin audio, estados de carga/vacío en captura, soporte de `prefers-reduced-motion` y barra de progreso acelerada por GPU (`transform: scaleX`).
- **v1.0.3**: Cursor cinematográfico de alta precisión a 120 Hz (rastreador nativo Win32 Per-Monitor DPI-Aware v2 con soporte de ventanas, detección automática de la forma del cursor del sistema incluyendo mano con dedo índice al pasar sobre botones/enlaces, texto I-beam y redimensionado, suavizado adaptativo por velocidad y animación física de clic/presión sostenida).
- **v1.0.2**: Restauración del icono oficial de 3 puntos incrustado en `Screen Studio.exe` (`signExecutable: false` + `icon.ico` nativo en Windows), incorporación de `AGENTS.md` y skills del proyecto.
- **v1.0.1**: Interruptor de Zoom automático en *Configuración de captura* y corrección de tirones de la cámara al iniciar grabación (reutilización del stream de vista previa + codec VP8).
- **v1.0.0**: Lanzamiento inicial de Screen Studio para Windows x64.
