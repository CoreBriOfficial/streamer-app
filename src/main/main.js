'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, clipboard, safeStorage, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./store');
const { createOverlayServer } = require('./server');
const net = require('./net');
const os = require('os');
const { createLogger } = require('./logger');
const { createTtsEngine } = require('./tts');
let logger = null;
const mlog = (area, text) => { try { logger && logger.write(area, text); } catch {} };

const ROOT = path.join(__dirname, '..', '..');
let config = {};
try { config = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.config.json'), 'utf8')); } catch { config = {}; }

if (!app.requestSingleInstanceLock()) { app.exit(0); }

let win = null;
let store = null;
let overlay = null;
let overlayPort = null;
let overlayError = null;
const APP_START = Date.now();
const mediaDir = () => path.join(app.getPath('userData'), 'media');
const ttsDir = () => path.join(app.getPath('userData'), 'tts');
let tts = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 980, minHeight: 640,
    backgroundColor: '#13100E',
    icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    title: (config.appName || 'Hearth Live') + ' Beta',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      // Chat, alerts and timers must keep running at full speed while the window is minimized or behind a game.
      backgroundThrottling: false
    }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Things that can make chat look frozen, written to the session log.
  win.on('unresponsive', () => mlog('app', 'window stopped responding'));
  win.on('responsive', () => mlog('app', 'window responding again'));
  win.on('minimize', () => mlog('app', 'window minimized'));
  win.on('restore', () => mlog('app', 'window restored'));
  win.webContents.on('render-process-gone', (_e, d) => { mlog('error', `app page crashed (${d.reason}, exit ${d.exitCode}), reloading`); if (win && !win.isDestroyed()) win.reload(); });
  // Closing the main window quits the app. The hidden kick.com window must not keep it running in the background.
  win.on('closed', () => { win = null; kickBridge.stop(); app.quit(); });
  // Never navigate the app window away; open web links in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
}

