// 读论文 · Paper Reading Tracker — 本地服务器
// 运行: npm start   然后在电脑上打开 http://localhost:8787 ，iPad / 手机用终端里打印的地址
// 配置：环境变量，或者项目根目录下的 .env 文件（见 .env.example）
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createVocabSync, norm } from './vocab-sync.js';
import * as online from './online.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// 读取 .env（KEY=VALUE，一行一个；已经设置的环境变量优先）
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}
const env = process.env;
const flag = v => /^(1|true|yes|on)$/i.test(String(v || ''));
const PUBLIC = path.join(ROOT, 'public');
const PDFJS_ROOT = path.join(ROOT, 'node_modules', 'pdfjs-dist');
const PDFJS = path.join(PDFJS_ROOT, 'legacy', 'build');
const DATA_DIR = path.resolve(ROOT, env.DATA_DIR || env.PAPER_DATA_DIR || 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const PORT = Number(env.PORT || 8787);
const HOST = env.HOST || '0.0.0.0';
const PAPERS_DIR = env.PAPERS_DIR || path.join(os.homedir(), 'Papers'); // 第一次启动时默认扫描/保存 PDF 的文件夹
const REQUIRE_KEY = flag(env.REQUIRE_KEY);
const PACKAGED = flag(env.PACKAGED);         // 一键安装包里运行（可以从网页里退出）
const OPEN_BROWSER = flag(env.OPEN_BROWSER); // 启动后自动打开浏览器

// 用系统默认程序打开网址或文件夹
function openWithSystem(target) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [target]]
    : process.platform === 'win32' ? (/^https?:/.test(target) ? ['cmd', ['/c', 'start', '', target]] : ['explorer', [target]])
    : ['xdg-open', [target]];
  try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch {}
} // 部署到服务器（尤其在反向代理后面）时打开：本机访问也需要密钥
// 可选：英语词汇本联动（需要兼容格式的词汇本，见 README）。不设置就关闭
const vocab = env.VOCAB_DIR ? createVocabSync(path.resolve(ROOT, env.VOCAB_DIR), env.VOCAB_START_DATE) : null;

