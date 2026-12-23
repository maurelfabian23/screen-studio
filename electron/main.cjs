const {
  app,
  BrowserWindow,
  ipcMain,
  desktopCapturer,
  session,
  screen,
  dialog,
  shell,
  globalShortcut,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { MouseTracker } = require('./mouseTracker.cjs');
const { VideoExporter } = require('./exporter.cjs');

let mainWindow = null;
let selectedCaptureConfig = {
  sourceId: null,
  includeSystemAudio: false,
};
let activeTrackerBounds = null;
let cursorSampleTimer = null;

const mouseTracker = new MouseTracker();
const videoExporter = new VideoExporter();

function getIconPath() {
  const icoCandidate = path.join(__dirname, '..', 'assets', 'icon.ico');
  if (process.platform === 'win32' && fs.existsSync(icoCandidate)) {
    return icoCandidate;
  }
  const pngCandidate = path.join(__dirname, '..', 'assets', 'icon.png');
  return fs.existsSync(pngCandidate) ? pngCandidate : undefined;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#0b0c0f',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0b0c0f',
      symbolColor: '#d1d5db',
      height: 40,
    },
    icon: getIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    stopSampling();
    videoExporter.cancelExport();
    mainWindow = null;
  });
}

function resolveDisplayForSource(source) {
  const displays = screen.getAllDisplays();
  if (source.display_id) {
    const matched = displays.find((d) => String(d.id) === String(source.display_id));
    if (matched) return matched;
  }
  return screen.getPrimaryDisplay();
}

function getNormalizedDipCursor(bounds) {
  const b = bounds || screen.getPrimaryDisplay().bounds;
  // screen.getCursorScreenPoint() returns exact DIP coordinates matching display.bounds
  const pt = screen.getCursorScreenPoint();
  const nx = Math.max(0, Math.min(1, (pt.x - b.x) / Math.max(1, b.width)));
  const ny = Math.max(0, Math.min(1, (pt.y - b.y) / Math.max(1, b.height)));
  return { x: nx, y: ny };
}

function stopSampling() {
  if (cursorSampleTimer) {
    clearInterval(cursorSampleTimer);
    cursorSampleTimer = null;
  }
  mouseTracker.stop();
}