async function startOverlayServer(waitInBackground) {
  if (overlay) { await overlay.close(); overlay = null; }
  overlay = createOverlayServer({
    overlayDir: path.join(__dirname, '..', 'overlays'),
    mediaDir: mediaDir(),
    ttsDir: ttsDir(),
    engineFile: path.join(__dirname, '..', 'tts', 'engine.html'),
    // OBS tells the app when a spoken message starts and ends, so the TTS page can show what's playing.
    onReport: (r) => { if (win && !win.isDestroyed()) win.webContents.send('overlay:report', r); },
    // Which OBS sources are connected. A source dropping and coming back shows up here.
    onClients: (ch, change, n) => mlog('overlay', `OBS ${ch} source ${change} (${n} open)`),
    getConfig: (name) => {
      if (name === 'labels') {
        const d = store.get('labelData') || {};
        const pointsTop = Object.values((store.get('points') || {}).users || {}).filter(u => u.p > 0).sort((a, b) => b.p - a.p).slice(0, 30).map(u => ({ n: u.n, p: u.p, pl: u.pl }));
        return { labels: store.get('labels'), log: d.log, totals: d.totals, streamStart: d.streamStart || 0, appStart: APP_START, pointsTop, pointsName: (store.get('points') || {}).name || 'Hearth Points' };
      }
      if (name === 'events') return { widgets: store.get('eventWidgets'), recent: store.get('recentEvents') };
      if (name === 'chat') return { ...store.get('chatOverlay'), kickOn: !!store.get('kick.slug') };
      if (name === 'alerts') return { ...store.get('alerts'), masterVolume: store.get('settings.masterVolume') };
      if (name === 'packs') { const p = store.get('packs'); return { cards: p.cards, cardsPerPack: p.cardsPerPack, accent: store.get('alerts.style.accent') }; }
      return undefined;
    }
  });
  const port = Number(store.get('settings.overlayPort')) || config.overlayPort || 17800;
  // Right after an update or a restart, the old copy of the app can hold the port for a few seconds. Keep trying for 30 seconds
  // so the OBS links stay the same instead of failing.
  const mine = overlay;
  const attempt = async (i) => {
    if (overlay !== mine) return; // the port was changed in the meantime
    try {
      overlayPort = await mine.listen(port); overlayError = null;
      mlog('overlay', `OBS overlay server running on port ${port}`);
      if (i > 1 && win && !win.isDestroyed()) win.webContents.send('overlay:ready');
      return true;
    } catch (e) {
      overlayPort = null;
      overlayError = e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Close other copies of Hearth Live, or pick another port in Settings.` : String(e.message || e);
      if (e.code !== 'EADDRINUSE' || i >= 15) { mlog('error', `OBS overlay server could not start on port ${port}: ${e.code || e.message}`); return false; }
      if (i === 1) mlog('overlay', `port ${port} is busy, waiting for it to free up`);
      if (i === 1 && waitInBackground) { setTimeout(() => attempt(2), 2000); return false; }
      await new Promise(r => setTimeout(r, 2000));
      return attempt(i + 1);
    }
  };
  // Keep retrying in the background for up to 30 seconds after an update or restart; the window opens meanwhile.
  const chain = attempt;
  return chain(1);
}

// ---- secrets (Twitch tokens) are encrypted with the OS keychain when available ----
function setSecret(key, value) {
  const all = store.get('secrets') || {};
  if (value == null) { delete all[key]; }
  else if (safeStorage.isEncryptionAvailable()) all[key] = { enc: true, v: safeStorage.encryptString(JSON.stringify(value)).toString('base64') };
  else all[key] = { enc: false, v: JSON.stringify(value) };
  store.set('secrets', all);
  store.saveNow(); // logins are saved right away, not a moment later
  return true;
}
function getSecret(key) {
  const s = (store.get('secrets') || {})[key];
  if (!s) return null;
  try { return JSON.parse(s.enc ? safeStorage.decryptString(Buffer.from(s.v, 'base64')) : s.v); } catch (e) { mlog('error', `could not unlock the saved ${key} (${e.message})`); return null; }
}

function registerIpc() {
  ipcMain.handle('store:get', (_e, key) => store.get(key));
  ipcMain.handle('store:set', (_e, key, value) => { store.set(key, value); return true; });
  ipcMain.handle('secret:get', (_e, key) => getSecret(key));
  ipcMain.handle('secret:set', (_e, key, value) => setSecret(key, value));
  ipcMain.handle('config:get', () => ({ ...config, version: app.getVersion() }));
  ipcMain.handle('net:request', (_e, opts) => net.request(opts));
  ipcMain.handle('discord:post', (_e, { webhook, payload, png, fileName, editId }) => net.discordPost(webhook, payload, png, fileName, editId));
  ipcMain.handle('discord:valid', (_e, url) => net.validWebhook(url));
  ipcMain.handle('overlay:emit', (_e, channel, data) => overlay ? overlay.broadcast(channel, data) : 0);
  ipcMain.handle('overlay:info', () => ({ port: overlayPort, error: overlayError, base: overlayPort ? `http://127.0.0.1:${overlayPort}` : null, viewers: overlay ? overlay.viewers() : {} }));
  ipcMain.handle('overlay:restart', async () => { store.saveNow(); await startOverlayServer(); return { port: overlayPort, error: overlayError }; });
  ipcMain.handle('clipboard:write', (_e, text) => { clipboard.writeText(String(text)); return true; });
  ipcMain.handle('shell:open', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true; });
  ipcMain.handle('update:check', () => net.checkForUpdate(config.updateRepo, app.getVersion()));
  ipcMain.handle('tts:status', () => tts.status());
  ipcMain.handle('tts:load', async () => { await tts.load(); return tts.status(); });
  ipcMain.handle('tts:speak', async (_e, text, voice, speed) => {
    try { return await tts.speak(String(text || '').slice(0, 1000), voice, speed); } catch (e) { return { error: String(e.message || e) }; }
  });
  ipcMain.handle('tts:unload', () => tts.unload());
  ipcMain.handle('kick:lookup', (_e, slug) => kickLookup(slug));
  ipcMain.handle('kick:open', (_e, slug, url) => kickBridge.open(slug, url));
  ipcMain.handle('kick:negotiate', (_e, slug, room, chan) => kickBridge.negotiate(slug, room, chan));
  ipcMain.handle('kick:token', () => kickBridge.token());
  ipcMain.handle('kick:send', (_e, id, data) => kickBridge.send(id, data));
  ipcMain.handle('kick:close', (_e, id) => kickBridge.close(id));
  ipcMain.handle('kick:stop', () => kickBridge.stop());

  ipcMain.handle('media:pick', async (_e, kind) => {
    const filters = kind === 'sound' ? [{ name: 'Sounds', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }]
      : kind === 'video' ? [{ name: 'Videos', extensions: ['mp4', 'webm'] }]
      : [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }];
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
    if (r.canceled || !r.filePaths[0]) return null;
    const src = r.filePaths[0];
    const st = fs.statSync(src);
    const limit = kind === 'video' ? 60 : 15;
    if (st.size > limit * 1024 * 1024) return { error: `That file is over ${limit} MB.` };
    fs.mkdirSync(mediaDir(), { recursive: true });
    const safe = path.basename(src).replace(/[^\w.-]+/g, '_').slice(-60);
    const name = Date.now().toString(36) + '_' + safe;
    fs.copyFileSync(src, path.join(mediaDir(), name));
    return { name };
  });

  // Session logs
  ipcMain.on('log:lines', (_e, lines) => { try { logger && logger.writeMany(Array.isArray(lines) ? lines.slice(0, 2000) : []); } catch {} });
  ipcMain.handle('log:info', () => logger ? { file: path.basename(logger.file), dir: logger.dir, sessions: logger.list().slice(0, 8) } : null);
  ipcMain.handle('log:open', () => { if (logger) { logger.flush(); return shell.openPath(logger.dir); } });
  ipcMain.handle('log:save', async (_e, name) => {
    if (!logger) return { error: 'Logs are not available.' };
    logger.flush();
    const pick = String(name || path.basename(logger.file));
    if (!/^session-[\w-]+\.log$/.test(pick)) return { error: 'That log was not found.' };
    const src = path.join(logger.dir, pick);
    if (!fs.existsSync(src)) return { error: 'That log was not found.' };
    const r = await dialog.showSaveDialog(win, { title: 'Save log', defaultPath: path.join(app.getPath('desktop'), 'HearthLive-' + pick), filters: [{ name: 'Log', extensions: ['log', 'txt'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.copyFileSync(src, r.filePath);
    return { saved: r.filePath };
  });
  ipcMain.handle('png:save', async (_e, base64, suggested) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: suggested || 'schedule.png', filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, Buffer.from(base64, 'base64'));
    return true;
  });

  ipcMain.handle('data:export', async () => {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'hearth-live-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return false;
    const copy = JSON.parse(JSON.stringify(store.get()));
    delete copy.secrets; // never export login tokens
    fs.writeFileSync(r.filePath, JSON.stringify(copy, null, 2));
    return true;
  });
  ipcMain.handle('data:import', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return false;
    const data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    for (const k of Object.keys(data)) if (k !== 'secrets' && k !== 'twitch') store.set(k, data[k]);
    store.saveNow();
    return true;
  });
}

// Kick's channel info sits behind Cloudflare, which blocks plain requests.
// A hidden browser window loads it like a normal visit and reads the JSON.
async function kickLookup(slug) {
  slug = String(slug || '').trim().replace(/^https?:\/\/(www\.)?kick\.com\//i, '').replace(/\/.*$/, '').toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(slug)) return { error: 'That is not a Kick username.' };
  const w = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:kick' } });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await w.loadURL('https://kick.com/api/v2/channels/' + encodeURIComponent(slug)).catch(() => {});
    const until = Date.now() + 25000;
    while (Date.now() < until && !w.isDestroyed()) {
      const text = await w.webContents.executeJavaScript('document.body ? document.body.innerText : ""', true).catch(() => '');
      let d = null;
      try { d = JSON.parse(text); } catch { /* page not ready, or a Cloudflare check is running */ }
      if (d && d.chatroom && d.chatroom.id) {
        return { slug: d.slug || slug, name: (d.user && d.user.username) || d.slug || slug, chatroomId: Number(d.chatroom.id), channelId: Number(d.id) || 0, live: !!d.livestream };
      }
      if (d && (d.message || d.error)) return { error: /not found/i.test(d.message || d.error) ? 'No Kick channel with that name.' : String(d.message || d.error) };
      await new Promise(r => setTimeout(r, 800));
    }
    return { error: 'Kick did not answer in time. Try again, or enter the chatroom ID by hand under Advanced.' };
  } finally { if (!w.isDestroyed()) w.destroy(); }
}

// Kick's chat server only accepts connections that come from kick.com.
// So the connection lives inside a hidden kick.com window, and messages are passed to the app.
const KICK_BRIDGE_JS = `(() => {
  if (window.__kb) return true;
  window.__kb = true; window.__kq = []; const S = {};
  const push = (o) => { window.__kq.push(o); if (window.__kq.length > 2000) window.__kq.splice(0, 500); };
  window.__kopen = (id, url) => {
    const ws = new WebSocket(url); S[id] = ws;
    ws.onopen = () => push({ t: 'open', id });
    ws.onmessage = (e) => push({ t: 'msg', id, d: String(e.data) });
    ws.onclose = (e) => { delete S[id]; push({ t: 'close', id, code: e.code, reason: e.reason }); };
  };
  window.__ksend = (id, s) => { const ws = S[id]; if (ws && ws.readyState === 1) ws.send(s); };
  window.__kclose = (id) => { const ws = S[id]; if (ws) ws.close(); };
  // Ask Kick for a guest token and a chat connection, like kick.com's own page does.
  const cid = () => window.__kcid || (window.__kcid = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()));
  const post = async (url, body) => {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      let j = null; try { j = await r.json(); } catch {}
      return { status: r.status, ok: r.ok, j };
    } catch (e) { return { status: 0, ok: false, j: null, err: String(e && e.message || e) }; }
  };
  window.__ktoken = async () => {
    const t = await post('https://web.kick.com/api/v1/realtime/auth/connection', { client_id: cid() });
    const d = t.j && (t.j.data || t.j) || {};
    return { token: d.token || d.jwt || '', ttl: d.ttl || d.expires_in || 0, status: t.status, err: t.err || '' };
  };
  window.__kneg = async (room, chan) => {
    const out = { steps: [] };
    const t = await window.__ktoken();
    out.steps.push('token ' + (t.status || t.err));
    out.token = t.token; out.ttl = t.ttl;
    const body = { client: { id: cid(), type: 'web' }, capabilities: { accepted_providers: [{ provider: 'centrifugo' }, { provider: 'pusher' }] } };
    const paths = ['connection', 'channels/' + room + '/chat/connection'];
    if (chan) paths.push('channels/' + chan + '/chat/connection');
    for (const p of paths) {
      const r = await post('https://web.kick.com/api/v1/realtime/' + p, body);
      const why = !r.ok && r.j ? ' ' + String(r.j.message || r.j.error || JSON.stringify(r.j)).slice(0, 90) : '';
      out.steps.push(p + ' ' + (r.status || r.err) + why);
      const conns = r.j && r.j.data && r.j.data.connections;
      if (Array.isArray(conns) && conns.length) { out.connections = conns; break; }
    }
    return out;
  };
  return true;
})()`;

const kickBridge = {
  win: null, ready: null, poll: null, nextId: 1, open: null, ids: new Set(),
  async ensure(slug) {
    if (this.win && !this.win.isDestroyed() && this.ready) return this.ready;
    this.win = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:kick' } });
    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const w = this.win;
    this.ready = (async () => {
      await w.loadURL('https://kick.com/api/v2/channels/' + encodeURIComponent(slug || 'kick')).catch(() => {});
      const until = Date.now() + 25000; // wait out any Cloudflare check
      while (Date.now() < until && !w.isDestroyed()) {
        const ok = await w.webContents.executeJavaScript('(() => { try { JSON.parse(document.body.innerText); return location.hostname; } catch { return ""; } })()', true).catch(() => '');
        if (String(ok).endsWith('kick.com')) break;
        await new Promise(r => setTimeout(r, 700));
      }
      if (w.isDestroyed()) return false;
      await w.webContents.executeJavaScript(KICK_BRIDGE_JS, true);
      clearInterval(this.poll);
      this.poll = setInterval(() => this.drain(), 200);
      return true;
    })();
    return this.ready;
  },
  async drain() {
    const w = this.win;
    if (!w || w.isDestroyed()) return;
    const q = await w.webContents.executeJavaScript('window.__kb ? window.__kq.splice(0) : null', true).catch(() => null);
    if (q === null) {
      // the hidden page reloaded (for example a new Cloudflare check): tell the app its sockets closed, then set up again
      for (const id of this.ids) this.forward({ t: 'close', id, code: 0, reason: 'Kick page reloaded' });
      this.ids.clear();
      await w.webContents.executeJavaScript(KICK_BRIDGE_JS, true).catch(() => {});
      return;
    }
    for (const ev of q) { if (ev.t === 'close') this.ids.delete(ev.id); this.forward(ev); }
  },
  forward(ev) { if (win && !win.isDestroyed()) win.webContents.send('kick:event', ev); },
  async negotiate(slug, room, chan) {
    room = Number(room) || 0; chan = Number(chan) || 0;
    if (!room) return { steps: [], error: 'No chatroom ID' };
    const ok = await this.ensure(slug);
    if (!ok) return { steps: [], error: 'Could not open Kick' };
    return this.win.webContents.executeJavaScript(`window.__kneg(${room}, ${chan})`, true).catch((e) => ({ steps: [], error: String(e && e.message || e) }));
  },
  async token() {
    if (!this.win || this.win.isDestroyed()) return { token: '' };
    return this.win.webContents.executeJavaScript('window.__ktoken()', true).catch(() => ({ token: '' }));
  },
  async open(slug, url) {
    const u = String(url);
    if (!/^wss:\/\/ws-[a-z0-9]+\.pusher\.com\/app\/[\w]+\?/.test(u) && !/^wss:\/\/[a-z0-9.-]+\.kick\.com\/connection\/websocket(\?.*)?$/.test(u)) return { error: 'Bad address' };
    const ok = await this.ensure(slug);
    if (!ok) return { error: 'Could not open Kick' };
    const id = this.nextId++;
    this.ids.add(id);
    await this.win.webContents.executeJavaScript(`window.__kopen(${id}, ${JSON.stringify(url)})`, true).catch(() => {});
    return { id };
  },
  async send(id, data) { if (this.win && !this.win.isDestroyed()) await this.win.webContents.executeJavaScript(`window.__ksend(${Number(id)}, ${JSON.stringify(String(data))})`, true).catch(() => {}); return true; },
  async close(id) { if (this.win && !this.win.isDestroyed()) await this.win.webContents.executeJavaScript(`window.__kclose(${Number(id)})`, true).catch(() => {}); return true; },
  stop() { clearInterval(this.poll); this.ids.clear(); if (this.win && !this.win.isDestroyed()) this.win.destroy(); this.win = null; this.ready = null; return true; }
};

app.on('second-instance', () => {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); }
  else if (app.isReady()) createWindow();
});

