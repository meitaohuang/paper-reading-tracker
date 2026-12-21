// PDF 阅读器：多色高亮 / 评论 / 问题 / 进度 / 阅读计时
import * as pdfjsLib from '/vendor/pdfjs/legacy/build/pdf.mjs';
import { tr } from './i18n.js';
import { pickClassify, editHlColors } from './classify.js';
import { wordStatus } from './words.js';
import { api, store, esc, STATUS, annsOf, progressOf, fmtMin, toast, toastUndo, inkOn, debounce, allTags, allProjects, norm, cleanWord } from './api.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/legacy/build/pdf.worker.mjs';

export const TYPE_DEFAULTS = { comment: '#257de0', question: '#e5484d', word: '#0e9384', sticky: '#d58a00' };
const typeColor = k => store.state.config.typeColors?.[k] || TYPE_DEFAULTS[k];
export const ANN_TYPES = {
  comment: { label: tr('评论'), get color() { return typeColor('comment'); }, icon: '💬' },
  question: { label: tr('问题'), get color() { return typeColor('question'); }, icon: '❓' },
  word: { label: tr('生词'), get color() { return typeColor('word'); }, icon: tr('译') },
  sticky: { label: tr('便签'), get color() { return typeColor('sticky'); }, icon: '📝' },
};
export const hlColors = () => store.state.config.highlightColors;
// 没有对应原文位置的批注（在「批注汇总」里直接添加的）放在那一页的顶部
const rectsOf = a => (a.rects?.length ? a.rects : [{ page: a.page || 1, x: 0.06, y: 0.03, w: 0, h: 0 }]);
export const colorOf = a => (a.type === 'highlight' ? hlColors().find(c => c.key === a.color)?.color || '#f7d046' : ANN_TYPES[a.type].color);
export const labelOf = a => (a.type === 'highlight' ? `${tr('高亮 ·')} ${tr(hlColors().find(c => c.key === a.color)?.label || '')}` : ANN_TYPES[a.type].label);

const NOTE_FIELDS = [
  ['problem', tr('要解决什么问题？')],
  ['method', tr('核心方法 / 创新点')],
  ['results', tr('实验与结论')],
  ['limits', tr('局限 / 可以改进的地方')],
  ['takeaways', tr('对我的启发（和我的项目有什么关系）')],
  ['vocab', tr('生词 / 术语')],
];

