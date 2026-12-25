'use strict';
// Text to Speech (Pro): cleans viewer messages, checks the !tts command, and decides what alerts read out loud.
// The voice itself (Kokoro) runs in a hidden window in the main process; this file has no audio code so it can be tested in Node.
(function (root) {
  const DEFAULTS = {
    enabled: true, paused: false, downloaded: false,
    voice: 'af_heart', speed: 1, volume: 0.8,
    showText: true, say: '{user} says: {message}',
    maxChars: 200, stripLinks: true, stripEmotes: true, maxRepeat: 3,
    banned: '', bannedMode: 'skip', // skip = don't read the message; bleep = drop just the word
    skipCommand: '!skiptts', // not !skip: song request bots use that
    command: { enabled: true, name: '!tts', who: 'everyone', cooldown: 60, cost: 0, voice: '', twitch: true, kick: true },
    points: { voice: '' },
    alerts: { voice: '', read: 'message', minBits: 100, follow: false, sub: true, resub: true, gift: false, bits: true, raid: false, redeem: false }
  };

  // Kokoro's English voices. The first letter is the accent (a = American, b = British), the second the voice type.
  const VOICES = [
    ['af_heart', 'Heart', 'American · female'], ['af_bella', 'Bella', 'American · female'], ['af_nicole', 'Nicole', 'American · female, soft'],
    ['af_aoede', 'Aoede', 'American · female'], ['af_kore', 'Kore', 'American · female'], ['af_sarah', 'Sarah', 'American · female'],
    ['af_nova', 'Nova', 'American · female'], ['af_sky', 'Sky', 'American · female'], ['af_alloy', 'Alloy', 'American · female'],
    ['af_jessica', 'Jessica', 'American · female'], ['af_river', 'River', 'American · female'],
    ['am_michael', 'Michael', 'American · male'], ['am_fenrir', 'Fenrir', 'American · male'], ['am_puck', 'Puck', 'American · male'],
    ['am_echo', 'Echo', 'American · male'], ['am_eric', 'Eric', 'American · male'], ['am_liam', 'Liam', 'American · male'],
    ['am_onyx', 'Onyx', 'American · male, deep'], ['am_adam', 'Adam', 'American · male'], ['am_santa', 'Santa', 'American · male, jolly'],
    ['bf_emma', 'Emma', 'British · female'], ['bf_isabella', 'Isabella', 'British · female'], ['bf_alice', 'Alice', 'British · female'], ['bf_lily', 'Lily', 'British · female'],
    ['bm_george', 'George', 'British · male'], ['bm_fable', 'Fable', 'British · male'], ['bm_lewis', 'Lewis', 'British · male'], ['bm_daniel', 'Daniel', 'British · male']
  ];
  const VOICE_IDS = new Set(VOICES.map(v => v[0]));
  const ALERT_KINDS = [['follow', 'Follows'], ['sub', 'New subs'], ['resub', 'Resubs'], ['gift', 'Gift subs'], ['bits', 'Bits'], ['raid', 'Raids and hosts'], ['redeem', 'Channel point redeems']];

  function settings(state) {
    const s = state || {};
    return { ...DEFAULTS, ...s, command: { ...DEFAULTS.command, ...(s.command || {}) }, points: { ...DEFAULTS.points, ...(s.points || {}) }, alerts: { ...DEFAULTS.alerts, ...(s.alerts || {}) } };
  }
  const voiceOr = (v, fallback) => (VOICE_IDS.has(v) ? v : VOICE_IDS.has(fallback) ? fallback : 'af_heart');
  const fill = (t, vars) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : ''));
  const bannedList = (T) => String(T.banned || '').split(/[\n,]+/).map(w => w.trim().toLowerCase()).filter(Boolean);
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Turns a viewer's message into something safe to read out loud. Returns { ok, text } or { ok: false, reason }.
  function clean(input, state, opts = {}) {
    const T = settings(state);
    let t = String(input || '');
    t = t.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2060\ufeff]/g, ' '); // invisible characters
    t = t.replace(/\[emote:\d+:([^\]\s]*)\]/g, (m, name) => (T.stripEmotes ? ' ' : ' ' + name + ' ')); // Kick emotes
    if (T.stripLinks) t = t.replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ').replace(/\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|gg|tv|io|ly|me|co|xyz|app|link|live|be|us|uk|ru|info)(?:\/\S*)?\b/gi, ' ');
    if (T.stripEmotes && opts.emotes) {
      t = t.split(/(\s+)/).filter(w => !opts.emotes.has(w)).join('');
    }
    const words = bannedList(T);
    if (words.length) {
      const hit = (w) => new RegExp('(^|[^\\p{L}\\p{N}])' + escRe(w) + '(?=$|[^\\p{L}\\p{N}])', 'iu');
      const found = words.filter(w => hit(w).test(t));
      if (found.length) {
        if (T.bannedMode !== 'bleep') return { ok: false, reason: 'banned' };
        for (const w of found) t = t.replace(new RegExp('(^|[^\\p{L}\\p{N}])' + escRe(w) + '(?=$|[^\\p{L}\\p{N}])', 'giu'), '$1');
      }
    }
    const rep = Math.max(1, Number(T.maxRepeat) || 3);
    t = t.replace(/(.)\1+/gu, (m, c) => c.repeat(Math.min(m.length, rep)));
    t = t.replace(/(\b\S+\b)(?:\s+\1\b){3,}/giu, '$1 $1 $1'); // the same word over and over
    t = t.replace(/\s+/g, ' ').trim();
    const max = Math.max(10, Number(T.maxChars) || 200);
    if (t.length > max) { const cut = t.slice(0, max); const sp = cut.lastIndexOf(' '); t = (sp > max * 0.6 ? cut.slice(0, sp) : cut).trim(); }
    if (!/[\p{L}\p{N}]/u.test(t)) return { ok: false, reason: 'empty' };
    return { ok: true, text: t };
  }

  function allowed(who, m) {
    if (m.isBroadcaster || m.self) return true;
    if (who === 'mods') return !!m.isMod;
    if (who === 'vips') return !!(m.isMod || m.isVip);
    if (who === 'subs') return !!(m.isMod || m.isVip || m.isSub);
    return true;
  }
  const isModish = (m) => !!(m.isBroadcaster || m.isMod || m.self);

  // Reads "!tts hello chat". Returns null when it's not the command, or { text } / { error } for the app to act on.
  function command(state, m, cooldowns, now = Date.now()) {
    const T = settings(state), C = T.command;
    const text = String(m.text || '').trim();
    const name = String(C.name || '!tts').trim().toLowerCase();
    if (!name || text.toLowerCase().split(/\s+/)[0] !== name) return null;
    if (!T.enabled || !C.enabled) return null;
    const plat = m.platform === 'kick' ? 'kick' : 'twitch';
    if ((plat === 'kick' && C.kick === false) || (plat === 'twitch' && C.twitch === false)) return null;
    if (!allowed(C.who, m)) return { error: 'perm' };
    const message = text.slice(text.split(/\s+/)[0].length).trim();
    if (!message) return { error: 'empty' };
    const key = plat + ':' + String(m.login || '').toLowerCase().replace(/^kick:/, '');
    const cd = Math.max(0, Number(C.cooldown) || 0) * 1000;
    const last = cooldowns ? cooldowns.get(key) : undefined;
    if (cd && !isModish(m) && last != null && now - last < cd) return { error: 'cooldown', wait: Math.ceil((cd - (now - last)) / 1000) };
    return { text: message, key, cost: Math.max(0, Number(C.cost) || 0) };
  }
  function isSkip(state, m) {
    const T = settings(state);
    const name = String(T.skipCommand || '').trim().toLowerCase();
    return !!name && String(m.text || '').trim().toLowerCase() === name && isModish(m);
  }

  // What a viewer's message sounds like when read: "Sam says: hello chat".
  function sayLine(state, user, message) {
    const T = settings(state);
    return T.say && T.say.includes('{message}') ? fill(T.say, { user, message }) : message;
  }

  // What an alert reads out loud, or '' for nothing.
  // read: 'message' = only what the viewer typed (resub messages, cheer messages, redeem text), 'both' = the alert text and then the message.
  function alertLine(state, ev, alertText, opts = {}) {
    const T = settings(state), A = T.alerts;
    if (!T.enabled || !A[ev.kind]) return '';
    let msg = String(ev.message || ev.input || '');
    if (ev.kind === 'bits') {
      if ((Number(ev.amount) || 0) < (Number(A.minBits) || 0)) msg = '';
      msg = msg.replace(/\b(?:cheer|biblethump|cheerwhal|corgo|uni|showlove|party|seemsgood|pride|kappa|frankerz|heyguys|dansgame|elegiggle|trihard|kreygasm|4head|swiftrage|notlikethis|failfish|vohiyo|pjsalt|mrdestructoid|bday|ripcheer|shamrock|bitboss|streamlabs|muxy|holidaycheer|goal|anogg|charity)\d+\b/gi, ' ');
    }
    if (msg) { const c = clean(msg, state, opts); msg = c.ok ? c.text : ''; }
    if (A.read === 'both') return [String(alertText || '').trim(), msg].filter(Boolean).join('. ');
    return msg;
  }

  const api = { DEFAULTS, VOICES, VOICE_IDS, ALERT_KINDS, settings, voiceOr, clean, allowed, command, isSkip, sayLine, alertLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TtsKit = api;
})(this);
