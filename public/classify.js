// 选择 / 修改论文的类型和项目（添加论文时、之后修改时都用这个对话框）
import { api, esc, allTags, allProjects } from './api.js';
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