export async function openReader(root, paperId, { annId } = {}) {
  const paper = store.state.papers[paperId];
  if (!paper) { root.innerHTML = `<div class="empty">${tr('找不到这篇论文。')}<a href="#/library">${tr('返回论文库')}</a></div>`; return () => {}; }

  const wide = () => window.innerWidth >= 1100;
  let sideOpen = wide();
  let sideTab = annId ? 'anns' : (localStorage.getItem('pr-side-tab') || 'anns');
  let annFilter = 'all';

  root.innerHTML = `
  <div class="reader">
    <header class="rbar">
      <a class="btn ghost icon" href="#/library" title="${tr('返回论文库')}">←</a>
      <div class="rtitle" title="${esc(paper.title)}">${esc(paper.title)}</div>
      <div class="rtools">
        <span class="pageinfo"><input class="pageinput" inputmode="numeric" value="1"> / <span class="pagecount">…</span></span>
        <button class="btn ghost icon" data-act="zoomout" title="${tr('缩小')}">−</button>
        <button class="btn ghost zoomlabel" data-act="fit" title="${tr('适应宽度')}">100%</button>
        <button class="btn ghost icon" data-act="zoomin" title="${tr('放大')}">+</button>
        <select class="statussel">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <button class="btn ghost transtoggle" data-act="trans" title="${tr('一直显示所有生词翻译（关闭时鼠标放到生词上才显示）')}">${tr('译')}</button>
        <button class="btn ghost stickytool" data-act="sticky" title="${tr('点击后，在页面任意位置放置便签')}">${tr('📝 便签')}</button>
        <button class="btn ghost" data-act="side" title="${tr('侧边栏')}">${tr('☰ 批注')}</button>
      </div>
    </header>
    <div class="rbody">
      <div class="viewer"><div class="pages"></div><div class="loading">${tr('正在打开 PDF…')}</div></div>
      <aside class="rside">
        <div class="tabs">
          <button data-tab="anns">${tr('批注')}</button><button data-tab="notes">${tr('笔记')}</button><button data-tab="info">${tr('信息')}</button>
        </div>
        <div class="sidebody"></div>
      </aside>
    </div>
    <div class="donebanner hidden">${tr('已经读到最后一页了')} <button class="btn primary sm" data-act="markdone">${tr('标记为已读')}</button> <button class="btn ghost sm" data-act="closebanner">×</button></div>
  </div>`;

  const el = sel => root.querySelector(sel);
  const viewer = el('.viewer'), pagesEl = el('.pages'), side = el('.rside'), sideBody = el('.sidebody');
  const readerEl = el('.reader');
  const selbar = document.createElement('div');
  selbar.className = 'selbar hidden';
  const pop = document.createElement('div');
  pop.className = 'annpop hidden';
  document.body.append(selbar, pop);

  const cleanups = [() => selbar.remove(), () => pop.remove()];
  const on = (target, ev, fn, opts) => { target.addEventListener(ev, fn, opts); cleanups.push(() => target.removeEventListener(ev, fn, opts)); };

  // ------------------------------------------------------------ 打开 PDF
  let doc;
  try {
    doc = await pdfjsLib.getDocument({
      url: `/api/papers/${paperId}/pdf`,
      isEvalSupported: false,
      cMapUrl: '/vendor/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
    }).promise;
  } catch (e) {
    el('.loading').textContent = `${tr('打不开这个 PDF：')}${e.message}${tr('（文件可能被移动或删除，可以回到论文库重新扫描）')}`;
    return () => cleanups.forEach(f => f());
  }
  el('.loading').remove();
  const N = doc.numPages;
  el('.pagecount').textContent = N;

  const pages = []; // { num, page, base:{w,h}, el, canvas, hl, tl, rendered, task }
  for (let i = 1; i <= N; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const div = document.createElement('div');
    div.className = 'page';
    div.dataset.page = i;
    div.innerHTML = `<canvas></canvas><div class="hl-layer"></div><div class="textLayer"></div><div class="mk-layer"></div><div class="pagenum">${i}</div>`;
    pagesEl.appendChild(div);
    pages.push({ num: i, page, base: { w: vp.width, h: vp.height }, el: div, canvas: div.querySelector('canvas'), hl: div.querySelector('.hl-layer'), tl: div.querySelector('.textLayer'), mk: div.querySelector('.mk-layer'), rendered: false, task: null });
  }

  // 首次打开：状态 → 在读
  const patch = {};
  if (paper.numPages !== N) patch.numPages = N;
  if (paper.status === 'unread') patch.status = 'reading';
  patch.openedAt = new Date().toISOString();
  api.updatePaper(paperId, patch).catch(() => {});

  // ------------------------------------------------------------ 缩放与渲染
  const maxBaseW = Math.max(...pages.map(p => p.base.w));
  let zoomMode = localStorage.getItem('pr-zoom') || 'fit';
  let scale = 1;
  const fitScale = () => Math.max(0.4, Math.min(3, (viewer.clientWidth - (window.innerWidth < 700 ? 12 : 48)) / maxBaseW));

  function currentAnchor() {
    const top = viewer.scrollTop;
    for (const p of pages) {
      const t = p.el.offsetTop, h = p.el.offsetHeight;
      if (t + h > top) return { num: p.num, frac: Math.max(0, (top - t) / h) };
    }
    return { num: 1, frac: 0 };
  }
  function scrollToAnchor({ num, frac }) {
    const p = pages[num - 1];
    if (p) viewer.scrollTop = p.el.offsetTop + frac * p.el.offsetHeight;
  }

  function layout(newScale, anchor = currentAnchor()) {
    scale = newScale;
    for (const p of pages) {
      p.task?.cancel();
      p.task = null;
      p.rendered = false;
      p.el.style.width = `${p.base.w * scale}px`;
      p.el.style.height = `${p.base.h * scale}px`;
      p.el.style.setProperty('--scale-factor', scale);
      p.canvas.width = p.canvas.height = 0;
      p.tl.innerHTML = '';
    }
    el('.zoomlabel').textContent = `${Math.round(scale * 100)}%`;
    scrollToAnchor(anchor);
    queueRender();
  }

  function setZoom(mode) {
    zoomMode = mode;
    localStorage.setItem('pr-zoom', mode);
    layout(mode === 'fit' ? fitScale() : Number(mode));
  }

  const MAX_RENDERED = 10;
  const renderedOrder = [];
  async function renderPage(p) {
    if (p.rendered) return;
    p.rendered = true;
    const vp = p.page.getViewport({ scale });
    // iPad Safari 单个 canvas 像素上限约 16M，超过就降低清晰度
    let dpr = window.devicePixelRatio || 1;
    while (vp.width * vp.height * dpr * dpr > 14e6 && dpr > 1) dpr -= 0.25;
    const c = p.canvas;
    c.width = Math.floor(vp.width * dpr);
    c.height = Math.floor(vp.height * dpr);
    c.style.width = `${vp.width}px`;
    c.style.height = `${vp.height}px`;
    const myScale = scale;
    p.task = p.page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null });
    try { await p.task.promise; } catch { return; }
    if (myScale !== scale) return;
    p.tl.innerHTML = '';
    const tl = new pdfjsLib.TextLayer({ textContentSource: p.page.streamTextContent(), container: p.tl, viewport: vp });
    try { await tl.render(); } catch { return; }
    const end = document.createElement('div');
    end.className = 'endOfContent';
    p.tl.appendChild(end);
    // 释放离得远的页面，节省 iPad 内存
    renderedOrder.push(p);
    while (renderedOrder.length > MAX_RENDERED) {
      const cur = currentAnchor().num;
      renderedOrder.sort((a, b) => Math.abs(b.num - cur) - Math.abs(a.num - cur));
      const far = renderedOrder.shift();
      if (Math.abs(far.num - cur) <= 2) { renderedOrder.push(far); break; }
      far.rendered = false; far.canvas.width = far.canvas.height = 0; far.tl.innerHTML = '';
    }
  }

  let renderQueued = false;
  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      const top = viewer.scrollTop - viewer.clientHeight, bottom = viewer.scrollTop + viewer.clientHeight * 2;
      for (const p of pages) {
        const t = p.el.offsetTop;
        if (t + p.el.offsetHeight > top && t < bottom) renderPage(p);
      }
    });
  }

  // ------------------------------------------------------------ 进度与计时
  let curPage = 1;
  let maxPage = paper.maxPage || 0;
  const saveProgress = debounce(() => api.updatePaper(paperId, { lastPage: curPage, maxPage }).catch(() => {}), 1500);
  let bannerShown = false;
  function onScroll() {
    queueRender();
    lastActive = Date.now();
    hideSelbarIfNoSelection();
    const probe = viewer.scrollTop + viewer.clientHeight * 0.35;
    let n = 1;
    for (const p of pages) { if (p.el.offsetTop <= probe) n = p.num; else break; }
    if (n !== curPage) {
      curPage = n;
      el('.pageinput').value = n;
    }
    const seen = viewer.scrollTop + viewer.clientHeight >= viewer.scrollHeight - 40 ? N : n;
    if (seen > maxPage) {
      maxPage = seen;
      if (maxPage >= N && store.state.papers[paperId].status !== 'done' && !bannerShown) {
        bannerShown = true;
        el('.donebanner').classList.remove('hidden');
      }
    }
    saveProgress();
  }
  on(viewer, 'scroll', onScroll, { passive: true });

  let lastActive = Date.now(), pendingSeconds = 0;
  const markActive = () => { lastActive = Date.now(); };
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel']) on(window, ev, markActive, { passive: true });
  const TICK = 15;
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastActive < 3 * 60 * 1000) pendingSeconds += TICK;
    if (pendingSeconds >= 60) { api.activity(paperId, pendingSeconds); pendingSeconds = 0; }
  }, TICK * 1000);
  cleanups.push(() => { clearInterval(timer); api.activity(paperId, pendingSeconds); saveProgress.flush(); });
  on(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') { api.activity(paperId, pendingSeconds); pendingSeconds = 0; saveProgress.flush(); } });

  // ------------------------------------------------------------ 批注绘制
  let stickyMode = false;
  function drawAnns() {
    for (const p of pages) { p.hl.innerHTML = ''; p.mk.innerHTML = ''; }
    const anns = annsOf(paperId);
    for (const a of anns) {
      const color = colorOf(a);
      let markerDone = false;
      for (const r of rectsOf(a)) {
        const p = pages[r.page - 1];
        if (!p) continue;
        if (a.type === 'sticky') {
          const m = document.createElement('button');
          m.className = 'sticky-pin';
          m.dataset.ann = a.id;
          m.style.left = `${r.x * 100}%`;
          m.style.top = `${r.y * 100}%`;
          m.style.setProperty('--c', color);
          m.textContent = '📝';
          m.title = a.note || tr('空白便签');
          p.mk.appendChild(m);
          break;
        }
        const d = document.createElement('div');
        d.className = `hl hl-${a.type}${a.type === 'question' && a.resolved ? ' resolved' : ''}${a.type === 'word' && wordStatus(norm(a.text)) === 'mastered' ? ' mastered' : ''}`;
        d.dataset.ann = a.id;
        Object.assign(d.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
        d.style.setProperty('--c', color);
        p.hl.appendChild(d);
        if (a.type === 'word' && !markerDone) {
          markerDone = true;
          if (a.note.trim()) {
            const t = document.createElement('div');
            t.className = 'trans';
            t.dataset.ann = a.id;
            t.textContent = a.note.trim();
            t.style.left = `${r.x * 100}%`;
            t.style.bottom = `${(1 - r.y) * 100}%`;
            t.style.fontSize = `calc(var(--scale-factor) * ${Math.max(6.5, r.h * p.base.h * 0.78).toFixed(2)}px)`;
            p.mk.appendChild(t);
          }
        }
        if (!markerDone && (a.type !== 'highlight' || a.note)) {
          markerDone = true;
          const m = document.createElement('button');
          m.className = `marker mk-${a.type}${a.resolved ? ' resolved' : ''}`;
          m.dataset.ann = a.id;
          m.style.top = `${r.y * 100}%`;
          m.style.setProperty('--c', color);
          m.textContent = a.type === 'question' ? (a.resolved ? '✓' : '?') : a.type === 'comment' ? '💬' : '✎';
          m.title = a.note || labelOf(a);
          p.mk.appendChild(m);
        }
      }
    }
  }

  // 生词和英语词汇本的关系
  // 生词复习状态：和「生词」页联动
  function wordReviewHtml(a) {
    const key = norm(a.text), st = wordStatus(key), w = store.state.words?.[key];
    const label = { new: tr('新词，还没复习'), due: tr('今天该复习了'), learning: tr('学习中 · 下次 {d}', { d: w?.due?.slice(5).replace('-', '/') || '' }), mastered: tr('已掌握') }[st];
    return `<div class="wordrev"><span class="wstat ${st}">📖 ${label}</span>
      <button class="btn ghost sm" data-act="master" data-v="${st === 'mastered' ? 0 : 1}">${st === 'mastered' ? tr('取消掌握') : tr('✓ 已掌握')}</button>
      <a class="btn ghost sm" href="#/words">${tr('生词页 →')}</a></div>`;
  }
  function vocabStatus(a) {
    if (!store.vocabAvailable) return '';
    const v = store.vocab[norm(a.text)];
    if (v) return `<div class="vocabstat in">${tr('📘 词汇本已收录（')}${esc(v.where)}）：${esc(v.zh)}</div>`;
    return `<div class="vocabstat add">${a.note.trim() ? tr('➕ 已自动加入词汇本「论文生词」') : tr('写好翻译后，会自动加入英语词汇本')}</div>`;
  }

  // 取选中文字所在的那句话（加入词汇本时作为例句）
  function contextOf(range) {
    let node = range.startContainer, off = range.startOffset;
    const el = node.nodeType === 1 ? node : node.parentElement;
    const tl = el?.closest('.textLayer');
    if (!tl) return '';
    if (node.nodeType === 1) {
      const w = document.createTreeWalker(node.childNodes[off] || node, NodeFilter.SHOW_TEXT);
      node = w.nextNode(); off = 0;
      if (!node) return '';
    }
    let text = '', pos = -1;
    const walker = document.createTreeWalker(tl, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === 1) { if (n.tagName === 'BR') text += ' '; continue; }
      if (n === node) pos = text.length + off;
      text += n.textContent;
    }
    if (pos < 0) return '';
    const before = text.slice(Math.max(0, pos - 280), pos);
    const m = before.match(/.*[.!?]\s+(?=\S)/s);
    let start = m ? pos - before.length + m[0].length : Math.max(0, pos - 280);
    const afterText = text.slice(pos, pos + 320);
    const e = afterText.search(/[.!?](\s|$)/);
    const end = e >= 0 ? pos + e + 1 : pos + afterText.length;
    let s = text.slice(start, end).replace(/(\p{L})-\s+(\p{L})/gu, '$1$2').replace(/\s+/g, ' ').trim();
    if (!m && start > 0) s = '…' + s;
    if (e < 0) s += '…';
    return s.length > 400 ? s.slice(0, 400) + '…' : s;
  }

  // ------------------------------------------------------------ 选择文字 → 工具条
  let pending = null; // { text, rects }

  function collectRects(range) {
    const out = [];
    const boxes = pages.filter(p => p.rendered).map(p => ({ p, b: p.el.getBoundingClientRect() }));
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hit = boxes.find(({ b }) => cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom);
      if (!hit) continue;
      const { b, p } = hit;
      const n = { page: p.num, x: (r.left - b.left) / b.width, y: (r.top - b.top) / b.height, w: r.width / b.width, h: r.height / b.height };
      if (n.h > 0.08 || (n.w > 0.97 && n.h > 0.03)) continue; // 过滤 PDF.js 的辅助元素
      out.push(n);
    }
    // 同一行的矩形合并
    out.sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
    const merged = [];
    for (const r of out) {
      const last = merged[merged.length - 1];
      if (last && last.page === r.page && Math.abs((last.y + last.h / 2) - (r.y + r.h / 2)) < Math.min(last.h, r.h) * 0.6 && r.x <= last.x + last.w + 0.02) {
        const x1 = Math.min(last.x, r.x), y1 = Math.min(last.y, r.y);
        const x2 = Math.max(last.x + last.w, r.x + r.w), y2 = Math.max(last.y + last.h, r.y + r.h);
        Object.assign(last, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      } else merged.push({ ...r });
    }
    const round = v => Math.round(v * 1e5) / 1e5;
    return merged.map(r => ({ page: r.page, x: round(r.x), y: round(r.y), w: round(r.w), h: round(r.h) }));
  }

  function selbarHtml() {
    return `
      ${hlColors().map((c, i) => `<button class="hlbtn" data-hl="${c.key}" style="--c:${c.color};--ink:${inkOn(c.color)}" title="${esc(tr(c.label))}（${i + 1}）">${esc(tr(c.label))}<kbd>${i + 1}</kbd></button>`).join('')}
      <button class="hlgear" data-act="hlcfg" title="${tr('修改高亮颜色和含义')}">⚙</button>
      <span class="sep"></span>
      <button class="selbtn" data-new="comment" style="--c:${ANN_TYPES.comment.color}">${tr('💬 评论')}</button>
      <button class="selbtn" data-new="question" style="--c:${ANN_TYPES.question.color}">${tr('❓ 问题')}</button>
      <button class="selbtn" data-new="word" style="--c:${ANN_TYPES.word.color}">${tr('译 生词')}</button>`;
  }

  const onSelChange = debounce(() => {
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) { if (!selbar.contains(document.activeElement)) hideSelbar(); return; }
    const range = sel.getRangeAt(0);
    if (!pagesEl.contains(range.commonAncestorContainer)) return;
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (!text) return;
    const rects = collectRects(range);
    if (!rects.length) return;
    pending = { text, rects, context: contextOf(range) };
    hidePop();
    selbar.innerHTML = selbarHtml();
    selbar.classList.remove('hidden');
    const cr = [...range.getClientRects()].filter(r => r.width > 1);
    const last = cr[cr.length - 1] || range.getBoundingClientRect();
    const first = cr[0] || last;
    const bw = selbar.offsetWidth, bh = selbar.offsetHeight;
    // 放在选区下方（iPad 自带的“拷贝”菜单在上方）
    let top = last.bottom + 12;
    if (top + bh > window.innerHeight - 8) top = Math.max(8, first.top - bh - 12);
    let left = Math.min(Math.max(8, last.right - bw / 2), window.innerWidth - bw - 8);
    selbar.style.top = `${top}px`;
    selbar.style.left = `${left}px`;
  }, 220);
  on(document, 'selectionchange', onSelChange);

  function hideSelbar() { selbar.classList.add('hidden'); pending = null; }
  function hideSelbarIfNoSelection() { const s = window.getSelection(); if (!s || s.isCollapsed) hideSelbar(); }

  // 防止点工具条时丢失选区
  on(selbar, 'pointerdown', e => e.preventDefault());
  on(selbar, 'mousedown', e => e.preventDefault());
  on(selbar, 'click', async e => {
    const b = e.target.closest('button');
    if (b?.dataset.act === 'hlcfg') { window.getSelection().removeAllRanges(); pending = null; hideSelbar(); editHlColors(); return; }
    if (!b || !pending) return;
    const base = { paperId, text: pending.text, rects: pending.rects, page: pending.rects[0].page };
    const ctx = pending.context;
    if (b.dataset.hl) {
      await createAnn({ ...base, type: 'highlight', color: b.dataset.hl });
    } else if (b.dataset.new) {
      const extra = {};
      if (b.dataset.new === 'word') {
        base.text = cleanWord(base.text);
        extra.context = ctx;
        // 自动填翻译：先找以前在论文里写过的翻译，再找英语词汇本里的意思
        const key = norm(base.text);
        const prev = Object.values(store.state.annotations).filter(x => x.type === 'word' && x.note && norm(x.text) === key).sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0];
        if (prev) extra.note = prev.note;
        else if (store.vocab[key]) extra.note = store.vocab[key].zh;
      }
      const a = await createAnn({ ...base, ...extra, type: b.dataset.new });
      openPop(a.id, { focus: true });
    }
  });

  async function createAnn(a) {
    window.getSelection().removeAllRanges();
    hideSelbar();
    return api.createAnn(a);
  }

  function setStickyMode(on) {
    stickyMode = on;
    readerEl.classList.toggle('placing-sticky', on);
    el('.stickytool').classList.toggle('on', on);
    el('.stickytool').textContent = on ? tr('在页面上点一下…') : tr('📝 便签');
    if (on) { hidePop(); hideSelbar(); window.getSelection()?.removeAllRanges(); }
  }

  // 键盘快捷键（按 ? 查看全部）
  const keyOf = e => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
  on(document, 'keydown', e => {
    if (document.querySelector('.modal')) return;
    const k = keyOf(e);
    // 正在输入：只处理 Esc（收起弹窗）和 ⌘/Ctrl+回车（完成）
    if (e.target.closest('input, textarea, select')) {
      if (pop.contains(e.target) && (k === 'Escape' || (k === 'Enter' && (e.metaKey || e.ctrlKey)))) { e.preventDefault(); e.target.blur(); hidePop(); }
      else if (k === 'Escape') e.target.blur();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const colors = hlColors();
    const typeKeys = { c: 'comment', q: 'question', w: 'word' };
    // 1) 选中了文字：1-4 高亮，C 评论，Q 问题，W 生词
    if (pending && !selbar.classList.contains('hidden')) {
      const i = Number(k) - 1;
      if (colors[i]) { e.preventDefault(); selbar.querySelector(`[data-hl="${colors[i].key}"]`).click(); return; }
      if (typeKeys[k]) { e.preventDefault(); selbar.querySelector(`[data-new="${typeKeys[k]}"]`).click(); return; }
    }
    // 2) 打开了一条批注：Delete 删除，1-4/C/Q/W 改类型，R 已解决，Enter 编辑
    if (popAnn) {
      const a = store.state.annotations[popAnn];
      const i = Number(k) - 1;
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); return removeAnn(popAnn); }
      if (a?.type !== 'sticky' && colors[i]) { e.preventDefault(); return pop.querySelector(`[data-set-hl="${colors[i].key}"]`)?.click(); }
      if (a?.type !== 'sticky' && typeKeys[k]) { e.preventDefault(); return pop.querySelector(`[data-set-type="${typeKeys[k]}"]`)?.click(); }
      if (k === 'r' && a?.type === 'question') { e.preventDefault(); api.updateAnn(popAnn, { resolved: !a.resolved }).then(() => { toast(a.resolved ? tr('已改回未解决') : tr('✓ 已解决')); openPop(a.id); }); return; }
      if (k === 'Enter' || k === 'e') { e.preventDefault(); const t = pop.querySelector('.popnote'); t?.focus(); t?.setSelectionRange(t.value.length, t.value.length); return; }
    }
    if (k === 'Escape') { hidePop(); hideSelbar(); setStickyMode(false); return; }
    // 3) 阅读：← → 翻页，+ - 缩放，0 适应宽度，G 跳到页码，S 侧边栏，T 常显翻译
    const cur = Number(el('.pageinput').value) || 1;
    if (k === 'ArrowRight') { e.preventDefault(); jumpToPage(cur + 1); }
    else if (k === 'ArrowLeft') { e.preventDefault(); jumpToPage(cur - 1); }
    else if (k === '+' || k === '=') { e.preventDefault(); el('[data-act="zoomin"]').click(); }
    else if (k === '-' || k === '_') { e.preventDefault(); el('[data-act="zoomout"]').click(); }
    else if (k === '0') { e.preventDefault(); setZoom('fit'); }
    else if (k === 'g') { e.preventDefault(); el('.pageinput').focus(); }
    else if (k === 's') { e.preventDefault(); setSide(!sideOpen); }
    else if (k === 't') { e.preventDefault(); setTrans(!showTrans); }
    else if (k === 'Home') { e.preventDefault(); jumpToPage(1); }
    else if (k === 'End') { e.preventDefault(); jumpToPage(N); }
  });

  // 删除批注：不弹确认框，改成可以撤销（提示条上的「撤销」或 ⌘/Ctrl+Z）
  async function removeAnn(id) {
    const a = store.state.annotations[id];
    if (!a) return;
    if (popAnn === id) { popAnn = null; pop.classList.add('hidden'); }
    await api.deleteAnn(id);
    const { id: _, createdAt, updatedAt, ...copy } = a;
    toastUndo(tr('已删除批注'), () => api.createAnn(copy));
  }

  // 文本层的选择优化（避免选中整页）
  on(pagesEl, 'pointerdown', e => {
    const tl = e.target.closest('.textLayer');
    if (tl) tl.classList.add('selecting');
  });
  on(document, 'pointerup', () => pagesEl.querySelectorAll('.textLayer.selecting').forEach(t => t.classList.remove('selecting')));

  // 便签图标可以在当前页内自由拖动；松手后保存比例坐标
  let suppressStickyClick = false;
  on(pagesEl, 'pointerdown', e => {
    const pin = e.target.closest('.sticky-pin');
    if (!pin) return;
    const a = store.state.annotations[pin.dataset.ann];
    const pageEl = pin.closest('.page');
    if (!a || !pageEl) return;
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    let moved = false;
    pin.setPointerCapture?.(e.pointerId);
    const move = ev => {
      const b = pageEl.getBoundingClientRect();
      const x = Math.min(.985, Math.max(.015, (ev.clientX - b.left) / b.width));
      const y = Math.min(.985, Math.max(.015, (ev.clientY - b.top) / b.height));
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) moved = true;
      if (moved) { pin.style.left = `${x * 100}%`; pin.style.top = `${y * 100}%`; }
    };
    const up = async ev => {
      pin.removeEventListener('pointermove', move);
      pin.removeEventListener('pointerup', up);
      pin.removeEventListener('pointercancel', up);
      if (!moved) return;
      suppressStickyClick = true;
      const b = pageEl.getBoundingClientRect();
      const round = v => Math.round(v * 1e5) / 1e5;
      const x = round(Math.min(.985, Math.max(.015, (ev.clientX - b.left) / b.width)));
      const y = round(Math.min(.985, Math.max(.015, (ev.clientY - b.top) / b.height)));
      await api.updateAnn(a.id, { page: Number(pageEl.dataset.page), rects: [{ page: Number(pageEl.dataset.page), x, y, w: 0, h: 0 }] });
      setTimeout(() => { suppressStickyClick = false; }, 0);
    };
    pin.addEventListener('pointermove', move);
    pin.addEventListener('pointerup', up);
    pin.addEventListener('pointercancel', up);
  });

  // ------------------------------------------------------------ 点击已有批注
  function annAt(e, filter = () => true) {
    const pageEl = e.target.closest?.('.page');
    if (!pageEl) return null;
    const b = pageEl.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height, num = Number(pageEl.dataset.page);
    return annsOf(paperId).find(a => filter(a) && a.rects.some(r => r.page === num && x >= r.x && x <= r.x + r.w && y >= r.y - 0.002 && y <= r.y + r.h + 0.002)) || null;
  }

  // 生词翻译：平时只显示单词下面的标记，鼠标放上去（iPad 上点一下）才显示翻译
  let shownTrans = null;
  function showTransFor(id) {
    if (shownTrans === id) return;
    pagesEl.querySelectorAll('.trans.show').forEach(t => t.classList.remove('show'));
    pagesEl.querySelectorAll('.hl-word.hover').forEach(t => t.classList.remove('hover'));
    shownTrans = id;
    if (!id) return;
    pagesEl.querySelectorAll(`.trans[data-ann="${id}"]`).forEach(t => t.classList.add('show'));
    pagesEl.querySelectorAll(`.hl-word[data-ann="${id}"]`).forEach(t => t.classList.add('hover'));
  }
  let lastPointer = 'mouse', hoverRaf = 0;
  on(pagesEl, 'pointerdown', e => { lastPointer = e.pointerType; }, { passive: true });
  on(pagesEl, 'pointermove', e => {
    if (e.pointerType !== 'mouse' || hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      if (e.target.closest('.trans')) return; // 鼠标移到翻译上时保持显示
      showTransFor(annAt(e, a => a.type === 'word')?.id || null);
    });
  }, { passive: true });
  on(pagesEl, 'pointerleave', () => showTransFor(null));

  on(pagesEl, 'click', async e => {
    const m = e.target.closest('.marker, .trans, .sticky-pin');
    if (m?.classList.contains('sticky-pin') && suppressStickyClick) return;
    if (m) { openPop(m.dataset.ann); return; }
    const s = window.getSelection();
    if (s && !s.isCollapsed) return;
    if (stickyMode) {
      const pageEl = e.target.closest('.page');
      if (!pageEl) return;
      const b = pageEl.getBoundingClientRect();
      const round = v => Math.round(v * 1e5) / 1e5;
      const x = round(Math.min(.985, Math.max(.015, (e.clientX - b.left) / b.width)));
      const y = round(Math.min(.985, Math.max(.015, (e.clientY - b.top) / b.height)));
      const page = Number(pageEl.dataset.page);
      const a = await createAnn({ paperId, type: 'sticky', page, text: '', note: '', rects: [{ page, x, y, w: 0, h: 0 }] });
      setStickyMode(false);
      openPop(a.id, { focus: true });
      return;
    }
    const hit = annAt(e);
    // iPad：第一次点生词只显示翻译，再点翻译才打开编辑
    if (hit && hit.type === 'word' && lastPointer !== 'mouse' && hit.note.trim() && shownTrans !== hit.id) { hidePop(); showTransFor(hit.id); return; }
    if (lastPointer !== 'mouse') showTransFor(null);
    if (hit) openPop(hit.id);
    else hidePop();
  });

  let popAnn = null;
  function openPop(id, { focus = false } = {}) {
    const a = store.state.annotations[id];
    if (!a) return;
    popAnn = id;
    hideSelbar();
    const typeBtns = a.type === 'sticky' ? '' : `
      ${hlColors().map((c, i) => `<button class="hlbtn${a.type === 'highlight' && a.color === c.key ? ' on' : ''}" data-set-hl="${c.key}" style="--c:${c.color};--ink:${inkOn(c.color)}" title="${esc(tr(c.label))}（${i + 1}）">${esc(tr(c.label))}<kbd>${i + 1}</kbd></button>`).join('')}
      <button class="hlgear" data-act="hlcfg" title="${tr('修改高亮颜色和含义')}">⚙</button>
      <span class="sep"></span>
      <button class="chip${a.type === 'comment' ? ' on' : ''}" data-set-type="comment" style="--c:${ANN_TYPES.comment.color}">${tr('💬 评论')}</button>
      <button class="chip${a.type === 'question' ? ' on' : ''}" data-set-type="question" style="--c:${ANN_TYPES.question.color}">${tr('❓ 问题')}</button>
      <button class="chip${a.type === 'word' ? ' on' : ''}" data-set-type="word" style="--c:${ANN_TYPES.word.color}">${tr('译 生词')}</button>`;
    const isQ = a.type === 'question';
    pop.innerHTML = `
      <div class="pophead" style="--c:${colorOf(a)}"><span class="poptype">${esc(labelOf(a))}</span><span class="muted">${tr('第 {n} 页', { n: a.page })}</span><button class="btn ghost icon sm" data-act="close">×</button></div>
      ${a.text ? `<blockquote style="--c:${colorOf(a)}">${esc(a.text)}</blockquote>` : ''}
      ${a.type === 'word' ? vocabStatus(a) + wordReviewHtml(a) : ''}
      <textarea class="popnote${a.type === 'word' ? ' oneline' : ''}" rows="${a.type === 'word' ? 1 : a.type === 'sticky' ? 5 : 3}" placeholder="${isQ ? tr('写下你的问题…') : a.type === 'comment' ? tr('写下你的评论…') : a.type === 'word' ? tr('输入翻译，按回车完成') : a.type === 'sticky' ? tr('写下你的补充、联想或背景知识…') : tr('备注（可选）')}">${esc(a.note)}</textarea>
      ${isQ ? `<textarea class="popanswer" rows="2" placeholder="${tr('弄懂了？写下答案…')}">${esc(a.answer)}</textarea>
      <label class="resolve"><input type="checkbox" ${a.resolved ? 'checked' : ''}> ${tr('已解决')}</label>` : ''}
      ${typeBtns ? `<div class="poptypes">${typeBtns}</div>` : ''}
      <div class="popfoot"><button class="btn danger sm" data-act="del">${tr('删除')}</button><span class="savehint muted"></span></div>`;
    pop.classList.remove('hidden');
    positionPop(a);
    if (focus) setTimeout(() => { const t = pop.querySelector('.popnote'); t.focus(); t.select(); }, 50);
    pages.forEach(p => p.el.querySelectorAll(`[data-ann="${id}"]`).forEach(n => n.classList.add('active')));
  }
  function positionPop(a) {
    if (window.innerWidth < 700) { pop.classList.add('sheet'); pop.style.left = pop.style.top = ''; return; }
    pop.classList.remove('sheet');
    const r = rectsOf(a).at(-1);
    const p = pages[r.page - 1];
    if (!p) return;
    const b = p.el.getBoundingClientRect();
    const vb = viewer.getBoundingClientRect();
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let top = b.top + (r.y + r.h) * b.height + 10;
    if (top + ph > window.innerHeight - 10) top = Math.max(vb.top + 8, b.top + r.y * b.height - ph - 10);
    let left = b.left + (r.x + r.w / 2) * b.width - pw / 2;
    left = Math.min(Math.max(vb.left + 8, left), vb.right - pw - 8);
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
  }
  function hidePop() {
    if (!popAnn) return;
    flushPopEdits();
    pop.classList.add('hidden');
    pagesEl.querySelectorAll('.active').forEach(n => n.classList.remove('active'));
    popAnn = null;
  }
  const savePop = debounce(async () => {
    if (!popAnn) return;
    const note = pop.querySelector('.popnote')?.value ?? '';
    const answer = pop.querySelector('.popanswer')?.value;
    const a = store.state.annotations[popAnn];
    if (!a || (a.note === note && (answer === undefined || a.answer === answer))) return;
    await api.updateAnn(popAnn, answer === undefined ? { note } : { note, answer });
    const h = pop.querySelector('.savehint'); if (h) h.textContent = tr('已保存');
  }, 500);
  function flushPopEdits() { savePop.flush(); }
  on(pop, 'input', e => { if (e.target.matches('textarea')) { pop.querySelector('.savehint').textContent = '…'; savePop(); } });
  on(pop, 'keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches('.popnote.oneline')) { e.preventDefault(); hidePop(); }
  });
  on(pop, 'change', async e => {
    if (e.target.matches('.resolve input')) { await api.updateAnn(popAnn, { resolved: e.target.checked }); openPop(popAnn); }
  });
  on(pop, 'click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const id = popAnn;
    if (b.dataset.act === 'close') return hidePop();
    if (b.dataset.act === 'master') {
      const a = store.state.annotations[id];
      await api.wordState([norm(a.text)], { mastered: b.dataset.v === '1' });
      toast(b.dataset.v === '1' ? tr('已标记为掌握') : tr('已取消掌握'));
      drawAnns(); openPop(id); return;
    }
    if (b.dataset.act === 'hlcfg') { savePop.flush(); if (await editHlColors()) openPop(id); return; }
    if (b.dataset.act === 'del') return removeAnn(id);
    savePop.flush();
    if (b.dataset.setHl) { await api.updateAnn(id, { type: 'highlight', color: b.dataset.setHl }); openPop(id); }
    if (b.dataset.setType) { await api.updateAnn(id, { type: b.dataset.setType }); openPop(id, { focus: true }); }
  });
  on(document, 'pointerdown', e => {
    if (popAnn && !pop.contains(e.target) && !e.target.closest('.marker, .trans, .sticky-pin, .hl, .annitem')) {
      // 点在页面其它地方：交给 click 处理（可能是另一条批注）
      if (!e.target.closest('.page')) hidePop();
    }
  });

  // ------------------------------------------------------------ 跳转
  function jumpToAnn(id, { open = true } = {}) {
    const a = store.state.annotations[id];
    if (!a) return;
    const r = rectsOf(a)[0];
    const p = pages[r.page - 1];
    if (!p) return;
    viewer.scrollTop = p.el.offsetTop + r.y * p.el.offsetHeight - viewer.clientHeight * 0.3;
    pagesEl.querySelectorAll(`[data-ann="${id}"]`).forEach(n => { n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash'); });
    if (!wide()) setSide(false);
    if (open) setTimeout(() => openPop(id), 80);
  }
  function jumpToPage(n) {
    n = Math.min(N, Math.max(1, n | 0));
    viewer.scrollTop = pages[n - 1].el.offsetTop - 8;
  }
  on(el('.pageinput'), 'change', e => jumpToPage(Number(e.target.value)));
  on(el('.pageinput'), 'focus', e => e.target.select());

  // ------------------------------------------------------------ 侧边栏
  function setSide(open) {
    sideOpen = open;
    readerEl.classList.toggle('side-open', open);
    if (zoomMode === 'fit') requestAnimationFrame(() => layout(fitScale()));
  }

  function renderSide() {
    root.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === sideTab));
    const p = store.state.papers[paperId];
    if (sideTab === 'anns') {
      const all = annsOf(paperId).sort((a, b) => a.page - b.page || rectsOf(a)[0].y - rectsOf(b)[0].y);
      const counts = { all: all.length, highlight: 0, comment: 0, question: 0, word: 0, sticky: 0, open: 0 };
      for (const a of all) { counts[a.type]++; if (a.type === 'question' && !a.resolved) counts.open++; }
      const list = all.filter(a => annFilter === 'all' || (annFilter === 'open' ? a.type === 'question' && !a.resolved : a.type === annFilter));
      sideBody.innerHTML = `
        <div class="filters">
          ${[['all', tr('全部')], ['sticky', tr('便签')], ['highlight', tr('高亮')], ['comment', tr('评论')], ['question', tr('问题')], ['open', tr('未解决')], ['word', tr('生词')]].map(([k, v]) => `<button class="chip${annFilter === k ? ' on' : ''}" data-filter="${k}">${v} <b>${counts[k]}</b></button>`).join('')}
        </div>
        ${list.length ? '' : `<div class="empty small">${all.length ? tr('没有符合条件的批注') : tr('选中 PDF 里的文字，就可以高亮、写评论或者提问题。<br><br>电脑上还可以用快捷键：<kbd>1</kbd>-<kbd>4</kbd> 高亮，<kbd>C</kbd> 评论，<kbd>Q</kbd> 问题，<kbd>W</kbd> 生词。按 <kbd>?</kbd> 查看全部快捷键。')}</div>`}
        <div class="annlist">${list.map(a => `
          <div class="annitem${a.type === 'question' && a.resolved ? ' resolved' : ''}" data-ann="${a.id}" style="--c:${colorOf(a)}">
            <div class="annmeta"><span class="tag" style="--c:${colorOf(a)}">${a.type === 'highlight' ? '■' : ANN_TYPES[a.type].icon} ${esc(labelOf(a))}</span>${a.type === 'question' ? `<span class="qstate">${a.resolved ? tr('✓ 已解决') : tr('未解决')}</span>` : ''}<span class="muted">p.${a.page}</span></div>
            ${a.type === 'word' ? `<div class="annword"><b>${esc(a.text)}</b> <span>${esc(a.note) || tr('<i class="muted">（还没写翻译）</i>')}</span></div>` : a.type === 'sticky' ? `<div class="annnote">${esc(a.note) || tr('空白便签')}</div>` : `<div class="annquote">${esc(a.text)}</div>
            ${a.note ? `<div class="annnote">${esc(a.note)}</div>` : ''}`}
            ${a.answer ? `<div class="annanswer"><b>${tr('答：')}</b>${esc(a.answer)}</div>` : ''}
          </div>`).join('')}</div>`;
    } else if (sideTab === 'notes') {
      sideBody.innerHTML = `<div class="notes">${NOTE_FIELDS.map(([k, label]) => `
        <label>${label}<textarea data-note="${k}" rows="${k === 'vocab' ? 3 : 4}">${esc(p.notes?.[k] || '')}</textarea></label>`).join('')}
        <div class="muted small">${tr('自动保存')}</div></div>`;
      sideBody.querySelectorAll('textarea').forEach(autoGrow);
    } else {
      sideBody.innerHTML = `
        <div class="form">
          <label>${tr('标题')}<textarea data-f="title" rows="2">${esc(p.title)}</textarea></label>
          <label>${tr('作者')}<input data-f="authors" value="${esc(p.authors)}"></label>
          <div class="row2"><label>${tr('年份')}<input data-f="year" inputmode="numeric" value="${esc(p.year || '')}"></label><label>${tr('会议/期刊')}<input data-f="venue" value="${esc(p.venue)}" placeholder="CVPR / SIGCOMM…"></label></div>
          <div class="clsbox">
            <div class="kv"><span>${tr('类型')}</span><b>${p.tags.map(t => `<span class="tagchip">${esc(t)}</span>`).join('') || `<span class="muted">—</span>`}</b></div>
            <div class="kv"><span>${tr('项目')}</span><b>${p.projects.map(t => `<span class="projchip">📁 ${esc(t)}</span>`).join('') || `<span class="muted">—</span>`}</b></div>
            <button class="btn sm" data-act="classify">🏷 ${tr('修改分类')}</button>
          </div>
          ${p.abstract ? `<details class="absbox"><summary>${tr('摘要')}</summary><p>${esc(p.abstract)}</p></details>` : ''}
          ${p.url || p.doi ? `<div class="kv"><span>${tr('原文')}</span><b>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${tr('打开原网页 ↗')}</a>` : ''}${p.doi ? `<br><span class="muted small">DOI ${esc(p.doi)}</span>` : ''}</b></div>` : ''}
          <label>${tr('评分')}</label><div class="stars">${[1, 2, 3, 4, 5].map(i => `<button data-star="${i}" class="${i <= p.rating ? 'on' : ''}">★</button>`).join('')}</div>
          <div class="kv"><span>${tr('阅读进度')}</span><b>${tr('{pct}%（读到第 {a} / {b} 页）', { pct: progressOf(p), a: p.maxPage || 0, b: p.numPages })}</b></div>
          <div class="kv"><span>${tr('累计阅读')}</span><b>${fmtMin(p.readSeconds)}</b></div>
          <div class="kv"><span>${tr('文件')}</span><code class="path">${esc(p.path)}</code></div>
          <button class="btn danger sm" data-act="remove">${tr('从论文库移除（不删除 PDF 文件）')}</button>
        </div>`;
    }
  }
  function autoGrow(t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; }

  on(root.querySelector('.tabs'), 'click', e => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    sideTab = b.dataset.tab;
    localStorage.setItem('pr-side-tab', sideTab);
    renderSide();
  });
  const saveNotes = debounce(() => {
    const notes = {};
    sideBody.querySelectorAll('[data-note]').forEach(t => { notes[t.dataset.note] = t.value; });
    api.updatePaper(paperId, { notes });
  }, 600);
  const saveInfo = debounce(target => {
    const f = target.dataset.f;
    let v = target.value;
    if (f === 'tags' || f === 'projects') v = [...new Set(v.split(/[,，;；]/).map(s => s.trim()).filter(Boolean))];
    if (f === 'year') v = v ? Number(v) || null : null;
    if (f === 'title') { v = v.trim(); el('.rtitle').textContent = v; }
    api.updatePaper(paperId, { [f]: v });
  }, 600);
  on(sideBody, 'input', e => {
    if (e.target.dataset.note !== undefined) { autoGrow(e.target); saveNotes(); }
    if (e.target.dataset.f) saveInfo(e.target);
  });
  on(sideBody, 'focusout', () => { saveNotes.flush(); });
  on(sideBody, 'click', async e => {
    const f = e.target.closest('[data-filter]');
    if (f) { annFilter = f.dataset.filter; renderSide(); return; }
    const item = e.target.closest('.annitem');
    if (item) { jumpToAnn(item.dataset.ann); return; }
    const star = e.target.closest('[data-star]');
    if (star) {
      const v = Number(star.dataset.star);
      await api.updatePaper(paperId, { rating: store.state.papers[paperId].rating === v ? 0 : v });
      renderSide();
      return;
    }
    if (e.target.closest('[data-act="classify"]')) {
      const p = store.state.papers[paperId];
      const c = await pickClassify(p.title, { initial: { tags: p.tags, projects: p.projects }, edit: true });
      if (c) { await api.updatePaper(paperId, c); renderSide(); toast(tr('已保存')); }
      return;
    }
    if (e.target.closest('[data-act="remove"]')) {
      if (!confirm(tr('从论文库移除这篇论文？\n\nPDF 文件不会被删除，但这篇论文的批注和笔记会一起移除。'))) return;
      await api.removePaper(paperId);
      location.hash = '#/library';
    }
  });

  // ------------------------------------------------------------ 顶栏
  el('.statussel').value = store.state.papers[paperId].status === 'unread' ? 'reading' : store.state.papers[paperId].status;
  on(el('.statussel'), 'change', e => api.updatePaper(paperId, { status: e.target.value }).then(() => toast(tr('已标记为「{s}」', { s: STATUS[e.target.value] }))));
  on(el('.rbar'), 'click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'zoomin') setZoom(String(Math.min(4, Math.round((scale + 0.15) * 100) / 100)));
    if (act === 'zoomout') setZoom(String(Math.max(0.4, Math.round((scale - 0.15) * 100) / 100)));
    if (act === 'fit') setZoom('fit');
    if (act === 'side') setSide(!sideOpen);
    if (act === 'trans') setTrans(!showTrans);
    if (act === 'sticky') setStickyMode(!stickyMode);
  });
  on(el('.donebanner'), 'click', async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'markdone') { await api.updatePaper(paperId, { status: 'done' }); el('.statussel').value = 'done'; toast(tr('🎉 又读完一篇！')); }
    if (act) el('.donebanner').classList.add('hidden');
  });

  // 双指缩放（iPad Safari 的 gesture 事件 / Mac 触控板 ctrl+滚轮）
  let gestureBase = 1;
  on(viewer, 'gesturestart', e => { e.preventDefault(); gestureBase = scale; });
  on(viewer, 'gesturechange', e => { e.preventDefault(); pagesEl.style.transformOrigin = `50% ${viewer.scrollTop + viewer.clientHeight / 2}px`; pagesEl.style.transform = `scale(${e.scale})`; });
  on(viewer, 'gestureend', e => {
    e.preventDefault();
    pagesEl.style.transform = '';
    setZoom(String(Math.min(4, Math.max(0.4, Math.round(gestureBase * e.scale * 100) / 100))));
  });
  let wheelZoom = null, wheelTimer;
  on(viewer, 'wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    wheelZoom = (wheelZoom ?? scale) * Math.exp(-e.deltaY / 200);
    wheelZoom = Math.min(4, Math.max(0.4, wheelZoom));
    pagesEl.style.transformOrigin = `50% ${viewer.scrollTop + viewer.clientHeight / 2}px`;
    pagesEl.style.transform = `scale(${wheelZoom / scale})`;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { pagesEl.style.transform = ''; setZoom(String(Math.round(wheelZoom * 100) / 100)); wheelZoom = null; }, 180);
  }, { passive: false });

  let lastW = viewer.clientWidth;
  on(window, 'resize', debounce(() => {
    if (viewer.clientWidth !== lastW) { lastW = viewer.clientWidth; if (zoomMode === 'fit') layout(fitScale()); }
    hidePop();
  }, 200));

  // ------------------------------------------------------------ 数据变化时刷新
  const listener = () => {
    drawAnns();
    if (!sideBody.contains(document.activeElement) || sideTab === 'anns') renderSide();
    if (popAnn && store.state.annotations[popAnn]) pagesEl.querySelectorAll(`[data-ann="${popAnn}"]`).forEach(n => n.classList.add('active'));
  };
  store.listeners.add(listener);
  cleanups.push(() => store.listeners.delete(listener));

  // ------------------------------------------------------------ 启动
  // 「译」按钮：常显所有翻译（默认关闭，只在鼠标放上去时显示）
  let showTrans = localStorage.getItem('pr-trans-all') === 'on';
  function setTrans(v) {
    showTrans = v;
    localStorage.setItem('pr-trans-all', v ? 'on' : 'off');
    readerEl.classList.toggle('show-all-trans', v);
    el('.transtoggle').classList.toggle('on', v);
  }
  setTrans(showTrans);
  readerEl.classList.toggle('side-open', sideOpen);
  layout(zoomMode === 'fit' ? fitScale() : Number(zoomMode), { num: 1, frac: 0 });
  drawAnns();
  renderSide();
  if (annId && store.state.annotations[annId]) setTimeout(() => jumpToAnn(annId), 100);
  else if (paper.lastPage > 1) jumpToPage(paper.lastPage);

  return () => {
    hidePop();
    cleanups.forEach(f => f());
    doc.destroy();
  };
}
