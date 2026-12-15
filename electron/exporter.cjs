const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

function getFfmpegPath() {
  let ffmpegPath = require('ffmpeg-static');
  if (ffmpegPath && ffmpegPath.includes('app.asar') && !ffmpegPath.includes('app.asar.unpacked')) {
    ffmpegPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked');
  }
  return ffmpegPath;
}

function getBitrateForQuality(width, height, fps, quality) {
  const scale = (width * height * fps) / (1920 * 1080 * 30);
  const base1080p30 = {
    light: 3500,
    balanced: 6500,
    high: 11000,
    max: 18000,
  };
  const kbps = Math.round((base1080p30[quality] || 11000) * Math.pow(Math.max(0.18, scale), 0.78));
  return `${Math.max(1200, Math.min(60000, kbps))}k`;
}

class VideoExporter {
  constructor() {
    this.proc = null;
    this.outputPath = null;
    this.stderrLog = '';
    this.lastError = null;
    this.exitPromise = null;
  }

  _runFfmpegOnce(ffmpegPath, args) {
    return new Promise((resolve, reject) => {
      let stderr = '';
      const proc = spawn(ffmpegPath, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      this.proc = proc;
      proc.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
        if (stderr.length > 16000) stderr = stderr.slice(-16000);
      });
      proc.on('error', (err) => {
        this.proc = null;
        reject(err);
      });
      proc.on('close', (code) => {
        this.proc = null;
        if (code === 0) resolve({ ok: true });
        else reject(new Error(`FFmpeg código ${code}: ${stderr.slice(-500)}`));
      });
    });
  }

  /**
   * Fast continuous GPU export remux/transcode:
   * - WebM: direct stream copy (-c:v copy) + audio mux (~1s)
   * - MP4/MOV: direct stream copy if H.264 input, else GPU h264_mf (3x+ realtime) with libx264 ultrafast fallback
   */
  async fastMux(config) {
    this.cancelExport();

    const {
      tempVideoPath,
      outputPath,
      width,
      height,
      fps,
      format,
      quality,
      audioSourcePath,
      trimStart,
      duration,
      hasAudio,
      muteAudio,
      playbackSpeed,
      isH264Input,
    } = config;

    const ffmpegPath = getFfmpegPath();
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
      throw new Error(`No se encontró ffmpeg en: ${ffmpegPath}`);
    }

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    this.outputPath = outputPath;

    const speed = Math.max(0.5, Math.min(2.0, Number(playbackSpeed) || 1));
    const sourceDuration = Math.max(0.1, (Number(duration) || 1) * speed);
    const includeAudio = Boolean(
      !muteAudio &&
        hasAudio &&
        audioSourcePath &&
        fs.existsSync(audioSourcePath) &&
        format !== 'gif'
    );

    const buildArgs = (videoCodecArgs) => {
      const args = ['-y', '-i', tempVideoPath];
      if (includeAudio) {
        args.push(
          '-ss', String(Math.max(0, trimStart || 0)),
          '-t', String(sourceDuration),
          '-i', audioSourcePath,
          '-map', '0:v:0',
          '-map', '1:a?'
        );
        if (Math.abs(speed - 1) > 0.01) {
          args.push('-af', `atempo=${speed.toFixed(2)}`);
        }
      } else {
        args.push('-map', '0:v:0');
      }

      args.push(...videoCodecArgs);

      if (includeAudio) {
        if (format === 'webm') {
          args.push('-c:a', 'libopus', '-b:a', '160k', '-shortest');
        } else {
          args.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
        }
      }

      if (format === 'mp4' || format === 'mov') {
        args.push('-movflags', '+faststart');
      }

      args.push(outputPath);
      return args;
    };

    const targetBitrate = getBitrateForQuality(width || 1280, height || 720, fps || 30, quality);
    const crfMap = { light: '26', balanced: '21', high: '17', max: '13' };
    const crf = crfMap[quality] || '18';

    try {
      if (format === 'webm') {
        // Direct copy of Chromium VP8/VP9 stream -> ~1 second!
        await this._runFfmpegOnce(ffmpegPath, buildArgs(['-c:v', 'copy']));
        this.outputPath = null;
        return { ok: true, outputPath };
      }

      // MP4 or MOV
      if (isH264Input) {
        try {
          await this._runFfmpegOnce(ffmpegPath, buildArgs(['-c:v', 'copy']));
          this.outputPath = null;
          return { ok: true, outputPath };
        } catch {
          // Fall through to GPU transcode if remux copy fails
        }
      }

      // Try Windows MediaFoundation hardware GPU encoder (h264_mf) first
      try {
        await this._runFfmpegOnce(
          ffmpegPath,
          buildArgs(['-c:v', 'h264_mf', '-b:v', targetBitrate, '-pix_fmt', 'yuv420p'])
        );
        this.outputPath = null;
        return { ok: true, outputPath };
      } catch {
        // Fallback to fast CPU libx264
        await this._runFfmpegOnce(
          ffmpegPath,
          buildArgs(['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', crf, '-pix_fmt', 'yuv420p'])
        );
        this.outputPath = null;
        return { ok: true, outputPath };
      }
    } catch (err) {
      this.outputPath = null;
      throw err;
    }
  }

  /**
   * Frame-by-frame deterministic export (used for 4K UHD & GIF)
   */
  startExport(config) {
    this.cancelExport();

    const {
      outputPath,
      width,
      height,
      fps,
      format,
      quality,
      audioSourcePath,
      trimStart,
      duration,
      hasAudio,
      muteAudio,
      playbackSpeed,
    } = config;

    const ffmpegPath = getFfmpegPath();
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
      throw new Error(`No se encontró ffmpeg en: ${ffmpegPath}`);
    }

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    this.outputPath = outputPath;
    this.stderrLog = '';
    this.lastError = null;

    const speed = Math.max(0.5, Math.min(2.0, Number(playbackSpeed) || 1));
    const sourceDuration = Math.max(0.1, (Number(duration) || 1) * speed);

    const args = [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-r', String(fps),
      '-i', 'pipe:0',
    ];

    const includeAudio = Boolean(
      !muteAudio &&
        hasAudio &&
        audioSourcePath &&
        fs.existsSync(audioSourcePath) &&
        format !== 'gif'
    );

    if (includeAudio) {
      args.push(
        '-ss', String(Math.max(0, trimStart || 0)),
        '-t', String(sourceDuration),
        '-i', audioSourcePath,
        '-map', '0:v:0',
        '-map', '1:a?'
      );
      if (Math.abs(speed - 1) > 0.01) {
        args.push('-af', `atempo=${speed.toFixed(2)}`);
      }
    }

    const crfMap = { light: '26', balanced: '21', high: '17', max: '13' };
    const crf = crfMap[quality] || '18';
    const targetBitrate = getBitrateForQuality(width || 1920, height || 1080, fps || 30, quality);

    if (format === 'mp4' || format === 'mov') {
      args.push(
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', crf,
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart'
      );
      if (includeAudio) {
        args.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
      }
    } else if (format === 'webm') {
      // VP8 with realtime deadline is ~6x faster and stable on dual-core CPUs
      args.push(
        '-c:v', 'libvpx',
        '-b:v', targetBitrate,
        '-deadline', 'realtime',
        '-cpu-used', '5',
        '-pix_fmt', 'yuv420p'
      );
      if (includeAudio) {
        args.push('-c:a', 'libopus', '-b:a', '160k', '-shortest');
      }
    } else if (format === 'gif') {
      const gifFps = Math.min(fps, 20);
      const gifW = Math.min(width, 1280);
      args.push(
        '-vf',
        `fps=${gifFps},scale=${gifW}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`
      );
    }

    args.push(outputPath);

    this.proc = spawn(ffmpegPath, args, {
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true,
    });

    // Prevent unhandled EPIPE if ffmpeg exits early
    this.proc.stdin.on('error', (err) => {
      this.lastError = err.message;
    });

    this.proc.stderr.on('data', (chunk) => {
      this.stderrLog += chunk.toString();
      if (this.stderrLog.length > 16000) {
        this.stderrLog = this.stderrLog.slice(-16000);
      }
    });

    this.exitPromise = new Promise((resolve, reject) => {
      this.proc.on('error', (err) => {
        this.lastError = err.message;
        reject(err);
      });
      this.proc.on('close', (code) => {
        this.proc = null;
        if (code === 0) {
          resolve({ ok: true, outputPath });
        } else {
          const msg = `FFmpeg finalizó con código ${code}: ${this.stderrLog.slice(-500)}`;
          this.lastError = msg;
          reject(new Error(msg));
        }
      });
    });

    return { ok: true };
  }

  async writeFrame(arrayBuffer) {
    if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed) {
      throw new Error(this.lastError || `FFmpeg se detuvo inesperadamente: ${this.stderrLog.slice(-300)}`);
    }
    const buf = Buffer.from(arrayBuffer);
    const canContinue = this.proc.stdin.write(buf);
    if (!canContinue) {
      await new Promise((resolve, reject) => {
        const onDrain = () => {
          cleanup();
          resolve();
        };
        const onError = (err) => {
          cleanup();
          reject(err);
        };
        const cleanup = () => {
          if (this.proc && this.proc.stdin) {
            this.proc.stdin.removeListener('drain', onDrain);
            this.proc.stdin.removeListener('error', onError);
          }
        };
        this.proc.stdin.once('drain', onDrain);
        this.proc.stdin.once('error', onError);
      });
    }
  }

  async finishExport() {
    if (!this.proc || !this.exitPromise) {
      return { ok: false, error: this.lastError || 'No hay exportación activa.' };
    }
    try {
      if (this.proc.stdin && !this.proc.stdin.destroyed) {
        this.proc.stdin.end();
      }
      const res = await this.exitPromise;
      this.exitPromise = null;
      this.outputPath = null;
      return res;
    } catch (err) {
      this.exitPromise = null;
      throw err;
    }
  }

  cancelExport() {
    const wasRunning = Boolean(this.proc);
    if (this.proc) {
      try {
        this.proc.kill('SIGKILL');
      } catch {}
      this.proc = null;
    }
    // Only delete partial output file if an export was actually interrupted in progress
    if (wasRunning && this.outputPath && fs.existsSync(this.outputPath)) {
      try {
        fs.unlinkSync(this.outputPath);
      } catch {}
    }
    this.outputPath = null;
    this.exitPromise = null;
  }
}

module.exports = { VideoExporter, getFfmpegPath };