app.whenReady().then(() => {
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      let target = sources.find((s) => s.id === selectedCaptureConfig.sourceId);
      if (!target) {
        target = sources.find((s) => s.id.startsWith('screen:')) || sources[0];
      }
      if (!target) {
        callback({});
        return;
      }
      const response = { video: target };
      if (selectedCaptureConfig.includeSystemAudio) {
        response.audio = 'loopback';
      }
      callback(response);
    } catch (err) {
      console.error('setDisplayMediaRequestHandler error:', err);
      callback({});
    }
  });

  ipcMain.handle('sources:list', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 420, height: 240 },
      fetchWindowIcons: true,
    });
    const primary = screen.getPrimaryDisplay();
    return sources.map((src) => {
      const isScreen = src.id.startsWith('screen:');
      const display = isScreen ? resolveDisplayForSource(src) : primary;
      return {
        id: src.id,
        name: src.name,
        isScreen,
        displayId: src.display_id || String(display.id),
        thumbnail: src.thumbnail.toDataURL(),
        bounds: display.bounds,
        scaleFactor: display.scaleFactor,
      };
    });
  });

  ipcMain.handle('capture:selectSource', (_event, config) => {
    selectedCaptureConfig = {
      sourceId: config.sourceId || null,
      includeSystemAudio: Boolean(config.includeSystemAudio),
    };
    return { ok: true };
  });

  ipcMain.handle('tracker:start', async (_event, config) => {
    stopSampling();
    activeTrackerBounds = (config && config.bounds) || screen.getPrimaryDisplay().bounds;

    // Extract native HWND when capturing a specific window ("window:<hwnd>:0")
    let hwnd = 0;
    if (config && typeof config.sourceId === 'string' && config.sourceId.startsWith('window:')) {
      const parsed = parseInt(config.sourceId.split(':')[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        hwnd = parsed;
      }
    }

    // Resolve exact physical pixel bounds for the captured display (handles mixed/high DPI accurately)
    let physBounds;
    try {
      if (typeof screen.dipToScreenRect === 'function') {
        physBounds = screen.dipToScreenRect(null, activeTrackerBounds);
      }
    } catch {}
    if (!physBounds || physBounds.width <= 0 || physBounds.height <= 0) {
      const matched = screen.getDisplayMatching(activeTrackerBounds) || screen.getPrimaryDisplay();
      const sf = matched.scaleFactor || 1;
      physBounds = {
        x: Math.round(activeTrackerBounds.x * sf),
        y: Math.round(activeTrackerBounds.y * sf),
        width: Math.round(activeTrackerBounds.width * sf),
        height: Math.round(activeTrackerBounds.height * sf),
      };
    }

    const trackerRes = await mouseTracker.start(
      {
        left: physBounds.x,
        top: physBounds.y,
        width: physBounds.width,
        height: physBounds.height,
        hwnd,
      },
      (ev) => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.webContents.send('tracker:event', ev);
      },
      (errMsg) => {
        console.warn('MouseTracker stderr:', errMsg);
      }
    );

    // Fallback DIP sampler only if the native 120 Hz Win32 tracker could not initialize
    if (!trackerRes || !trackerRes.ready) {
      cursorSampleTimer = setInterval(() => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const norm = getNormalizedDipCursor(activeTrackerBounds);
        mainWindow.webContents.send('tracker:event', {
          wallTime: Date.now(),
          t: 0,
          x: norm.x,
          y: norm.y,
          shape: 'arrow',
          pressed: 0,
          btn: 0,
          click: false,
          visible: true,
        });
      }, 16);
    }

    return { ok: true, startedAt: Date.now() };
  });

  ipcMain.handle('tracker:stop', () => {
    stopSampling();
    return { ok: true };
  });

  ipcMain.handle('recording:saveTemp', async (_event, payload) => {
    const id = payload.id || String(Date.now());
    const dir = path.join(app.getPath('userData'), 'recordings', id);
    fs.mkdirSync(dir, { recursive: true });

    let screenPath = null;
    let webcamPath = null;

    if (payload.screenBuffer) {
      screenPath = path.join(dir, 'screen.webm');
      fs.writeFileSync(screenPath, Buffer.from(payload.screenBuffer));
    }
    if (payload.webcamBuffer) {
      webcamPath = path.join(dir, 'webcam.webm');
      fs.writeFileSync(webcamPath, Buffer.from(payload.webcamBuffer));
    }
    return { dir, screenPath, webcamPath };
  });

  ipcMain.handle('export:pickPath', async (_event, { format, defaultName }) => {
    const ext = format || 'mp4';
    const filterNames = {
      mp4: 'Video MP4 (H.264)',
      webm: 'Video WebM (VP9)',
      mov: 'Video QuickTime MOV (H.264)',
      gif: 'Imagen Animada GIF',
    };
    const videosDir = app.getPath('videos');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Elegir ubicación para guardar la grabación',
      defaultPath: path.join(videosDir, `${defaultName || 'Screen-Studio-Grabacion'}.${ext}`),
      filters: [{ name: filterNames[ext] || 'Video', extensions: [ext] }],
    });
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    return { canceled: false, filePath: result.filePath };
  });

  ipcMain.handle('export:start', (_event, config) => {
    return videoExporter.startExport(config);
  });

  ipcMain.handle('export:fastMux', async (_event, payload) => {
    const tempVideoPath = path.join(app.getPath('temp'), `ss-fast-${Date.now()}.webm`);
    fs.writeFileSync(tempVideoPath, Buffer.from(payload.tempVideoBuffer));
    try {
      return await videoExporter.fastMux({
        ...payload,
        tempVideoPath,
      });
    } finally {
      try {
        if (fs.existsSync(tempVideoPath)) fs.unlinkSync(tempVideoPath);
      } catch {}
    }
  });

  ipcMain.handle('export:frame', async (_event, arrayBuffer) => {
    await videoExporter.writeFrame(arrayBuffer);
    return { ok: true };
  });

  ipcMain.handle('export:finish', async () => {
    return await videoExporter.finishExport();
  });

  ipcMain.handle('export:cancel', () => {
    videoExporter.cancelExport();
    return { ok: true };
  });

  ipcMain.handle('shell:showInFolder', (_event, filePath) => {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
    }
  });

  ipcMain.handle('shell:openPath', async (_event, filePath) => {
    if (filePath && fs.existsSync(filePath)) {
      return await shell.openPath(filePath);
    }
    return '';
  });

  globalShortcut.register('CommandOrControl+Shift+R', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('shortcut:toggleRecord');
    }
  });

  globalShortcut.register('CommandOrControl+Shift+P', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('shortcut:togglePause');
    }
  });

  createWindow();
  // Pre-warm the 120 Hz native Win32 cursor tracker in the background so recording starts instantly
  mouseTracker.warmup();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopSampling();
  mouseTracker.dispose();
  videoExporter.cancelExport();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
