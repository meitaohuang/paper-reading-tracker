// 在线找论文：识别 标题 / arXiv 编号或链接 / DOI / 网页或 PDF 链接，返回候选论文；下载 PDF
// 数据来源：arXiv API、OpenAlex（免费学术数据库，无需账号）、Crossref，以及论文网页里的 citation_* 标签
const UA = 'paper-reader/1.0 (personal reading tool)';
const TIMEOUT = 20_000;

async function get(url, { accept, timeout = TIMEOUT } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    return await fetch(url, { headers: { 'User-Agent': UA, ...(accept ? { Accept: accept } : {}) }, redirect: 'follow', signal: ctrl.signal });
  } finally { clearTimeout(t); }
}
const getJson = async url => { const r = await get(url, { accept: 'application/json' }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); };

const decode = s => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
const clean = s => decode(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- 识别输入
const ARXIV_NEW = /(?:arxiv[:\s]*|arxiv\.org\/(?:abs|pdf|html)\/)?(\d{4}\.\d{4,5})(v\d+)?/i;
const ARXIV_OLD = /(?:arxiv[:\s]*|arxiv\.org\/(?:abs|pdf)\/)([a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/i;
const DOI = /(10\.\d{4,9}\/[^\s"'<>]+[^\s"'<>.,;)])/;

export function classify(q) {
  q = q.trim();
  const isUrl = /^https?:\/\//i.test(q);
  if (/arxiv/i.test(q) || /^\d{4}\.\d{4,5}(v\d+)?$/.test(q)) {
    const m = q.match(ARXIV_NEW) || q.match(ARXIV_OLD);
    if (m) return { kind: 'arxiv', id: m[1] };
  }
  const d = q.match(DOI);
  if (d && (!isUrl || /doi\.org/i.test(q))) {
    const doi = decodeURIComponent(d[1]);
    const ax = doi.match(/^10\.48550\/arxiv\.(.+)$/i);
    return ax ? { kind: 'arxiv', id: ax[1] } : { kind: 'doi', doi };
  }
  if (isUrl) return { kind: 'url', url: q };
  return { kind: 'title', text: q };
}

// ---------------------------------------------------------------- arXiv
function parseArxiv(xml) {
  return xml.split('<entry>').slice(1).map(e => {
    const tag = t => (e.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || '';
    const idUrl = tag('id');
    const id = (idUrl.match(/abs\/(.+?)(v\d+)?$/) || [])[1] || '';
    const authors = [...e.matchAll(/<name>([\s\S]*?)<\/name>/g)].map(m => clean(m[1]));
    return {
      source: 'arXiv',
      title: clean(tag('title')),
      authors: authors.join(', '),
      year: Number((tag('published') || '').slice(0, 4)) || null,
      venue: clean(tag('arxiv:journal_ref')) || 'arXiv',
      doi: clean(tag('arxiv:doi')),
      arxivId: id,
      abstract: clean(tag('summary')),
      pdfUrl: id ? `https://arxiv.org/pdf/${id}` : '',
      landingUrl: id ? `https://arxiv.org/abs/${id}` : idUrl,
    };
  }).filter(r => r.arxivId && r.title && !/^error$/i.test(r.title));
}

async function arxivById(id) {
  const r = await get(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`);
  return parseArxiv(await r.text());
}

async function arxivSearch(text, n = 5) {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).slice(0, 10);
  if (!words.length) return [];
  const qs = words.map(w => `ti:${encodeURIComponent(w)}`).join('+AND+');
  const r = await get(`https://export.arxiv.org/api/query?search_query=${qs}&max_results=${n}`);
  return parseArxiv(await r.text());
}
const STOP = new Set('the and for with from that this into via are using use based towards toward over under its our their your a an of on in to by is as at or be we can not'.split(' '));

// ---------------------------------------------------------------- OpenAlex / Crossref
const OA_FIELDS = 'id,doi,title,publication_year,authorships,primary_location,best_oa_location,locations,open_access,abstract_inverted_index,type';

function fromOpenAlex(w) {
  const doi = (w.doi || '').replace(/^https?:\/\/doi\.org\//i, '');
  const arxivLoc = (w.locations || []).find(l => /arxiv/i.test(l?.source?.display_name || '') || /arxiv\.org/.test(l?.landing_page_url || ''));
  const arxivId = ((arxivLoc?.landing_page_url || '').match(/arxiv\.org\/abs\/(.+?)(v\d+)?$/) || doi.match(/^10\.48550\/arxiv\.(.+)$/i) || [])[1] || '';
  const pdfs = [w.best_oa_location?.pdf_url, ...(w.locations || []).map(l => l?.pdf_url)].filter(Boolean);
  let pdfUrl = pdfs[0] || '';
  if (!pdfUrl && arxivId) pdfUrl = `https://arxiv.org/pdf/${arxivId}`;
  let abstract = '';
  if (w.abstract_inverted_index) {
    const pos = [];
    for (const [word, idx] of Object.entries(w.abstract_inverted_index)) for (const i of idx) pos[i] = word;
    abstract = pos.filter(Boolean).join(' ');
  }
  return {
    source: 'OpenAlex',
    title: clean(w.title),
    authors: (w.authorships || []).map(a => a.author?.display_name).filter(Boolean).join(', '),
    year: w.publication_year || null,
    venue: w.primary_location?.source?.display_name || (arxivId ? 'arXiv' : ''),
    doi: /^10\.48550\//.test(doi) ? '' : doi,
    arxivId,
    abstract,
    pdfUrl,
    landingUrl: w.primary_location?.landing_page_url || (doi ? `https://doi.org/${doi}` : ''),
  };
}

async function openAlexSearch(text, n = 6) {
  const j = await getJson(`https://api.openalex.org/works?search=${encodeURIComponent(text)}&per-page=${n}&select=${OA_FIELDS}`);
  return (j.results || []).map(fromOpenAlex).filter(r => r.title);
}
async function openAlexDoi(doi) {
  const j = await getJson(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}?select=${OA_FIELDS}`);
  return fromOpenAlex(j);
}
async function crossrefDoi(doi) {
  const j = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  const m = j.message || {};
  const pdf = (m.link || []).find(l => /pdf/i.test(l['content-type'] || ''))?.URL || '';
  return {
    source: 'Crossref',
    title: clean((m.title || [])[0]),
    authors: (m.author || []).map(a => [a.given, a.family].filter(Boolean).join(' ')).join(', '),
    year: m.issued?.['date-parts']?.[0]?.[0] || null,
    venue: clean((m['container-title'] || [])[0]),
    doi,
    arxivId: '',
    abstract: clean(m.abstract),
    pdfUrl: pdf,
    landingUrl: m.URL || `https://doi.org/${doi}`,
  };
}

// ---------------------------------------------------------------- 网页链接
async function fromUrl(url) {
  const r = await get(url, { accept: 'text/html,application/pdf;q=0.9,*/*;q=0.8' });
  const type = r.headers.get('content-type') || '';
  if (/pdf/i.test(type) || /\.pdf(\?|$)/i.test(r.url)) {
    try { r.body?.cancel(); } catch {}
    return [{ source: '链接', title: decodeURIComponent(r.url.split('/').pop().replace(/\.pdf.*$/i, '')).replace(/[_+-]+/g, ' '), authors: '', year: null, venue: '', doi: '', arxivId: '', abstract: '', pdfUrl: r.url, landingUrl: url, direct: true }];
  }
  const html = (await r.text()).slice(0, 600_000);
  const pageTitle = clean((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  if (r.status === 403 || r.status === 429 || /verifying your browser|just a moment|attention required|access denied|are you a robot|captcha/i.test(pageTitle)) {
    throw new Error('这个网站拦截了自动访问。可以在浏览器里打开链接、下载 PDF 后拖进论文库，或者直接搜索论文标题');
  }
  const meta = name => [...html.matchAll(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, 'gi'))].map(m => decode((m[0].match(/content=["']([^"']*)["']/i) || [])[1] || '')).filter(Boolean);
  const title = meta('citation_title')[0] || meta('og:title')[0] || clean((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  let pdfUrl = meta('citation_pdf_url')[0] || '';
  if (pdfUrl) pdfUrl = new URL(pdfUrl, r.url).href;
  const doi = (meta('citation_doi')[0] || meta('dc.identifier')[0] || '').replace(/^doi:/i, '');
  const result = {
    source: new URL(r.url).hostname.replace(/^www\./, ''),
    title: clean(title),
    authors: meta('citation_author').join(', '),
    year: Number((meta('citation_publication_date')[0] || meta('citation_date')[0] || meta('citation_online_date')[0] || '').slice(0, 4)) || null,
    venue: meta('citation_conference_title')[0] || meta('citation_journal_title')[0] || '',
    doi: DOI.test(doi) ? doi.match(DOI)[1] : '',
    arxivId: '',
    abstract: clean(meta('citation_abstract')[0] || meta('description')[0] || ''),
    pdfUrl,
    landingUrl: r.url,
  };
  // 网页上没有 PDF 链接时，用 DOI 再查一次有没有免费版本
  if (!result.pdfUrl && result.doi) {
    try { const o = await openAlexDoi(result.doi); if (o.pdfUrl) return [{ ...result, pdfUrl: o.pdfUrl, arxivId: o.arxivId }]; } catch {}
  }
  if (!result.title) throw new Error('这个网页里没找到论文信息');
  return [result];
}

// ---------------------------------------------------------------- 对外接口
const key = r => (r.doi ? `doi:${r.doi.toLowerCase()}` : '') || (r.arxivId ? `ax:${r.arxivId}` : '') || `t:${r.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')}`;
const tkey = r => r.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export async function search(q) {
  const c = classify(q);
  let results = [];
  const errors = [];
  const attempt = async (name, fn) => { try { return await fn(); } catch (e) { errors.push(`${name}: ${e.name === 'AbortError' ? '超时' : e.message}`); return []; } };
  if (c.kind === 'arxiv') results = await attempt('arXiv', () => arxivById(c.id));
  else if (c.kind === 'doi') {
    let r = await attempt('OpenAlex', async () => [await openAlexDoi(c.doi)]);
    if (!r.length || !r[0].title) r = await attempt('Crossref', async () => [await crossrefDoi(c.doi)]);
    results = r;
  } else if (c.kind === 'url') {
    try { results = await fromUrl(c.url); } catch (e) { errors.push(e.name === 'AbortError' ? '网页打开超时' : e.message); }
  }
  else {
    const [ax, oa] = await Promise.all([attempt('arXiv', () => arxivSearch(c.text)), attempt('OpenAlex', () => openAlexSearch(c.text))]);
    // 合并：同一篇论文（DOI / arXiv / 标题相同）只保留一条，并补全 PDF
    const merged = [];
    for (const r of [...oa, ...ax]) {
      const same = merged.find(m => key(m) === key(r) || tkey(m) === tkey(r) || (r.arxivId && m.arxivId === r.arxivId));
      if (same) { for (const k of Object.keys(r)) if (!same[k] && r[k]) same[k] = r[k]; }
      else merged.push({ ...r });
    }
    // 标题最像的排前面
    const words = new Set(tkeyWords(c.text));
    const score = r => { const w = tkeyWords(r.title); return w.filter(x => words.has(x)).length / Math.max(words.size, w.length, 1) + (r.pdfUrl ? 0.05 : 0); };
    results = merged.sort((a, b) => score(b) - score(a)).slice(0, 8);
  }
  return { kind: c.kind, results, errors };
}
const tkeyWords = s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// 下载 PDF；不是 PDF（比如需要登录的页面）就报错
export async function downloadPdf(url, maxBytes = 150 * 1024 * 1024) {
  const r = await get(url, { accept: 'application/pdf,*/*;q=0.5', timeout: 90_000 });
  if (r.status === 401 || r.status === 403) throw new Error('这个网站不允许直接下载 PDF（可能需要登录或学校权限）');
  if (!r.ok) throw new Error(`下载失败（${r.status}）`);
  const reader = r.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) { reader.cancel(); throw new Error('文件太大'); }
    chunks.push(value);
  }
  const buf = Buffer.concat(chunks);
  if (buf.subarray(0, 1024).indexOf('%PDF-') < 0) throw new Error('这个网站不允许直接下载 PDF（可能需要登录或学校权限）');
  return buf;
}
