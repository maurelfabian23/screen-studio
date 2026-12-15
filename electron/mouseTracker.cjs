const { spawn } = require('child_process');
const readline = require('readline');

const PS_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class ScreenStudioClicks {
  [DllImport("user32.dll")]
  public static extern short GetAsyncKeyState(int vKey);
}
"@

$prevL = $false
$prevR = $false

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output '{"ready":true}'
[Console]::Out.Flush()

while ($true) {
  $lDown = (([ScreenStudioClicks]::GetAsyncKeyState(0x01) -band 0x8000) -ne 0)
  $rDown = (([ScreenStudioClicks]::GetAsyncKeyState(0x02) -band 0x8000) -ne 0)

  if ($lDown -and -not $prevL) {
    Write-Output '{"btn":1}'
    [Console]::Out.Flush()
  } elseif ($rDown -and -not $prevR) {
    Write-Output '{"btn":2}'
    [Console]::Out.Flush()
  }
  $prevL = $lDown
  $prevR = $rDown

  [System.Threading.Thread]::Sleep(10)
}
`;

class MouseTracker {
  constructor() {
    this.proc = null;
    this.rl = null;
    this.running = false;
  }

  start(onClick, onError) {
    this.stop();
    this.running = true;

    return new Promise((resolve) => {
      let resolved = false;
      const done = () => {
        if (!resolved) {
          resolved = true;
          resolve();
        }
      };

      const fallbackTimer = setTimeout(done, 1500);

      const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
      this.proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );

      this.rl = readline.createInterface({ input: this.proc.stdout });
      this.rl.on('line', (line) => {
        if (!this.running) return;
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const data = JSON.parse(trimmed);
          if (data.ready) {
            clearTimeout(fallbackTimer);
            done();
            return;
          }
          if (data.btn && typeof onClick === 'function') {
            onClick({ btn: data.btn, wallTime: Date.now() });
          }
        } catch {
          // Ignore malformed lines
        }
      });

      this.proc.stderr.on('data', (chunk) => {
        const msg = chunk.toString().trim();
        if (msg && !msg.startsWith('#< CLIXML') && typeof onError === 'function') {
          onError(msg);
        }
      });

      this.proc.on('exit', () => {
        this.running = false;
        clearTimeout(fallbackTimer);
        done();
      });
    });
  }

  stop() {
    this.running = false;
    if (this.rl) {
      try {
        this.rl.close();
      } catch {}
      this.rl = null;
    }
    if (this.proc) {
      try {
        this.proc.kill('SIGTERM');
      } catch {}
      this.proc = null;
    }
  }
}

module.exports = { MouseTracker };
