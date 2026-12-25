'use strict';
// Simple JSON settings store. Pure Node so it can be tested without Electron.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  twitch: { clientId: '', user: null },
  kick: { slug: '', name: '', chatroomId: 0, channelId: 0 },
  commands: [
    { id: 'c1', name: '!socials', aliases: ['!links'], reply: 'Follow me everywhere: [add your links in Commands]', perm: 'everyone', userCd: 30, globalCd: 10, enabled: true },
    { id: 'c2', name: '!discord', aliases: [], reply: 'Join the community: [add your Discord invite in Commands]', perm: 'everyone', userCd: 30, globalCd: 10, enabled: true },
    { id: 'c3', name: '!lurk', aliases: [], reply: '{user} is lurking. Enjoy the stream!', perm: 'everyone', userCd: 60, globalCd: 0, enabled: true },
    { id: 'c4', name: '!so', aliases: ['!shoutout'], reply: 'Go check out {target} at twitch.tv/{target}!', perm: 'mods', userCd: 5, globalCd: 5, enabled: true }
  ],
  builtins: { uptime: true, commandsList: true, cards: true },
  timers: [
    { id: 't1', name: 'Follow reminder', message: 'Enjoying the stream? Hit follow so you know when I go live!', minutes: 15, minLines: 10, enabled: false }
  ],
  chatOverlay: {
    style: 'bubbles', font: 'Inter', size: 18, bg: '#0E0F13', bgOpacity: 0.8, radius: 12,
    textColor: '#ECEDEF', showBadges: true, useNameColors: true, highlightRedeems: true,
    fadeAfter: 30, animation: 'slide', hideCommands: true, hideBots: true, hiddenUsers: 'nightbot, streamelements, moobot, botrix, kickbot', markKick: true, customCss: ''
  },
  alerts: {
    follow: { enabled: true, message: '{user} just followed!', duration: 5, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
    sub: { enabled: true, message: '{user} subscribed!', duration: 6, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
    resub: { enabled: true, message: '{user} resubscribed for {months} months!', duration: 6, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
    gift: { enabled: true, message: '{user} gifted {amount} subs!', duration: 6, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
    raid: { enabled: true, message: '{user} is raiding with {amount} viewers!', duration: 8, sound: '', volume: 0.8, mediaType: 'image', image: '', video: '' },
    bits: { enabled: true, message: '{user} cheered {amount} bits!', duration: 5, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
    redeem: { enabled: true, message: '{user} redeemed {reward}', duration: 5, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
    style: { accent: '#3DD9C1', bg: '#12141A', text: '#ECEDEF', animation: 'slide' },
    // Kick uses the Twitch alerts unless "separate" is turned on.
    kick: {
      separate: false,
      follow: { enabled: true, message: '{user} just followed on Kick!', duration: 5, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
      sub: { enabled: true, message: '{user} subscribed on Kick!', duration: 6, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
      resub: { enabled: true, message: '{user} resubscribed for {months} months!', duration: 6, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
      gift: { enabled: true, message: '{user} gifted {amount} subs on Kick!', duration: 6, sound: '', volume: 0.7, mediaType: 'image', image: '', video: '' },
      raid: { enabled: true, message: '{user} is hosting with {amount} viewers!', duration: 8, sound: '', volume: 0.8, mediaType: 'image', image: '', video: '' },
      style: { accent: '#53FC18', bg: '#0B0E0A', text: '#ECEDEF', animation: 'slide' }
    }
  },
  rewardLinks: {},
  packs: {
    rewardId: '', cardsPerPack: 3,
    cards: [
      { id: 'k1', name: 'Common Slime', rarity: 'common', image: '' },
      { id: 'k2', name: 'Forest Sprite', rarity: 'common', image: '' },
      { id: 'k3', name: 'Stone Golem', rarity: 'uncommon', image: '' },
      { id: 'k4', name: 'Storm Hawk', rarity: 'rare', image: '' },
      { id: 'k5', name: 'Holo Dragon', rarity: 'legendary', image: '' }
    ],
    collections: {}
  },
  discord: {
    webhook: '', ping: '@everyone', delayMin: 1, goLiveEnabled: true,
    message: '{channel} is live! Come hang out 👇', embedColor: '#3DD9C1', showPreview: true, lastPostId: ''
  },
  schedule: {
    timezone: 'ET', look: 'bold', accent: '#3DD9C1',
    days: [
      { day: 'Mon', on: true, time: '7:00 PM', what: '' },
      { day: 'Tue', on: false, time: '', what: '' },
      { day: 'Wed', on: true, time: '7:00 PM', what: '' },
      { day: 'Thu', on: false, time: '', what: '' },
      { day: 'Fri', on: true, time: '8:00 PM', what: '' },
      { day: 'Sat', on: true, time: '2:00 PM', what: '' },
      { day: 'Sun', on: false, time: '', what: '' }
    ]
  },
  appearance: { theme: 'hearth', custom: null },
  migrations: {},
  settings: { overlayPort: 17800, onlyAlertWhenLive: false, masterVolume: 0.8, logChat: true },
  emotes: { seventv: true, bttv: true, ffz: true },
  // Recent events widgets (Widgets › Recent events). Each one is its own OBS source.
  eventWidgets: [
    { id: 'latest-follower', name: 'Latest follower', layout: 'single', label: 'Latest follower', kinds: { follow: true, sub: false, gift: false, bits: false, raid: false, redeem: false }, count: 1, transition: 'slide-up' },
    { id: 'recent-ticker', name: 'Recent events ticker', layout: 'ticker', label: 'RECENT', kinds: { follow: true, sub: true, gift: true, bits: true, raid: true, redeem: false }, count: 10 }
  ],
  recentEvents: [],
  // Labels (Widgets › Labels): one line of text each, like "Latest follower" or "Top gifter this week".
  labels: [
    { id: 'label-follower', name: 'Latest follower', type: 'latest-follower' },
    { id: 'label-sub', name: 'Latest subscriber', type: 'latest-sub' },
    { id: 'label-top-gifter', name: 'Top gifter this month', type: 'top-gifter', period: 'month' }
  ],
  labelData: { log: [], totals: {}, streamStart: 0 },
  // Hearth Points (Pro › Hearth Points)
  points: {
    enabled: true, name: 'Hearth Points', every: 5, watch: 10, kickActive: 10, chatBonus: 5, onlyLive: true, subMultiplier: 1.5,
    bonus: { follow: 50, sub: 500, gift: 250, bitsPer100: 100, raid: 100 },
    ignore: 'nightbot, streamelements, moobot, botrix, kickbot, streamlabs, fossabot, wizebot, soundalerts, sery_bot',
    rewards: [
      { id: 'pts-pack', name: 'Open a card pack', command: '!pack', cost: 500, cooldown: 30, action: 'pack', text: '', enabled: true },
      { id: 'pts-hydrate', name: 'Hydrate!', command: '!hydrate', cost: 200, cooldown: 120, action: 'alert', text: '{user} says: drink some water!', enabled: true },
      { id: 'pts-hype', name: 'Hype train horn', command: '!hype', cost: 300, cooldown: 60, action: 'alert', text: '{user} is bringing the hype!', enabled: true }
    ],
    users: {}
  },
  // Text to Speech (Pro › Text to Speech)
  tts: require('../renderer/tts').DEFAULTS,
  giveaway: { keyword: '!enter', who: 'everyone', announce: true, removeWinners: true, open: false, round: 1, entries: [], winners: [] },
  stats: { chatters: {} }
};

function deepMerge(base, extra) {
  if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
  if (base && typeof base === 'object') {
    const out = { ...base };
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
      for (const k of Object.keys(extra)) out[k] = k in base ? deepMerge(base[k], extra[k]) : extra[k];
    }
    return out;
  }
  return extra === undefined ? base : extra;
}

// Waits a moment without async (used between save retries).
const pause = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

class Store {
  constructor(file) {
    this.file = file;
    this.data = structuredClone(DEFAULTS);
    this.timer = null;
    this.onError = null;
    this.loadStatus = 'new';
    this.lastBackup = 0;
    // Try the settings file, then the backup, then a save that was cut off. Never start from nothing if any of them is readable.
    for (const [f, label] of [[file, 'loaded'], [file + '.bak', 'recovered from backup'], [file + '.tmp', 'recovered from an unfinished save']]) {
      let raw;
      try { if (!fs.existsSync(f)) continue; raw = fs.readFileSync(f, 'utf8'); } catch (e) { this.loadStatus = 'could not read ' + path.basename(f) + ': ' + e.code; continue; }
      try {
        if (!raw.trim()) throw new Error('empty file');
        this.data = deepMerge(structuredClone(DEFAULTS), JSON.parse(raw));
        this.loadStatus = label + ` (${Math.round(raw.length / 1024)} KB)`;
        break;
      } catch (e) {
        // Keep a copy of an unreadable file instead of losing it.
        try { fs.copyFileSync(f, f + '.broken-' + Date.now()); } catch (_) {}
        this.loadStatus = path.basename(f) + ' was unreadable (' + e.message + ')';
      }
    }
    // Hearth Live became the default look; move people still on the old default over once.
    const ap = this.data.appearance || {};
    if (!this.data.migrations.hearthTheme) {
      if (ap.theme === 'midnight' && !ap.custom) ap.theme = 'hearth';
      if (ap.theme === 'ember') ap.theme = 'hearth';
      this.data.migrations.hearthTheme = true;
    }
  }
  get(key) {
    if (!key) return this.data;
    return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), this.data);
  }
  set(key, value) {
    const parts = key.split('.');
    let o = this.data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (o[parts[i]] == null || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
      o = o[parts[i]];
    }
    o[parts[parts.length - 1]] = value;
    this.saveSoon();
    return value;
  }
  saveSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), 300);
  }
  // Writes to a temporary file, makes sure it reached the disk, then swaps it in.
  // On Windows, antivirus or backup tools can briefly lock the file, so the swap is retried and never crashes the app.
  saveNow() {
    clearTimeout(this.timer);
    const tmp = this.file + '.tmp';
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const fd = fs.openSync(tmp, 'w');
      try { fs.writeSync(fd, JSON.stringify(this.data)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      if (Date.now() - this.lastBackup > 10 * 60000 && fs.existsSync(this.file)) {
        try { fs.copyFileSync(this.file, this.file + '.bak'); this.lastBackup = Date.now(); } catch (_) {}
      }
      for (let i = 1; ; i++) {
        try { fs.renameSync(tmp, this.file); break; } catch (e) {
          if (!BUSY.has(e.code)) throw e;
          if (i < 6) { pause(60 * i); continue; }
          fs.copyFileSync(tmp, this.file); // last resort: copy over instead of swapping
          try { fs.unlinkSync(tmp); } catch (_) {}
          break;
        }
      }
      this.saveFailures = 0;
      return true;
    } catch (e) {
      this.saveFailures = (this.saveFailures || 0) + 1;
      try { this.onError && this.onError(e, this.saveFailures); } catch (_) {}
      // Try again shortly; nothing is lost while the app is open.
      this.timer = setTimeout(() => this.saveNow(), Math.min(30000, 2000 * this.saveFailures));
      return false;
    }
  }
}

module.exports = { Store, DEFAULTS, deepMerge };
