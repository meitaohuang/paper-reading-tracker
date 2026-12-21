// 页面路由：总览 / 论文库 / 批注汇总 / 设置 / 阅读器
import { api, store, $, esc, STATUS, annsOf, progressOf, fmtMin, toast, today, allTags, allProjects, debounce, undoLast, inkOn, toastUndo } from './api.js';
import { openReader, colorOf, labelOf, ANN_TYPES } from './reader.js';
import { tr, trMsg, LANG, LOCALE, setLang } from './i18n.js';
import { pickClassify, applyClassify, editHlColors } from './classify.js';
import { viewWords, vocabEntries, dueCounts } from './words.js';

const main = $('#main');
let cleanup = null;
let libKeys = null; // 论文库页面的快捷键（离开页面时清掉）
let routeToken = 0;

// 统计图配色（已验证的分类色前三位，见 dataviz 色板）
const STATUS_COLORS = { done: '#257de0', reading: '#f47230', unread: '#00b894' };
const HEAT = ['#eef1f5', '#b6d5f8', '#84b9f3', '#519ced', '#2370cd', '#0f4a96'];

function route() {
  const hash = location.hash || '#/';
  const [pathPart, query = ''] = hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  const seg = pathPart.split('/').filter(Boolean);
  const token = ++routeToken;
  cleanup?.();
  cleanup = null;
  libKeys = null;
  document.body.classList.toggle('in-reader', seg[0] === 'read');
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === `#/${seg[0] || ''}`));
  main.scrollTop = 0;
  if (seg[0] === 'read' && seg[1]) {
    main.innerHTML = '';
    openReader(main, seg[1], { annId: params.get('ann') }).then(fn => { if (token === routeToken) cleanup = fn; else fn(); });
    return;
  }
  const views = { '': viewDashboard, library: viewLibrary, notes: viewNotes, settings: viewSettings, words: p => { cleanup = viewWords(main, p); } };
  updateWordBadge();
  (views[seg[0] || ''] || viewDashboard)(params);
}

// ================================================================ 总览
function streakDays() {
  const act = store.state.activity;
  const active = d => (act[today(d)]?.seconds || 0) >= 60 || (act[today(d)]?.annotations || 0) > 0 || (act[today(d)]?.reviews || 0) > 0;
  const d = new Date();
  if (!active(d)) d.setDate(d.getDate() - 1); // 今天还没读也不算断
  let n = 0;
  while (active(d)) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

function viewDashboard() {
  const papers = Object.values(store.state.papers);
  const anns = Object.values(store.state.annotations);
  const cnt = { unread: 0, reading: 0, done: 0 };
  papers.forEach(p => cnt[p.status]++);
  const act = store.state.activity;
  const weekStart = new Date(); weekStart.setHours(0, 0, 0, 0); weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  let weekSec = 0;
  for (let d = new Date(weekStart); d <= new Date(); d.setDate(d.getDate() + 1)) weekSec += act[today(d)]?.seconds || 0;
  const weekDone = papers.filter(p => p.finishedAt && new Date(p.finishedAt) >= weekStart).length;
  const openQ = anns.filter(a => a.type === 'question' && !a.resolved);
  const reading = papers.filter(p => p.status === 'reading').sort((a, b) => (b.openedAt || '').localeCompare(a.openedAt || ''));

  const wc = dueCounts();
  main.innerHTML = `
  <div class="page-wrap">
    <h1>${tr('总览')} <span class="muted h1sub">${new Date().toLocaleDateString(LOCALE, { month: 'long', day: 'numeric', weekday: 'long' })}</span></h1>
    ${papers.length ? '' : `<div class="callout">${tr('论文库还是空的。') + ' ' + tr('把 PDF 拖进 {dirs}，再点「重新扫描」；或者直接上传。', { dirs: `<code>${esc(store.state.config.uploadDir)}</code>` })}
      <div class="btnrow">${store.state.isLocal ? `<button class="btn primary" data-act="reveal">${tr('📂 打开论文文件夹')}</button><button class="btn" data-act="scan">🔄 ${tr('重新扫描')}</button>` : ''}<a class="btn" href="#/library">${tr('去论文库上传')}</a></div></div>`}
    <div class="tiles">
      ${tile(tr('今天阅读'), fmtMin(act[today()]?.seconds), `${act[today()]?.papers?.length || 0} ${tr('篇论文')}`)}
      ${tile(tr('连续阅读'), `${streakDays()} ${tr('天')}`, tr('每天读 1 分钟以上、写一条批注或复习生词就算'))}
      ${tile(tr('本周'), fmtMin(weekSec), tr('读完 {n} 篇', { n: weekDone }))}
      ${tile(tr('论文总数'), papers.length, `<span class="sw" style="--c:${STATUS_COLORS.done}"></span>${tr('已读')} ${cnt.done} · <span class="sw" style="--c:${STATUS_COLORS.reading}"></span>${tr('在读')} ${cnt.reading} · <span class="sw" style="--c:${STATUS_COLORS.unread}"></span>${tr('待读')} ${cnt.unread}`)}
      ${tile(tr('批注'), anns.length, `<a href="#/notes?type=question">${tr('{n} 个问题没解决', { n: openQ.length })}</a>`)}
    </div>

    <div class="heatrow">
    <section class="card heatcard">
      <div class="cardhead"><h2>${tr('阅读热力图')}</h2><span class="muted">${tr('最近 26 周，每天的阅读时长')}</span></div>
      ${heatmap()}
    </section>
    <section class="card wordcard">
      <div class="cardhead"><h2>${tr('📖 生词')}</h2><a href="#/words" class="muted">${tr('全部生词 →')}</a></div>
      ${wc.total ? `
        <div class="wbig">${wc.todo ? tr('今天有 {n} 个词要复习', { n: wc.todo }) : tr('今天的复习都完成了 👍')}</div>
        <div class="wordbar"><i style="flex:${wc.mastered};background:#0e9384"></i><i style="flex:${wc.learning + wc.due};background:#7cc4f5"></i><i style="flex:${wc.new};background:var(--line)"></i></div>
        <div class="muted small">${tr('已掌握 {a} · 学习中 {b} · 新词 {c}', { a: wc.mastered, b: wc.learning + wc.due, c: wc.new })}${act[today()]?.reviews ? ' · ' + tr('今天复习了 {n} 次', { n: act[today()].reviews }) : ''}</div>
        <ul class="recentwords">${vocabEntries().sort((x, y) => y.first.localeCompare(x.first)).slice(0, 3).map(e => `<li><b>${esc(e.word)}</b><span class="muted">${esc(e.trans || tr('（还没写翻译）'))}</span></li>`).join('')}</ul>
        <div class="btnrow">${wc.todo ? `<a class="btn primary" href="#/words?review">▶ ${tr('开始复习')}</a>` : `<a class="btn" href="#/words?review=all">${tr('随便练练')}</a>`}</div>`
      : `<p class="muted">${tr('还没有生词。读论文时选中不认识的单词，按 W 或点「译 生词」就会出现在这里，可以用卡片复习。')}</p><a class="btn" href="#/words">${tr('＋ 添加生词')}</a>`}
    </section>
    </div>

    <div class="grid2">
      <section class="card">
        <div class="cardhead"><h2>${tr('按类型')}</h2>${legend()}</div>
        ${stackBars(papers, 'tags', tr('还没有给论文打类型标签。在阅读页的「信息」里，或者在论文库里批量添加。'))}
      </section>
      <section class="card">
        <div class="cardhead"><h2>${tr('按项目')}</h2>${legend()}</div>
        ${stackBars(papers, 'projects', tr('还没有把论文归到项目里。'))}
      </section>
    </div>

    <div class="grid2">
      <section class="card">
        <div class="cardhead"><h2>${tr('继续读')}</h2><a href="#/library?status=reading" class="muted">${tr('全部在读 →')}</a></div>
        ${reading.length ? reading.slice(0, 6).map(paperMini).join('') : `<div class="empty small">${tr('没有在读的论文。')}${cnt.unread ? `<a href="#/library?status=unread">${tr('从 {n} 篇待读里挑一篇', { n: cnt.unread })}</a>` : ''}</div>`}
      </section>
      <section class="card">
        <div class="cardhead"><h2>${tr('待解决的问题')}</h2><a href="#/notes?type=question" class="muted">${tr('全部 →')}</a></div>
        ${openQ.length ? openQ.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6).map(a => `
          <a class="qmini" href="#/read/${a.paperId}?ann=${a.id}">
            <div class="qtext">❓ ${esc(a.note || a.text)}</div>
            <div class="muted small">${esc(store.state.papers[a.paperId]?.title || '')} · p.${a.page}</div>
          </a>`).join('') : tr('<div class="empty small">没有未解决的问题 👍</div>')}
      </section>
    </div>
  </div>`;
  bindTooltips(main);
  main.onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'reveal') { const r = await api.reveal().catch(err => toast(err.message)); if (r) toast(tr('已打开：{dir}。把 PDF 放进去后点「重新扫描」', { dir: r.dir })); }
    if (act === 'scan') { const r = await api.scan(); toast(tr('扫描完成：共 {total} 篇，新增 {added} 篇', r)); if (r.added) viewDashboard(); }
  };
  cleanup = () => { main.onclick = null; };
}

