// 生词页：读论文时标记的生词集中在这里，可以改翻译、看原句，用卡片复习（简单的间隔重复）
import { api, store, esc, toast, toastUndo, debounce, norm, today } from './api.js';
import { tr, LOCALE } from './i18n.js';

const INTERVALS = [0, 1, 2, 4, 7, 15, 30]; // 和服务器一致：每一级隔几天再复习
const NEW_PER_SESSION = 20; // 一轮最多学几个新词

// 同一个单词（不分大小写和首尾标点）在多篇论文里出现时合并成一条
export function vocabEntries() {
  const map = new Map();
  for (const a of Object.values(store.state.annotations)) {
    if (a.type !== 'word' || !store.state.papers[a.paperId]) continue;
    const key = norm(a.text);
    if (!key) continue;
    const e = map.get(key) || { key, word: a.text.trim(), trans: '', context: '', anns: [], last: '', first: a.createdAt };
    e.anns.push(a);
    if (a.updatedAt > e.last) { e.last = a.updatedAt; if (a.note.trim()) e.trans = a.note.trim(); }
    if (!e.trans && a.note.trim()) e.trans = a.note.trim();
    if (!e.context && a.context) e.context = a.context;
    if (a.createdAt < e.first) e.first = a.createdAt;
    map.set(key, e);
  }
  // 自己手动添加的词，以及给论文里的词补充的例句
  for (const [key, w] of Object.entries(store.state.words || {})) {
    const e = map.get(key);
    if (e) { if (w.context) e.context = w.context; if (!e.trans && w.trans) e.trans = w.trans; continue; }
    if (!w.custom) continue;
    map.set(key, { key, word: w.word || key, trans: w.trans || '', context: w.context || '', anns: [], last: w.createdAt || '', first: w.createdAt || '', custom: true });
  }
  return [...map.values()];
}

// new 新词（还没复习过） / due 今天该复习 / learning 学习中 / mastered 已掌握
export function wordStatus(key) {
  const w = store.state.words?.[key];
  if (w?.mastered) return 'mastered';
  if (!w || !w.reviews) return 'new';
  return w.due <= today() ? 'due' : 'learning';
}
export function dueCounts(list = vocabEntries()) {
  const c = { new: 0, due: 0, learning: 0, mastered: 0 };
  for (const e of list) c[wordStatus(e.key)]++;
  return { ...c, total: list.length, todo: c.due + Math.min(c.new, NEW_PER_SESSION) };
}
const STATUS_LABEL = () => ({ new: tr('新词'), due: tr('待复习'), learning: tr('学习中'), mastered: tr('已掌握') });

