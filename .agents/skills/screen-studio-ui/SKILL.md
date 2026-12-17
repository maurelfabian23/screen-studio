---
name: screen-studio-ui
description: >-
  Use this skill when designing, modifying, or reviewing any UI component, layout, CSS style,
  icon, or Spanish copy in Screen Studio to preserve the Obsidian floating-card aesthetic and brand identity.
---

# Screen Studio — Diseño de la Interfaz

Guía visual y de experiencia de usuario para mantener coherencia en toda la aplicación.

## 1. Identidad visual y logotipo
- **Emblema oficial**: 3 círculos sólidos en triángulo sobre fondo oscuro redondeado (`#14151a`):
  - Arriba: Azul cielo (`#38bdf8`)
  - Abajo izquierda: Naranja (`#f97316`)
  - Abajo derecha: Morado (`#a855f7`)
- En la barra de título (`App.tsx`), el emblema se renderiza con `.brand-tri-dots`.
- Para el icono de aplicación de Windows (`assets/icon.ico` y `assets/icon.png`), regenerar siempre mediante `node scripts/generate-icon.cjs` si se ajusta el branding. Nunca sustituir el icono por diseños genéricos.

## 2. Sistema de diseño Obsidian (`src/styles/app.css`)
- **Superficies**:
  - Fondo raíz: `--bg-root: #0b0c0f`
  - Tarjeta flotante: `--bg-card: #14151a` con borde `1px solid var(--border)` y radio `--radius-card: 18px`
  - Tarjeta interna / tiles: `--bg-card-alt: #181920` con radio `12px`
  - Inputs / botones secundarios: `--bg-input: #1e2028` (hover `--bg-hover: #272935`)
- **Acentos semánticos**:
  - Primario (switches activos, selección): `--accent: #8b5cf6`
  - Grabación / peligro: `--danger: #ef4444`
  - Playhead / cuenta regresiva: `--playhead-orange: #ff6b2b`
  - Audio / micrófono: `--track-cyan: #22d3ee`
  - Zoom: `--track-sky: #22a6f2`

## 3. Patrones de componentes
- **Opciones en `RecorderView.tsx`**: Cada ajuste va en un `.option-tile` con `.option-tile-left` (icono de `lucide-react` tamaño `16` + etiqueta en español, y subtítulo opcional en `10.5px` con `var(--text-muted)`) a la izquierda y `<button className="switch ..." />` a la derecha.
- **Controles en `EditorView.tsx`**: Usar `.switch-row`, `.control-group` + `.control-row` + `.value-pill`, y `.segmented` / `.aspect-pills`.
- **Idioma**: Toda etiqueta, tooltip, botón, mensaje de estado y diálogo debe estar redactado en **español natural y conciso**.
- **Sin scroll innecesario en el shell**: Mantener `min-height: 0` en contenedores flex/grid para que las tarjetas internas hagan scroll limpiamente en resoluciones como `1366×768`.
