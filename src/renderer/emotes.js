'use strict';
// 7TV, BetterTTV and FrankerFaceZ emotes: load the channel's and the global sets, then turn matching words into pictures.
(function (root) {
  const add = (map, name, url, source) => { if (name && url && !map.has(name)) map.set(name, { url, source }); };
  const https = (u) => (String(u).startsWith('//') ? 'https:' + u : String(u));

  // 7TV: a user answer has emote_set.emotes; an emote set answer has emotes.
  function from7tv(data) {
    const map = new Map();
    const list = (data && (data.emote_set ? data.emote_set.emotes : data.emotes)) || [];
    for (const e of list) {
      const d = e.data || {};
      const host = d.host || {};
      const files = (host.files || []).filter(f => /^1x\.(webp|avif|gif|png)$/.test(f.name));
      const file = files.find(f => f.name === '1x.webp') || files[0];
      const url = host.url ? https(host.url) + '/' + (file ? file.name : '1x.webp') : `https://cdn.7tv.app/emote/${e.id}/1x.webp`;
      add(map, e.name, url, '7TV');
    }
    return map;
  }

  // BetterTTV: channel answer has channelEmotes + sharedEmotes; global answer is a list.
  function fromBttv(data) {
    const map = new Map();
    const list = Array.isArray(data) ? data : [...((data && data.channelEmotes) || []), ...((data && data.sharedEmotes) || [])];
    for (const e of list) if (e && e.id) add(map, e.code, `https://cdn.betterttv.net/emote/${e.id}/1x`, 'BTTV');
    return map;
  }

  // FrankerFaceZ: both answers have sets { id: { emoticons } }; global only uses default_sets.
  function fromFfz(data, onlyDefault) {
    const map = new Map();
    const sets = (data && data.sets) || {};
    const ids = onlyDefault && Array.isArray(data.default_sets) ? data.default_sets.map(String) : Object.keys(sets);
    for (const id of ids) {
      for (const e of (sets[id] && sets[id].emoticons) || []) {
        const u = e.urls && (e.urls['1'] || e.urls[1] || Object.values(e.urls)[0]);
        if (u) add(map, e.name, https(u), 'FFZ');
      }
    }
    return map;
  }

  // Channel emotes win over global ones with the same name; 7TV wins over BTTV, BTTV over FFZ.
  function merge(maps) {
    const out = new Map();
    for (const m of maps) for (const [k, v] of m) if (!out.has(k)) out.set(k, v);
    return out;
  }

  // Splits text pieces on spaces and swaps any word that is an emote. Twitch's own emotes are left alone.
  function apply(pieces, map) {
    if (!map || !map.size || !Array.isArray(pieces)) return pieces;
    const out = [];
    let buf = '';
    const flush = () => { if (buf) { out.push({ type: 'text', text: buf }); buf = ''; } };
    for (const p of pieces) {
      if (p.type !== 'text') { flush(); out.push(p); continue; }
      for (const part of String(p.text).split(/(\s+)/)) {
        const e = part && !/^\s+$/.test(part) ? map.get(part) : null;
        if (e) { flush(); out.push({ type: 'emote', text: part, url: e.url, source: e.source }); } else buf += part;
      }
    }
    flush();
    return out;
  }

  // `get(url)` returns { ok, data }. Each service is optional and failures are skipped.
  async function load(twitchId, get, on = { seventv: true, bttv: true, ffz: true }) {
    const tries = [];
    const id = encodeURIComponent(twitchId);
    if (on.seventv !== false) tries.push(['7TV channel', `https://7tv.io/v3/users/twitch/${id}`, from7tv], ['7TV global', 'https://7tv.io/v3/emote-sets/global', from7tv]);
    if (on.bttv !== false) tries.push(['BTTV channel', `https://api.betterttv.net/3/cached/users/twitch/${id}`, fromBttv], ['BTTV global', 'https://api.betterttv.net/3/cached/emotes/global', fromBttv]);
    if (on.ffz !== false) tries.push(['FFZ channel', `https://api.frankerfacez.com/v1/room/id/${id}`, (d) => fromFfz(d, false)], ['FFZ global', 'https://api.frankerfacez.com/v1/set/global', (d) => fromFfz(d, true)]);
    const results = await Promise.all(tries.map(async ([label, url, parse]) => {
      try { const r = await get(url); return r && r.ok ? [label, parse(r.data)] : [label, new Map()]; } catch { return [label, new Map()]; }
    }));
    const by = Object.fromEntries(results);
    const order = ['7TV channel', 'BTTV channel', 'FFZ channel', '7TV global', 'BTTV global', 'FFZ global'];
    const map = merge(order.filter(k => by[k]).map(k => by[k]));
    const counts = { '7TV': 0, BTTV: 0, FFZ: 0 };
    for (const v of map.values()) counts[v.source]++;
    return { map, counts };
  }

  const api = { from7tv, fromBttv, fromFfz, merge, apply, load };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EmoteKit = api;
})(this);