const fmtDay = d => new Date(`${d}T00:00:00`).toLocaleDateString(LOCALE, { month: 'short', day: 'numeric' });
const canSpeak = 'speechSynthesis' in window;
export function speak(word) {
  if (!canSpeak) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(word);
  u.lang = 'en-US'; u.rate = 0.9;
  speechSynthesis.speak(u);
}
// 原句里把这个单词加粗
// 原句太长（比如 PDF 里标题、作者和正文连在一起）时，只保留单词前后一段，按整词截断
function trimContext(text, word) {
  const MAX = 170;
  const s = text.replace(/\s+/g, ' ').trim();
  if (s.length <= MAX) return s;
  let i = s.toLowerCase().indexOf(word.toLowerCase().slice(0, Math.max(4, word.length - 3)));
  if (i < 0) i = 0;
  // 尽量从单词所在句子的开头开始（往前找句号），否则往前留 70 个字
  const before = s.lastIndexOf('. ', i);
  let start = before >= 0 && i - before < 120 ? before + 2 : Math.max(0, i - 70);
  let end = Math.min(s.length, start + MAX);
  if (start > 0) { const sp = s.indexOf(' ', start); if (sp > 0 && sp < i) start = sp + 1; }
  if (end < s.length) { const sp = s.lastIndexOf(' ', end); if (sp > i + word.length) end = sp; }
  return (start > 0 ? '… ' : '') + s.slice(start, end) + (end < s.length ? ' …' : '');
}
function contextHtml(e) {
  if (!e.context) return '';
  const safe = esc(trimContext(e.context, e.word));
  const re = s => esc(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 先找原词；找不到就按词根找变形（dispense → dispensing / dispensed）
  const exact = new RegExp(`(${re(e.word)})`, 'i');
  if (exact.test(safe)) return safe.replace(exact, '<b>$1</b>');
  const w = e.word.trim();
  const stem = w.length > 5 ? w.replace(/(e|y|es|ed|ing|s)$/i, '') : w;
  return safe.replace(new RegExp(`(?<![\\p{L}])(${re(stem)}[\\p{L}]*)`, 'iu'), '<b>$1</b>');
}
const srcLinks = e => e.anns.map(a => {
  const t = store.state.papers[a.paperId].title;
  return `<a href="#/read/${a.paperId}?ann=${a.id}" title="${esc(t)}">${esc(t.length > 30 ? t.slice(0, 30) + '…' : t)} p.${a.page}</a>`;
}).join(' · ');

// 改翻译：同步到所有出现这个单词的地方
async function saveTrans(e, val) {
  if (e.anns.length) { for (const a of e.anns) if (a.note !== val) await api.updateAnn(a.id, { note: val }); }
  else await api.upsertWord({ word: e.word, trans: val });
  e.trans = val;
}

// 添加 / 修改一个生词的窗口
function wordDialog(e) {
  const box = document.createElement('div');
  box.className = 'modal';
  box.innerHTML = `<div class="modalcard" role="dialog" aria-modal="true" style="width:min(480px,100%)">
    <div class="modalhead"><b>${e ? tr('修改生词') : tr('＋ 添加生词')}</b><span class="muted"></span><button class="btn ghost icon sm" data-x>×</button></div>
    <div class="form">
      <label>${tr('单词')}<input class="wd-word" value="${esc(e?.word || '')}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label>${tr('翻译')}<input class="wd-trans" value="${esc(e?.trans || '')}" autocomplete="off"></label>
      <label>${tr('例句')} <span class="muted">${tr('（可选）')}</span><textarea class="wd-ctx" rows="3">${esc(e?.context || '')}</textarea></label>
      ${e?.anns.length ? `<p class="muted small">${tr('这个词在论文里标了 {n} 处，改单词和翻译会一起改过去。', { n: e.anns.length })}</p>` : ''}
    </div>
    <div class="modalfoot"><button class="btn ghost" data-x>${tr('取消')}</button><button class="btn primary" data-ok>${e ? tr('保存') : tr('添加')}</button></div>
  </div>`;
  document.body.appendChild(box);
  const wordIn = box.querySelector('.wd-word');
  setTimeout(() => (e ? box.querySelector('.wd-trans') : wordIn).focus(), 30);
  return new Promise(resolve => {
    const done = v => { box.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = ev => {
      if (ev.key === 'Escape') { ev.stopPropagation(); done(false); }
      if (ev.key === 'Enter' && !ev.target.matches('textarea')) { ev.preventDefault(); box.querySelector('[data-ok]').click(); }
    };
    document.addEventListener('keydown', onKey, true);
    box.onclick = async ev => {
      if (ev.target === box || ev.target.closest('[data-x]')) return done(false);
      if (!ev.target.closest('[data-ok]')) return;
      const word = wordIn.value.trim(), trans = box.querySelector('.wd-trans').value.trim(), context = box.querySelector('.wd-ctx').value.trim();
      if (!norm(word)) { wordIn.focus(); return toast(tr('先写单词')); }
      const key = norm(word);
      if ((!e || key !== e.key) && vocabEntries().some(x => x.key === key)) { wordIn.focus(); return toast(tr('生词本里已经有「{w}」了', { w: word })); }
      if (!e) {
        await api.upsertWord({ word, trans, context, custom: true });
      } else if (e.anns.length) {
        for (const a of e.anns) {
          const patch = {};
          if (a.text !== word && key !== e.key) patch.text = word;
          if (a.note !== trans) patch.note = trans;
          if (Object.keys(patch).length) await api.updateAnn(a.id, patch);
        }
        const ctxChanged = context !== (e.context || '');
        if (key !== e.key || ctxChanged) await api.upsertWord({ from: e.key, word, ...(ctxChanged ? { context } : {}) });
      } else {
        await api.upsertWord({ from: e.key, word, trans, context, custom: true });
      }
      done(true);
    };
  });
}

// 删除一个生词：论文里的标记也一起删掉，可以撤销
async function removeWord(e) {
  if (e.anns.length && !confirm(tr('「{w}」在论文里标了 {n} 处，删除后这些标记和翻译也会去掉。确定删除吗？', { w: e.word, n: e.anns.length }))) return false;
  const rec = store.state.words?.[e.key] ? { ...store.state.words[e.key] } : null;
  const copies = e.anns.map(({ id, ...rest }) => rest);
  for (const a of e.anns) await api.deleteAnn(a.id);
  await api.wordState([e.key], { reset: true });
  toastUndo(tr('已删除「{w}」', { w: e.word }), async () => {
    for (const c of copies) await api.createAnn(c);
    if (rec) await api.restoreWord(e.key, rec);
    else await api.load();
    if (location.hash.startsWith('#/words')) window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  return true;
}

// ================================================================ 生词列表
export function viewWords(main, params) {
  if (params.get('review') !== null) return viewReview(main, params.get('review') === 'all' ? 'all' : 'due');
  const filter = params.get('f') || 'all';
  const sort = sessionStorage.getItem('pr-vocab-sort') || 'recent';
  const all = vocabEntries();
  const c = dueCounts(all);
  const L = STATUS_LABEL();
  const list = all.filter(e => filter === 'all' || wordStatus(e.key) === filter || (filter === 'due' && wordStatus(e.key) === 'new'))
    .sort((a, b) => (sort === 'az' ? a.key.localeCompare(b.key) : b.first.localeCompare(a.first)));
  const tab = (f, label, n) => `<a href="#/words${f === 'all' ? '' : `?f=${f}`}" class="${filter === f ? 'on' : ''}">${label} ${n}</a>`;
  const showVocabCol = store.vocabAvailable;

  main.innerHTML = `
  <div class="page-wrap">
    <h1>${tr('生词')}</h1>
    ${all.length ? `
    <section class="card reviewcta">
      <div>
        ${c.todo ? `<b class="big">${tr('今天有 {n} 个词要复习', { n: c.todo })}</b>
          <div class="muted">${[c.due && tr('{n} 个到期', { n: c.due }), c.new && tr('{n} 个新词', { n: Math.min(c.new, NEW_PER_SESSION) })].filter(Boolean).join(' · ')}</div>`
        : `<b class="big">${tr('今天的复习都完成了 👍')}</b><div class="muted">${tr('下次再来，或者随便练几个。')}</div>`}
      </div>
      <div class="btnrow">
        ${c.todo ? `<a class="btn primary" href="#/words?review">▶ ${tr('开始复习')}</a>` : ''}
        <a class="btn" href="#/words?review=all">${tr('随便练练')}</a>
      </div>
      <div class="wordbar" title="${esc(`${L.new} ${c.new} · ${L.learning} ${c.learning + c.due} · ${L.mastered} ${c.mastered}`)}">
        <i style="flex:${c.mastered};background:#0e9384"></i><i style="flex:${c.learning + c.due};background:#7cc4f5"></i><i style="flex:${c.new};background:var(--line)"></i>
      </div>
      <div class="muted small">${tr('已掌握 {a} · 学习中 {b} · 新词 {c}', { a: c.mastered, b: c.learning + c.due, c: c.new })}</div>
    </section>
    <div class="libfilters">
      <div class="seg-ctl">${tab('all', tr('全部'), c.total)}${tab('due', tr('待复习'), c.due + c.new)}${tab('learning', tr('学习中'), c.learning)}${tab('mastered', tr('已掌握'), c.mastered)}</div>
      <div class="seg-ctl"><button data-sort="recent" class="${sort === 'recent' ? 'on' : ''}">${tr('最近')}</button><button data-sort="az" class="${sort === 'az' ? 'on' : ''}">A–Z</button></div>
      <input type="search" class="vsearch" placeholder="${tr('搜索单词或翻译')}" style="flex:1 1 180px">
      <button class="btn sm" data-act="csv">${tr('导出 CSV')}</button>
      <button class="btn sm primary" data-act="add">${tr('＋ 添加生词')}</button>
    </div>
    ${list.length ? `<section class="card"><table class="vocab">
      <thead><tr><th>${tr('单词')}</th><th>${tr('翻译')}</th><th>${tr('原句和出处')}</th><th>${tr('复习')}</th><th></th>${showVocabCol ? `<th>${tr('英语词汇本')}</th>` : ''}</tr></thead>
      <tbody>${list.map(e => {
        const st = wordStatus(e.key), w = store.state.words?.[e.key];
        return `<tr data-key="${esc(e.key)}">
        <td class="w">${esc(e.word)}${canSpeak ? ` <button class="speak" data-speak="${esc(e.word)}" title="${tr('朗读')}">🔊</button>` : ''}</td>
        <td class="t"><input value="${esc(e.trans)}" placeholder="${tr('（还没写翻译）')}"></td>
        <td class="ctx">${e.context ? `<div class="sent">${contextHtml(e)}</div>` : ''}<div class="src">${e.anns.length ? srcLinks(e) : `<span class="muted">${tr('自己添加的')}</span>`}</div></td>
        <td class="st"><span class="wstat ${st}">${L[st]}</span>${st === 'learning' ? `<div class="muted small">${tr('下次 {d}', { d: fmtDay(w.due) })}</div>` : ''}
          <button class="btn sm ghost" data-master="${st === 'mastered' ? 0 : 1}">${st === 'mastered' ? tr('取消掌握') : tr('✓ 已掌握')}</button></td>
        <td class="acts"><button class="btn sm ghost" data-edit title="${tr('修改')}">✎</button><button class="btn sm ghost danger" data-remove title="${tr('删除')}">🗑</button></td>
        ${showVocabCol ? `<td class="src">${!e.anns.length ? '—' : store.vocab[e.key] ? `${tr('已收录')}<br>${esc(store.vocab[e.key].where)}` : e.trans ? tr('<span style="color:#0b6b60">已加入「论文生词」</span>') : tr('写好翻译后加入')}</td>` : ''}
      </tr>`;
      }).join('')}</tbody></table></section>
      <p class="muted small">${tr('在这里改翻译，会同步到所有出现这个单词的地方。复习时记住的词会隔几天再出现，一路记住就会变成「已掌握」；已掌握的词在论文里的标记会变淡。')}</p>`
      : `<div class="empty">${tr('这里没有符合条件的单词')}</div>`}`
    : tr('<div class="empty">生词本还是空的。<br>读论文时选中不认识的单词，点「译 生词」（电脑上按 <kbd>W</kbd>），写下翻译，翻译就会直接显示在单词上方。</div>') + `<div class="btnrow center"><button class="btn primary" data-act="add">${tr('＋ 添加生词')}</button></div>`}
  </div>`;

  const byKey = new Map(all.map(e => [e.key, e]));
  const save = debounce(async (key, val) => { await saveTrans(byKey.get(key), val); toast(tr('已保存'), 900); }, 600);
  main.oninput = e => {
    if (e.target.matches('.t input')) save(e.target.closest('tr').dataset.key, e.target.value.trim());
    if (e.target.matches('.vsearch')) {
      const q = e.target.value.trim().toLowerCase();
      main.querySelectorAll('tbody tr').forEach(row => { const en = byKey.get(row.dataset.key); row.hidden = q && !(en.key.includes(q) || en.trans.toLowerCase().includes(q)); });
    }
  };
  main.onclick = async e => {
    const sp = e.target.closest('[data-speak]');
    if (sp) return speak(sp.dataset.speak);
    const s = e.target.closest('[data-sort]');
    if (s) { sessionStorage.setItem('pr-vocab-sort', s.dataset.sort); return viewWords(main, params); }
    if (e.target.closest('[data-act="add"]')) { if (await wordDialog()) { toast(tr('已添加')); viewWords(main, params); } return; }
    const row = e.target.closest('tr[data-key]');
    if (row && e.target.closest('[data-edit]')) { if (await wordDialog(byKey.get(row.dataset.key))) { toast(tr('已保存')); viewWords(main, params); } return; }
    if (row && e.target.closest('[data-remove]')) { if (await removeWord(byKey.get(row.dataset.key))) viewWords(main, params); return; }
    const m = e.target.closest('[data-master]');
    if (m) {
      await api.wordState([m.closest('tr').dataset.key], { mastered: m.dataset.master === '1' });
      return viewWords(main, params);
    }
    if (e.target.closest('[data-act="csv"]')) {
      const cell = v => `"${String(v).replace(/"/g, '""')}"`;
      const rows = [[tr('单词'), tr('翻译'), tr('原句'), tr('论文'), tr('页码'), tr('复习')],
        ...all.map(en => [en.word, en.trans, en.context, en.anns.map(a => store.state.papers[a.paperId].title).join(' | '), en.anns.map(a => a.page).join(' | '), L[wordStatus(en.key)]])];
      const blob = new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${tr('生词本-')}${today()}.csv` });
      a.click();
      URL.revokeObjectURL(a.href);
    }
  };
  return () => { main.oninput = main.onclick = null; };
}

// ================================================================ 卡片复习
function viewReview(main, mode) {
  const all = vocabEntries();
  let queue;
  if (mode === 'all') queue = all.filter(e => wordStatus(e.key) !== 'mastered').sort(() => Math.random() - 0.5).slice(0, 30);
  else {
    const due = all.filter(e => wordStatus(e.key) === 'due').sort(() => Math.random() - 0.5);
    const fresh = all.filter(e => wordStatus(e.key) === 'new').sort((a, b) => a.first.localeCompare(b.first)).slice(0, NEW_PER_SESSION);
    queue = [...due, ...fresh];
  }
  if (!queue.length && mode === 'all') queue = all.slice().sort(() => Math.random() - 0.5).slice(0, 30);
  const total = queue.length;
  const tally = { again: 0, hard: 0, good: 0, easy: 0 };
  const missed = new Set();
  let cur = null, revealed = false, done = 0, busy = false;

  const nextIn = (key, result) => {
    const box = store.state.words?.[key]?.box || 0;
    const b = result === 'again' ? 0 : result === 'hard' ? Math.max(1, box) : Math.min(INTERVALS.length - 1, box + (result === 'easy' ? 2 : 1));
    const d = INTERVALS[b];
    return d === 0 ? tr('今天再来') : tr('{n} 天后', { n: d });
  };

  function render() {
    if (!queue.length) return renderEnd();
    cur = queue[0];
    revealed = false;
    paint();
  }
  function paint() {
    const e = cur;
    const pct = total ? Math.round((done / total) * 100) : 0;
    main.innerHTML = `
    <div class="page-wrap review">
      <div class="revtop"><a class="btn ghost sm" href="#/words">✕ ${tr('结束')}</a><div class="revprog"><i style="width:${pct}%"></i></div><span class="muted small">${done} / ${total}</span></div>
      <section class="card flash">
        <div class="fword">${esc(e.word)}${canSpeak ? ` <button class="speak" data-speak="${esc(e.word)}" title="${tr('朗读')}（P）">🔊</button>` : ''}</div>
        ${e.context ? `<div class="fctx">${contextHtml(e)}</div>` : ''}
        ${revealed ? `
          <div class="fans">${e.trans ? esc(e.trans) : `<input class="ftrans" placeholder="${tr('还没写翻译，现在写一个？')}">`}</div>
          ${e.anns.length ? `<div class="src muted small">${tr('出现在：')}${srcLinks(e)}</div>` : ''}`
        : `<button class="btn primary reveal" data-act="reveal">${tr('显示意思')} <kbd>${tr('空格')}</kbd></button>`}
      </section>
      ${revealed ? `<div class="grades">
        ${[['again', tr('不认识'), 1], ['hard', tr('模糊'), 2], ['good', tr('认识'), 3], ['easy', tr('太简单'), 4]].map(([r, label, k]) =>
          `<button class="grade g-${r}" data-grade="${r}"><b>${label}</b><span>${nextIn(e.key, r)}</span><kbd>${k}</kbd></button>`).join('')}
      </div>` : `<p class="muted small center">${tr('先想一想它的意思，再点「显示意思」。')}</p>`}
    </div>`;
    if (revealed) main.querySelector('.ftrans')?.focus();
  }
  function renderEnd() {
    cur = null;
    const c = dueCounts();
    main.innerHTML = `
    <div class="page-wrap review">
      <section class="card flash end">
        <div class="fword">🎉 ${tr('这一轮完成了')}</div>
        <p>${total ? tr('复习了 {n} 个词：认识 {g} · 模糊 {h} · 不认识 {a}', { n: total, g: tally.good + tally.easy, h: tally.hard, a: missed.size }) : tr('现在没有要复习的词。')}</p>
        <div class="btnrow center">
          ${c.todo ? `<a class="btn primary" href="#/words?review">${tr('继续复习（还有 {n} 个）', { n: c.todo })}</a>` : ''}
          <a class="btn" href="#/words">${tr('返回生词')}</a>
        </div>
      </section>
    </div>`;
  }
  async function grade(result) {
    if (!cur || !revealed || busy) return;
    busy = true;
    const e = cur;
    const tin = main.querySelector('.ftrans');
    if (tin?.value.trim()) await saveTrans(e, tin.value.trim());
    await api.reviewWord(e.key, result).catch(err => toast(err.message));
    tally[result]++;
    queue.shift();
    if (result === 'again') { missed.add(e.key); queue.splice(Math.min(queue.length, 3), 0, e); } // 不认识的过几张再出现一次
    else done++;
    busy = false;
    render();
  }

  main.onclick = e => {
    const sp = e.target.closest('[data-speak]');
    if (sp) return speak(sp.dataset.speak);
    if (e.target.closest('[data-act="reveal"]')) { revealed = true; paint(); return; }
    const g = e.target.closest('[data-grade]');
    if (g) grade(g.dataset.grade);
  };
  const onKey = e => {
    if (!cur || e.metaKey || e.ctrlKey || e.altKey) return;
    const typing = e.target.matches?.('input, textarea');
    if (e.key === 'Escape') { location.hash = '#/words'; return; }
    if (typing && e.key !== 'Enter') return;
    if (!revealed && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); revealed = true; paint(); return; }
    if (revealed && /^[1-4]$/.test(e.key)) { e.preventDefault(); grade(['again', 'hard', 'good', 'easy'][Number(e.key) - 1]); return; }
    if (revealed && e.key === 'Enter' && typing) { e.preventDefault(); grade('good'); return; }
    if (e.key === 'p' || e.key === 'P') speak(cur.word);
  };
  document.addEventListener('keydown', onKey);
  render();
  return () => { main.onclick = null; document.removeEventListener('keydown', onKey); if (canSpeak) speechSynthesis.cancel(); };
}
