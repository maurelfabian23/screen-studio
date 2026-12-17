---
name: screen-studio-dev
description: >-
  Use this skill when implementing features, fixing bugs, or refactoring code in Screen Studio
  (Electron main/preload, React views, Canvas compositor, webcam/screen recording, mouse tracker, or FFmpeg exporter).
---

# Screen Studio — Desarrollo Correcto del Programa

Sigue estas reglas técnicas en cada cambio de código del proyecto.

## 1. Separación de responsabilidades
- **`electron/` (Node/Electron)**: Solo APIs nativas del SO (`desktopCapturer`, `screen`, `dialog`, `globalShortcut`, `fs`, `ffmpeg-static`). Exponer funciones al renderer únicamente vía `electron/preload.cjs` y tiparlas en `src/types/studio.ts` (`ScreenStudioAPI`).
- **`src/engine/` (Lógica pura)**: Algoritmos sin dependencias de React (`autoZoom.ts`, `compositor.ts`, `cursorSmoothing.ts`, `backgrounds.ts`). Mantener funciones puras y deterministas para que la vista previa en `EditorView.tsx` y la exportación en `ExportModal.tsx` produzcan exactamente el mismo resultado.
- **`src/components/` (UI React)**: `RecorderView.tsx`, `EditorView.tsx`, `ExportModal.tsx`.

## 2. Reglas críticas de grabación y rendimiento
- **Cámara web**: Nunca abrir un segundo `getUserMedia` si `webcamPreviewStreamRef.current` ya tiene un track `live`. Reutilizar ese stream transfiriendo su propiedad a `activeStreamsRef` y limpiando `webcamPreviewRef.current.srcObject = null`.
- **Restricciones consistentes**: Usar `{ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }` tanto en preview como en grabación.
- **Codificación**: Preferir `video/webm;codecs=vp8` (~`2.5 Mbps`) para la webcam para evitar picos de CPU por doble codificación VP9 simultánea con la pantalla.
- **Mouse tracker**: Mantener siempre el muestreo DPI-exacto de cursor y clics, incluso si `useAutoZoom` está desactivado, para soportar ondas de clic y activación posterior en el editor.
- **Limpieza de recursos**: Detener todos los `MediaStreamTrack`, cerrar `AudioContext`, revocar `ObjectURL` y limpiar listeners IPC al detener grabación o desmontar vistas.

## 3. Reglas de empaquetado e icono
- Mantener `"signExecutable": false` (nunca `"signAndEditExecutable": false`) en `package.json` para que `electron-builder` incruste `assets/icon.ico` y los metadatos en `Screen Studio.exe`.
- En `electron/main.cjs`, priorizar `assets/icon.ico` en Windows para la ventana principal.

## 4. Verificación obligatoria antes de entregar
1. Ejecutar `npm run build` (`tsc --noEmit && vite build`) y confirmar código de salida `0` sin errores de TypeScript.
2. Si se modificaron archivos de `electron/`, `package.json` o `assets/`, probar el empaquetado con `npm run dist:win`.
3. Revisar que no queden archivos temporales fuera de `release/` o `dist/`.
