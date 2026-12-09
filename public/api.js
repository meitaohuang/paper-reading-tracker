import { tr, trMsg } from './i18n.js';
// 与本地服务器通信 + 全局状态
export const store = { state: null, vocab: {}, listeners: new Set() };

async function req(method, url, body, raw) {
  const opts = { method, headers: {} };
  if (raw) { opts.body = raw; opts.headers['Content-Type'] = 'application/pdf'; }
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(url, opts);
  const isJson = (r.headers.get('content-type') || '').includes('json');
  const data = isJson ? await r.json() : await r.text();
  if (!r.ok) throw new Error(trMsg((data && data.error) || data || `${tr('请求失败')} ${r.status}`));
  return data;
}

export const today = (d = new Date()) => {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export function emit() { for (const fn of store.listeners) fn(store.state); }

export const api = {
  async load() { store.state = await req('GET', '/api/state'); emit(); return store.state; },
  // 英语词汇本里已有的词：小写英文 → { en, zh, where }
  async loadVocab() { try { const r = await req('GET', '/api/vocab'); store.vocab = r.index || {}; store.vocabAvailable = r.available; } catch {} },
  async scan() { const r = await req('POST', '/api/scan'); await api.load(); return r; },
  async updatePaper(id, patch) {
    const p = await req('PATCH', `/api/papers/${id}`, patch);
    store.state.papers[id] = p; emit(); return p;
  },
  async bulk(body) { await req('POST', '/api/papers/bulk', body); await api.load(); },
  async removePaper(id) { await req('DELETE', `/api/papers/${id}`); await api.load(); },
  async addFile(path) { const r = await req('POST', '/api/files', { path }); await api.load(); return r; },
  async upload(file, project) {
    const q = new URLSearchParams({ name: file.name });
    if (project) q.set('project', project);
    const r = await req('POST', `/api/upload?${q}`, undefined, file);
    await api.load(); return r;
  },
  async createAnn(a) {
    const r = await req('POST', '/api/annotations', { ...a, date: today() });
    store.state.annotations[r.id] = r; emit(); return r;
  },
  async updateAnn(id, patch) {
    const r = await req('PATCH', `/api/annotations/${id}`, patch);
    store.state.annotations[id] = r; emit(); return r;
  },
  async deleteAnn(id) { await req('DELETE', `/api/annotations/${id}`); delete store.state.annotations[id]; emit(); },
  async activity(paperId, seconds) {
    if (!seconds) return;
    await req('POST', '/api/activity', { paperId, seconds, date: today() }).catch(() => {});
    const d = (store.state.activity[today()] ||= { seconds: 0, papers: [], annotations: 0 });
    d.seconds += seconds;
    if (!d.papers.includes(paperId)) d.papers.push(paperId);
  },
  async onlineSearch(q) { return req('POST', '/api/online/search', { q }); },
  async onlineImport(result, project) { const r = await req('POST', '/api/online/import', { result, project }); await api.load(); return r; },
  async label(field, from, to) { const r = await req('POST', '/api/labels', { field, from, to }); await api.load(); return r; },
  async pickFolder(prompt) { return req('POST', '/api/pick-folder', { prompt }); },
  async reviewWord(key, result) { const w = await req('POST', '/api/words/review', { key, result }); store.state.words[key] = w; return w; },
  async wordState(keys, patch) { await req('POST', '/api/words/state', { keys, ...patch }); await api.load(); },
  async upsertWord(body) { const r = await req('POST', '/api/words/upsert', body); await api.load(); return r; },
  async restoreWord(key, w) { await req('POST', '/api/words/restore', { key, w }); await api.load(); },
  async reveal() { return req('POST', '/api/reveal'); },
  async quit() { return req('POST', '/api/quit'); },
  async config(patch) { await req('PATCH', '/api/config', patch); await api.load(); },
};

// ---------- 小工具
export const $ = (sel, root = document) => root.querySelector(sel);
// 统一大小写和标点（和服务器 vocab-sync.js 里的 norm 一致）
export const norm = s => String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' ').trim();
// 把选中的单词整理干净：去掉换行连字符、首尾标点；句首大写的普通单词改成小写
export function cleanWord(t) {
  let s = String(t || '').replace(/(\p{L})-\s+(\p{L})/gu, '$1$2').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})]+$/gu, '').trim();
  if (/^\p{Lu}\p{Ll}/u.test(s)) s = s[0].toLowerCase() + s.slice(1);
  return s;
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 在某个底色上写字用黑色还是白色（深色底用白字）
export function inkOn(hex) {
  const m = String(hex || '').match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return '#1d1d1f';
  const [r, g, b] = m.slice(1).map(x => { const c = parseInt(x, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#1d1d1f' : '#fff';
}
export const STATUS = { unread: tr('待读'), reading: tr('在读'), done: tr('已读') };
export const annsOf = paperId => Object.values(store.state.annotations).filter(a => a.paperId === paperId);
export const progressOf = p => (p.numPages ? Math.round((Math.min(p.maxPage || 0, p.numPages) / p.numPages) * 100) : 0);
export const fmtMin = s => { const m = Math.round((s || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)} ${tr('小时')} ${m % 60} ${tr('分')}` : `${m} ${tr('分钟')}`; };
export const allTags = () => [...new Set(Object.values(store.state.papers).flatMap(p => p.tags))].sort();
export const allProjects = () => [...new Set(Object.values(store.state.papers).flatMap(p => p.projects))].sort();

export function toast(msg, ms = 2600, action) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.className = 'toastbtn';
    b.textContent = action.label;
    b.onclick = () => { el.remove(); action.fn(); };
    el.appendChild(b);
  }
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
  return el;
}

// 可以撤销的操作：提示条上有「撤销」按钮，几秒内按 ⌘/Ctrl+Z 也可以
let undoFn = null, undoToast = null, undoTimer;
export function toastUndo(msg, fn, ms = 6000) {
  undoToast?.remove();
  const run = async () => { if (!undoFn) return; const f = undoFn; undoFn = null; undoToast?.remove(); await f(); toast(tr('已撤销'), 1500); };
  undoFn = fn;
  undoToast = toast(msg, ms, { label: tr('撤销'), fn: run });
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { undoFn = null; }, ms);
}
export async function undoLast() { if (!undoFn) return false; const f = undoFn; undoFn = null; undoToast?.remove(); await f(); toast(tr('已撤销'), 1500); return true; }

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}
