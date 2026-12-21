'use strict';
// Session logs for troubleshooting: one plain-text file per app start, in <userData>/logs.
// Holds connection steps, problems and (if turned on) the chat itself. Never login tokens.
const fs = require('fs');
const path = require('path');

const KEEP_FILES = 30;
const MAX_BYTES = 50 * 1024 * 1024; // one session file stops growing past 50 MB

function stamp(d = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

function createLogger(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const name = 'session-' + stamp().replace(/[: ]/g, '-').replace(/\.\d+$/, '') + '.log';
  const file = path.join(dir, name);
  let size = 0, full = false, queue = [], timer = null;

  // Keep the newest 30 sessions.
  try {
    fs.readdirSync(dir).filter(f => /^session-.*\.log$/.test(f)).sort().reverse().slice(KEEP_FILES - 1)
      .forEach(f => { try { fs.unlinkSync(path.join(dir, f)); } catch {} });
  } catch {}

  function flush() {
    timer = null;
    if (!queue.length) return;
    const text = queue.join('');
    queue = [];
    if (full) return;
    size += Buffer.byteLength(text);
    if (size > MAX_BYTES) { full = true; fs.appendFileSync(file, `${stamp()}  [log] this log is full (50 MB); nothing more is saved this session\n`); return; }
    try { fs.appendFileSync(file, text); } catch {}
  }

  function write(area, text, at) {
    const clean = String(text).replace(/\r?\n/g, ' ⏎ ');
    queue.push(`${stamp(at ? new Date(at) : new Date())}  [${area}] ${clean}\n`);
    if (!timer) timer = setTimeout(flush, 500);
  }

  return {
    file, dir,
    write,
    writeMany(lines) { for (const l of lines || []) if (l && l.area) write(l.area, l.text, l.at); },
    flush,
    list() {
      try { return fs.readdirSync(dir).filter(f => /^session-.*\.log$/.test(f)).sort().reverse().map(f => ({ name: f, size: fs.statSync(path.join(dir, f)).size })); } catch { return []; }
    }
  };
}

module.exports = { createLogger, stamp };
