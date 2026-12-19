// Chat bot: custom commands, built-in commands and timers. No network code here, so it can be tested in Node.
(function (root) {
  'use strict';
  const RANK = { everyone: 0, subs: 1, vips: 2, mods: 3, me: 4 };

  function rankOf(msg) {
    if (msg.isBroadcaster) return 4;
    if (msg.isMod) return 3;
    if (msg.isVip) return 2;
    if (msg.isSub) return 1;
    return 0;
  }

  function formatDuration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    if (h) return `${h}h ${m}m`;
    return `${m}m`;
  }

  class Bot {
    constructor(getState) {
      this.getState = getState; // () => { commands, builtins, packs, stream: {live, startedAt, title, game}, botLogin }
      this.lastGlobal = new Map();
      this.lastUser = new Map();
      this.counts = new Map();
      this.linesSinceTimer = new Map();
      this.timerLast = new Map();
    }

    // Returns the reply text, or null.
    handle(msg, now = Date.now()) {
      for (const t of this.linesSinceTimer.keys()) this.linesSinceTimer.set(t, this.linesSinceTimer.get(t) + 1);
      const text = (msg.text || '').trim();
      if (!text.startsWith('!')) return null;
      const st = this.getState();
      if (st.botLogin && msg.login === st.botLogin && msg.fromSelf) return null; // never answer our own replies
      const [first, ...args] = text.split(/\s+/);
      const name = first.toLowerCase();
      const rank = rankOf(msg);
      const vars = (cmdId) => ({
        user: msg.name,
        target: (args[0] || msg.name).replace(/^@/, ''),
        args: args.join(' '),
        uptime: st.stream && st.stream.live && st.stream.startedAt ? formatDuration(now - new Date(st.stream.startedAt).getTime()) : 'offline',
        game: (st.stream && st.stream.game) || 'something',
        title: (st.stream && st.stream.title) || '',
        count: String(this.counts.get(cmdId) || 0),
        channel: st.channel || ''
      });

      // Built-in commands
      const b = st.builtins || {};
      if (b.uptime && name === '!uptime' && this.cooldownOk('b:uptime', msg, 10, 0, now, rank)) {
        return st.stream && st.stream.live ? `${st.channel} has been live for ${vars('').uptime}` : `${st.channel} is offline right now.`;
      }
      if (b.commandsList && name === '!commands' && this.cooldownOk('b:commands', msg, 30, 10, now, rank)) {
        const list = (st.commands || []).filter(c => c.enabled && RANK[c.perm] === 0).map(c => c.name);
        if (b.uptime) list.push('!uptime');
        if (b.cards) list.push('!cards');
        return list.length ? `Commands: ${list.join(' ')}` : null;
      }
      if (b.cards && name === '!cards' && this.cooldownOk('b:cards', msg, 30, 0, now, rank)) {
        const col = (st.packs && st.packs.collections && st.packs.collections[msg.login]) || {};
        const total = Object.values(col).reduce((a, n) => a + n, 0);
        const unique = Object.keys(col).length;
        const of = st.packs && st.packs.cards ? st.packs.cards.length : 0;
        return total ? `${msg.name} has ${total} cards (${unique} of ${of} different).` : `${msg.name} has no cards yet. Redeem a pack to start collecting!`;
      }

      const cmd = (st.commands || []).find(c => c.enabled && (c.name.toLowerCase() === name || (c.aliases || []).some(a => a.toLowerCase() === name)));
      if (!cmd) return null;
      if (rank < (RANK[cmd.perm] ?? 0)) return null;
      if (!this.cooldownOk(cmd.id, msg, Number(cmd.userCd) || 0, Number(cmd.globalCd) || 0, now, rank)) return null;
      this.counts.set(cmd.id, (this.counts.get(cmd.id) || 0) + 1);
      const v = vars(cmd.id);
      return String(cmd.reply).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)).slice(0, 480);
    }

    cooldownOk(id, msg, userCd, globalCd, now, rank) {
      if (rank >= 3) { this.lastGlobal.set(id, now); return true; } // mods and the streamer skip cooldowns
      const g = this.lastGlobal.get(id) || 0;
      const uKey = id + ':' + msg.login;
      const u = this.lastUser.get(uKey) || 0;
      if (now - g < globalCd * 1000) return false;
      if (now - u < userCd * 1000) return false;
      this.lastGlobal.set(id, now);
      this.lastUser.set(uKey, now);
      return true;
    }

    // Called every so often. Returns messages that should be sent now.
    dueTimers(timers, live, now = Date.now()) {
      const out = [];
      for (const t of timers || []) {
        if (!t.enabled || !t.message) continue;
        if (!this.timerLast.has(t.id)) { this.timerLast.set(t.id, now); this.linesSinceTimer.set(t.id, 0); continue; }
        if (!live) continue;
        const since = now - this.timerLast.get(t.id);
        if (since >= (Number(t.minutes) || 15) * 60000 && (this.linesSinceTimer.get(t.id) || 0) >= (Number(t.minLines) || 0)) {
          out.push(t.message);
          this.timerLast.set(t.id, now);
          this.linesSinceTimer.set(t.id, 0);
        }
      }
      return out;
    }
  }

  // Card packs: pick cards by rarity weight.
  const WEIGHTS = { common: 60, uncommon: 25, rare: 11, legendary: 4 };
  function openPack(cards, count, rand = Math.random) {
    const pool = (cards || []).filter(c => c && c.name);
    if (!pool.length) return [];
    const out = [];
    for (let i = 0; i < count; i++) {
      const total = pool.reduce((a, c) => a + (WEIGHTS[c.rarity] || 10), 0);
      let r = rand() * total;
      let pick = pool[pool.length - 1];
      for (const c of pool) { r -= (WEIGHTS[c.rarity] || 10); if (r < 0) { pick = c; break; } }
      out.push(pick);
    }
    return out;
  }

  const api = { Bot, rankOf, formatDuration, openPack, RANK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BotKit = api;
})(this);
