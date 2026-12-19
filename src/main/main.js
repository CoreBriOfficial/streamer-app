'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, clipboard, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./store');
const { createOverlayServer } = require('./server');
const net = require('./net');

const ROOT = path.join(__dirname, '..', '..');
let config = {};
try { config = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.config.json'), 'utf8')); } catch { config = {}; }

if (!app.requestSingleInstanceLock()) { app.exit(0); }

let win = null;
let store = null;
let overlay = null;
let overlayPort = null;
let overlayError = null;
const mediaDir = () => path.join(app.getPath('userData'), 'media');

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 980, minHeight: 640,
    backgroundColor: '#0E0F13',
    title: (config.appName || 'Streamer App') + ' Beta',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Never navigate the app window away; open web links in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
}

async function startOverlayServer() {
  if (overlay) { await overlay.close(); overlay = null; }
  overlay = createOverlayServer({
    overlayDir: path.join(__dirname, '..', 'overlays'),
    mediaDir: mediaDir(),
    getConfig: (name) => {
      if (name === 'chat') return store.get('chatOverlay');
      if (name === 'alerts') return { ...store.get('alerts'), masterVolume: store.get('settings.masterVolume') };
      if (name === 'packs') { const p = store.get('packs'); return { cards: p.cards, cardsPerPack: p.cardsPerPack, accent: store.get('alerts.style.accent') }; }
      return undefined;
    }
  });
  const port = Number(store.get('settings.overlayPort')) || config.overlayPort || 17800;
  try { overlayPort = await overlay.listen(port); overlayError = null; }
  catch (e) { overlayPort = null; overlayError = e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Pick another port in Settings.` : String(e.message || e); }
}

// ---- secrets (Twitch tokens) are encrypted with the OS keychain when available ----
function setSecret(key, value) {
  const all = store.get('secrets') || {};
  if (value == null) { delete all[key]; }
  else if (safeStorage.isEncryptionAvailable()) all[key] = { enc: true, v: safeStorage.encryptString(JSON.stringify(value)).toString('base64') };
  else all[key] = { enc: false, v: JSON.stringify(value) };
  store.set('secrets', all);
  return true;
}
function getSecret(key) {
  const s = (store.get('secrets') || {})[key];
  if (!s) return null;
  try { return JSON.parse(s.enc ? safeStorage.decryptString(Buffer.from(s.v, 'base64')) : s.v); } catch { return null; }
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
  ipcMain.handle('kick:lookup', (_e, slug) => kickLookup(slug));

  ipcMain.handle('media:pick', async (_e, kind) => {
    const filters = kind === 'sound'
      ? [{ name: 'Sounds', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }]
      : [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }];
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
    if (r.canceled || !r.filePaths[0]) return null;
    const src = r.filePaths[0];
    const st = fs.statSync(src);
    if (st.size > 15 * 1024 * 1024) return { error: 'That file is over 15 MB.' };
    fs.mkdirSync(mediaDir(), { recursive: true });
    const safe = path.basename(src).replace(/[^\w.-]+/g, '_').slice(-60);
    const name = Date.now().toString(36) + '_' + safe;
    fs.copyFileSync(src, path.join(mediaDir(), name));
    return { name };
  });

  ipcMain.handle('png:save', async (_e, base64, suggested) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: suggested || 'schedule.png', filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, Buffer.from(base64, 'base64'));
    return true;
  });

  ipcMain.handle('data:export', async () => {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'streamer-app-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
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

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(async () => {
  store = new Store(path.join(app.getPath('userData'), 'settings.json'));
  registerIpc();
  await startOverlayServer();
  createWindow();
});

app.on('before-quit', () => { try { store && store.saveNow(); } catch {} });
app.on('window-all-closed', () => app.quit());
