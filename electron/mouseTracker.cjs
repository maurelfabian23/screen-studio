const { spawn } = require('child_process');
const readline = require('readline');

const PS_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

public static class ScreenStudioTracker {
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT {
    public int x;
    public int y;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct CURSORINFO {
    public int cbSize;
    public int flags;
    public IntPtr hCursor;
    public POINT ptScreenPos;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct ICONINFO {
    public bool fIcon;
    public int xHotspot;
    public int yHotspot;
    public IntPtr hbmMask;
    public IntPtr hbmColor;
  }

  [DllImport("user32.dll")]
  private static extern short GetAsyncKeyState(int vKey);

  [DllImport("user32.dll")]
  private static extern bool GetCursorInfo(out CURSORINFO pci);

  [DllImport("user32.dll")]
  private static extern bool GetCursorPos(out POINT lpPoint);

  [DllImport("user32.dll")]
  private static extern IntPtr LoadCursor(IntPtr hInstance, int lpCursorName);

  [DllImport("user32.dll")]
  private static extern bool GetIconInfo(IntPtr hIcon, out ICONINFO piconinfo);

  [DllImport("gdi32.dll")]
  private static extern bool DeleteObject(IntPtr hObject);

  [DllImport("user32.dll")]
  private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

  [DllImport("user32.dll")]
  private static extern bool SetProcessDPIAware();

  [DllImport("user32.dll")]
  private static extern bool IsWindow(IntPtr hWnd);

  [DllImport("user32.dll")]
  private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("dwmapi.dll")]
  private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

  [DllImport("winmm.dll")]
  private static extern uint timeBeginPeriod(uint uPeriod);

  [DllImport("winmm.dll")]
  private static extern uint timeEndPeriod(uint uPeriod);

  private static volatile bool _running = false;
  private static Thread _worker = null;
  private static readonly object _writeLock = new object();

  private static void WriteLineSafe(string line) {
    lock (_writeLock) {
      Console.WriteLine(line);
      Console.Out.Flush();
    }
  }

  private static string ClassifyCursor(
    IntPtr hCursor,
    Dictionary<IntPtr, string> stdMap,
    Dictionary<IntPtr, string> customCache
  ) {
    if (hCursor == IntPtr.Zero) return "arrow";

    string mapped;
    if (stdMap.TryGetValue(hCursor, out mapped)) {
      return mapped;
    }
    if (customCache.TryGetValue(hCursor, out mapped)) {
      return mapped;
    }

    string inferred = "arrow";
    try {
      ICONINFO ii;
      if (GetIconInfo(hCursor, out ii)) {
        // Pointing hand cursors (including custom/high-DPI browser hands) have their hotspot
        // near the tip of the extended index finger: top edge (y <= 6) shifted slightly right (x in 4..15).
        if (ii.xHotspot >= 4 && ii.xHotspot <= 15 && ii.yHotspot >= 0 && ii.yHotspot <= 6) {
          inferred = "pointer";
        }
        if (ii.hbmMask != IntPtr.Zero) DeleteObject(ii.hbmMask);
        if (ii.hbmColor != IntPtr.Zero) DeleteObject(ii.hbmColor);
      }
    } catch {
      inferred = "arrow";
    }

    if (customCache.Count > 128) {
      customCache.Clear();
    }
    customCache[hCursor] = inferred;
    return inferred;
  }

  private static double Clamp01(double v) {
    if (v < 0.0) return 0.0;
    if (v > 1.0) return 1.0;
    return v;
  }

  private static void StopWorker() {
    _running = false;
    Thread w = _worker;
    _worker = null;
    if (w != null && w.IsAlive) {
      try { w.Join(250); } catch {}
    }
  }

  private static void StartWorker(int left, int top, int width, int height, long hwndVal, int sessionId) {
    StopWorker();
    _running = true;

    _worker = new Thread(() => {
      var stdMap = new Dictionary<IntPtr, string>();
      Action<int, string> reg = (id, name) => {
        IntPtr h = LoadCursor(IntPtr.Zero, id);
        if (h != IntPtr.Zero && !stdMap.ContainsKey(h)) {
          stdMap[h] = name;
        }
      };

      reg(32512, "arrow");       // IDC_ARROW
      reg(32513, "ibeam");       // IDC_IBEAM
      reg(32515, "crosshair");   // IDC_CROSS
      reg(32642, "resize-nwse"); // IDC_SIZENWSE
      reg(32643, "resize-nesw"); // IDC_SIZENESW
      reg(32644, "resize-ew");   // IDC_SIZEWE
      reg(32645, "resize-ns");   // IDC_SIZENS
      reg(32646, "move");        // IDC_SIZEALL
      reg(32648, "not-allowed"); // IDC_NO
      reg(32649, "pointer");     // IDC_HAND (pointing hand with finger)
      reg(32514, "arrow");       // IDC_WAIT
      reg(32650, "arrow");       // IDC_APPSTARTING

      var customCache = new Dictionary<IntPtr, string>();
      IntPtr targetHwnd = hwndVal > 0 ? new IntPtr(hwndVal) : IntPtr.Zero;

      int curLeft = left;
      int curTop = top;
      int curWidth = Math.Max(1, width);
      int curHeight = Math.Max(1, height);

      // Prime key state bits so stale clicks prior to recording start are ignored
      GetAsyncKeyState(0x01);
      GetAsyncKeyState(0x02);

      bool prevL = (GetAsyncKeyState(0x01) & 0x8000) != 0;
      bool prevR = (GetAsyncKeyState(0x02) & 0x8000) != 0;
      int prevPressed = (prevL ? 1 : 0) | (prevR ? 2 : 0);
      int prevPx = int.MinValue;
      int prevPy = int.MinValue;
      string prevShape = "";
      int prevVis = -1;
      double lastEmitMs = -1000.0;
      int tickCount = 0;

      CURSORINFO ci = new CURSORINFO();
      ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));

      timeBeginPeriod(1);
      try {
        var sw = Stopwatch.StartNew();
        WriteLineSafe(string.Format(CultureInfo.InvariantCulture, "{{\\"ready\\":true,\\"sid\\":{0}}}", sessionId));

        while (_running) {
          if (targetHwnd != IntPtr.Zero && (tickCount % 4 == 0)) {
            if (IsWindow(targetHwnd)) {
              RECT r;
              bool gotRect = DwmGetWindowAttribute(targetHwnd, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0;
              if (!gotRect) {
                gotRect = GetWindowRect(targetHwnd, out r);
              }
              if (gotRect && (r.Right - r.Left) > 8 && (r.Bottom - r.Top) > 8) {
                curLeft = r.Left;
                curTop = r.Top;
                curWidth = r.Right - r.Left;
                curHeight = r.Bottom - r.Top;
              }
            }
          }
          tickCount++;

          double ms = sw.Elapsed.TotalMilliseconds;

          short lState = GetAsyncKeyState(0x01);
          short rState = GetAsyncKeyState(0x02);
          bool lDown = (lState & 0x8000) != 0;
          bool rDown = (rState & 0x8000) != 0;
          bool lTapped = !lDown && !prevL && ((lState & 0x0001) != 0);
          bool rTapped = !rDown && !prevR && ((rState & 0x0001) != 0);

          int clickBtn = 0;
          if ((lDown && !prevL) || lTapped) {
            clickBtn = 1;
          } else if ((rDown && !prevR) || rTapped) {
            clickBtn = 2;
          }

          int pressedMask = (lDown ? 1 : 0) | (rDown ? 2 : 0);
          bool released = (!lDown && prevL) || (!rDown && prevR);

          int px = prevPx;
          int py = prevPy;
          int vis = 1;
          string shape = prevShape.Length > 0 ? prevShape : "arrow";

          ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
          if (GetCursorInfo(out ci)) {
            px = ci.ptScreenPos.x;
            py = ci.ptScreenPos.y;
            vis = (ci.flags & 1) != 0 ? 1 : 0;
            if (vis == 1) {
              shape = ClassifyCursor(ci.hCursor, stdMap, customCache);
            }
          } else {
            POINT pt;
            if (GetCursorPos(out pt)) {
              px = pt.x;
              py = pt.y;
            }
          }

          bool changed =
            clickBtn != 0 ||
            released ||
            pressedMask != prevPressed ||
            px != prevPx ||
            py != prevPy ||
            shape != prevShape ||
            vis != prevVis ||
            (ms - lastEmitMs) >= 50.0;

          if (changed) {
            double nx = Clamp01((px - curLeft) / (double)curWidth);
            double ny = Clamp01((py - curTop) / (double)curHeight);

            string line = string.Format(
              CultureInfo.InvariantCulture,
              "{{\\"sid\\":{0},\\"ms\\":{1:F1},\\"x\\":{2:F5},\\"y\\":{3:F5},\\"s\\":\\"{4}\\",\\"p\\":{5},\\"b\\":{6},\\"v\\":{7}}}",
              sessionId,
              ms,
              nx,
              ny,
              shape,
              pressedMask,
              clickBtn,
              vis
            );
            WriteLineSafe(line);

            prevPx = px;
            prevPy = py;
            prevShape = shape;
            prevVis = vis;
            prevPressed = pressedMask;
            lastEmitMs = ms;
          }

          prevL = lDown;
          prevR = rDown;

          Thread.Sleep(8);
        }
      } catch {
        // Pipe closed or process terminated
      } finally {
        timeEndPeriod(1);
      }
    });
    _worker.IsBackground = true;
    _worker.Start();
  }