// The app used to be called "Streamer App". Bring testers' settings, login and media across once.
function moveOldData() {
  try {
    const now = app.getPath('userData'), old = path.join(app.getPath('appData'), 'Streamer App');
    if (old === now || fs.existsSync(path.join(now, 'settings.json')) || !fs.existsSync(path.join(old, 'settings.json'))) return;
    fs.mkdirSync(now, { recursive: true });
    for (const f of ['settings.json', 'Local State']) if (fs.existsSync(path.join(old, f))) fs.copyFileSync(path.join(old, f), path.join(now, f));
    if (fs.existsSync(path.join(old, 'media'))) fs.cpSync(path.join(old, 'media'), path.join(now, 'media'), { recursive: true });
  } catch (e) { console.error('Could not bring over old settings', e); }
}

app.whenReady().then(async () => {
  moveOldData();
  // After the PC wakes up, old connections are usually dead: tell the window to reconnect right away.
  try {
    logger = createLogger(path.join(app.getPath('userData'), 'logs'));
    mlog('app', `Hearth Live ${app.getVersion()} started · Windows ${os.release()} · Electron ${process.versions.electron} · ${Intl.DateTimeFormat().resolvedOptions().timeZone} · ${Math.round(os.totalmem() / 1073741824)} GB RAM`);
  } catch (e) { console.error('log', e); }
  powerMonitor.on('suspend', () => mlog('app', 'PC going to sleep'));
  powerMonitor.on('resume', () => { mlog('app', 'PC woke up'); if (win && !win.isDestroyed()) win.webContents.send('app:resume'); });
  powerMonitor.on('lock-screen', () => mlog('app', 'PC locked'));
  powerMonitor.on('unlock-screen', () => mlog('app', 'PC unlocked'));
  store = new Store(path.join(app.getPath('userData'), 'settings.json'));
  mlog('app', 'settings ' + store.loadStatus);
  store.onError = (e, n) => mlog('error', `could not save settings (${e.code || e.message}), attempt ${n}; trying again`);
  tts = createTtsEngine({
    BrowserWindow, dir: ttsDir(), log: mlog,
    getBase: () => (overlayPort ? `http://127.0.0.1:${overlayPort}` : null),
    // The voices run below normal priority, so the game and OBS always come first.
    lowPriority: (w) => { try { os.setPriority(w.webContents.getOSProcessId(), os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {} }
  });
  tts.clearFiles();
  registerIpc();
  await startOverlayServer(true);
  createWindow();
});

app.on('before-quit', () => { mlog('app', 'closing'); try { logger && logger.flush(); } catch {} try { store && store.saveNow(); } catch {} try { kickBridge.stop(); } catch {} try { tts && tts.unload(); } catch {} });
app.on('window-all-closed', () => app.quit());
