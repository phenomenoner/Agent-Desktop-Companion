'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');

class Voice {
  constructor(options = {}) {
    this._spawn = options.spawn || spawn;
    this._powershell =
      options.powershell ||
      path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe'
      );
    this._script = path.join(__dirname, 'speech.ps1');
    this._current = null;
  }

  async availability() {
    try {
      const result = await this._run('availability', {}, 15000, false);
      return { speak: result.speak === true, listen: result.listen === true };
    } catch {
      return { speak: false, listen: false };
    }
  }

  async speak(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 4000) {
      throw new TypeError('Speech text must contain 1 to 4000 characters');
    }
    await this._run('speak', { text }, 120000, true);
  }

  release() {
    this._current?.release?.();
  }

  async listen(onReady) {
    const result = await this._run('listen', {}, 20000, true, onReady);
    return typeof result.text === 'string' ? result.text : '';
  }

  cancel() {
    if (this._current) this._current.cancel();
  }

  _run(mode, payload, timeoutMs, exclusive, onReady) {
    if (exclusive && this._current) this.cancel();
    return new Promise((resolve, reject) => {
      let child;
      try {
        child = this._spawn(
          this._powershell,
          ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', this._script, mode],
          { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] }
        );
      } catch {
        reject(new Error('Speech process could not start'));
        return;
      }
      let settled = false;
      let stdout = '';
      let timer;
      const finish = (error, result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (exclusive && this._current === operation) this._current = null;
        if (error) reject(error);
        else resolve(result);
      };
      const stop = (message, code) => {
        const error = new Error(message);
        error.code = code;
        finish(error);
        try {
          child.kill();
        } catch {
          /* process already gone */
        }
      };
      const operation = { cancel: () => stop('Speech operation cancelled', 'VOICE_CANCELLED') };
      let ready = false;
      if (mode === 'listen')
        operation.release = () => {
          if (settled || child.stdin.writableEnded) return;
          // Do not start the device after the user has already let go.
          if (!ready) operation.cancel();
          else child.stdin.end();
        };
      if (exclusive) this._current = operation;
      timer = setTimeout(() => stop('Speech operation timed out', 'VOICE_TIMEOUT'), timeoutMs);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        if (settled) return;
        stdout += chunk;
        if (mode === 'listen' && !ready && /^ready\r?\n/.test(stdout)) {
          stdout = stdout.slice(stdout.indexOf('\n') + 1);
          ready = true;
          onReady?.();
        }
        if (stdout.length > 65536) stop('Speech response exceeded limit', 'VOICE_RESPONSE_LIMIT');
      });
      // Drain stderr without exposing recognized or synthesized content in logs.
      child.stderr.resume();
      child.on('error', () => finish(new Error('Speech process could not start')));
      child.on('close', (code) => {
        if (code !== 0) return finish(new Error('Speech operation failed'));
        try {
          const result = JSON.parse(stdout);
          if (!result || result.ok !== true) return finish(new Error('Speech operation failed'));
          finish(null, result);
        } catch {
          finish(new Error('Invalid speech response'));
        }
      });
      child.stdin.on('error', () => {});
      if (mode !== 'listen') child.stdin.end(JSON.stringify(payload), 'utf8');
    });
  }
}

module.exports = { Voice };
