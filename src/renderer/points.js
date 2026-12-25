'use strict';
// Hearth Points: one loyalty currency for Twitch and Kick.
// Twitch viewers earn for being in chat (Twitch's chatters list); Kick viewers earn by chatting, since Kick has no viewer list.
(function (root) {
  const DEFAULTS = {
    enabled: true, name: 'Hearth Points',
    every: 5, watch: 10, kickActive: 10, chatBonus: 5, onlyLive: true, subMultiplier: 1.5,
    bonus: { follow: 50, sub: 500, gift: 250, bitsPer100: 100, raid: 100 },
    ignore: 'nightbot, streamelements, moobot, botrix, kickbot, streamlabs, fossabot, wizebot, soundalerts, sery_bot',
    rewards: [], users: {}
  };

  // Kick chat messages arrive with logins like "kick:name"; the platform is stored separately.
  const norm = (s) => String(s || '').trim().replace(/^@/, '').toLowerCase().replace(/^kick:/, '');
  const keyOf = (platform, login) => (platform === 'kick' ? 'kick' : 'twitch') + ':' + norm(login);
  const fmt = (n) => Math.round(n).toLocaleString('en-US');

  function settings(state) { return { ...DEFAULTS, ...state, bonus: { ...DEFAULTS.bonus, ...((state && state.bonus) || {}) } }; }
  function ignored(state, login) {
    const list = String(settings(state).ignore || '').split(/[\s,]+/).map(norm).filter(Boolean);
    return list.includes(norm(login));
  }
  function user(state, platform, login, name) {
    state.users = state.users || {};
    const k = keyOf(platform, login);
    const u = state.users[k] || (state.users[k] = { n: name || login, pl: platform === 'kick' ? 'kick' : 'twitch', p: 0, m: 0 });
    if (name) u.n = name;
    return u;
  }
  function add(state, platform, login, name, amount) {
    if (!login || ignored(state, login)) return null;
    const u = user(state, platform, login, name);
    u.p = Math.max(0, Math.round((u.p || 0) + amount));
    return u;
  }
  const earn = (state, u, base) => Math.round(base * (u.sub ? Number(settings(state).subMultiplier) || 1 : 1));

  // Called every `every` minutes. `viewers` = Twitch chatters list (or null if Twitch couldn't give one),
  // `active` = everyone who chatted since the last tick, on either platform.
  function tick(state, { viewers, active, broadcaster }) {
    const S = settings(state), now = Date.now();
    let twitch = 0, kick = 0;
    const seen = new Set();
    const give = (platform, login, name, base, minutes) => {
      if (!login || norm(login) === norm(broadcaster) || ignored(state, login)) return 0;
      const u = user(state, platform, login, name);
      u.p = (u.p || 0) + earn(state, u, base);
      u.m = (u.m || 0) + minutes; u.t = now;
      return 1;
    };
    if (Array.isArray(viewers)) {
      for (const v of viewers) {
        const k = keyOf('twitch', v.login); if (seen.has(k)) continue; seen.add(k);
        const talked = active && active.has(k);
        twitch += give('twitch', v.login, v.name, S.watch + (talked ? S.chatBonus : 0), S.every);
      }
    }
    for (const [k, a] of (active || new Map())) {
      if (seen.has(k)) continue; seen.add(k);
      // Kick: chatting counts as watching. Twitch without a viewer list: same, as a fallback.
      if (a.platform === 'kick') kick += give('kick', a.login, a.name, S.kickActive, S.every);
      else twitch += give('twitch', a.login, a.name, S.watch + S.chatBonus, S.every);
    }
    return { twitch, kick };
  }

  function onEvent(state, ev) {
    const S = settings(state), b = S.bonus;
    if (!ev || !ev.user || ev.test) return 0;
    const pts = ev.kind === 'follow' ? b.follow : ev.kind === 'sub' || ev.kind === 'resub' ? b.sub
      : ev.kind === 'gift' ? b.gift * (Number(ev.amount) || 1) : ev.kind === 'bits' ? Math.floor((Number(ev.amount) || 0) / 100) * b.bitsPer100
      : ev.kind === 'raid' ? b.raid : 0;
    if (!pts) return 0;
    const u = add(state, ev.platform, ev.login || ev.user, ev.user, pts);
    if (u && (ev.kind === 'sub' || ev.kind === 'resub')) u.sub = true;
    return u ? pts : 0;
  }

  function board(state, n = 5, platform) {
    return Object.values(state.users || {}).filter(u => u.p > 0 && (!platform || u.pl === platform)).sort((a, b) => b.p - a.p).slice(0, n);
  }
  function rank(state, u) { return Object.values(state.users || {}).filter(x => x.p > u.p).length + 1; }

  // Reads a chat message for points commands. Returns { reply, action } or null.
  // `cooldowns` is a Map the caller keeps between messages.
  function command(state, m, cooldowns, now = Date.now()) {
    const S = settings(state);
    if (!S.enabled || !m || !m.text) return null;
    const [cmd, ...args] = String(m.text).trim().split(/\s+/);
    const c = cmd.toLowerCase();
    const who = m.name || m.login;
    const plat = m.platform === 'kick' ? 'kick' : 'twitch';
    if (c === '!points') {
      const target = args[0] && (m.isMod || m.isBroadcaster) ? norm(args[0]) : m.login;
      const u = (state.users || {})[keyOf(plat, target)];
      if (!u || !u.p) return { reply: target === m.login ? `@${who} you have 0 ${S.name} so far. Hang out in chat to earn them!` : `${args[0].replace(/^@/, '')} has 0 ${S.name}.` };
      return { reply: `${target === m.login ? '@' + who + ' you have' : u.n + ' has'} ${fmt(u.p)} ${S.name} (#${rank(state, u)})` };
    }
    if (c === '!top') {
      const top = board(state, 5);
      return { reply: top.length ? `Top ${S.name}: ` + top.map((u, i) => `${i + 1}. ${u.n} (${fmt(u.p)})`).join(' · ') : `Nobody has ${S.name} yet.` };
    }
    if ((c === '!addpoints' || c === '!removepoints') && (m.isMod || m.isBroadcaster)) {
      const target = norm(args[0]), amt = Math.abs(parseInt(args[1], 10));
      if (!target || !amt) return { reply: `Use ${c} @name 100` };
      const known = (state.users || {})[keyOf(plat, target)];
      const u = add(state, plat, target, known ? undefined : args[0].replace(/^@/, ''), c === '!addpoints' ? amt : -amt);
      if (!u) return null;
      return { reply: `${u.n} now has ${fmt(u.p)} ${S.name}` };
    }
    const r = (S.rewards || []).find(x => x && x.enabled !== false && x.command && x.command.toLowerCase() === c);
    if (!r) return null;
    const cost = Math.max(0, Number(r.cost) || 0);
    const u = user(state, plat, m.login, who);
    const last = cooldowns && cooldowns.get(r.id || r.command);
    const wait = Math.ceil(((Number(r.cooldown) || 0) * 1000 - (now - (last || 0))) / 1000);
    if (last && wait > 0) return { reply: `@${who} ${r.name} can be used again in ${wait}s.` };
    if ((u.p || 0) < cost) return { reply: `@${who} ${r.name} costs ${fmt(cost)} ${S.name}. You have ${fmt(u.p || 0)}, so you need ${fmt(cost - (u.p || 0))} more.` };
    u.p -= cost;
    if (cooldowns) cooldowns.set(r.id || r.command, now);
    return { reply: `@${who} redeemed ${r.name} for ${fmt(cost)} ${S.name}. You have ${fmt(u.p)} left.`, action: { reward: r, user: who, login: m.login, platform: plat, input: args.join(' ') } };
  }

  const api = { DEFAULTS, keyOf, settings, ignored, user, add, tick, onEvent, board, rank, command, fmt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PointsKit = api;
})(this);
