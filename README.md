# Screen Studio para Windows

Aplicación de escritorio para **Windows (64-bit)** inspirada en Screen Studio para macOS: graba tu pantalla con **Auto-Zoom inteligente**, **suavizado de cursor**, **fondos y marcos estilo macOS**, **cámara web simultánea** y **exportación acelerada por GPU hasta 4K a 60 fps**.

---

## Descarga para Windows

> **Sistema operativo compatible:** Windows 10 / Windows 11 (64-bit / x64)

1. Ve a la sección de [**Releases**](https://github.com/maurelfabian23/screen-studio/releases/latest).
2. Descarga el instalador **`Screen-Studio-Setup-1.0.0-Windows-x64.exe`**.
3. Ejecuta el instalador para instalar **Screen Studio** en tu equipo (creará accesos directos en el Escritorio y en el Menú Inicio).

> **Nota sobre Windows SmartScreen:** Como el instalador no cuenta con certificado de firma comercial, Windows puede mostrar un aviso la primera vez. Haz clic en **Más información → Ejecutar de todas formas**.

---

## Características principales

- **Auto-Zoom inteligente:** Detecta automáticamente los clics y genera acercamientos suaves (`1.2x`–`3.5x`) con seguimiento del cursor y línea de tiempo interactiva (arrastra y redimensiona bloques de zoom).
- **Cursor inteligente sin retraso:** Rastreo a 60 Hz con precisión DPI y dos modos en el editor: *Cursor del sistema + Ondas de clic* o *Cursor cinematográfico suavizado* (con tamaño ajustable y ocultamiento automático por inactividad).
- **Fondos y marcos estilo macOS:** 12 fondos degradados y oscuros/claros, carga de imagen personalizada, relación de aspecto (`16:9`, `4:3`, `1:1`, `9:16`), margen, bordes redondeados y sombra.
- **Efectos extra:** Desenfoque de movimiento (*Motion Blur*), resaltado de clics con ondas personalizables, grabación simultánea de cámara web (círculo o redondeado) y control de velocidad (`0.5x`–`2x`).
- **Exportación rápida acelerada por GPU:** Exporta en `480p`, `720p`, `1080p`, `1440p`, `4K UHD` u `Original`, a `24 / 30 / 60 fps`, en formatos `MP4 (H.264)`, `WebM`, `MOV` o `GIF`, con cálculo del peso aproximado y selector de carpeta nativo de Windows.

---

## Atajos de teclado

| Atajo | Acción |
| --- | --- |
| `Ctrl + Shift + R` | Iniciar / detener grabación |
| `Ctrl + Shift + P` | Pausar / reanudar grabación |
| `Espacio` | Reproducir / pausar vista previa en el editor |

---

## Desarrollo local (Windows)

Requisitos: Node.js 18+ y npm.

```powershell
git clone https://github.com/maurelfabian23/screen-studio.git
cd screen-studio
npm install
npm run build
npm start
```

Para generar el instalador `.exe` de Windows:

```powershell
npm run dist:win
```

El instalador se generará dentro de la carpeta `release/`.
