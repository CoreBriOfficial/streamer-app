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
  pickMedia: call('media:pick'),
  savePng: call('png:save'),
  exportData: call('data:export'),
  importData: call('data:import')
});