const expandHome = p => (p && p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const now = () => new Date().toISOString();
const uid = () => crypto.randomBytes(8).toString('hex');

// ---------------------------------------------------------------- 数据库
function defaultDb() {
  return {
    version: 1,
    config: {
      folders: [PAPERS_DIR], // 监视的文件夹（递归扫描）
      uploadDir: PAPERS_DIR, // 上传 / 在线下载的 PDF 存放位置
      token: crypto.randomBytes(12).toString('hex'), // iPad 等局域网设备的访问密钥
      highlightColors: [
        { key: 'yellow', color: '#f7d046', label: '重点' },
        { key: 'green', color: '#7bd389', label: '方法' },
        { key: 'orange', color: '#f5a25d', label: '实验/结果' },
        { key: 'purple', color: '#b79cf2', label: '没看懂' },
      ],
    },
    papers: {},
    annotations: {},
    activity: {}, // 'YYYY-MM-DD' -> { seconds, papers: [id], annotations }
    files: [], // 单独添加的文件（不在监视文件夹中）
    ignored: [], // 从库中移除、扫描时跳过的论文 id
    fileIndex: {}, // path -> { size, mtimeMs, id }
    words: {}, // 生词复习进度：规范化的单词 -> { box, due, reviews, lapses, lastAt, mastered }
  };
}

let db;
async function loadDb() {
  await fsp.mkdir(BACKUP_DIR, { recursive: true });
  await fsp.mkdir(PAPERS_DIR, { recursive: true }).catch(() => {}); // 默认论文文件夹，用户不用自己建
  try {
    db = JSON.parse(await fsp.readFile(DB_FILE, 'utf8'));
    const d = defaultDb();
    db = { ...d, ...db, config: { ...d.config, ...db.config } };
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    db = defaultDb();
    await saveNow();
  }
  if (env.ACCESS_KEY) db.config.token = env.ACCESS_KEY;
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
async function saveNow() {
  clearTimeout(saveTimer);
  const json = JSON.stringify(db, null, 1);
  const tmp = DB_FILE + '.tmp';
  await fsp.writeFile(tmp, json);
  await fsp.rename(tmp, DB_FILE);
  vocab?.sync(db).catch(e => console.warn('同步生词到词汇本失败:', e.message));
  // 每天一份备份，保留 30 份
  const bk = path.join(BACKUP_DIR, `db-${localDate()}.json`);
  if (!fs.existsSync(bk)) {
    await fsp.writeFile(bk, json);
    const all = (await fsp.readdir(BACKUP_DIR)).filter(f => f.startsWith('db-')).sort();
    for (const f of all.slice(0, Math.max(0, all.length - 30))) await fsp.unlink(path.join(BACKUP_DIR, f));
  }
}
function localDate(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---------------------------------------------------------------- 扫描与 PDF 元数据
let pdfjs = null;
async function getPdfjs() {
  if (!pdfjs) pdfjs = await import(pathToFileURL(path.join(PDFJS, 'pdf.mjs')).href);
  return pdfjs;
}

async function hashFile(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(p).on('data', c => h.update(c)).on('end', () => resolve(h.digest('hex').slice(0, 16))).on('error', reject);
  });
}

function guessFromFilename(file) {
  const base = path.basename(file, path.extname(file));
  const out = { title: base.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim() };
  const arxiv = base.match(/(\d{2})(\d{2})\.(\d{4,5})(v\d+)?/);
  if (arxiv) {
    out.arxivId = `${arxiv[1]}${arxiv[2]}.${arxiv[3]}`;
    out.year = 2000 + Number(arxiv[1]);
    out.venue = 'arXiv';
    const rest = base.replace(arxiv[0], '').replace(/[_]+/g, ' ').replace(/^[\s.\-–—]+/, '').trim();
    if (rest.length >= 4) out.title = rest; // 「2401.12345 标题.pdf」→ 标题
  }
  return out;
}

const cleanText = s => (s || '').replace(/\s+/g, ' ').trim();
const looksLikeTitle = s => {
  if (!s || s.length < 8 || s.length > 250) return false;
  if (/^(untitled|microsoft word|doi:|arxiv:|paper|main|manuscript)/i.test(s) || /\.(docx?|tex|dvi|pdf)$/i.test(s)) return false;
  // 小型大写字母等字体会被拆成一个个字母（如 "A I W 16 16 W"），这种不算标题
  const tokens = s.split(/\s+/);
  return tokens.filter(t => t.length === 1).length / tokens.length < 0.3;
};

// 读取 PDF 元数据：页数、Title/Author；没有可用标题时取首页字号最大的文字
async function extractMeta(file) {
  const { getDocument } = await getPdfjs();
  const data = new Uint8Array(await fsp.readFile(file));
  const doc = await getDocument({ data, isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
  const out = { numPages: doc.numPages };
  try {
    const { info } = await doc.getMetadata();
    if (looksLikeTitle(cleanText(info?.Title))) out.title = cleanText(info.Title);
    const author = cleanText(info?.Author);
    if (author && author.length < 300 && !/^(user|admin|owner)$/i.test(author)) out.authors = author;
  } catch {}
  if (!out.title) {
    try {
      const page = await doc.getPage(1);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = tc.items
        .filter(it => it.str && it.str.trim() && it.transform[5] > vp.height * 0.45)
        .map(it => ({ s: it.str, h: Math.round(Math.abs(it.transform[3]) * 10) / 10, y: it.transform[5] }));
      if (items.length) {
        const maxH = Math.max(...items.map(i => i.h));
        const big = items.filter(i => i.h >= maxH - 0.5).sort((a, b) => b.y - a.y);
        const t = cleanText(big.map(i => i.s).join(' '));
        if (looksLikeTitle(t)) out.title = t;
      }
    } catch {}
  }
  await doc.destroy();
  return out;
}

async function walk(dir, out = []) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, out);
    else if (e.isFile() && e.name.toLowerCase().endsWith('.pdf')) out.push(p);
  }
  return out;
}

// 按文件夹自动分类：项目 = 监视文件夹的名字（叫 papers 时取上一级，如 sassy/papers → sassy），
// 类型标签 = 第一层子文件夹（如 papers/T1_detection → T1 detection）。只在第一次加入时设置。
const prettyName = s => s.replace(/[_]+/g, ' ').trim();
function autoClassify(file, folder) {
  if (!folder) return { tags: [], projects: [] };
  const base = path.basename(folder);
  const project = /^papers?$/i.test(base) ? path.basename(path.dirname(folder)) : base;
  const rel = path.relative(folder, path.dirname(file));
  const sub = rel && !rel.startsWith('..') ? rel.split(path.sep)[0] : '';
  return { projects: project ? [prettyName(project)] : [], tags: sub && !sub.startsWith('_') ? [prettyName(sub)] : [] };
}

