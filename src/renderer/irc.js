// Twitch IRC line parser. Works in the app window and in Node tests.
(function (root) {
  'use strict';
  function unescapeTag(v) {
    return v.replace(/\\(.)/g, (_, c) => ({ s: ' ', ':': ';', '\\': '\\', r: '\r', n: '\n' }[c] ?? c));
  }

  function parseLine(line) {
    const out = { tags: {}, prefix: '', command: '', params: [], trailing: '' };
    let i = 0;
    if (line[0] === '@') {
      const sp = line.indexOf(' ');
      for (const kv of line.slice(1, sp).split(';')) {
        const eq = kv.indexOf('=');
        const k = eq < 0 ? kv : kv.slice(0, eq);
        out.tags[k] = eq < 0 ? '' : unescapeTag(kv.slice(eq + 1));
      }
      i = sp + 1;
    }
    if (line[i] === ':') {
      const sp = line.indexOf(' ', i);
      out.prefix = line.slice(i + 1, sp);
      i = sp + 1;
    }
    const trail = line.indexOf(' :', i);
    const head = trail >= 0 ? line.slice(i, trail) : line.slice(i);
    if (trail >= 0) out.trailing = line.slice(trail + 2);
    const parts = head.split(' ').filter(Boolean);
    out.command = parts.shift() || '';
    out.params = parts;
    return out;
  }

  function parseBadges(s) {
    const b = {};
    if (!s) return b;
    for (const part of s.split(',')) { const [k, v] = part.split('/'); if (k) b[k] = v || '1'; }
    return b;
  }

  // "25:0-4,12-16/1902:6-10" -> [{id, start, end}]
  function parseEmotes(s) {
    const list = [];
    if (!s) return list;
    for (const group of s.split('/')) {
      const [id, ranges] = group.split(':');
      if (!ranges) continue;
      for (const r of ranges.split(',')) { const [a, b] = r.split('-').map(Number); list.push({ id, start: a, end: b }); }
    }
    return list.sort((x, y) => x.start - y.start);
  }

  // Splits text into text and emote pieces. Twitch counts emote positions in Unicode code points.
  function splitEmotes(text, emotes) {
    const chars = Array.from(text);
    const pieces = [];
    let pos = 0;
    for (const e of emotes) {
      if (e.start < pos || e.end >= chars.length) continue;
      if (e.start > pos) pieces.push({ type: 'text', text: chars.slice(pos, e.start).join('') });
      pieces.push({ type: 'emote', id: e.id, text: chars.slice(e.start, e.end + 1).join('') });
      pos = e.end + 1;
    }
    if (pos < chars.length) pieces.push({ type: 'text', text: chars.slice(pos).join('') });
    return pieces;
  }

  function toChat(p) {
    if (p.command !== 'PRIVMSG') return null;
    let text = p.trailing;
    let action = false;
    if (text.startsWith('\u0001ACTION ') && text.endsWith('\u0001')) { text = text.slice(8, -1); action = true; }
    const login = p.prefix.split('!')[0];
    const badges = parseBadges(p.tags.badges);
    return {
      kind: 'chat',
      id: p.tags.id || String(Date.now() + Math.random()),
      login,
      name: p.tags['display-name'] || login,
      color: p.tags.color || '',
      badges,
      text,
      action,
      pieces: splitEmotes(text, parseEmotes(p.tags.emotes)),
      bits: parseInt(p.tags.bits || '0', 10) || 0,
      rewardId: p.tags['custom-reward-id'] || '',
      firstMsg: p.tags['first-msg'] === '1',
      highlighted: p.tags['msg-id'] === 'highlighted-message',
      userId: p.tags['user-id'] || '',
      isBroadcaster: 'broadcaster' in badges,
      isMod: p.tags.mod === '1' || 'moderator' in badges || 'broadcaster' in badges,
      isVip: 'vip' in badges,
      isSub: p.tags.subscriber === '1' || 'subscriber' in badges || 'founder' in badges,
      time: Date.now()
    };
  }

  function toEvent(p) {
    if (p.command !== 'USERNOTICE') return null;
    const t = p.tags;
    const user = t['display-name'] || t.login || 'Someone';
    switch (t['msg-id']) {
      case 'sub': return { kind: 'sub', user, months: 1, tier: t['msg-param-sub-plan'] || '1000', message: p.trailing };
      case 'resub': return { kind: 'resub', user, months: parseInt(t['msg-param-cumulative-months'] || '1', 10), tier: t['msg-param-sub-plan'] || '1000', message: p.trailing };
      case 'subgift': return { kind: 'gift', user, amount: 1, recipient: t['msg-param-recipient-display-name'] || '', single: true };
      case 'submysterygift': return { kind: 'gift', user, amount: parseInt(t['msg-param-mass-gift-count'] || '1', 10) };
      case 'raid': return { kind: 'raid', user: t['msg-param-displayName'] || user, amount: parseInt(t['msg-param-viewerCount'] || '0', 10) };
      default: return null;
    }
  }

  const IRC = { parseLine, parseBadges, parseEmotes, splitEmotes, toChat, toEvent };
  if (typeof module !== 'undefined' && module.exports) module.exports = IRC; else root.IRC = IRC;
})(this);
