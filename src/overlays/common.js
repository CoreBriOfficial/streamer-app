// Shared helpers for OBS overlays.
window.OV = {
  params: new URLSearchParams(location.search),
  esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  async config(name) {
    try { const r = await fetch('/config/' + name, { cache: 'no-store' }); return await r.json(); } catch { return {}; }
  },
  // Live updates from the app. The app sends a check-in every 15 seconds; if nothing arrives for 40 seconds
  // (the link died without closing, the app restarted, the PC slept), reconnect and reload settings.
  listen(channel, fn) {
    const url = '/events/' + channel + (this.params.get('preview') === '1' ? '?preview=1' : '');
    const limit = (Number(this.params.get('wd')) || 40) * 1000;
    let es = null, last = Date.now(), opened = false;
    const open = () => {
      if (es) es.close();
      es = new EventSource(url);
      es.onopen = () => {
        last = Date.now();
        if (opened) { try { fn({ type: 'config' }); } catch (err) { console.error(err); } } // catch up on anything missed
        opened = true;
      };
      es.onmessage = (e) => { last = Date.now(); try { fn(JSON.parse(e.data)); } catch (err) { console.error(err); } };
      es.addEventListener('ping', () => { last = Date.now(); });
    };
    open();
    setInterval(() => { if (es.readyState === 2 || Date.now() - last > limit) { last = Date.now(); open(); } }, Math.min(5000, limit / 4));
    return { close: () => es.close() };
  },
  rgba(hex, a) {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '#000000') || [0, '00', '00', '00'];
    return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
  },
  sleep(ms) { return new Promise(r => setTimeout(r, ms)); },
  play(file, volume) {
    if (!file) return null;
    const a = new Audio('/media/' + encodeURIComponent(file));
    a.volume = Math.max(0, Math.min(1, volume));
    a.play().catch(() => {});
    return a;
  }
};
