// 选择 / 修改论文的类型和项目（添加论文时、之后修改时都用这个对话框）
import { api, store, esc, allTags, allProjects, inkOn, toast } from './api.js';
import { tr } from './i18n.js';

// 返回 { tags, projects }；点「跳过」返回空的；关掉对话框返回 null（取消）
// edit: true 时用来修改已有论文的分类（没有「跳过」，按钮是「保存」）
export function pickClassify(what, { initial = {}, edit = false } = {}) {
  const pre = { tags: initial.tags || [], projects: initial.projects || [] };
  const sel = { tags: new Set(pre.tags), projects: new Set(pre.projects) };
  const opts = { tags: allTags(), projects: allProjects() };
  const box = document.createElement('div');
  box.className = 'modal';
  const group = (k, title, ph) => `
    <div class="pickgroup" data-k="${k}">
      <div class="pickhead">${title}</div>
      <div class="pickchips">${[...new Set([...opts[k], ...sel[k]])].map(v => `<button class="chip${sel[k].has(v) ? ' on' : ''}" data-v="${esc(v)}">${esc(v)}</button>`).join('') || `<span class="muted small">${tr('还没有，在下面新建一个')}</span>`}</div>
      <input class="picknew" placeholder="${ph}" enterkeyhint="done">
    </div>`;
  box.innerHTML = `<div class="modalcard" role="dialog" aria-modal="true">
    <div class="modalhead"><b>${edit ? tr('修改分类') : tr('添加到论文库')}</b><span class="muted small">${esc(what)}</span><button class="btn ghost icon sm" data-x>×</button></div>
    ${group('tags', tr('类型（可以多选）'), tr('＋ 新类型，输入后按回车'))}
    ${group('projects', tr('项目（可以多选）'), tr('＋ 新项目，输入后按回车'))}
    <div class="modalfoot">${edit ? `<button class="btn ghost" data-x>${tr('取消')}</button>` : `<button class="btn ghost" data-skip>${tr('跳过')}</button>`}<button class="btn primary" data-ok>${edit ? tr('保存') : tr('添加')}</button></div>
  </div>`;
  document.body.appendChild(box);
  return new Promise(resolve => {
    const done = v => { box.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const addNew = inp => {
      const g = inp.closest('.pickgroup'), k = g.dataset.k;
      const vals = inp.value.split(/[,，]/).map(s => s.trim()).filter(Boolean);
      for (const v of vals) {
        sel[k].add(v);
        let c = [...g.querySelectorAll('.chip')].find(c => c.dataset.v === v);
        if (!c) { g.querySelector('.pickchips .muted')?.remove(); g.querySelector('.pickchips').insertAdjacentHTML('beforeend', `<button class="chip on" data-v="${esc(v)}">${esc(v)}</button>`); }
        else c.classList.add('on');
      }
      inp.value = '';
    };
    const onKey = e => {
      if (e.key === 'Escape') { e.stopPropagation(); done(null); }
      if (e.key === 'Enter' && e.target.matches('.picknew')) { e.preventDefault(); e.stopPropagation(); if (e.target.value.trim()) addNew(e.target); else box.querySelector('[data-ok]').click(); }
    };
    document.addEventListener('keydown', onKey, true);
    box.onclick = e => {
      if (e.target === box || e.target.closest('[data-x]')) return done(null);
      if (e.target.closest('[data-skip]')) return done({ tags: [], projects: [] });
      const chip = e.target.closest('.chip');
      if (chip) { const k = chip.closest('.pickgroup').dataset.k; chip.classList.toggle('on'); chip.classList.contains('on') ? sel[k].add(chip.dataset.v) : sel[k].delete(chip.dataset.v); return; }
      if (e.target.closest('[data-ok]')) {
        box.querySelectorAll('.picknew').forEach(i => i.value.trim() && addNew(i)); // 输入了但没按回车的也算
        done({ tags: [...sel.tags], projects: [...sel.projects] });
      }
    };
    if (!edit) setTimeout(() => box.querySelector('.picknew')?.focus({ preventScroll: true }), 50);
  });
}
export async function applyClassify(ids, c) {
  ids = ids.filter(Boolean);
  if (!ids.length || !c || (!c.tags.length && !c.projects.length)) return;
  await api.bulk({ ids, addTags: c.tags, addProjects: c.projects });
}


// ---------------------------------------------------------------- 修改 4 种高亮颜色和它们的含义
const PRESETS = ['#f7d046', '#7bd389', '#f5a25d', '#b79cf2', '#7cc4f5', '#f48fb1', '#a0a0a0', '#4db6ac', '#e57373', '#5c6bc0'];
const TYPE_ROWS = [['comment', '💬 评论', '#257de0'], ['question', '❓ 问题', '#e5484d'], ['word', '译 生词', '#0e9384']];
export function editHlColors() {
  const cur = store.state.config.highlightColors.map(h => ({ ...h }));
  const tc = Object.fromEntries(TYPE_ROWS.map(([k, , d]) => [k, store.state.config.typeColors?.[k] || d]));
  const typeRow = ([k, label, d]) => `
    <div class="hledit typeedit" data-t="${k}">
      <span class="selbtn preview" style="--c:${tc[k]}">${tr(label)}</span>
      <button class="btn ghost sm" data-reset="${d}">${tr('恢复默认')}</button>
      <input type="color" class="hlcolor" value="${tc[k]}" title="${tr('自选颜色')}">
      <div class="presets">${[d, ...PRESETS.filter(p => p !== d)].map(p => `<button class="sw-btn${p === tc[k] ? ' on' : ''}" data-color="${p}" style="--c:${p}" title="${p}"></button>`).join('')}</div>
    </div>`;
  const box = document.createElement('div');
  box.className = 'modal';
  const row = (h, i) => `
    <div class="hledit" data-i="${i}">
      <span class="hlbtn preview" style="--c:${h.color};--ink:${inkOn(h.color)}">${esc(tr(h.label))}<kbd>${i + 1}</kbd></span>
      <input class="hlname" value="${esc(tr(h.label))}" maxlength="12" placeholder="${tr('这个颜色代表什么')}">
      <input type="color" class="hlcolor" value="${h.color}" title="${tr('自选颜色')}">
      <div class="presets">${PRESETS.map(p => `<button class="sw-btn${p === h.color ? ' on' : ''}" data-color="${p}" style="--c:${p}" title="${p}"></button>`).join('')}</div>
    </div>`;
  box.innerHTML = `<div class="modalcard" role="dialog" aria-modal="true" style="width:min(560px,100%)">
    <div class="modalhead"><b>🖍 ${tr('修改批注颜色')}</b><span class="muted"></span><button class="btn ghost icon sm" data-x>×</button></div>
    <p class="muted small">${tr('给每种颜色起一个名字（比如「重点」「方法」「没看懂」），选中文字时按钮上就会显示这个名字。已经画好的高亮会跟着换颜色。')}</p>
    ${cur.map(row).join('')}
    <h4 class="hlsub">${tr('评论、问题和生词的颜色')}</h4>
    ${TYPE_ROWS.map(typeRow).join('')}
    <div class="modalfoot"><button class="btn ghost" data-x>${tr('取消')}</button><button class="btn primary" data-ok>${tr('保存')}</button></div>
  </div>`;
  document.body.appendChild(box);
  const refresh = i => {
    const r = box.querySelector(`.hledit[data-i="${i}"]`), pv = r.querySelector('.preview');
    pv.style.setProperty('--c', cur[i].color); pv.style.setProperty('--ink', inkOn(cur[i].color));
    pv.firstChild.textContent = r.querySelector('.hlname').value.trim() || '…';
    r.querySelectorAll('.sw-btn').forEach(b => b.classList.toggle('on', b.dataset.color === cur[i].color));
    r.querySelector('.hlcolor').value = cur[i].color;
  };
  const refreshType = k => {
    const r = box.querySelector(`.typeedit[data-t="${k}"]`);
    r.querySelector('.preview').style.setProperty('--c', tc[k]);
    r.querySelectorAll('.sw-btn').forEach(b => b.classList.toggle('on', b.dataset.color === tc[k]));
    r.querySelector('.hlcolor').value = tc[k];
  };
  return new Promise(resolve => {
    const done = v => { box.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    document.addEventListener('keydown', onKey, true);
    box.oninput = e => {
      const tk = e.target.closest('.typeedit')?.dataset.t;
      if (tk) { tc[tk] = e.target.value; return refreshType(tk); }
      const i = Number(e.target.closest('.hledit')?.dataset.i);
      if (Number.isNaN(i)) return;
      if (e.target.matches('.hlcolor')) cur[i].color = e.target.value;
      refresh(i);
    };
    box.onclick = async e => {
      if (e.target === box || e.target.closest('[data-x]')) return done(false);
      const tk = e.target.closest('.typeedit')?.dataset.t;
      const pick = e.target.closest('[data-color], [data-reset]');
      if (tk && pick) { tc[tk] = pick.dataset.color || pick.dataset.reset; return refreshType(tk); }
      const sw = e.target.closest('.sw-btn');
      if (sw) { const i = Number(sw.closest('.hledit').dataset.i); cur[i].color = sw.dataset.color; refresh(i); return; }
      if (e.target.closest('[data-ok]')) {
        const orig = store.state.config.highlightColors;
        const colors = cur.map((h, i) => {
          const name = box.querySelector(`.hledit[data-i="${i}"] .hlname`).value.trim();
          // 名字没改就保留原来的（默认名字在中英文界面下都能正确显示）
          return { ...h, label: !name || name === tr(orig[i].label) ? orig[i].label : name };
        });
        await api.config({ highlightColors: colors, typeColors: tc });
        toast(tr('已保存'));
        done(true);
      }
    };
  });
}
