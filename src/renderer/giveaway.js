'use strict';
// Giveaways: anyone who types the keyword in Twitch or Kick chat gets one entry; the streamer picks a random winner.
(function (root) {
  const WORD_EDGE = '[^\\p{L}\\p{N}_]';

  function matcher(word) {
    const w = String(word || '').trim();
    if (!w) return null;
    const safe = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|' + WORD_EDGE + ')' + safe + '(?=$|' + WORD_EDGE + ')', 'iu');
  }

  const keyOf = (m) => (m.platform || 'twitch') + ':' + String(m.login || m.name || '').toLowerCase();

  // Returns the new entry, or null when the message doesn't enter.
  function handle(g, m) {
    if (!g || !g.open || !m || m.kind === 'event') return null;
    if (m.self || m.isBot || m.isBroadcaster) return null;
    if (g.who === 'subs' && !m.isSub) return null;
    const re = matcher(g.keyword);
    if (!re || !re.test(String(m.text || ''))) return null;
    const key = keyOf(m);
    g.entries = g.entries || [];
    if (g.entries.some(e => e.key === key)) return null;
    const entry = { key, name: m.name || m.login, login: m.login || m.name, platform: m.platform || 'twitch', time: Date.now() };
    g.entries.push(entry);
    return entry;
  }

  // Everyone still in the running: when "remove winners" is on, past winners of this giveaway can't win again.
  function pool(g) {
    const won = new Set((g.winners || []).filter(w => w.round === g.round).map(w => w.key));
    return (g.entries || []).filter(e => !(g.removeWinners !== false && won.has(e.key)));
  }

  function pick(g, rand = Math.random) {
    const p = pool(g);
    if (!p.length) return null;
    const e = p[Math.floor(rand() * p.length) % p.length];
    const w = { key: e.key, name: e.name, login: e.login, platform: e.platform, time: Date.now(), round: g.round, keyword: g.keyword };
    g.winners = [w, ...(g.winners || [])].slice(0, 50);
    return w;
  }

  const api = { matcher, handle, pick, pool, keyOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GiveawayKit = api;
})(this);
