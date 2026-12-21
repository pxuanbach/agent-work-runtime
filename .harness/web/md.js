// Small, safe Markdown renderer. Escapes all input first, then applies a
// limited set of block/inline rules. Task/decision IDs become in-app links.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function linkIds(html) {
  // Only touch text outside tags and outside existing anchors.
  let depth = 0;
  return html.split(/(<[^>]+>)/g).map((part) => {
    if (part.startsWith('<')) {
      if (/^<a[\s>]/i.test(part)) depth++;
      else if (/^<\/a>/i.test(part)) depth = Math.max(0, depth - 1);
      return part;
    }
    if (depth) return part;
    return part.replace(/\b([TDL]-\d{4})\b/g, '<a class="idlink" href="#/item/$1">$1</a>');
  }).join('');
}

// Resolve an image src against the task directory. Relative only; anything else is dropped.
function imageUrl(srcEsc, assetBase) {
  const src = srcEsc.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  if (!assetBase || /^([a-z][a-z0-9+.-]*:|\/)/i.test(src) || src.includes('\\')) return null;
  const out = [];
  for (const seg of src.split(/[?#]/)[0].split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { if (!out.length) return null; out.pop(); continue; }
    let d = seg; try { d = decodeURIComponent(seg); } catch { /* keep raw */ }
    if (d === '..' || d.includes('/') || d.includes('\\')) return null;
    out.push(d);
  }
  if (!out.length) return null;
  return assetBase + out.map(encodeURIComponent).join('/');
}

function inline(s, opts = {}) {
  const codes = [];
  const imgs = [];
  let out = esc(s).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
    const url = imageUrl(src, opts.assetBase);
    imgs.push(url ? `<img src="${esc(url)}" alt="${alt}" loading="lazy">` : (alt ? `<span class="md-noimg">${alt}</span>` : ''));
    return `\u0001${imgs.length - 1}\u0001`;
  });
  out = out
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\s][^_]*)_(?=[^\w]|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => {
      const id = href.match(/([TDL]-\d{4})/);
      if (id && !/^https?:/i.test(href)) return `<a class="idlink" href="#/item/${id[1]}">${text}</a>`;
      if (/^https?:\/\//i.test(href)) return `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
      return text;
    });
  out = linkIds(out);
  return out.replace(/\u0001(\d+)\u0001/g, (_, i) => imgs[Number(i)]).replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
}

// Split a table row on unescaped pipes that are outside `code` spans.
function splitRow(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const cells = []; let cur = '', code = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '\\' && t[i + 1] === '|') { cur += '|'; i++; continue; }
    if (c === '`') code = !code;
    if (c === '|' && !code) { cells.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}
const isSep = (line) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line) && line.includes('-');
const isRow = (line) => line.includes('|') && line.trim() !== '';

export function renderMarkdown(src, opts = {}) {
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  const inl = (t) => inline(t, opts);
  const html = [];
  let para = [], list = null, inCode = false, code = [];
  const flushPara = () => { if (para.length) { html.push(`<p>${inl(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (list) { html.push(`<${list.tag}>${list.items.join('')}</${list.tag}>`); list = null; } };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (inCode) {
      if (/^```/.test(line)) { html.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); inCode = false; code = []; }
      else code.push(line);
      continue;
    }
    if (/^```/.test(line)) { flushPara(); flushList(); inCode = true; continue; }
    let m;
    if (isRow(line) && i + 1 < lines.length && isSep(lines[i + 1])) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''));
      if (head.length === align.length) {
        flushPara(); flushList();
        const cell = (tag, c, k) => `<${tag}${align[k] ? ` style="text-align:${align[k]}"` : ''}>${inl(c)}</${tag}>`;
        const rows = [];
        i += 2;
        while (i < lines.length && isRow(lines[i])) {
          const cells = splitRow(lines[i]);
          rows.push(`<tr>${head.map((_, k) => cell('td', cells[k] || '', k)).join('')}</tr>`);
          i++;
        }
        i--;
        html.push(`<div class="md-table"><table><thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`);
        continue;
      }
    }
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { flushPara(); flushList(); const n = Math.min(m[1].length + 1, 6); html.push(`<h${n}>${inl(m[2])}</h${n}>`); continue; }
    if ((m = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/))) {
      flushPara(); if (!list || list.tag !== 'ul') { flushList(); list = { tag: 'ul', items: [] }; }
      const done = m[1].toLowerCase() === 'x';
      list.items.push(`<li class="check${done ? ' done' : ''}"><span class="box" aria-hidden="true">${done ? '✓' : ''}</span><span class="check-text">${inl(m[2])}</span></li>`); continue;
    }
    if ((m = line.match(/^\s*[-*]\s+(.*)$/))) { flushPara(); if (!list || list.tag !== 'ul') { flushList(); list = { tag: 'ul', items: [] }; } list.items.push(`<li>${inl(m[1])}</li>`); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { flushPara(); if (!list || list.tag !== 'ol') { flushList(); list = { tag: 'ol', items: [] }; } list.items.push(`<li>${inl(m[1])}</li>`); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flushPara(); flushList(); html.push(`<blockquote>${inl(m[1])}</blockquote>`); continue; }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) { flushPara(); flushList(); html.push('<hr>'); continue; }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    flushList(); para.push(line.trim());
  }
  if (inCode) html.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
  flushPara(); flushList();
  return html.join('\n');
}

export { esc };