function newPaper(id, file, meta, folder) {
  const g = guessFromFilename(file);
  const auto = autoClassify(file, folder);
  return {
    id,
    path: file,
    fileName: path.basename(file),
    folder: folder || null,
    title: meta.title || g.title,
    authors: meta.authors || '',
    year: g.year || null,
    venue: g.venue || '',
    arxivId: g.arxivId || '',
    doi: '',
    url: '',
    abstract: '',
    tags: auto.tags,
    projects: auto.projects,
    status: 'unread', // unread | reading | done
    rating: 0,
    numPages: meta.numPages || 0,
    lastPage: 1,
    maxPage: 0,
    addedAt: now(),
    openedAt: null,
    finishedAt: null,
    readSeconds: 0,
    missing: false,
    notes: { problem: '', method: '', results: '', limits: '', takeaways: '', vocab: '' },
  };
}

// 把一个文件登记进库；返回 { id, added }
async function registerFile(file, folder) {
  const st = await fsp.stat(file);
  const cached = db.fileIndex[file];
  let id = cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs ? cached.id : null;
  if (!id) {
    id = await hashFile(file);
    db.fileIndex[file] = { size: st.size, mtimeMs: st.mtimeMs, id };
  }
  if (db.ignored.includes(id)) return { id, added: false, ignored: true };
  const existing = db.papers[id];
  if (existing) {
    // 文件被移动/重命名：更新路径
    if (existing.path !== file && (!fs.existsSync(existing.path) || existing.missing)) {
      existing.path = file;
      existing.fileName = path.basename(file);
    }
    existing.missing = false;
    return { id, added: false };
  }
  let meta = {};
  try { meta = await extractMeta(file); } catch (e) { console.warn('读取 PDF 失败:', file, e.message); }
  db.papers[id] = newPaper(id, file, meta, folder);
  return { id, added: true };
}

let scanning = null;
async function scan() {
  if (scanning) return scanning;
  scanning = (async () => {
    const seen = new Set();
    let added = 0, errors = [];
    for (const f of db.config.folders) {
      const dir = expandHome(f);
      for (const file of await walk(dir)) {
        try {
          const r = await registerFile(file, dir);
          if (r.added) added++;
          seen.add(r.id);
        } catch (e) { errors.push(`${file}: ${e.message}`); }
      }
    }
    for (const file of db.files) {
      if (!fs.existsSync(file)) continue;
      try {
        const r = await registerFile(file, null);
        if (r.added) added++;
        seen.add(r.id);
      } catch (e) { errors.push(`${file}: ${e.message}`); }
    }
    for (const p of Object.values(db.papers)) p.missing = !seen.has(p.id) && !fs.existsSync(p.path);
    for (const k of Object.keys(db.fileIndex)) if (!fs.existsSync(k)) delete db.fileIndex[k];
    save();
    return { added, total: Object.keys(db.papers).length, errors };
  })();
  try { return await scanning; } finally { scanning = null; }
}

// 把 PDF 存进 uploadDir 并登记进库（上传、在线下载共用）
async function saveIntoLibrary(buf, rawName, project) {
  const name = path.basename(String(rawName)).replace(/[\/\\:]/g, '_');
  const dir = expandHome(db.config.uploadDir);
  await fsp.mkdir(dir, { recursive: true });
  const base = name.toLowerCase().endsWith('.pdf') ? name.slice(0, -4) : name;
  let target = path.join(dir, `${base}.pdf`);
  for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, `${base} (${i}).pdf`);
  await fsp.writeFile(target, buf);
  const watched = db.config.folders.map(f => path.resolve(expandHome(f))).find(f => target.startsWith(f + path.sep));
  if (!watched && !db.files.includes(target)) db.files.push(target);
  // 上传和在线下载的论文不按文件夹自动分类（项目由用户选择）
  let r = await registerFile(target, null);
  if (r.ignored) { db.ignored = db.ignored.filter(i => i !== r.id); r = await registerFile(target, null); }
  if (!r.added && db.papers[r.id] && db.papers[r.id].path !== target) { // 同一个文件已经在库里，删掉重复的副本
    await fsp.unlink(target).catch(() => {});
    db.files = db.files.filter(f => f !== target);
    delete db.fileIndex[target];
  }
  if (project && db.papers[r.id] && !db.papers[r.id].projects.includes(project)) db.papers[r.id].projects.push(project);
  return r;
}

