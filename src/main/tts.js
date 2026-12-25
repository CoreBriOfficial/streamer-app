'use strict';
// Runs the HD voices (Kokoro) in a hidden window and saves each spoken message as a WAV file that the alerts overlay plays in OBS.
const fs = require('fs');
const path = require('path');

function createTtsEngine({ BrowserWindow, getBase, dir, log = () => {}, lowPriority = () => {} }) {
  let win = null, loading = null, chain = Promise.resolve();
  let status = { state: 'off', progress: 0, error: '' };
  let n = 0;

  const exec = (js, ms = 15000) => Promise.race([
    win && !win.isDestroyed() ? win.webContents.executeJavaScript(js, true) : Promise.reject(new Error('The voice engine is not running.')),
    new Promise((_r, rej) => setTimeout(() => rej(new Error('The voice engine took too long.')), ms))
  ]);

  function close() {
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
  }

  async function open(coi) {
    close();
    const base = getBase();
    if (!base) throw new Error('The overlay server is not running, so the voices cannot start. Check Settings › Overlay port.');
    const w = win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:tts', backgroundThrottling: false } });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('render-process-gone', (_e, d) => {
      log('tts', `voice engine stopped (${d.reason}); it will start again for the next message`);
      if (win === w) { win = null; status = { state: 'off', progress: 0, error: '' }; }
    });
    await w.loadURL(`${base}/tts/engine.html${coi ? '?coi=1' : ''}`);
    lowPriority(w);
    // The first time, this downloads the voice model (about 90 MB). After that it loads from this PC in a few seconds.
    const until = Date.now() + 15 * 60000;
    let lastMove = Date.now(), lastProgress = -1;
    while (Date.now() < until && win === w && !w.isDestroyed()) {
      const s = await exec('window.__tts ? window.__tts.status() : null', 5000).catch(() => null);
      if (s) {
        status = { state: s.state, progress: s.progress || 0, error: s.error || '' };
        if (status.progress !== lastProgress) { lastProgress = status.progress; lastMove = Date.now(); }
        // Stuck with no download progress: give up on this mode instead of waiting forever.
        if (s.state === 'loading' && Date.now() - lastMove > (coi ? 90000 : 180000)) {
          status = { state: 'error', progress: 0, error: 'The voice download stopped moving. Check your internet and try again.' };
          return false;
        }
        if (s.state === 'ready') { log('tts', `voices ready (${s.threads} thread${s.threads === 1 ? '' : 's'})`); return true; }
        if (s.state === 'error') return false;
      }
      await new Promise(r => setTimeout(r, 400));
    }
    if (win !== w) return false;
    status = { state: 'error', progress: 0, error: 'The voices took too long to download. Check your internet and try again.' };
    return false;
  }

  function load() {
    if (status.state === 'ready' && win && !win.isDestroyed()) return Promise.resolve(true);
    if (loading) return loading;
    status = { state: 'loading', progress: 0, error: '' };
    log('tts', 'starting the voice engine');
    loading = (async () => {
      // Faster mode first (uses a few processor threads). If this PC can't do it, the normal mode.
      if (await open(true)) return true;
      log('tts', 'fast voice mode did not start (' + (status.error || 'no reason') + '), trying normal mode');
      if (await open(false)) return true;
      log('error', 'voices could not start: ' + status.error);
      close();
      return false;
    })().catch((e) => { status = { state: 'error', progress: 0, error: String(e.message || e) }; close(); return false; })
      .finally(() => { loading = null; });
    return loading;
  }

  function prune() {
    try {
      const files = fs.readdirSync(dir).filter(f => f.endsWith('.wav')).map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
      for (const { f } of files.slice(40)) fs.unlinkSync(path.join(dir, f));
    } catch {}
  }

  // One message at a time, in order.
  function speak(text, voice, speed) {
    const job = chain.then(async () => {
      if (!(await load())) throw new Error(status.error || 'The voices could not start.');
      const t0 = Date.now();
      const r = await exec(`window.__tts.speak(${JSON.stringify(String(text))}, ${JSON.stringify(String(voice || 'af_heart'))}, ${Number(speed) || 1})`, 90000);
      fs.mkdirSync(dir, { recursive: true });
      const name = `tts-${Date.now().toString(36)}-${(n++).toString(36)}.wav`;
      fs.writeFileSync(path.join(dir, name), Buffer.from(r.wav, 'base64'));
      prune();
      log('tts', `made ${r.seconds.toFixed(1)}s of speech in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      return { file: name, seconds: r.seconds };
    });
    chain = job.catch(() => {});
    return job;
  }

  function clearFiles() { try { for (const f of fs.readdirSync(dir)) if (f.endsWith('.wav')) fs.unlinkSync(path.join(dir, f)); } catch {} }

  return {
    status: () => ({ ...status }),
    load,
    speak,
    unload() { if (loading) return false; close(); status = { state: 'off', progress: 0, error: '' }; log('tts', 'voice engine unloaded to free memory'); return true; },
    clearFiles
  };
}

module.exports = { createTtsEngine };
