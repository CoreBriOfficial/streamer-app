'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('api', {
  get: call('store:get'),
  set: call('store:set'),
  getSecret: call('secret:get'),
  setSecret: call('secret:set'),
  config: call('config:get'),
  request: call('net:request'),
  discordPost: call('discord:post'),
  discordValid: call('discord:valid'),
  emit: call('overlay:emit'),
  overlayInfo: call('overlay:info'),
  overlayRestart: call('overlay:restart'),
  copy: call('clipboard:write'),
  open: call('shell:open'),
  checkUpdate: call('update:check'),
  kickLookup: call('kick:lookup'),
  kickOpen: call('kick:open'),
  kickNegotiate: call('kick:negotiate'),
  kickToken: call('kick:token'),
  kickSend: call('kick:send'),
  kickClose: call('kick:close'),
  kickStop: call('kick:stop'),
  onKickEvent: (fn) => { const h = (_e, ev) => fn(ev); ipcRenderer.on('kick:event', h); return () => ipcRenderer.removeListener('kick:event', h); },
  onResume: (fn) => ipcRenderer.on('app:resume', () => fn()),
  onOverlayReady: (fn) => ipcRenderer.on('overlay:ready', () => fn()),
  logLines: (lines) => ipcRenderer.send('log:lines', lines),
  logInfo: () => ipcRenderer.invoke('log:info'),
  logOpen: () => ipcRenderer.invoke('log:open'),
  logSave: (name) => ipcRenderer.invoke('log:save', name),
  ttsStatus: call('tts:status'),
  ttsLoad: call('tts:load'),
  ttsSpeak: call('tts:speak'),
  ttsUnload: call('tts:unload'),
  onOverlayReport: (fn) => ipcRenderer.on('overlay:report', (_e, r) => fn(r)),
  pickMedia: call('media:pick'),
  savePng: call('png:save'),
  exportData: call('data:export'),
  importData: call('data:import')
});