// 按 arXiv 编号 / DOI 找库里已有的论文
function findExisting(x) {
  const ax = String(x.arxivId || '').replace(/v\d+$/, '');
  const doi = String(x.doi || '').toLowerCase();
  return Object.values(db.papers).find(p => (ax && (p.arxivId || '').replace(/v\d+$/, '') === ax) || (doi && (p.doi || '').toLowerCase() === doi));
}

// ---------------------------------------------------------------- HTTP
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}

async function readBody(req, limit = 200 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('文件太大'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
const readJson = async req => { const b = await readBody(req, 5 * 1024 * 1024); return b.length ? JSON.parse(b.toString('utf8')) : {}; };

// 本机访问：不需要密钥，可以看到密钥、添加本机文件。REQUIRE_KEY 时关闭
function isLocal(req) {
  if (REQUIRE_KEY) return false;
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}
function getCookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|; )${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

function lanUrls() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (/^(bridge|vmnet|utun|docker|veth|awdl|llw)/.test(name)) continue; // 虚拟机/VPN 网卡，iPad 连不上
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(`http://${i.address}:${PORT}/?key=${db.config.token}`);
  }
  return out;
}

function publicState(req) {
  const { fileIndex, ...rest } = db;
  const config = { ...rest.config };
  if (!isLocal(req)) delete config.token;
  const local = isLocal(req);
  return { ...rest, config, lanUrls: local ? lanUrls() : [], isLocal: local, packaged: PACKAGED, dataFile: local ? DB_FILE : undefined };
}

const EDITABLE_PAPER = ['title', 'authors', 'year', 'venue', 'arxivId', 'doi', 'url', 'abstract', 'tags', 'projects', 'status', 'rating', 'lastPage', 'maxPage', 'numPages', 'notes', 'openedAt', 'finishedAt'];
const EDITABLE_ANN = ['type', 'color', 'note', 'answer', 'resolved', 'rects', 'text', 'page', 'context'];