  public static void RunServer() {
    try {
      if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
        SetProcessDPIAware();
      }
    } catch {
      try { SetProcessDPIAware(); } catch {}
    }

    WriteLineSafe("{\\"boot\\":true}");

    string cmd;
    while ((cmd = Console.ReadLine()) != null) {
      cmd = cmd.Trim();
      if (cmd == "EXIT") {
        StopWorker();
        break;
      } else if (cmd == "STOP") {
        StopWorker();
      } else if (cmd.StartsWith("START ")) {
        string[] parts = cmd.Split(' ');
        if (parts.Length >= 7) {
          int left = int.Parse(parts[1], CultureInfo.InvariantCulture);
          int top = int.Parse(parts[2], CultureInfo.InvariantCulture);
          int width = int.Parse(parts[3], CultureInfo.InvariantCulture);
          int height = int.Parse(parts[4], CultureInfo.InvariantCulture);
          long hwndVal = long.Parse(parts[5], CultureInfo.InvariantCulture);
          int sid = int.Parse(parts[6], CultureInfo.InvariantCulture);
          StartWorker(left, top, width, height, hwndVal, sid);
        }
      }
    }
    StopWorker();
  }
}
"@

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[ScreenStudioTracker]::RunServer()
`;

class MouseTracker {
  constructor() {
    this.proc = null;
    this.rl = null;
    this.booted = false;
    this.bootPromise = null;
    this.activeSessionId = 0;
    this.anchorWallMs = 0;
    this.onEvent = null;
    this.onError = null;
    this.pendingReadyResolve = null;
    this.pendingReadyTimer = null;
  }

  ensureBooted() {
    if (this.proc && !this.proc.killed && this.booted) {
      return Promise.resolve(true);
    }
    if (this.bootPromise) {
      return this.bootPromise;
    }

    this.bootPromise = new Promise((resolve) => {
      let settled = false;
      const finishBoot = (ok) => {
        if (!settled) {
          settled = true;
          this.booted = ok;
          if (!ok) {
            this.bootPromise = null;
          }
          resolve(ok);
        }
      };

      const bootTimer = setTimeout(() => finishBoot(false), 8000);

      const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
      this.proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );

      this.rl = readline.createInterface({ input: this.proc.stdout });
      this.rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const data = JSON.parse(trimmed);
          if (data.boot) {
            clearTimeout(bootTimer);
            finishBoot(true);
            return;
          }
          if (data.ready) {
            if (data.sid === this.activeSessionId) {
              this.anchorWallMs = Date.now();
              if (this.pendingReadyTimer) {
                clearTimeout(this.pendingReadyTimer);
                this.pendingReadyTimer = null;
              }
              if (this.pendingReadyResolve) {
                const r = this.pendingReadyResolve;
                this.pendingReadyResolve = null;
                r({ ready: true });
              }
            }
            return;
          }
          if (
            data.sid === this.activeSessionId &&
            typeof data.x === 'number' &&
            typeof data.y === 'number' &&
            typeof this.onEvent === 'function'
          ) {
            const elapsedMs = typeof data.ms === 'number' ? data.ms : 0;
            this.onEvent({
              wallTime: this.anchorWallMs + elapsedMs,
              t: 0,
              x: data.x,
              y: data.y,
              shape: data.s || 'arrow',
              pressed: typeof data.p === 'number' ? data.p : 0,
              btn: typeof data.b === 'number' ? data.b : 0,
              click: Boolean(data.b),
              visible: data.v !== 0,
            });
          }
        } catch {
          // Ignore malformed lines
        }
      });

      this.proc.stderr.on('data', (chunk) => {
        const msg = chunk.toString().trim();
        if (msg && !msg.startsWith('#< CLIXML') && typeof this.onError === 'function') {
          this.onError(msg);
        }
      });

      this.proc.on('exit', () => {
        clearTimeout(bootTimer);
        this.proc = null;
        this.booted = false;
        this.bootPromise = null;
        if (this.rl) {
          try { this.rl.close(); } catch {}
          this.rl = null;
        }
        finishBoot(false);
        if (this.pendingReadyResolve) {
          const r = this.pendingReadyResolve;
          this.pendingReadyResolve = null;
          r({ ready: false });
        }
      });
    });

    return this.bootPromise;
  }

  warmup() {
    this.ensureBooted().catch(() => {});
  }

  async start(options, onEvent, onError) {
    this.stop();
    this.onEvent = onEvent || null;
    this.onError = onError || null;

    const booted = await this.ensureBooted();
    if (!booted || !this.proc || !this.proc.stdin || this.proc.killed) {
      return { ready: false };
    }

    const left = Math.round((options && options.left) || 0);
    const top = Math.round((options && options.top) || 0);
    const width = Math.max(1, Math.round((options && options.width) || 1920));
    const height = Math.max(1, Math.round((options && options.height) || 1080));
    const hwnd = options && options.hwnd ? Math.trunc(options.hwnd) : 0;
    const sid = ++this.activeSessionId;

    return new Promise((resolve) => {
      this.pendingReadyResolve = resolve;
      this.pendingReadyTimer = setTimeout(() => {
        if (this.pendingReadyResolve) {
          const r = this.pendingReadyResolve;
          this.pendingReadyResolve = null;
          r({ ready: false });
        }
      }, 2000);

      try {
        this.proc.stdin.write(`START ${left} ${top} ${width} ${height} ${hwnd} ${sid}\n`);
      } catch {
        if (this.pendingReadyTimer) {
          clearTimeout(this.pendingReadyTimer);
          this.pendingReadyTimer = null;
        }
        this.pendingReadyResolve = null;
        resolve({ ready: false });
      }
    });
  }

  stop() {
    this.activeSessionId++;
    this.onEvent = null;
    if (this.pendingReadyTimer) {
      clearTimeout(this.pendingReadyTimer);
      this.pendingReadyTimer = null;
    }
    if (this.pendingReadyResolve) {
      const r = this.pendingReadyResolve;
      this.pendingReadyResolve = null;
      r({ ready: false });
    }
    if (this.proc && !this.proc.killed && this.proc.stdin && !this.proc.stdin.destroyed) {
      try {
        this.proc.stdin.write('STOP\n');
      } catch {}
    }
  }

  dispose() {
    this.stop();
    if (this.proc && !this.proc.killed) {
      try {
        if (this.proc.stdin && !this.proc.stdin.destroyed) {
          this.proc.stdin.write('EXIT\n');
        }
      } catch {}
      try {
        this.proc.kill('SIGTERM');
      } catch {}
    }
    this.proc = null;
    this.booted = false;
    this.bootPromise = null;
  }
}

module.exports = { MouseTracker };
