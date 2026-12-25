'use strict';
// Labels: plain-text OBS sources like "Latest follower", "Top gifter this week" or "Subs this month".
// Shared by the Labels overlay, the app and the tests.
(function (root) {
  const ALL = ['follow', 'sub', 'resub', 'gift', 'bits', 'raid', 'redeem'];
  const TYPES = {
    'latest-follower': { group: 'latest', name: 'Latest follower', kinds: ['follow'], tpl: '{name}' },
    'latest-sub': { group: 'latest', name: 'Latest subscriber', kinds: ['sub', 'resub'], tpl: '{name}' },
    'latest-gifter': { group: 'latest', name: 'Latest gifter', kinds: ['gift'], tpl: '{name} ({amount})' },
    'latest-cheer': { group: 'latest', name: 'Latest cheer (bits)', kinds: ['bits'], tpl: '{name} ({amount})' },
    'latest-raider': { group: 'latest', name: 'Latest raider / host', kinds: ['raid'], tpl: '{name} ({amount})' },
    'latest-redeem': { group: 'latest', name: 'Latest channel point redeem', kinds: ['redeem'], tpl: '{name} · {reward}' },
    'latest-event': { group: 'latest', name: 'Latest event (any)', kinds: ALL, tpl: '{name}' },
    'top-gifter': { group: 'top', name: 'Top gifter', kinds: ['gift'], score: 'sum', tpl: '{name} ({amount})' },
    'top-cheerer': { group: 'top', name: 'Top cheerer (bits)', kinds: ['bits'], score: 'sum', tpl: '{name} ({amount})' },
    'top-sub': { group: 'top', name: 'Top subscriber (most months)', kinds: ['sub', 'resub'], score: 'months', tpl: '{name} ({amount} months)' },
    'top-raider': { group: 'top', name: 'Top raider (biggest raid)', kinds: ['raid'], score: 'max', tpl: '{name} ({amount})' },
    'top-redeemer': { group: 'top', name: 'Top redeemer (most redeems)', kinds: ['redeem'], score: 'count', tpl: '{name} ({amount})' },
    'count-followers': { group: 'count', name: 'Follower count', kinds: ['follow'], count: 'n', tpl: '{count}' },
    'count-subs': { group: 'count', name: 'Sub count (new + resubs)', kinds: ['sub', 'resub'], count: 'n', tpl: '{count}' },
    'count-gifted': { group: 'count', name: 'Gifted subs count', kinds: ['gift'], count: 'sum', tpl: '{count}' },
    'count-bits': { group: 'count', name: 'Bits total', kinds: ['bits'], count: 'sum', tpl: '{count}' },
    'count-raids': { group: 'count', name: 'Raids count', kinds: ['raid'], count: 'n', tpl: '{count}' },
    'count-redeems': { group: 'count', name: 'Redeems count', kinds: ['redeem'], count: 'n', tpl: '{count}' },
    'top-points': { group: 'points', name: 'Hearth Points leaderboard spot', kinds: [], tpl: '{rank}. {name} ({amount})' }
  };
  const PERIODS = [['stream', 'This stream'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time']];
  const DEFAULT = {
    id: '', type: 'latest-follower', period: 'stream', platform: 'both', text: '', emptyText: '—', animate: 'fade',
    style: { font: 'Inter', size: 36, color: '#FFFFFF', bold: true, italic: false, upper: false, align: 'left', spacing: 0, shadow: true, outline: 0, outlineColor: '#000000', bg: '#000000', bgOpacity: 0 }
  };
  const KEEP_DAYS = 40, KEEP_MAX = 10000;

  function normalize(l) {
    l = l || {};
    return { ...DEFAULT, ...l, style: { ...DEFAULT.style, ...(l.style || {}) } };
  }

  // Stored data: `log` holds compact events from the last 40 days; `totals` keeps all-time scores and counts.
  function addEvent(data, ev) {
    if (!ev || !ALL.includes(ev.kind)) return data;
    const e = { k: ev.kind, u: ev.user || 'Someone', p: ev.platform || 'twitch', t: ev.time || Date.now() };
    if (ev.amount != null) e.a = Number(ev.amount) || 0;
    if (ev.months != null) e.m = Number(ev.months) || 0;
    if (ev.reward) e.r = ev.reward;
    data.log = [e, ...(data.log || [])];
    const cut = e.t - KEEP_DAYS * 86400000;
    while (data.log.length && (data.log.length > KEEP_MAX || data.log[data.log.length - 1].t < cut)) data.log.pop();
    const T = data.totals || (data.totals = {});
    const P = T[e.p] || (T[e.p] = { counts: {}, users: {} });
    P.counts[e.k] = (P.counts[e.k] || 0) + 1;
    if (e.k === 'gift' || e.k === 'bits') P.counts[e.k + 'Sum'] = (P.counts[e.k + 'Sum'] || 0) + (e.a || 0);
    const key = e.u.toLowerCase();
    const u = P.users[key] || (P.users[key] = { n: e.u });
    u.n = e.u;
    if (e.k === 'gift') u.gift = (u.gift || 0) + (e.a || 1);
    if (e.k === 'bits') u.bits = (u.bits || 0) + (e.a || 0);
    if (e.k === 'sub' || e.k === 'resub') u.months = Math.max(u.months || 0, e.m || 1);
    if (e.k === 'raid') u.raid = Math.max(u.raid || 0, e.a || 0);
    if (e.k === 'redeem') u.redeems = (u.redeems || 0) + 1;
    // Keep the all-time list from growing forever: drop people with the smallest scores past 2000.
    const names = Object.keys(P.users);
    if (names.length > 2000) {
      const score = (x) => (x.gift || 0) * 500 + (x.bits || 0) + (x.months || 0) * 100 + (x.raid || 0) + (x.redeems || 0);
      names.sort((a, b) => score(P.users[a]) - score(P.users[b])).slice(0, names.length - 2000).forEach(k => delete P.users[k]);
    }
    return data;
  }

  // Start of each period, in the streamer's local time. Weeks start on Monday.
  function since(period, now, streamStart, appStart) {
    const d = new Date(now);
    if (period === 'today') return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (period === 'week') { const day = (d.getDay() + 6) % 7; return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day).getTime(); }
    if (period === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    if (period === 'stream') return streamStart || appStart || 0;
    return 0;
  }

  function fill(tpl, v) {
    return String(tpl).replace(/\{(name|amount|count|reward|rank)\}/g, (_, k) => (v[k] ?? ''));
  }

  // Returns the label's text, or the empty text when there's nothing to show yet.
  function compute(label, data, ctx = {}) {
    const l = normalize(label), T = TYPES[l.type] || TYPES['latest-follower'];
    const now = ctx.now || Date.now();
    const plat = (p) => l.platform === 'both' || p === l.platform;
    const tpl = l.text || T.tpl;
    const done = (v) => ({ text: fill(tpl, v), empty: false });
    const none = { text: l.emptyText, empty: true };
    const log = (data && data.log) || [];

    if (T.group === 'points') {
      const list = ((data && data.pointsTop) || []).filter(u => plat(u.pl || 'twitch'));
      const r = Math.max(1, Math.min(30, Number(l.rank) || 1));
      const u = list[r - 1];
      if (!u) return none;
      return done({ name: u.n, amount: Number(u.p).toLocaleString('en-US'), count: Number(u.p).toLocaleString('en-US'), rank: r });
    }

    if (T.group === 'latest') {
      const e = log.find(x => T.kinds.includes(x.k) && plat(x.p));
      if (!e) return none;
      return done({ name: e.u, amount: e.k === 'resub' || e.k === 'sub' ? (e.m || 1) : (e.a ?? ''), reward: e.r || '', count: 1 });
    }

    const useTotals = T.group !== 'latest' && l.period === 'all';
    if (T.group === 'count') {
      let n = 0;
      if (useTotals) {
        for (const [p, P] of Object.entries((data && data.totals) || {})) {
          if (!plat(p)) continue;
          for (const k of T.kinds) n += T.count === 'sum' ? (P.counts[k + 'Sum'] || 0) : (P.counts[k] || 0);
        }
      } else {
        const from = since(l.period, now, ctx.streamStart, ctx.appStart);
        for (const e of log) if (e.t >= from && T.kinds.includes(e.k) && plat(e.p)) n += T.count === 'sum' ? (e.a || 0) : 1;
      }
      return done({ count: n.toLocaleString('en-US') });
    }

    // top
    const scores = new Map();
    const bump = (name, v, how) => {
      const k = name.toLowerCase(), cur = scores.get(k) || { name, v: 0 };
      cur.name = name;
      cur.v = how === 'max' ? Math.max(cur.v, v) : cur.v + v;
      scores.set(k, cur);
    };
    if (useTotals) {
      const field = { sum: T.kinds[0] === 'gift' ? 'gift' : 'bits', months: 'months', max: 'raid', count: 'redeems' }[T.score];
      for (const [p, P] of Object.entries((data && data.totals) || {})) {
        if (!plat(p)) continue;
        for (const u of Object.values(P.users)) if (u[field]) bump(u.n, u[field], T.score === 'months' || T.score === 'max' ? 'max' : 'sum');
      }
    } else {
      const from = since(l.period, now, ctx.streamStart, ctx.appStart);
      for (const e of log) {
        if (e.t < from || !T.kinds.includes(e.k) || !plat(e.p)) continue;
        if (T.score === 'sum') bump(e.u, e.a || (e.k === 'gift' ? 1 : 0), 'sum');
        else if (T.score === 'months') bump(e.u, e.m || 1, 'max');
        else if (T.score === 'max') bump(e.u, e.a || 0, 'max');
        else bump(e.u, 1, 'sum');
      }
    }
    let best = null;
    for (const s of scores.values()) if (s.v > 0 && (!best || s.v > best.v)) best = s;
    if (!best) return none;
    return done({ name: best.name, amount: best.v.toLocaleString('en-US'), count: best.v.toLocaleString('en-US') });
  }

  const api = { TYPES, PERIODS, DEFAULT, normalize, addEvent, since, compute, fill };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LabelsKit = api;
})(this);