async function serveFile(res, file, req) {
  let st;
  try { st = await fsp.stat(file); } catch { return send(res, 404, '找不到文件'); }
  const type = MIME[path.extname(file).toLowerCase()] || (file.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');
  const range = req.headers.range && req.headers.range.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, rel));
  return p.startsWith(base + path.sep) || p === base ? p : null;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  // 用来判断这个端口上是不是已经开着一个读论文（不含任何数据）
  if (p === '/api/ping') return send(res, 200, { app: 'paper-reader' });

  // ---- 访问控制：本机直接放行；局域网设备需要 key（首次带 ?key=，之后用 cookie）
  if (!isLocal(req)) {
    const key = url.searchParams.get('key');
    if (key && key === db.config.token) {
      res.writeHead(302, { 'Set-Cookie': `pr_token=${key}; Path=/; Max-Age=31536000; SameSite=Lax`, Location: '/' });
      return res.end();
    }
    if (getCookie(req, 'pr_token') !== db.config.token) return send(res, 401, '需要访问密钥：请用启动服务时终端里打印的地址打开（地址末尾带 /?key=密钥）。Access key required: open the URL printed in the server console (ends with /?key=...).');
  }

  // ---- 静态资源
  if (req.method === 'GET' && !p.startsWith('/api/')) {
    if (p.startsWith('/vendor/pdfjs/')) {
      const f = safeJoin(PDFJS_ROOT, p.slice('/vendor/pdfjs/'.length));
      return f ? serveFile(res, f, req) : send(res, 404, 'not found');
    }
    const f = safeJoin(PUBLIC, p === '/' ? 'index.html' : p.slice(1));
    return f ? serveFile(res, f, req) : send(res, 404, 'not found');
  }

  // ---- API
  let m;
  if (req.method === 'GET' && p === '/api/state') return send(res, 200, publicState(req));

  // 英语词汇本里已有的词（用来自动填翻译、判断要不要补充进词汇本）
  if (req.method === 'GET' && p === '/api/vocab') return send(res, 200, vocab?.available() ? { available: true, index: vocab.index() } : { available: false, index: {} });

  if (req.method === 'POST' && p === '/api/scan') return send(res, 200, await scan());

  if (req.method === 'GET' && (m = p.match(/^\/api\/papers\/(\w+)\/pdf$/))) {
    const paper = db.papers[m[1]];
    if (!paper) return send(res, 404, '没有这篇论文');
    return serveFile(res, paper.path, req);
  }

  if (req.method === 'PATCH' && (m = p.match(/^\/api\/papers\/(\w+)$/))) {
    const paper = db.papers[m[1]];
    if (!paper) return send(res, 404, { error: '没有这篇论文' });
    const body = await readJson(req);
    for (const k of EDITABLE_PAPER) if (k in body) paper[k] = k === 'notes' ? { ...paper.notes, ...body.notes } : body[k];
    if (body.status === 'done' && !paper.finishedAt) paper.finishedAt = now();
    if (body.status && body.status !== 'done') paper.finishedAt = null;
    paper.updatedAt = now();
    save();
    return send(res, 200, paper);
  }

  if (req.method === 'POST' && p === '/api/papers/bulk') {
    const { ids = [], addTags = [], removeTags = [], addProjects = [], removeProjects = [], status } = await readJson(req);
    for (const id of ids) {
      const paper = db.papers[id];
      if (!paper) continue;
      paper.tags = [...new Set([...paper.tags.filter(t => !removeTags.includes(t)), ...addTags])];
      paper.projects = [...new Set([...paper.projects.filter(t => !removeProjects.includes(t)), ...addProjects])];
      if (status) { paper.status = status; paper.finishedAt = status === 'done' ? paper.finishedAt || now() : null; }
    }
    save();
    return send(res, 200, { ok: true });
  }

  // 给某个类型 / 项目改名（改成已有的名字就是合并），to 为空就是从所有论文里删掉
  if (req.method === 'POST' && p === '/api/labels') {
    const { field, from, to = '' } = await readJson(req);
    if (!['tags', 'projects'].includes(field) || !String(from || '').trim()) return send(res, 400, { error: 'bad request' });
    const name = String(to).trim();
    let n = 0;
    for (const paper of Object.values(db.papers)) {
      if (!paper[field].includes(from)) continue;
      paper[field] = [...new Set(paper[field].flatMap(x => (x === from ? (name ? [name] : []) : [x])))];
      n++;
    }
    save();
    return send(res, 200, { changed: n });
  }

  if (req.method === 'DELETE' && (m = p.match(/^\/api\/papers\/(\w+)$/))) {
    // 只从库中移除，不删除 PDF 文件；批注一起移除
    const id = m[1];
    if (!db.papers[id]) return send(res, 404, { error: '没有这篇论文' });
    db.files = db.files.filter(f => f !== db.papers[id].path);
    delete db.papers[id];
    for (const [aid, a] of Object.entries(db.annotations)) if (a.paperId === id) delete db.annotations[aid];
    if (!db.ignored.includes(id)) db.ignored.push(id);
    save();
    return send(res, 200, { ok: true });
  }

  // 添加服务器所在电脑上的某个文件（路径）
  if (req.method === 'POST' && p === '/api/files') {
    const { path: raw } = await readJson(req);
    const file = path.resolve(expandHome(String(raw || '').trim().replace(/^['"]|['"]$/g, '')));
    if (!file.toLowerCase().endsWith('.pdf') || !fs.existsSync(file)) return send(res, 400, { error: '找不到这个 PDF 文件，请检查路径' });
    if (!db.files.includes(file)) db.files.push(file);
    const r = await registerFile(file, null);
    if (r.ignored) { db.ignored = db.ignored.filter(i => i !== r.id); await registerFile(file, null); }
    save();
    return send(res, 200, { id: r.id, added: r.added, paper: db.papers[r.id] });
  }

  // 上传 PDF（电脑或 iPad 都可以），保存到 uploadDir
  if (req.method === 'POST' && p === '/api/upload') {
    const buf = await readBody(req);
    if (buf.subarray(0, 5).toString() !== '%PDF-') return send(res, 400, { error: '这不是 PDF 文件' });
    const r = await saveIntoLibrary(buf, url.searchParams.get('name') || `paper-${Date.now()}.pdf`, url.searchParams.get('project'));
    save();
    return send(res, 200, { id: r.id, added: r.added, paper: db.papers[r.id] });
  }

  // 在线找论文：标题 / arXiv / DOI / 链接
  if (req.method === 'POST' && p === '/api/online/search') {
    const { q } = await readJson(req);
    if (!String(q || '').trim()) return send(res, 400, { error: '请输入论文标题、arXiv 编号、DOI 或链接' });
    const r = await online.search(String(q).slice(0, 500));
    // 标出已经在库里的论文
    for (const x of r.results) {
      const hit = findExisting(x);
      if (hit) x.existingId = hit.id;
    }
    return send(res, 200, r);
  }

  // 下载选中的论文到论文库
  if (req.method === 'POST' && p === '/api/online/import') {
    const { result: x = {}, project } = await readJson(req);
    const hit = findExisting(x);
    if (hit) return send(res, 200, { id: hit.id, added: false, existed: true });
    if (!/^https?:\/\//i.test(x.pdfUrl || '')) return send(res, 400, { error: '这篇论文没有可以直接下载的 PDF' });
    let buf;
    try { buf = await online.downloadPdf(x.pdfUrl); }
    catch (e) { return send(res, 502, { error: e.name === 'AbortError' ? '下载超时，请稍后再试' : e.message, landingUrl: x.landingUrl }); }
    const safe = String(x.title || 'paper').replace(/[\/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
    const r = await saveIntoLibrary(buf, `${x.arxivId ? x.arxivId.replace('/', '_') + ' ' : ''}${safe}.pdf`, project);
    const paper = db.papers[r.id];
    if (r.added && paper) {
      for (const k of ['title', 'authors', 'venue', 'doi', 'arxivId', 'abstract']) if (x[k]) paper[k] = String(x[k]).slice(0, k === 'abstract' ? 5000 : 1000);
      if (x.year) paper.year = Number(x.year) || paper.year;
      if (x.landingUrl) paper.url = x.landingUrl;
    }
    save();
    return send(res, 200, { id: r.id, added: r.added, paper });
  }

  if (req.method === 'POST' && p === '/api/annotations') {
    const body = await readJson(req);
    if (!db.papers[body.paperId]) return send(res, 400, { error: '论文不存在' });
    const a = { id: uid(), paperId: body.paperId, createdAt: now(), updatedAt: now(), type: 'highlight', color: 'yellow', note: '', answer: '', resolved: false, rects: [], text: '', page: 1 };
    for (const k of EDITABLE_ANN) if (k in body) a[k] = body[k];
    db.annotations[a.id] = a;
    bumpActivity(body.date, { annotations: 1, paperId: a.paperId });
    save();
    return send(res, 200, a);
  }

  if (req.method === 'PATCH' && (m = p.match(/^\/api\/annotations\/(\w+)$/))) {
    const a = db.annotations[m[1]];
    if (!a) return send(res, 404, { error: '批注不存在' });
    const body = await readJson(req);
    for (const k of EDITABLE_ANN) if (k in body) a[k] = body[k];
    if ('resolved' in body) a.resolvedAt = body.resolved ? now() : null;
    a.updatedAt = now();
    save();
    return send(res, 200, a);
  }

  if (req.method === 'DELETE' && (m = p.match(/^\/api\/annotations\/(\w+)$/))) {
    delete db.annotations[m[1]];
    save();
    return send(res, 200, { ok: true });
  }

  // 阅读记录：客户端定时上报阅读秒数
  if (req.method === 'POST' && p === '/api/activity') {
    const { paperId, seconds = 0, date } = await readJson(req);
    const s = Math.max(0, Math.min(600, Number(seconds) || 0));
    bumpActivity(date, { seconds: s, paperId });
    if (db.papers[paperId]) db.papers[paperId].readSeconds = (db.papers[paperId].readSeconds || 0) + s;
    save();
    return send(res, 200, { ok: true });
  }

  if (req.method === 'PATCH' && p === '/api/config') {
    const body = await readJson(req);
    if (Array.isArray(body.folders)) db.config.folders = body.folders.map(f => String(f).trim()).filter(Boolean);
    if (typeof body.uploadDir === 'string' && body.uploadDir.trim()) db.config.uploadDir = body.uploadDir.trim();
    if (Array.isArray(body.highlightColors)) db.config.highlightColors = body.highlightColors;
    if (body.typeColors && typeof body.typeColors === 'object') {
      const tc = {};
      for (const k of ['comment', 'question', 'word']) if (/^#[0-9a-f]{6}$/i.test(body.typeColors[k] || '')) tc[k] = body.typeColors[k];
      db.config.typeColors = tc;
    }
    save();
    return send(res, 200, db.config);
  }

  // 在访达 / 资源管理器里打开论文文件夹（只限本机）
  if (req.method === 'POST' && p === '/api/reveal') {
    if (!isLocal(req)) return send(res, 403, { error: '只能在运行服务的电脑上打开文件夹' });
    const dir = expandHome(db.config.uploadDir || db.config.folders[0] || PAPERS_DIR);
    await fsp.mkdir(dir, { recursive: true }).catch(() => {});
    openWithSystem(dir);
    return send(res, 200, { ok: true, dir });
  }

  // 弹出系统的「选择文件夹」窗口（只限本机），返回选中的路径
  if (req.method === 'POST' && p === '/api/pick-folder') {
    if (!isLocal(req)) return send(res, 403, { error: '只能在运行服务的电脑上选择文件夹' });
    const { prompt = 'Choose a folder' } = await readJson(req);
    const msg = String(prompt).replace(/["\\`$]/g, '');
    const [cmd, args] = process.platform === 'darwin'
      ? ['osascript', ['-e', `tell application "System Events" to activate`, '-e', `POSIX path of (choose folder with prompt "${msg}")`]]
      : process.platform === 'win32'
        ? ['powershell', ['-NoProfile', '-STA', '-Command', `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = "${msg}"; if ($d.ShowDialog((New-Object System.Windows.Forms.Form -Property @{TopMost=$true})) -eq 'OK') { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.SelectedPath }`]]
        : ['zenity', ['--file-selection', '--directory', `--title=${msg}`]];
    const dir = await new Promise(resolve => {
      execFile(cmd, args, { timeout: 10 * 60 * 1000, windowsHide: true }, (err, out) => resolve(err ? null : String(out).trim().replace(/(.)[\\/]$/, '$1')));
    });
    if (dir === null && process.platform === 'linux') return send(res, 200, { unsupported: true });
    return send(res, 200, dir ? { dir } : { cancelled: true });
  }

  // 生词复习：记一次结果（again 不认识 / hard 模糊 / good 认识 / easy 太简单），安排下次复习的日期
  if (req.method === 'POST' && p === '/api/words/review') {
    const { key, result } = await readJson(req);
    if (!key || !['again', 'hard', 'good', 'easy'].includes(result)) return send(res, 400, { error: 'bad request' });
    const w = (db.words[key] ||= { box: 0, due: '', reviews: 0, lapses: 0, lastAt: '', mastered: false });
    const INTERVALS = [0, 1, 2, 4, 7, 15, 30]; // 每一级隔几天再复习
    if (result === 'again') { w.box = 0; w.lapses++; }
    else if (result === 'hard') w.box = Math.max(1, w.box);
    else w.box = Math.min(INTERVALS.length - 1, w.box + (result === 'easy' ? 2 : 1));
    const d = new Date(); d.setDate(d.getDate() + INTERVALS[w.box]);
    w.due = localDate(d);
    w.reviews++;
    w.lastAt = new Date().toISOString();
    if (w.box === INTERVALS.length - 1) w.mastered = true; // 一路记住到最后一级就算掌握了
    else if (result === 'again') w.mastered = false;
    const a = (db.activity[localDate()] ||= { seconds: 0, papers: [], annotations: 0 });
    a.reviews = (a.reviews || 0) + 1;
    save();
    return send(res, 200, w);
  }

  // 生词：手动添加或修改（custom 表示不来自论文、是自己加的词）；from 是改名前的词，复习进度会跟着搬过去
  if (req.method === 'POST' && p === '/api/words/upsert') {
    const { from, word, trans, context, custom } = await readJson(req);
    const key = norm(word);
    if (!key) return send(res, 400, { error: '单词不能为空' });
    let w = db.words[key];
    if (from && from !== key && db.words[from]) { w = { ...db.words[from], ...(w || {}) }; delete db.words[from]; }
    w ||= { box: 0, due: '', reviews: 0, lapses: 0, lastAt: '', mastered: false, createdAt: now() };
    w.createdAt ||= now();
    if (custom !== undefined) w.custom = !!custom;
    if (w.custom || word !== undefined) w.word = String(word).trim();
    if (trans !== undefined) w.trans = String(trans).trim();
    if (context !== undefined) w.context = String(context).trim();
    db.words[key] = w;
    save();
    return send(res, 200, { key, ...w });
  }

  // 生词：撤销删除时把原来的记录放回去
  if (req.method === 'POST' && p === '/api/words/restore') {
    const { key, w } = await readJson(req);
    if (key && w && typeof w === 'object') { db.words[key] = w; save(); }
    return send(res, 200, { ok: true });
  }

  // 生词：手动标记「已掌握」或取消，或者把复习进度清零
  if (req.method === 'POST' && p === '/api/words/state') {
    const { keys, mastered, reset } = await readJson(req);
    for (const key of [].concat(keys || [])) {
      if (reset) { delete db.words[key]; continue; }
      const w = (db.words[key] ||= { box: 0, due: '', reviews: 0, lapses: 0, lastAt: '', mastered: false });
      w.mastered = !!mastered;
    }
    save();
    return send(res, 200, { ok: true });
  }

  // 退出程序（只限本机）
  if (req.method === 'POST' && p === '/api/quit') {
    if (!isLocal(req)) return send(res, 403, { error: '只能在运行服务的电脑上退出' });
    await saveNow();
    send(res, 200, { ok: true });
    setTimeout(() => process.exit(0), 300);
    return;
  }

  if (req.method === 'GET' && p === '/api/export') {
    return send(res, 200, JSON.stringify(db, null, 1), { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="paper-reader-backup-${localDate()}.json"` });
  }

  send(res, 404, { error: 'not found' });
}

function bumpActivity(date, { seconds = 0, annotations = 0, paperId }) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : localDate();
  const a = (db.activity[d] ||= { seconds: 0, papers: [], annotations: 0 });
  a.seconds += seconds;
  a.annotations += annotations;
  if (paperId && !a.papers.includes(paperId)) a.papers.push(paperId);
}

// ---------------------------------------------------------------- 启动
await loadDb();
const server = http.createServer((req, res) => {
  handle(req, res).catch(e => {
    console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.message });
  });
});
server.on('error', async e => {
  if (e.code !== 'EADDRINUSE') throw e;
  // 端口被占用：如果是已经开着的读论文，直接打开浏览器就行
  const mine = await fetch(`http://127.0.0.1:${PORT}/api/ping`).then(r => r.json()).then(j => j.app === 'paper-reader').catch(() => false);
  if (mine) {
    console.log(`读论文已经在运行，打开 http://localhost:${PORT}`);
    if (OPEN_BROWSER) openWithSystem(`http://localhost:${PORT}`);
    process.exit(0);
  }
  console.error(`端口 ${PORT} 被别的程序占用了。可以设置环境变量 PORT 换一个端口。 / Port ${PORT} is in use; set PORT to another port.`);
  process.exit(1);
});
server.listen(PORT, HOST, async () => {
  if (OPEN_BROWSER) openWithSystem(`http://localhost:${PORT}`);
  console.log(`\n📚 读论文 · Paper Reading Tracker`);
  if (!REQUIRE_KEY) console.log(`   本机 / this computer:  http://localhost:${PORT}`);
  if (fs.existsSync('/.dockerenv')) console.log(`   访问地址 / open: http://<服务器IP / server IP>:<映射端口 / mapped port>/?key=${db.config.token}`);
  else for (const u of lanUrls()) console.log(`   其他设备 / other devices: ${u}`);
  console.log(`   访问密钥 / access key: ${db.config.token}   （其他设备第一次打开时在地址后加 /?key=密钥）`);
  console.log(`   数据 / data: ${DB_FILE}\n`);
  if (vocab?.available()) { console.log(`   词汇本: ${vocab.file}`); vocab.sync(db).catch(e => console.warn('同步生词失败:', e.message)); }
  else if (vocab) console.warn(`   ⚠ VOCAB_DIR 里没找到 app/manifest.js，词汇本联动未启用`);
  const r = await scan();
  console.log(`   扫描完成：共 ${r.total} 篇，新增 ${r.added} 篇`);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await saveNow(); process.exit(0); });