const tile = (label, value, sub) => `<div class="tile"><div class="tlabel">${label}</div><div class="tvalue">${value}</div><div class="tsub">${sub}</div></div>`;
const legend = () => `<div class="legend">${['done', 'reading', 'unread'].map(k => `<span><i style="--c:${STATUS_COLORS[k]}"></i>${STATUS[k]}</span>`).join('')}</div>`;

function stackBars(papers, field, emptyMsg) {
  const keysOf = p => p[field];
  const groups = {};
  for (const p of papers) {
    const keys = keysOf(p).length ? keysOf(p) : [tr('(未分类)')];
    for (const k of keys) { (groups[k] ||= { done: 0, reading: 0, unread: 0, total: 0 }); groups[k][p.status]++; groups[k].total++; }
  }
  const rows = Object.entries(groups).sort((a, b) => (a[0] === tr('(未分类)')) - (b[0] === tr('(未分类)')) || b[1].total - a[1].total);
  if (!rows.length || (rows.length === 1 && rows[0][0] === tr('(未分类)'))) return `<div class="empty small">${emptyMsg}</div>`;
  const max = Math.max(...rows.map(r => r[1].total));
  return `<div class="bars">${rows.slice(0, 12).map(([k, g]) => `
    <a class="barrow" href="#/library?${new URLSearchParams({ [field === 'tags' ? 'tag' : 'project']: k === tr('(未分类)') ? '__none' : k })}">
      <span class="barlabel" title="${esc(k)}">${esc(k)}</span>
      <span class="bartrack"><span class="barfill" style="width:${(g.total / max) * 100}%">
        ${['done', 'reading', 'unread'].filter(s => g[s]).map(s => `<span class="seg" style="flex:${g[s]};--c:${STATUS_COLORS[s]}" data-tip="${esc(k)} · ${STATUS[s]} ${g[s]}"></span>`).join('')}
      </span></span>
      <span class="barval">${g.done}/${g.total}</span>
    </a>`).join('')}</div>`;
}

function heatmap() {
  const act = store.state.activity;
  const end = new Date(); end.setHours(0, 0, 0, 0);
  const start = new Date(end); start.setDate(start.getDate() - (25 * 7 + ((end.getDay() + 6) % 7)));
  const level = s => { const m = (s || 0) / 60; return m < 1 ? 0 : m < 15 ? 1 : m < 30 ? 2 : m < 60 ? 3 : m < 120 ? 4 : 5; };
  const cols = [];
  let monthLabels = '';
  for (let w = 0; w < 26; w++) {
    let col = '';
    for (let d = 0; d < 7; d++) {
      const day = new Date(start); day.setDate(start.getDate() + w * 7 + d);
      if (day > end) { col += '<span class="hcell empty"></span>'; continue; }
      const a = act[today(day)];
      if (d === 0 && day.getDate() <= 7) monthLabels += `<span style="grid-column:${w + 1}">${day.toLocaleDateString(LOCALE, { month: 'short' })}</span>`;
      col += `<span class="hcell" style="--c:${HEAT[level(a?.seconds)]}" data-tip="${day.toLocaleDateString(LOCALE, { month: 'short', day: 'numeric' })} · ${fmtMin(a?.seconds)}${a?.papers?.length ? ` · ${tr('{n} 篇', { n: a.papers.length })}` : ''}${a?.annotations ? ` · ${tr('{n} 条批注', { n: a.annotations })}` : ''}"></span>`;
    }
    cols.push(`<div class="hcol">${col}</div>`);
  }
  return `<div class="heat"><div class="hdays"><span>${tr('一')}</span><span></span><span>${tr('三')}</span><span></span><span>${tr('五')}</span><span></span><span>${tr('日')}</span></div>
    <div><div class="hmonths">${monthLabels}</div><div class="hgrid">${cols.join('')}</div></div></div>
    <div class="hlegend muted small">${tr('少')} ${HEAT.map(c => `<span class="hcell" style="--c:${c}"></span>`).join('')} ${tr('多')} <span class="hl-note">${tr('（0 / &lt;15 / &lt;30 / &lt;60 / &lt;120 / 120+ 分钟）')}</span></div>`;
}

function paperMini(p) {
  return `<a class="pmini" href="#/read/${p.id}">
    <div class="ptitle">${esc(p.title)}</div>
    <div class="pmeta muted small">${[p.venue, p.year].filter(Boolean).join(' ')} ${p.tags.map(t => `<span class="tagchip">${esc(t)}</span>`).join('')}</div>
    <div class="progress"><span style="width:${progressOf(p)}%"></span></div><div class="muted small">${tr('{pct}% · 第 {a}/{b} 页', { pct: progressOf(p), a: p.lastPage || 1, b: p.numPages })}</div>
  </a>`;
}

let tipEl;
function bindTooltips(root) {
  tipEl ||= Object.assign(document.createElement('div'), { className: 'tip' });
  document.body.appendChild(tipEl);
  root.addEventListener('pointerover', e => {
    const t = e.target.closest('[data-tip]');
    if (!t) { tipEl.style.display = 'none'; return; }
    tipEl.textContent = t.dataset.tip;
    tipEl.style.display = 'block';
    const b = t.getBoundingClientRect();
    tipEl.style.left = `${Math.min(window.innerWidth - tipEl.offsetWidth - 8, Math.max(8, b.left + b.width / 2 - tipEl.offsetWidth / 2))}px`;
    tipEl.style.top = `${b.top - tipEl.offsetHeight - 8}px`;
  });
  root.addEventListener('pointerleave', () => { tipEl.style.display = 'none'; });
}

