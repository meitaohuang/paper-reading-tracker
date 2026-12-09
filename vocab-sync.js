// 可选功能：把读论文时标的「生词」同步到一个离线英语词汇本（通过环境变量 VOCAB_DIR 开启）
// 词汇本格式：VOCAB_DIR/app/manifest.js 里的 window.VOCAB_FILES 列出词库文件，
// 每个文件 push 一天的内容到 window.VOCAB_DAYS：{ week, day, title, words: [[英文, 音标, 中文, 释义, [[短语, 中文]], [例句, 中文], 提示]] }
// - 词汇本里已经有的词（单词、短语、一词多义的词形）不重复添加
// - 新词写进 VOCAB_DIR/reading/paper-words.js，按第一次标注的日期分组，并登记到 app/manifest.js
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

const GENERATED = 'reading/paper-words.js';
export function createVocabSync(vocabRoot, startDate) {
  // 给每天的生词编号用的起始日期（编号固定，词汇本里的学习进度就不会错乱）
  const m = String(startDate || '2026-12-01').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const PLAN_START = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(2026, 11, 1);
  const manifestFile = path.join(vocabRoot, 'app', 'manifest.js');
  const outFile = path.join(vocabRoot, GENERATED);
  let cache = null, cacheAt = 0, lastWritten = null;

  const available = () => fs.existsSync(manifestFile);

  function readManifest() {
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(manifestFile, 'utf8'), ctx, { timeout: 1000 });
    return ctx.window.VOCAB_FILES || [];
  }

  // 词汇本里已有的条目：小写英文 → { en, zh, where }
  function index() {
    if (!available()) return {};
    if (cache && Date.now() - cacheAt < 60_000) return cache;
    const ctx = { window: { VOCAB_DAYS: [] } };
    vm.createContext(ctx);
    for (const f of readManifest()) {
      if (f === GENERATED) continue;
      try { vm.runInContext(fs.readFileSync(path.join(vocabRoot, f), 'utf8'), ctx, { timeout: 2000 }); } catch {}
    }
    const out = {};
    const add = (en, zh, where) => { const k = norm(en); if (k && !out[k]) out[k] = { en, zh, where }; };
    for (const d of ctx.window.VOCAB_DAYS) {
      const where = `第${d.week}周 · Day ${d.day}`;
      for (const w of d.words || []) {
        add(w[0], w[2], where);
        for (const p of w[4] || []) add(p[0], p[1], where);
      }
      for (const [en, s] of Object.entries(d.senses || {})) for (const m of s.more || []) if (m[5]) add(m[5], m[1], where);
    }
    cache = out; cacheAt = Date.now();
    return out;
  }

  // db → reading/paper-words.js；内容没变就不写
  async function sync(db) {
    if (!available()) return { ok: false, reason: '没找到词汇本' };
    const known = index();
    const byWord = new Map();
    for (const a of Object.values(db.annotations)) {
      if (a.type !== 'word' || !a.note?.trim() || !db.papers[a.paperId]) continue;
      const k = norm(a.text);
      if (!k || known[k]) continue;
      const e = byWord.get(k) || { en: a.text.trim(), zh: '', first: a.createdAt, last: '', srcs: [] };
      if (a.createdAt < e.first) e.first = a.createdAt;
      if (a.updatedAt > e.last) { e.last = a.updatedAt; e.zh = a.note.trim(); }
      e.srcs.push(a);
      byWord.set(k, e);
    }
    const days = new Map();
    for (const e of byWord.values()) {
      const d = new Date(e.first);
      const n = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - PLAN_START) / 864e5) + 1;
      if (!days.has(n)) days.set(n, { n, date: d, words: [] });
      days.get(n).words.push(e);
    }
    const list = [...days.values()].sort((a, b) => a.n - b.n);
    const J = v => JSON.stringify(v);
    let js = `// 自动生成：读论文时标注的生词（来自 paper-reader）。不要手动修改，改翻译请在「读论文」里改。\n// 只包含词汇本里还没有的词；按第一次标注的日期分组。\nwindow.VOCAB_DAYS = window.VOCAB_DAYS || [];\n`;
    for (const d of list) {
      d.words.sort((a, b) => a.first.localeCompare(b.first));
      const words = d.words.map(e => {
        const src = e.srcs.sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
        const title = db.papers[src.paperId].title;
        const ctx = (src.context || '').trim();
        const note = `来自《${title.length > 60 ? title.slice(0, 60) + '…' : title}》第 ${src.page} 页${ctx ? `：${ctx}` : ''}`;
        return `    [${J(e.en)}, '', ${J(e.zh)}, '', [], null, ${J(note)}],`;
      });
      js += `window.VOCAB_DAYS.push({\n  week: 7, day: ${d.n}, label: ${J(`论文生词 · ${d.date.getMonth() + 1}月${d.date.getDate()}日`)}, title: '读论文时补充的生词',\n  desc: '读论文时在「读论文」里标注的生词，词汇本里原来没有的会自动加到这里',\n  words: [\n${words.join('\n')}\n  ],\n});\n`;
    }
    if (js === lastWritten) return { ok: true, words: byWord.size, changed: false };
    await fsp.mkdir(path.dirname(outFile), { recursive: true });
    await fsp.writeFile(outFile, js);
    lastWritten = js;
    // 登记到 manifest（只加一次）
    const manifest = await fsp.readFile(manifestFile, 'utf8');
    if (!manifest.includes(`'${GENERATED}'`)) {
      const updated = manifest.replace(/\n\];\s*$/, `\n  // 读论文时补充的生词（paper-reader 自动生成）\n  '${GENERATED}',\n];\n`);
      if (updated !== manifest) await fsp.writeFile(manifestFile, updated);
    }
    return { ok: true, words: byWord.size, changed: true };
  }

  return { available, index, sync, file: outFile };
}

// 统一大小写和标点，用来判断是不是同一个词
export function norm(s) {
  return String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' ').trim();
}