// ================================================================ 论文库
const libState = { q: '', status: 'all', tag: '', project: '', sort: 'recent', selected: new Set() };
// 添加论文时，默认选上论文库当前筛选的类型 / 项目
const libPre = () => ({ tags: libState.tag && libState.tag !== '__none' ? [libState.tag] : [], projects: libState.project && libState.project !== '__none' ? [libState.project] : [] });

function viewLibrary(params) {
  if (params.has('status')) libState.status = params.get('status');
  if (params.has('tag')) { libState.tag = params.get('tag'); libState.project = ''; }
  if (params.has('project')) { libState.project = params.get('project'); libState.tag = ''; }
  main.innerHTML = `
  <div class="page-wrap">
    <h1>${tr('论文库')}</h1>
    <section class="card onlinebox">
      <form class="onlineform">
        <input class="onlineq" type="search" enterkeyhint="search" placeholder="${tr('🔍 在线找论文：输入标题、arXiv 编号、DOI 或论文链接')}" autocomplete="off">
        <button class="btn primary">${tr('搜索')}</button>
      </form>
      <div class="onlineres"></div>
    </section>
    <div class="libactions">
      <button class="btn primary" data-act="upload">${tr('⬆︎ 上传 PDF')}</button>
      <button class="btn" data-act="scan">${tr('↻ 扫描文件夹')}</button>
      ${store.state.isLocal ? tr('<button class="btn" data-act="addpath">＋ 添加本机文件</button>') : ''}
      <input type="file" accept="application/pdf,.pdf" multiple hidden class="fileinput">
      <span class="muted small droptip">${tr('也可以把 PDF 直接拖到这个页面')}</span>
    </div>
    <div class="libfilters">
      <input class="search" type="search" placeholder="${tr('搜索标题、作者、笔记、批注…')}" value="${esc(libState.q)}">
      <div class="seg-ctl">${[['all', tr('全部')], ['unread', tr('待读')], ['reading', tr('在读')], ['done', tr('已读')]].map(([k, v]) => `<button data-status="${k}" class="${libState.status === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      <select class="tagsel"><option value="">${tr('所有类型')}</option>${allTags().map(t => `<option ${t === libState.tag ? 'selected' : ''}>${esc(t)}</option>`).join('')}<option value="__none" ${libState.tag === '__none' ? 'selected' : ''}>${tr('(未分类)')}</option></select>
      <select class="projsel"><option value="">${tr('所有项目')}</option>${allProjects().map(t => `<option ${t === libState.project ? 'selected' : ''}>${esc(t)}</option>`).join('')}<option value="__none" ${libState.project === '__none' ? 'selected' : ''}>${tr('(没有项目)')}</option></select>
      <select class="sortsel">${[['recent', tr('最近添加')], ['opened', tr('最近阅读')], ['title', tr('标题')], ['rating', tr('评分')], ['progress', tr('进度')]].map(([k, v]) => `<option value="${k}" ${libState.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    </div>
    <div class="bulkbar hidden"></div>
    <div class="paperlist"></div>
  </div>`;

  const view = $('.page-wrap', main);
  const list = $('.paperlist', view);
  const bulk = $('.bulkbar', view);

  function filtered() {
    const q = libState.q.trim().toLowerCase();
    let ps = Object.values(store.state.papers);
    if (libState.status !== 'all') ps = ps.filter(p => p.status === libState.status);
    if (libState.tag) ps = ps.filter(p => (libState.tag === '__none' ? !p.tags.length : p.tags.includes(libState.tag)));
    if (libState.project) ps = ps.filter(p => (libState.project === '__none' ? !p.projects.length : p.projects.includes(libState.project)));
    if (q) {
      const annText = {};
      for (const a of Object.values(store.state.annotations)) annText[a.paperId] = (annText[a.paperId] || '') + ' ' + a.text + ' ' + a.note + ' ' + a.answer;
      ps = ps.filter(p => [p.title, p.authors, p.venue, p.fileName, p.tags.join(' '), p.projects.join(' '), Object.values(p.notes || {}).join(' '), annText[p.id] || ''].join(' ').toLowerCase().includes(q));
    }
    const s = libState.sort;
    ps.sort((a, b) => s === 'title' ? a.title.localeCompare(b.title) : s === 'rating' ? b.rating - a.rating : s === 'progress' ? progressOf(b) - progressOf(a) : s === 'opened' ? (b.openedAt || '').localeCompare(a.openedAt || '') : b.addedAt.localeCompare(a.addedAt));
    return ps;
  }

  // 快捷键：/ 搜索，⌘/Ctrl+A 全选，Delete 移除选中，Esc 取消选择，U 上传
  libKeys = async (e, k) => {
    if (k === '/') { e.preventDefault(); $('.search', view).focus(); return true; }
    if (k === 'u') { e.preventDefault(); $('.fileinput', view).click(); return true; }
    if (k === 'a' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); filtered().forEach(p => libState.selected.add(p.id)); renderList(); return true; }
    if (k === 'Escape' && libState.selected.size) { libState.selected.clear(); renderList(); return true; }
    if ((k === 'Delete' || k === 'Backspace') && libState.selected.size) {
      e.preventDefault();
      const ids = [...libState.selected];
      if (!confirm(tr('从论文库移除选中的 {n} 篇论文？\n\nPDF 文件不会被删除，但这些论文的批注和笔记会一起移除。', { n: ids.length }))) return true;
      for (const id of ids) await api.removePaper(id).catch(err => toast(err.message));
      libState.selected.clear(); renderList(); toast(tr('已移除 {n} 篇', { n: ids.length }));
      return true;
    }
    return false;
  };

  function renderList() {
    const ps = filtered();
    for (const id of [...libState.selected]) if (!store.state.papers[id]) libState.selected.delete(id);
    list.innerHTML = ps.length ? `
      <div class="listhead"><label><input type="checkbox" class="selall" ${ps.length && ps.every(p => libState.selected.has(p.id)) ? 'checked' : ''}> ${tr('{n} 篇', { n: ps.length })}</label></div>
      ${ps.map(p => {
        const a = annsOf(p.id);
        const c = { highlight: 0, comment: 0, question: 0, sticky: 0, open: 0 };
        a.forEach(x => { c[x.type]++; if (x.type === 'question' && !x.resolved) c.open++; });
        return `
        <div class="prow${p.missing ? ' missing' : ''}" data-id="${p.id}">
          <input type="checkbox" class="sel" ${libState.selected.has(p.id) ? 'checked' : ''}>
          <a class="pmain" href="#/read/${p.id}">
            <div class="ptitle">${esc(p.title)} ${p.missing ? tr('<span class="warn">⚠ 文件找不到</span>') : ''}</div>
            <div class="pmeta muted small">${esc([p.authors && p.authors.slice(0, 80), p.venue, p.year].filter(Boolean).join(' · ') || p.fileName)}</div>
            <div class="pchips">${p.tags.map(t => `<span class="tagchip">${esc(t)}</span>`).join('')}${p.projects.map(t => `<span class="projchip">📁 ${esc(t)}</span>`).join('')}${p.rating ? `<span class="stars-s">${'★'.repeat(p.rating)}</span>` : ''}<span class="editcls" role="button" data-classify="${p.id}" title="${tr('修改分类')}">${p.tags.length || p.projects.length ? '🏷' : tr('＋ 分类')}</span></div>
          </a>
          <div class="pside">
            <span class="status s-${p.status}"><i style="--c:${STATUS_COLORS[p.status]}"></i>${STATUS[p.status]}</span>
            <div class="progress" title="${tr('读到第 {a}/{b} 页', { a: p.maxPage || 0, b: p.numPages })}"><span style="width:${progressOf(p)}%"></span></div>
            <div class="anncount small muted">${c.sticky ? `<span>📝 ${c.sticky}</span>` : ''}${c.highlight ? `<span>■ ${c.highlight}</span>` : ''}${c.comment ? `<span>💬 ${c.comment}</span>` : ''}${c.question ? `<span class="${c.open ? 'qopen' : ''}">❓ ${c.open ? `${c.open}/` : ''}${c.question}</span>` : ''}</div>
          </div>
        </div>`;
      }).join('')}` : `<div class="empty">${Object.keys(store.state.papers).length ? tr('没有符合条件的论文') : tr('还没有论文。') + '<br>' + tr('把 PDF 拖进 {dirs}，再点「重新扫描」；或者直接上传。', { dirs: `<code>${esc(store.state.config.uploadDir)}</code>` }) + (store.state.isLocal ? `<div class="btnrow center"><button class="btn primary" data-act="reveal">${tr('📂 打开论文文件夹')}</button><button class="btn" data-act="scan">🔄 ${tr('重新扫描')}</button></div>` : '')}</div>`;
    renderBulk();
  }

  function renderBulk() {
    const n = libState.selected.size;
    bulk.classList.toggle('hidden', !n);
    if (!n) return;
    bulk.innerHTML = `<b>${tr('已选 {n} 篇', { n })}</b>
      <button class="btn sm primary" data-act="bulkclassify">🏷 ${tr('添加分类…')}</button>
      <select class="bulkstatus"><option value="">${tr('设置状态…')}</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      ${libState.tag && libState.tag !== '__none' ? `<button class="btn sm" data-act="untag">${tr('移除标签「{x}」', { x: esc(libState.tag) })}</button>` : ''}
      ${libState.project && libState.project !== '__none' ? `<button class="btn sm" data-act="unproj">${tr('移出项目「{x}」', { x: esc(libState.project) })}</button>` : ''}
      <button class="btn sm ghost" data-act="clearsel">${tr('取消选择')}</button>`;
  }

  // ---------- 在线找论文
  let onlineResults = [];
  const resBox = $('.onlineres', view);
  function renderOnline(r) {
    onlineResults = r.results;
    if (!r.results.length) {
      resBox.innerHTML = `<div class="empty small">${r.errors?.length ? esc(r.errors.map(trMsg).join(' ; ')) : tr('没有找到。可以换个写法，或者直接粘贴论文的 arXiv / DOI / 链接。')}</div>`;
      return;
    }
    resBox.innerHTML = `<div class="ohead muted small">${tr('找到 {n} 篇', { n: r.results.length })}${r.kind === 'title' ? tr('（按标题相似度排序）') : ''}</div>` + r.results.map((x, i) => `
      <div class="ores">
        <div class="omain">
          <div class="ptitle">${esc(x.title)}</div>
          <div class="pmeta muted small">${esc([x.authors && (x.authors.length > 90 ? x.authors.slice(0, 90) + '…' : x.authors), x.venue, x.year].filter(Boolean).join(' · '))}</div>
          ${x.abstract ? `<details><summary class="small">${tr('摘要')}</summary><p class="abs">${esc(x.abstract)}</p></details>` : ''}
        </div>
        <div class="obtns">
          ${x.existingId ? `<a class="btn" href="#/read/${x.existingId}">${tr('已在库里 · 打开')}</a>`
            : x.pdfUrl ? `<button class="btn primary" data-import="${i}">${tr('下载并阅读')}</button><span class="muted small">${x.arxivId ? tr('arXiv 免费版') : tr('免费 PDF')}</span>`
            : `<span class="muted small nopdf">${tr('没有免费 PDF')}<br>${tr('可以在原网页下载后拖进来')}</span>`}
          ${x.landingUrl ? `<a class="btn ghost sm" href="${esc(x.landingUrl)}" target="_blank" rel="noopener noreferrer">${tr('原网页 ↗')}</a>` : ''}
        </div>
      </div>`).join('');
  }
  $('.onlineform', view).addEventListener('submit', async e => {
    e.preventDefault();
    const q = $('.onlineq', view).value.trim();
    if (!q) return;
    const btn = e.target.querySelector('button');
    btn.disabled = true; btn.textContent = tr('搜索中…');
    resBox.innerHTML = tr('<div class="empty small">正在搜索 arXiv 和论文数据库…</div>');
    try { renderOnline(await api.onlineSearch(q)); }
    catch (err) { resBox.innerHTML = `<div class="empty small">${tr('搜索失败：')}${esc(err.message)}${tr('（需要联网）')}</div>`; }
    btn.disabled = false; btn.textContent = tr('搜索');
  });
  async function importOnline(i, btn) {
    const x = onlineResults[i];
    const c = await pickClassify(x.title, { initial: libPre() });
    if (!c) return;
    btn.disabled = true; btn.textContent = tr('下载中…');
    try {
      const r = await api.onlineImport(x, '');
      await applyClassify([r.id], c);
      toast(r.existed || !r.added ? tr('这篇已经在库里了') : tr('已加入论文库'));
      location.hash = `#/read/${r.id}`;
    } catch (err) {
      btn.disabled = false; btn.textContent = tr('下载并阅读');
      toast(err.message, 5000);
      if (x.landingUrl) btn.insertAdjacentHTML('afterend', `<span class="muted small nopdf">${tr('下载失败：可以<a href="{url}" target="_blank" rel="noopener noreferrer">打开原网页</a>手动下载后拖进来', { url: esc(x.landingUrl) })}</span>`);
    }
  }

  async function uploadFiles(files) {
    const pdfs = [...files].filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (!pdfs.length) return toast(tr('只支持 PDF 文件'));
    const c = await pickClassify(pdfs.length === 1 ? pdfs[0].name : tr('{n} 个 PDF', { n: pdfs.length }), { initial: libPre() });
    if (!c) return;
    let added = 0; const ids = [];
    for (const f of pdfs) {
      toast(tr('正在上传 {name}…', { name: f.name }), 1500);
      try { const r = await api.upload(f); ids.push(r.id); if (r.added) added++; } catch (e) { toast(`${f.name}：${e.message}`); }
    }
    await applyClassify(ids, c);
    toast(tr('上传完成：新增 {n} 篇', { n: added }) + (pdfs.length - added ? tr('，{n} 篇已在库里', { n: pdfs.length - added }) : ''));
    renderList();
  }

  view.addEventListener('click', async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const imp = e.target.closest('[data-import]');
    const cls = e.target.closest('[data-classify]');
    if (cls) {
      e.preventDefault();
      const p = store.state.papers[cls.dataset.classify];
      const c = await pickClassify(p.title, { initial: { tags: p.tags, projects: p.projects }, edit: true });
      if (c) { await api.updatePaper(p.id, c); toast(tr('已保存')); renderList(); }
      return;
    }
    if (act === 'bulkclassify') {
      const ids = [...libState.selected];
      const c = await pickClassify(tr('已选 {n} 篇', { n: ids.length }), { edit: true });
      if (c) { await applyClassify(ids, c); toast(tr('已添加')); renderList(); }
      return;
    }
    if (imp) return importOnline(Number(imp.dataset.import), imp);
    if (act === 'scan') {
      const b = e.target.closest('button'); b.disabled = true; b.textContent = tr('扫描中…');
      try { const r = await api.scan(); toast(tr('扫描完成：共 {total} 篇，新增 {added} 篇', r)); } catch (err) { toast(err.message); }
      b.disabled = false; b.textContent = tr('↻ 扫描文件夹'); renderList();
    }
    if (act === 'reveal') { const r = await api.reveal().catch(err => toast(err.message)); if (r) toast(tr('已打开：{dir}。把 PDF 放进去后点「重新扫描」', { dir: r.dir })); }
    if (act === 'upload') $('.fileinput', view).click();
    if (act === 'addpath') {
      const p = prompt(tr('输入 PDF 在这台电脑上的完整路径（Mac：在 Finder 里选中文件按 ⌥⌘C 复制路径；Windows：按住 Shift 右键 →「复制为路径」）：'));
      if (!p) return;
      const c = await pickClassify(p.replace(/^["']|["']$/g, '').split(/[\\/]/).pop(), { initial: libPre() });
      if (!c) return;
      try { const r = await api.addFile(p.replace(/^["']|["']$/g, '')); await applyClassify([r.id], c); toast(r.added ? tr('已添加') : tr('这篇已经在库里了')); renderList(); } catch (err) { toast(err.message); }
    }
    if (act === 'untag') { await api.bulk({ ids: [...libState.selected], removeTags: [libState.tag] }); renderList(); }
    if (act === 'unproj') { await api.bulk({ ids: [...libState.selected], removeProjects: [libState.project] }); renderList(); }
    if (act === 'clearsel') { libState.selected.clear(); renderList(); }
    const st = e.target.closest('[data-status]');
    if (st) { libState.status = st.dataset.status; view.querySelectorAll('[data-status]').forEach(b => b.classList.toggle('on', b === st)); renderList(); }
  });
  view.addEventListener('change', async e => {
    const t = e.target;
    if (t.matches('.fileinput')) { await uploadFiles(t.files); t.value = ''; }
    if (t.matches('.sel')) { const id = t.closest('.prow').dataset.id; t.checked ? libState.selected.add(id) : libState.selected.delete(id); renderList(); }
    if (t.matches('.selall')) { filtered().forEach(p => (t.checked ? libState.selected.add(p.id) : libState.selected.delete(p.id))); renderList(); }
    if (t.matches('.tagsel')) { libState.tag = t.value; renderList(); }
    if (t.matches('.projsel')) { libState.project = t.value; renderList(); }
    if (t.matches('.sortsel')) { libState.sort = t.value; renderList(); }
    if (t.matches('.bulkstatus') && t.value) { await api.bulk({ ids: [...libState.selected], status: t.value }); toast(tr('已设为「{s}」', { s: STATUS[t.value] })); renderList(); }
  });
  $('.search', view).addEventListener('input', debounce(e => { libState.q = e.target.value; renderList(); }, 200));

  view.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); view.classList.add('dragging'); } });
  view.addEventListener('dragleave', e => { if (!view.contains(e.relatedTarget)) view.classList.remove('dragging'); });
  view.addEventListener('drop', e => { e.preventDefault(); view.classList.remove('dragging'); if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files); });

  renderList();
}

// ================================================================ 批注汇总
// 每条批注都可以直接改内容、改类型/颜色、删除（可撤销）；问题和评论也可以不选原文直接添加
function typeOptions(a) {
  if (a.type === 'sticky') return `<option value="sticky" selected>${tr('📝 便签')}</option>`;
  const opts = [['question', tr('❓ 问题')], ['comment', tr('💬 评论')],
    ...store.state.config.highlightColors.map(c => [`highlight:${c.key}`, `■ ${tr('高亮 ·')} ${tr(c.label)}`]), ['word', tr('译 生词')]];
  const cur = a.type === 'highlight' ? `highlight:${a.color}` : a.type;
  return opts.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
}

function addNoteDialog(type, paperId) {
  const papers = Object.values(store.state.papers).sort((a, b) => (b.openedAt || '').localeCompare(a.openedAt || '') || a.title.localeCompare(b.title));
  if (!papers.length) return toast(tr('论文库还是空的。'));
  const box = document.createElement('div');
  box.className = 'modal';
  box.innerHTML = `<div class="modalcard" role="dialog" aria-modal="true" style="width:min(520px,100%)">
    <div class="modalhead"><b>${type === 'question' ? tr('＋ 添加问题') : tr('＋ 添加评论')}</b><span class="muted"></span><button class="btn ghost icon sm" data-x>×</button></div>
    <div class="form">
      <label>${tr('论文')}<select class="np-paper">${papers.map(p => `<option value="${p.id}"${p.id === paperId ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}</select></label>
      <label>${tr('页码')} <span class="muted">${tr('（可选）')}</span><input class="np-page" type="number" min="1" value="1" inputmode="numeric"></label>
      <label>${type === 'question' ? tr('问题') : tr('评论')}<textarea class="np-note" rows="4" placeholder="${type === 'question' ? tr('写下你的问题…') : tr('写下你的评论…')}"></textarea></label>
      <p class="muted small">${tr('想对某一句话提问或评论，可以在阅读页里选中那句话再添加，这样会标在原文上。')}</p>
    </div>
    <div class="modalfoot"><button class="btn ghost" data-x>${tr('取消')}</button><button class="btn primary" data-ok>${tr('添加')}</button></div>
  </div>`;
  document.body.appendChild(box);
  const note = box.querySelector('.np-note');
  setTimeout(() => note.focus(), 30);
  return new Promise(resolve => {
    const done = v => { box.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) box.querySelector('[data-ok]').click(); };
    document.addEventListener('keydown', onKey, true);
    box.onclick = async e => {
      if (e.target === box || e.target.closest('[data-x]')) return done(null);
      if (!e.target.closest('[data-ok]')) return;
      if (!note.value.trim()) { note.focus(); return toast(tr('先写点内容')); }
      const pid = box.querySelector('.np-paper').value;
      const max = store.state.papers[pid].numPages || 9999;
      const page = Math.min(max, Math.max(1, Number(box.querySelector('.np-page').value) || 1));
      done(await api.createAnn({ paperId: pid, type, note: note.value.trim(), text: '', rects: [], page, date: today() }));
    };
  });
}

function viewNotes(params) {
  const type = params.get('type') || 'question';
  if (type === 'word') return location.replace('#/words');
  const filter = params.get('f') || (type === 'question' ? 'open' : 'all');
  const anns = Object.values(store.state.annotations)
    .filter(a => a.type === type && store.state.papers[a.paperId])
    .filter(a => type !== 'question' || filter === 'all' || (filter === 'open' ? !a.resolved : a.resolved));
  const byPaper = {};
  anns.forEach(a => (byPaper[a.paperId] ||= []).push(a));
  const total = t => Object.values(store.state.annotations).filter(a => a.type === t && store.state.papers[a.paperId]).length;
  const hlList = store.state.config.highlightColors;
  const canAdd = type === 'question' || type === 'comment';
  main.innerHTML = `
  <div class="page-wrap">
    <h1>${tr('批注汇总')}</h1>
    <div class="libfilters">
      <div class="seg-ctl">
        <a href="#/notes?type=question" class="${type === 'question' ? 'on' : ''}">${tr('❓ 问题')} ${total('question')}</a>
        <a href="#/notes?type=comment" class="${type === 'comment' ? 'on' : ''}">${tr('💬 评论')} ${total('comment')}</a>
        <a href="#/notes?type=sticky" class="${type === 'sticky' ? 'on' : ''}">${tr('📝 便签')} ${total('sticky')}</a>
        <a href="#/notes?type=highlight" class="${type === 'highlight' ? 'on' : ''}">${tr('■ 高亮')} ${total('highlight')}</a>
        <a href="#/words">${tr('译 生词本')} ${vocabEntries().length} →</a>
      </div>
      ${type === 'question' ? `<div class="seg-ctl">${[['open', tr('未解决')], ['done', tr('已解决')], ['all', tr('全部')]].map(([k, v]) => `<a href="#/notes?type=question&f=${k}" class="${filter === k ? 'on' : ''}">${v}</a>`).join('')}</div>` : ''}
      ${type === 'highlight' ? `<span class="muted small">${hlList.map(c => `<span class="sw" style="--c:${c.color}"></span>${esc(tr(c.label))}`).join('　')}</span>` : ''}
      ${canAdd ? `<button class="btn sm primary" data-add="">${type === 'question' ? tr('＋ 添加问题') : tr('＋ 添加评论')}</button>` : ''}
    </div>
    ${anns.length ? `<p class="muted small">${type === 'sticky' ? tr('可以直接修改便签内容或删除；点击页码可以回到论文中的位置。') : tr('可以直接在这里修改内容、换类型或颜色、删除；改动会同步到论文里。')}</p>` : `<div class="empty">${type === 'question' && filter === 'open' ? tr('没有未解决的问题 👍') : type === 'sticky' ? tr('这里还没有便签。阅读论文时点工具栏里的「便签」，再点页面上的任意位置。') : tr('这里还是空的。读论文的时候选中文字就可以添加。')}</div>`}
    ${Object.entries(byPaper).sort((a, b) => b[1].length - a[1].length).map(([pid, list]) => `
      <section class="card">
        <div class="cardhead"><h2><a href="#/read/${pid}">${esc(store.state.papers[pid].title)}</a></h2><span class="muted">${tr('{n} 条', { n: list.length })}</span>${canAdd ? `<button class="btn sm ghost" data-add="${pid}" title="${type === 'question' ? tr('＋ 添加问题') : tr('＋ 添加评论')}">＋</button>` : ''}</div>
        ${list.sort((a, b) => a.page - b.page).map(a => `
          <div class="noteitem" data-ann="${a.id}" style="--c:${colorOf(a)}">
            <div class="annmeta"><span class="tag" style="--c:${colorOf(a)}">${esc(labelOf(a))}</span><a class="muted small" href="#/read/${pid}?ann=${a.id}">p.${a.page} ${tr('去原文 →')}</a>
              <span class="noteacts">${a.type === 'sticky' ? '' : `<select class="anntype" title="${tr('换类型或颜色')}">${typeOptions(a)}</select>`}<button class="btn sm ghost danger" data-del title="${tr('删除')}">🗑</button></span></div>
            ${a.text ? `<blockquote style="--c:${colorOf(a)}">${esc(a.text)}</blockquote>` : ''}
            <textarea data-k="note" rows="${a.note ? 2 : 1}" placeholder="${type === 'question' ? tr('问题') : type === 'comment' ? tr('评论') : type === 'sticky' ? tr('便签内容') : tr('备注（可选）')}">${esc(a.note)}</textarea>
            ${type === 'question' ? `<textarea data-k="answer" rows="${a.answer ? 2 : 1}" placeholder="${tr('答案…')}">${esc(a.answer)}</textarea>
              <label class="resolve"><input type="checkbox" ${a.resolved ? 'checked' : ''}> ${tr('已解决')}</label>` : ''}
          </div>`).join('')}
      </section>`).join('')}
  </div>`;
  const save = debounce(t => api.updateAnn(t.closest('[data-ann]').dataset.ann, { [t.dataset.k]: t.value }).then(() => toast(tr('已保存'), 900)), 700);
  main.oninput = e => { if (e.target.dataset.k) save(e.target); };
  main.onchange = async e => {
    const id = e.target.closest('[data-ann]')?.dataset.ann;
    if (e.target.matches('.resolve input')) {
      await api.updateAnn(id, { resolved: e.target.checked });
      toast(e.target.checked ? tr('✓ 已解决') : tr('已改回未解决'));
    }
    if (e.target.matches('.anntype')) {
      const [t, color] = e.target.value.split(':');
      const a = store.state.annotations[id];
      if (t === 'word' && a.text.trim().split(/\s+/).length > 4 && !confirm(tr('这条批注的原文比较长，确定改成生词吗？'))) { e.target.value = a.type === 'highlight' ? `highlight:${a.color}` : a.type; return; }
      await api.updateAnn(id, color ? { type: t, color } : { type: t });
      toast(t === type ? tr('已保存') : tr('已移到「{t}」', { t: e.target.selectedOptions[0].textContent }));
      viewNotes(params);
    }
  };
  main.onclick = async e => {
    const add = e.target.closest('[data-add]');
    if (add) { if (await addNoteDialog(type, add.dataset.add || undefined)) { toast(tr('已添加')); viewNotes(type === 'question' ? new URLSearchParams({ type, f: filter === 'done' ? 'open' : filter }) : params); } return; }
    if (e.target.closest('[data-del]')) {
      const id = e.target.closest('[data-ann]').dataset.ann;
      const { id: _, ...copy } = store.state.annotations[id];
      await api.deleteAnn(id);
      viewNotes(params);
      toastUndo(tr('已删除批注'), async () => { await api.createAnn(copy); viewNotes(params); });
    }
  };
  cleanup = () => { main.oninput = main.onchange = main.onclick = null; };
}

// ================================================================ 设置
function viewSettings() {
  const c = store.state.config;
  main.innerHTML = `
  <div class="page-wrap narrow">
    <h1>${tr('设置')}</h1>
    ${store.state.isLocal ? `
    <section class="card">
      <h2>${tr('📱 在 iPad / 手机上使用')}</h2>
      <p>${tr('iPad / 手机和这台电脑连同一个 Wi‑Fi，并且服务开着时，用浏览器打开下面的地址（iPhone/iPad 可以用“隔空投送”发过去）。打开后在 Safari 里点「分享 → 添加到主屏幕」，以后就像 App 一样用。')}</p>
      ${store.state.lanUrls.length ? store.state.lanUrls.map(u => `<div class="urlbox"><code>${esc(u)}</code><button class="btn sm" data-copy="${esc(u)}">${tr('复制')}</button></div>`).join('') : tr('<div class="callout">没检测到局域网地址，请确认 Mac 已经连上 Wi‑Fi。</div>')}
      <p class="muted small">${tr('地址里的 key 是访问密钥，只有拿到它的设备才能打开你的论文库。不要把它发给别人。')}</p>
    </section>` : ''}
    <section class="card">
      <h2>${tr('📂 论文文件夹')}</h2>
      <p class="muted">${tr('已经给你建好了一个论文文件夹，把 PDF（或者以前整理好的整个文件夹）拖进去就行。子文件夹里的 PDF 也会被找到；PDF 换了位置，批注也不会丢。')}</p>
      <div class="kv folderkv"><span>${tr('论文文件夹')}</span><b><code>${esc(c.uploadDir)}</code></b></div>
      ${store.state.isLocal ? `<div class="btnrow">
        <button class="btn primary" data-act="reveal">📂 ${tr('打开这个文件夹')}</button>
        <button class="btn" data-act="pickupload">${tr('换一个文件夹…')}</button>
        <button class="btn" data-act="scan">🔄 ${tr('重新扫描')}</button>
      </div>` : ''}
      <h3 class="foldersub">${tr('同时扫描的其他文件夹')}</h3>
      ${c.folders.filter(x => x !== c.uploadDir).map(x => `<div class="lblrow"><code class="name">${esc(x)}</code><button class="btn sm ghost danger" data-rmfolder="${esc(x)}">${tr('不再扫描')}</button></div>`).join('') || `<p class="muted small">${tr('没有。如果论文分散在别的地方，可以加进来，不用移动文件。')}</p>`}
      ${store.state.isLocal ? `<button class="btn sm" data-act="addfolder">＋ ${tr('添加文件夹…')}</button>` : ''}
      <details class="advfolders"><summary>${tr('手动输入路径')}</summary>
        <p class="muted small">${tr('这些文件夹（包括子文件夹）里的 PDF 都会被扫描进论文库。一行一个，可以用 <code>~</code> 表示你的用户目录。')}</p>
        <textarea class="cfg-folders" rows="4">${esc(c.folders.join('\n'))}</textarea>
        <label>${tr('上传的 PDF 保存到')}<input class="cfg-upload" value="${esc(c.uploadDir)}"></label>
        <button class="btn primary" data-act="savefolders">${tr('保存并重新扫描')}</button>
      </details>
    </section>
    <section class="card">
      <h2>${tr('🏷 类型和项目')}</h2>
      <p class="muted">${tr('在这里给类型或项目改名、删除，会同时改到所有论文上。改成已有的名字就会合并成一个。单篇论文的分类在论文库里点 🏷，或者在阅读页的「信息」里改。')}</p>
      <div class="grid2 lblgrid">${[['tags', tr('类型')], ['projects', tr('项目')]].map(([field, title]) => {
        const counts = {};
        Object.values(store.state.papers).forEach(p => p[field].forEach(t => { counts[t] = (counts[t] || 0) + 1; }));
        const names = Object.keys(counts).sort((a, b) => a.localeCompare(b));
        return `<div><h3>${title}</h3>${names.map(n => `<div class="lblrow"><span class="name">${field === 'projects' ? '📁 ' : ''}${esc(n)} <span class="muted">${tr('{n} 篇', { n: counts[n] })}</span></span><button class="btn sm ghost" data-lbl="rename" data-field="${field}" data-name="${esc(n)}">${tr('改名')}</button><button class="btn sm ghost danger" data-lbl="delete" data-field="${field}" data-name="${esc(n)}">${tr('删除')}</button></div>`).join('') || `<p class="muted small">${tr('还没有')}</p>`}</div>`;
      }).join('')}</div>
    </section>
    <section class="card">
      <h2>${tr('🖍 批注颜色')}</h2>
      <p class="muted">${tr('4 种高亮色的名字和颜色，以及评论、问题、生词的颜色，都可以自己改。')}</p>
      <div class="hlrow">${c.highlightColors.map((h, i) => `<span class="hlbtn" style="--c:${h.color};--ink:${inkOn(h.color)}">${esc(tr(h.label))}<kbd>${i + 1}</kbd></span>`).join('')}
        <span class="selbtn" style="--c:${ANN_TYPES.comment.color}">${tr('💬 评论')}</span><span class="selbtn" style="--c:${ANN_TYPES.question.color}">${tr('❓ 问题')}</span><span class="selbtn" style="--c:${ANN_TYPES.word.color}">${tr('译 生词')}</span></div>
      <button class="btn primary" data-act="editcolors">⚙ ${tr('修改颜色和含义')}</button>
    </section>
    <section class="card">
      <h2>${tr('💾 数据与备份')}</h2>
      <p class="muted">${tr('所有批注、笔记和统计都保存在运行服务的电脑上的 {file}，每天自动备份一份到旁边的 <code>backups/</code> 文件夹（保留 30 天）。PDF 文件本身不会被修改。', { file: `<code>${esc(store.state.dataFile || 'data/db.json')}</code>` })}</p>
      <a class="btn" href="/api/export" download>${tr('导出完整备份（JSON）')}</a>
    </section>
    ${store.state.packaged && store.state.isLocal ? `
    <section class="card">
      <h2>${tr('⏻ 退出')}</h2>
      <p class="muted">${tr('读论文在后台运行，关掉浏览器它也还开着，iPad 随时能连。不用的时候可以在这里退出，下次双击「读论文」图标再打开。')}</p>
      <button class="btn" data-act="quit">${tr('退出读论文')}</button>
    </section>` : ''}
  </div>`;
  main.onclick = async e => {
    const lb = e.target.closest('[data-lbl]');
    if (lb) {
      const { field, name } = lb.dataset;
      if (lb.dataset.lbl === 'rename') {
        const to = prompt(tr('把「{x}」改成：', { x: name }), name)?.trim();
        if (!to || to === name) return;
        const r = await api.label(field, name, to);
        toast(tr('已修改 {n} 篇', { n: r.changed }));
      } else {
        if (!confirm(tr('从所有论文里去掉「{x}」？论文本身不会被删除。', { x: name }))) return;
        const r = await api.label(field, name, '');
        toast(tr('已修改 {n} 篇', { n: r.changed }));
      }
      return viewSettings();
    }
    const cp = e.target.closest('[data-copy]');
    if (cp) { await navigator.clipboard?.writeText(cp.dataset.copy).catch(() => {}); toast(tr('已复制')); }
    const act = e.target.closest('[data-act]')?.dataset.act;
    const saveFolders = async (folders, uploadDir) => {
      folders = [...new Set(folders.map(x => x.trim()).filter(Boolean))];
      await api.config({ folders, uploadDir });
      const r = await api.scan();
      toast(tr('已保存。') + tr('扫描完成：共 {total} 篇，新增 {added} 篇', r));
      viewSettings();
    };
    const pick = async prompt => {
      const r = await api.pickFolder(prompt).catch(e => { toast(e.message); return null; });
      if (r?.unsupported) { $('.advfolders', main).open = true; toast(tr('这台电脑上没法弹出选择窗口，请在下面手动输入路径')); }
      return r?.dir || null;
    };
    const rm = e.target.closest('[data-rmfolder]');
    if (rm) return saveFolders(c.folders.filter(x => x !== rm.dataset.rmfolder), c.uploadDir);
    if (act === 'savefolders') return saveFolders($('.cfg-folders', main).value.split('\n'), $('.cfg-upload', main).value.trim() || c.uploadDir);
    if (act === 'scan') { const r = await api.scan(); toast(tr('扫描完成：共 {total} 篇，新增 {added} 篇', r)); }
    if (act === 'pickupload') {
      const dir = await pick(tr('选择存放论文的文件夹'));
      if (dir) return saveFolders([dir, ...c.folders], dir); // 原来的文件夹继续扫描，不想要可以点「不再扫描」
    }
    if (act === 'addfolder') {
      const dir = await pick(tr('选择要扫描的文件夹'));
      if (dir) return saveFolders([...c.folders, dir], c.uploadDir);
    }
    if (act === 'reveal') { const r = await api.reveal().catch(e => toast(e.message)); if (r) toast(tr('已打开：{dir}。把 PDF 放进去后点「重新扫描」', { dir: r.dir })); }
    if (act === 'quit' && confirm(tr('退出读论文？iPad 上也会暂时连不上，下次双击图标再打开。'))) {
      await api.quit().catch(() => {});
      document.body.innerHTML = tr('<div class="empty" style="margin-top:20vh">读论文已经退出，可以关掉这个页面了。<br>下次双击「读论文」图标就能再打开。</div>');
    }
    if (act === 'editcolors' && await editHlColors()) viewSettings();
  };
  cleanup = () => { main.onclick = null; };
}

// 导航栏「生词」上的数字：今天要复习几个
function updateWordBadge() {
  const a = document.querySelector('.nav a[href="#/words"]');
  if (!a || !store.state) return;
  const n = dueCounts().todo;
  let b = a.querySelector('.navbadge');
  if (!b) { b = document.createElement('i'); b.className = 'navbadge'; a.appendChild(b); }
  b.textContent = n > 99 ? '99+' : n;
  b.hidden = !n;
}

// ================================================================ 快捷键
const KEY_HELP = () => [
  [tr('全局'), [
    ['?', tr('显示这个快捷键列表')],
    ['/', tr('搜索论文库')],
    ['⌥ 1 – 5', tr('总览 / 论文库 / 批注汇总 / 生词 / 设置')],
    ['空格 · 1 – 4 · P', tr('生词复习：显示意思 · 打分 · 朗读')],
    ['⌘/Ctrl Z', tr('撤销刚才的删除')],
  ]],
  [tr('阅读：选中文字后'), [
    ['1 – 4', tr('用 4 种颜色高亮')],
    ['C', tr('评论')], ['Q', tr('问题')], ['W', tr('生词（写翻译）')],
  ]],
  [tr('阅读：点开一条批注后'), [
    ['Delete / ⌫', tr('删除（可以撤销）')],
    ['1 – 4 · C · Q · W', tr('改成别的颜色或类型')],
    ['Enter / E', tr('编辑内容')],
    ['R', tr('问题：标记已解决 / 未解决')],
    ['Esc', tr('关闭')],
    ['⌘/Ctrl Enter', tr('写完后关闭')],
  ]],
  [tr('阅读：翻页和视图'), [
    ['← →', tr('上一页 / 下一页')],
    ['Home / End', tr('第一页 / 最后一页')],
    ['G', tr('跳到第几页')],
    ['+ / −', tr('放大 / 缩小')],
    ['0', tr('适应宽度')],
    ['S', tr('显示 / 隐藏侧边栏')],
    ['T', tr('一直显示所有生词翻译')],
  ]],
  [tr('论文库'), [
    ['U', tr('上传 PDF')],
    ['⌘/Ctrl A', tr('全选')],
    ['Delete / ⌫', tr('移除选中的论文')],
    ['Esc', tr('取消选择')],
  ]],
];
export function showShortcuts() {
  if (document.querySelector('.modal.keyhelp')) return;
  const box = document.createElement('div');
  box.className = 'modal keyhelp';
  box.innerHTML = `<div class="modalcard" style="width:min(720px,100%)">
    <div class="modalhead"><b>⌨ ${tr('键盘快捷键')}</b><span class="muted"></span><button class="btn ghost icon sm" data-x>×</button></div>
    <div class="keys">${KEY_HELP().map(([h, rows]) => `<h3>${h}</h3>${rows.map(([k, d]) => `<div><span>${d}</span><kbd>${k}</kbd></div>`).join('')}`).join('')}</div>
  </div>`;
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  box.onclick = e => { if (e.target === box || e.target.closest('[data-x]')) close(); };
  document.body.appendChild(box);
}
function onGlobalKey(e) {
  if (document.querySelector('.modal')) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if (typing) { if (k === 'Escape' && e.target.matches('.search')) e.target.blur(); return; }
  if (k === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey) { undoLast().then(done => done && e.preventDefault()); e.preventDefault(); return; }
  if (e.altKey && /^Digit[1-5]$/.test(e.code)) { e.preventDefault(); location.hash = ['#/', '#/library', '#/notes', '#/words', '#/settings'][Number(e.code.slice(5)) - 1]; return; }
  if (k === '?') { e.preventDefault(); showShortcuts(); return; }
  if (document.body.classList.contains('in-reader')) return; // 阅读器里的其它键由 reader.js 处理
  if (libKeys) { libKeys(e, k); if (e.defaultPrevented) return; }
  if (k === '/' && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    location.hash = '#/library';
    setTimeout(() => $('.search', main)?.focus(), 80);
  }
}

// ================================================================ 启动
async function start() {
  document.querySelectorAll('[data-i18n]').forEach(e => { e.textContent = tr(e.textContent.trim()); });
  document.title = tr('读论文');
  // 右上角的中 / EN 切换
  const lang = document.createElement('div');
  lang.className = 'langbtn';
  lang.title = 'Language / 语言';
  lang.innerHTML = [['zh', '中'], ['en', 'EN']].map(([k, v]) => `<button data-lang="${k}" class="${LANG === k ? 'on' : ''}">${v}</button>`).join('');
  lang.onclick = e => { const b = e.target.closest('[data-lang]'); if (b && b.dataset.lang !== LANG) setLang(b.dataset.lang); };
  document.body.appendChild(lang);
  document.addEventListener('keydown', onGlobalKey);
  const kb = document.createElement('button');
  kb.className = 'navkeys';
  kb.innerHTML = `⌨ ${tr('键盘快捷键')} <kbd>?</kbd>`;
  kb.onclick = showShortcuts;
  $('.nav').appendChild(kb);
  try { await Promise.all([api.load(), api.loadVocab()]); }
  catch (e) { main.innerHTML = `<div class="empty">${tr('连不上服务器：')}${esc(e.message)}<br>${tr('请确认电脑上的服务正在运行。')}</div>`; return; }
  window.addEventListener('hashchange', route);
  route();
  // 回到这个页面时同步一下（比如刚在 iPad 上做了批注）
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    const inReader = document.body.classList.contains('in-reader');
    const focused = document.activeElement?.matches?.('input, textarea');
    if (focused) return;
    await api.load().catch(() => {});
    if (!inReader) route();
  });
}
start();
