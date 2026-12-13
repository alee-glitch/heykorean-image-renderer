// v3.js — 캐러셀 템플릿 V3 ("사람이 만든 것 같은" 디자인 시스템 v1, 2026-12-13)
//   POST /render/v3          카드 한 장 → PNG 1080x1350
//   POST /render/v3/bundle   묶음 JSON → { ok, slides, issues, warnings, cards }
//   POST /render/v3/check    그리지 않고 검수만
//   /render/v2, /render/v2/bundle 에 "style": "v3" 를 넣어도 여기로 온다. 넣지 않으면 v2 그대로다.
// 기준: 장마다 밀도가 다르다 · 박스는 얹기만(직각, 그림자·그라데이션 없음) · 로고는 커버에만 작게 ·
//       페이지 표시는 하단 진행바 하나 · 강조는 브랜드 블루 하나 · 영어 원문은 세리프 · 이모지·"…" 잘림 없음.
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const fetch = require('node-fetch');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const W = 1080, H = 1350, PX = 84, CW = W - PX * 2;
const COL = {
  bg: '#FAF8F4', paper: '#FFFFFF', ink: '#191F28', sub: '#5B6470', mute: '#9AA1AB', line: '#E7E3DB',
  accent: '#0096FA', hl: '#BFE3FF', black: '#000000', split: '#EEEBE4',
};
// 주간 공고 커버 바탕: 축별 옅은 색 (기존 결정)
const TINT = { region: '#E8F4FE', cond: '#E6F7EF', job: '#EFEBFE' };
const HANDLE = '@heykorean.job';
const WORDMARK = 'HeyKorean Job';

// ── 폰트 ──
const fontsDir = path.join(__dirname, 'fonts');
const FAM = {};
function reg(file, name) {
  const p = path.join(fontsDir, file);
  if (fs.existsSync(p)) { GlobalFonts.registerFromPath(p, name); return name; }
  return null;
}
[[300, 'Pretendard-Light.otf'], [400, 'Pretendard-Regular.otf'], [500, 'Pretendard-Medium.otf'],
 [600, 'Pretendard-SemiBold.otf'], [700, 'Pretendard-Bold.ttf'], [800, 'Pretendard-ExtraBold.otf']]
  .forEach(([w, f]) => { FAM[w] = reg(f, 'PretV3-' + w); });
FAM[400] = FAM[400] || reg('Pretendard-Regular.ttf', 'PretV3-400b') || 'sans-serif';
[300, 500, 600, 700, 800].forEach((w) => { FAM[w] = FAM[w] || FAM[w > 500 ? 700 : 400] || FAM[400]; });
FAM[700] = FAM[700] || FAM[400]; FAM[800] = FAM[800] || FAM[700];
const SERIF = reg('NotoSerif-Regular.ttf', 'SerifV3') || FAM[400];
const SERIF_I = reg('NotoSerif-Italic.ttf', 'SerifV3i') || SERIF;

function setFont(ctx, w, size, serif) {
  if (serif) { ctx.font = `${size}px "${serif === 'i' ? SERIF_I : SERIF}"`; ctx.letterSpacing = '0px'; return; }
  ctx.font = `${size}px "${FAM[w] || FAM[400]}"`;
  ctx.letterSpacing = `${(-0.025 * size).toFixed(2)}px`;
}
const ASC = 0.928, CONTENT = 1.172;
const baseline = (top, lh, size) => top + (lh - CONTENT * size) / 2 + ASC * size;

// ── 글 검사 도구 ──
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{20E3}]/u;
const s = (v) => (v == null ? '' : String(v)).replace(/[ \t]{2,}/g, ' ').trim();
const BANNED = ['알아보세요', '총정리', '핵심 포인트', '핵심포인트', '꿀팁 대방출', '완벽 가이드', '완벽가이드', '여러분'];
const plain = (t) => s(t).replace(/\*\*|==/g, '');

// ── 강조가 섞인 글 ──
// **단어** → 브랜드 블루, ==단어== → 형광펜 상자, "English" → 세리프 인용
function parseRich(t) {
  const out = []; const str = s(t); const re = /\*\*([^*]+)\*\*|==([^=]+)==|"([^"]*[A-Za-z][^"]*)"/g; let last = 0, m;
  while ((m = re.exec(str))) {
    if (m.index > last) out.push({ t: str.slice(last, m.index), st: 'n' });
    if (m[1] != null) out.push({ t: m[1], st: 'em' });
    else if (m[2] != null) out.push({ t: m[2], st: 'hl' });
    else out.push({ t: '“' + m[3] + '”', st: 'q' });
    last = re.lastIndex;
  }
  if (last < str.length) out.push({ t: str.slice(last), st: 'n' });
  return out;
}
const emCount = (t) => parseRich(t).filter((x) => x.st === 'em' || x.st === 'hl').length;
// 줄 나누기. 한 줄은 [{t, st}] 조각. \n 은 강제 줄바꿈(말 끊기는 곳에서 수동으로 끊을 때)
function layout(ctx, t, size, w, maxW, opt = {}) {
  const lines = [];
  for (const para of s(t).split(/\\n|\n/)) {
    const words = []; let cur = [];
    parseRich(para).forEach((sg) => sg.t.split(/( )/).forEach((p) => {
      if (p === ' ') { if (cur.length) words.push(cur); cur = []; } else if (p) cur.push({ t: p, st: sg.st });
    }));
    if (cur.length) words.push(cur);
    const width = (pcs) => pcs.reduce((a, pc) => { font(ctx, pc.st, w, size, opt); return a + ctx.measureText(pc.t).width; }, 0);
    setFont(ctx, w, size); const sp = ctx.measureText(' ').width;
    let line = [], lw = 0;
    words.forEach((wd) => {
      let ww = width(wd);
      if (line.length && lw + sp + ww > maxW) { lines.push(line); line = []; lw = 0; }
      if (!line.length && ww > maxW) {           // 한 단어가 줄보다 길면 글자 단위로 끊는다
        let rest = wd.map((x) => ({ ...x }));
        while (width(rest) > maxW) {
          const flat = []; rest.forEach((pc) => [...pc.t].forEach((ch) => flat.push({ t: ch, st: pc.st })));
          let n = flat.length; while (n > 1 && width(flat.slice(0, n)) > maxW) n--;
          lines.push(merge(flat.slice(0, n))); rest = merge(flat.slice(n));
        }
        line = rest; lw = width(rest); return;
      }
      if (line.length) { line.push({ t: ' ', st: wd[0].st === line[line.length - 1].st ? wd[0].st : 'n' }); lw += sp; }
      line.push(...wd); lw += ww;
    });
    if (line.length) lines.push(line);
  }
  return lines;
}
function merge(pcs) { const o = []; pcs.forEach((p) => { const l = o[o.length - 1]; if (l && l.st === p.st) l.t += p.t; else o.push({ ...p }); }); return o; }
function font(ctx, st, w, size, opt) {
  if (st === 'q') return setFont(ctx, w, size * 0.96, opt.serifUpright ? 'r' : 'i');
  setFont(ctx, st === 'em' && opt.emBold ? Math.max(w, 700) : w, size);
}
function lineWidth(ctx, line, size, w, opt = {}) { return line.reduce((a, pc) => { font(ctx, pc.st, w, size, opt); return a + ctx.measureText(pc.t).width; }, 0); }
// 한 줄 그리기. color = 기본색, opt.accent = 강조색
function drawLine(ctx, line, x, top, lh, size, w, color, opt = {}) {
  let cx = x; const by = baseline(top, lh, size);
  if (opt.align === 'right') cx = x - lineWidth(ctx, line, size, w, opt);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  line.forEach((pc) => {
    font(ctx, pc.st, w, size, opt);
    const pw = ctx.measureText(pc.t).width;
    if (pc.st === 'hl' && pc.t.trim()) {
      ctx.fillStyle = opt.hl || COL.hl;
      ctx.fillRect(cx - 4, by - size * 0.78, pw + 8, size * 0.98);
    }
    ctx.fillStyle = pc.st === 'em' ? (opt.accent || COL.accent) : (pc.st === 'hl' ? (opt.hlInk || COL.ink) : color);
    ctx.fillText(pc.t, cx, by);
    if (opt.strike) { ctx.fillRect(cx, by - size * 0.32, pw, Math.max(3, size * 0.06)); }
    cx += pw;
  });
  return cx;
}
// 문단 하나: 크기를 줄여 가며 maxLines 안에 넣는다. 못 넣으면 issue.
function fitPara(ctx, c, field, t, { size, min, w, maxW, maxLines, lhr = 1.3, opt = {} }) {
  let sz = size, lines;
  for (; ; sz -= 2) {
    lines = layout(ctx, t, sz, w, maxW, opt);
    if (lines.length <= maxLines || sz - 2 < min) break;
  }
  if (lines.length > maxLines) issue(c, field, 'too_long', `${maxLines}줄을 넘어요. 글을 줄여 주세요.`);
  return { lines, size: sz, lh: Math.round(sz * lhr), h: lines.length * Math.round(sz * lhr) };
}
function drawPara(ctx, p, x, top, w, color, opt) { p.lines.forEach((l, i) => drawLine(ctx, l, x, top + i * p.lh, p.lh, p.size, w, color, opt)); return top + p.h; }
function issue(c, field, problem, detail) { (c._issues = c._issues || []).push({ field, problem, detail }); }

// ── 사진 ──
const photoCache = new Map();
async function loadPhoto(src) {
  if (!src || typeof src !== 'string') return null;
  if (photoCache.has(src)) return photoCache.get(src);
  let img = null;
  try {
    let buf;
    const local = /^[a-z0-9-]{3,80}$/.test(src) && path.join(__dirname, 'photos', src + '.jpg');
    if (local) { if (!fs.existsSync(local)) throw new Error('photos/ 에 없는 사진: ' + src); buf = fs.readFileSync(local); }
    else if (src.startsWith('data:image/')) buf = Buffer.from(src.split(',')[1], 'base64');
    else if (/^https:\/\//i.test(src)) {
      const r = await fetch(src, { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!r.ok) throw new Error('photo ' + r.status);
      buf = await r.buffer();
    } else throw new Error('photo 는 https 주소나 data URL 이어야 해요');
    const jpg = await sharp(buf).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    img = await loadImage(jpg);
  } catch (e) { img = null; }
  if (photoCache.size > 60) photoCache.clear();
  photoCache.set(src, img);
  return img;
}
// 사진을 상자에 꽉 채운다(잘라서). fy = 세로 초점 0~100
function drawCover(ctx, img, x, y, w, h, fx = 50, fy = 50) {
  const r = Math.max(w / img.width, h / img.height);
  const sw = w / r, sh = h / r;
  const sx = (img.width - sw) * (fx / 100), sy = (img.height - sh) * (fy / 100);
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
// 사진 위 글: 하단 그라데이션(0→60%)만
function bottomFade(ctx, from = 0.42) {
  const g = ctx.createLinearGradient(0, H * from, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = g; ctx.fillRect(0, H * from, W, H * (1 - from));
}

// ── 공통 장식: 가장자리 메타 정보 + 하단 진행바 ──
const META = 24;
function drawMeta(ctx, c, dark) {
  const col = dark ? 'rgba(255,255,255,0.78)' : COL.mute;
  setFont(ctx, 500, META); ctx.fillStyle = col; ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left'; ctx.fillText(HANDLE, PX, 74);
  if (s(c.series)) { ctx.textAlign = 'right'; ctx.fillText(s(c.series), W - PX, 74); ctx.textAlign = 'left'; }
}
function drawProgress(ctx, c, dark) {
  const n = Number(c.total) || 0, i = Number(c.page) || 0; if (!n || !i) return;
  const y = H - 10, h = 10;
  ctx.fillStyle = dark ? 'rgba(255,255,255,0.25)' : COL.line; ctx.fillRect(0, y, W, h);
  ctx.fillStyle = COL.accent; ctx.fillRect(0, y, Math.round(W * i / n), h);
}
const TOP = 150, BOTTOM = H - 96;   // 본문이 들어가는 세로 범위

// ── 장 종류 ──
// cover: variant "photo"(사진 풀블리드) | "black"(정보 커버) | "tint"(공고 커버, 축별 옅은 색 + 비대칭 사진)
async function drawCoverCard(ctx, c, dry) {
  const img = dry ? null : await loadPhoto(c.photo);
  const variant = c.variant || (c.photo ? 'photo' : 'black');
  if (variant === 'photo' && !c.photo) issue(c, 'photo', 'missing', '사진 커버는 photo 가 필요해요.');
  const dark = variant !== 'tint';
  ctx.fillStyle = variant === 'tint' ? (TINT[c.axis] || TINT.region) : COL.black; ctx.fillRect(0, 0, W, H);
  if (variant === 'photo' && img) { drawCover(ctx, img, 0, 0, W, H, c.photo_x, c.photo_y); bottomFade(ctx, 0.38); }
  if (variant === 'tint' && c.photo) {
    // 비대칭: 사진을 오른쪽 위에 걸치고, 글은 왼쪽 아래
    if (img) drawCover(ctx, img, 440, 0, W - 440, 700, c.photo_x, c.photo_y);
  }
  const ink = dark ? '#FFFFFF' : COL.ink, soft = dark ? 'rgba(255,255,255,0.82)' : COL.sub;
  // 위 가장자리: 시리즈명(왼쪽), 워드마크(오른쪽, 커버에만)
  setFont(ctx, 500, META); ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = variant === 'tint' && c.photo ? COL.ink : soft; ctx.textAlign = 'left';
  if (s(c.series)) ctx.fillText(s(c.series), PX, 74);
  setFont(ctx, 800, 26); ctx.fillStyle = variant === 'tint' && c.photo ? '#FFFFFF' : ink; ctx.textAlign = 'right';
  ctx.fillText(WORDMARK, W - PX, 74); ctx.textAlign = 'left';
  // 아래에서부터 쌓는다: 숫자 한 줄 → 제목 → 윗줄
  const title = fitPara(ctx, c, 'title', c.title, { size: 100, min: 76, w: 800, maxW: CW, maxLines: 2, lhr: 1.2 });
  const kick = s(c.kicker) ? fitPara(ctx, c, 'kicker', c.kicker, { size: 56, min: 44, w: 300, maxW: CW, maxLines: 2, lhr: 1.3 }) : null;
  const numLine = s(c.num_line);
  if (numLine) { setFont(ctx, 600, 30); if (ctx.measureText(plain(numLine)).width > CW) issue(c, 'num_line', 'too_long', '아래 숫자 줄이 한 줄을 넘어요.'); }
  if (variant === 'black') {
    // 정보 커버: 위쪽 1/3 에 제목, 아래 끝에 숫자 한 줄
    let y = 380;
    if (kick) y = drawPara(ctx, kick, PX, y, 300, soft) + 22;
    drawPara(ctx, title, PX, y, 800, ink, { accent: COL.accent });
    if (numLine) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(PX, H - 190, 64, 4);
      drawLine(ctx, layout(ctx, numLine, 32, 600, CW)[0] || [], PX, H - 166, 44, 32, 600, ink, { accent: COL.accent });
    }
    return;
  }
  let y = H - 110;
  if (numLine) { y -= 44; drawLine(ctx, layout(ctx, numLine, 30, 600, CW)[0] || [], PX, y, 44, 30, 600, soft, { accent: dark ? '#7CC8FF' : COL.accent }); y -= 34; }
  y -= title.h; drawPara(ctx, title, PX, y, 800, ink, { accent: dark ? '#7CC8FF' : COL.accent });
  if (kick) { y -= kick.h + 18; drawPara(ctx, kick, PX, y, 300, ink); }
  if (variant === 'tint' && !c.photo && y < 300) issue(c, 'title', 'overflow', '커버 글이 너무 길어요.');
}

// hook: 한 문장 크게. label 은 작은 머리말("결론부터", "누구에게")
async function drawHook(ctx, c, dry) {
  const img = dry ? null : await loadPhoto(c.photo);
  const dark = !!c.photo;
  ctx.fillStyle = dark ? COL.black : COL.bg; ctx.fillRect(0, 0, W, H);
  if (img) { drawCover(ctx, img, 0, 0, W, H, c.photo_x, c.photo_y); bottomFade(ctx, 0.35); }
  drawMeta(ctx, c, dark);
  const ink = dark ? '#FFFFFF' : COL.ink, sub = dark ? 'rgba(255,255,255,0.85)' : COL.sub;
  const xl = c.size === 'xl';
  const main = fitPara(ctx, c, 'text', c.text, xl ? { size: 132, min: 96, w: 800, maxW: CW, maxLines: 3, lhr: 1.14 } : { size: 80, min: 56, w: 700, maxW: CW, maxLines: 5, lhr: 1.32 });
  const subP = s(c.sub) ? fitPara(ctx, c, 'sub', c.sub, { size: 40, min: 32, w: 400, maxW: CW, maxLines: 4, lhr: 1.55 }) : null;
  const labelH = s(c.label) ? 76 : 0;
  const total = labelH + main.h + (subP ? 44 + subP.h : 0);
  // 사진이 있으면 아래쪽에, 없으면 위쪽 1/3 에서 시작(가운데 정렬하지 않는다)
  let y = dark ? BOTTOM - 40 - total : Math.max(TOP + 120, Math.min(xl ? 470 : 400, BOTTOM - total));
  if (y < TOP) issue(c, 'text', 'overflow', '한 장에 넣기엔 글이 많아요.');
  if (labelH) { drawLine(ctx, layout(ctx, c.label, 34, 700, CW)[0], PX, y, 48, 34, 700, dark ? '#7CC8FF' : COL.accent); y += labelH; }
  y = drawPara(ctx, main, PX, y, xl ? 800 : 700, ink, { accent: dark ? '#7CC8FF' : COL.accent });
  if (subP) drawPara(ctx, subP, PX, y + 44, 400, sub, { accent: dark ? '#7CC8FF' : COL.accent, emBold: true });
  drawProgress(ctx, c, dark);
}

// text: 머리 + 짧은 문단 2~4개 (+ 출처 한 줄)
async function drawText(ctx, c) {
  ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H); drawMeta(ctx, c);
  let y = TOP + 70;
  if (s(c.label)) { drawLine(ctx, layout(ctx, c.label, 32, 700, CW)[0], PX, y, 44, 32, 700, COL.accent); y += 66; }
  const head = fitPara(ctx, c, 'head', c.head, { size: 66, min: 50, w: 800, maxW: CW, maxLines: 3, lhr: 1.26 });
  y = drawPara(ctx, head, PX, y, 800, COL.ink, { accent: COL.accent }) + 64;
  const body = (Array.isArray(c.body) ? c.body : [c.body]).filter((x) => s(x));
  if (body.length > 4) issue(c, 'body', 'too_many', '문단은 4개까지예요.');
  body.forEach((t, i) => {
    const p = fitPara(ctx, c, `body[${i}]`, t, { size: 42, min: 34, w: 400, maxW: CW, maxLines: 5, lhr: 1.6 });
    y = drawPara(ctx, p, PX, y, 400, COL.ink, { accent: COL.accent, emBold: true }) + 40;
  });
  if (s(c.source)) { setFont(ctx, 500, 24); ctx.fillStyle = COL.mute; ctx.fillText(s(c.source), PX, BOTTOM - 4); }
  if (y > BOTTOM - 40) issue(c, 'body', 'overflow', '내용이 장을 넘어요. 문단을 줄여요.');
  drawProgress(ctx, c);
}

// list: 상자 제목 + 번호 리스트 3~20줄. 줄이 많을수록 글자를 줄인다.
async function drawList(ctx, c) {
  ctx.fillStyle = c.paper ? COL.paper : COL.bg; ctx.fillRect(0, 0, W, H); drawMeta(ctx, c);
  const items = (Array.isArray(c.items) ? c.items : []).filter((x) => s(x));
  if (items.length < 3 || items.length > 20) issue(c, 'items', 'count', `리스트는 3~20줄이에요. 지금 ${items.length}줄이에요.`);
  let y = TOP + 40;
  if (s(c.head)) {
    // 제목은 글 길이만큼만 덮는 검정 직각 상자
    const hp = fitPara(ctx, c, 'head', c.head, { size: 46, min: 36, w: 800, maxW: CW - 44, maxLines: 2, lhr: 1.3 });
    hp.lines.forEach((l, i) => {
      const lw = lineWidth(ctx, l, hp.size, 800);
      ctx.fillStyle = COL.ink; ctx.fillRect(PX, y + i * (hp.lh + 8), lw + 44, hp.lh + 8);
      drawLine(ctx, l, PX + 22, y + i * (hp.lh + 8) + 4, hp.lh, hp.size, 800, '#FFFFFF', { accent: '#7CC8FF' });
    });
    y += hp.lines.length * (hp.lh + 8) + 72;
  }
  const n = items.length;
  const T = n <= 6 ? { size: 46, lhr: 1.45, gap: 40, lines: 3 } : n <= 12 ? { size: 36, lhr: 1.45, gap: 18, lines: 2 } : { size: 30, lhr: 1.4, gap: 6, lines: 1 };
  const numW = n >= 10 ? 70 : (n <= 6 ? 62 : 54);
  const plans = items.map((t, i) => fitPara(ctx, c, `items[${i}]`, t, { size: T.size, min: T.size - 4, w: 400, maxW: CW - numW, maxLines: T.lines, lhr: T.lhr }));
  const need = plans.reduce((a, p) => a + p.h + T.gap, 0) + (s(c.note) ? 70 : 0);
  if (y + need > BOTTOM) issue(c, 'items', 'overflow', '리스트가 장을 넘어요. 줄을 줄이거나 두 장으로 나눠요.');
  // 남는 공간은 줄 사이에 조금만 나눈다(빈 장처럼 보이지 않게, 꽉 차지도 않게)
  const spare = Math.max(0, Math.min(40, (BOTTOM - y - need) / Math.max(1, n)));
  plans.forEach((p, i) => {
    const no = `${(c.start || 1) + i}.`;
    drawLine(ctx, [{ t: no, st: 'n' }], PX, y, p.lh, p.size, 700, COL.ink);
    y = drawPara(ctx, p, PX + numW, y, 400, COL.ink, { accent: COL.accent, emBold: true }) + T.gap + spare;
  });
  if (s(c.note)) { const np = fitPara(ctx, c, 'note', c.note, { size: 26, min: 24, w: 500, maxW: CW, maxLines: 2, lhr: 1.4 }); drawPara(ctx, np, PX, BOTTOM - np.h, 500, COL.mute); }
  drawProgress(ctx, c);
}

// quote: "하나/둘/셋" + 영어 원문 인용(세리프) + 풀이
async function drawQuote(ctx, c, dry) {
  const img = dry ? null : await loadPhoto(c.photo);
  ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H); drawMeta(ctx, c);
  const photoH = c.photo ? 430 : 0;
  if (img) drawCover(ctx, img, 0, H - photoH, W, photoH, c.photo_x, c.photo_y);
  let y = TOP + 60;
  if (s(c.label)) { const lp = fitPara(ctx, c, 'label', c.label, { size: 72, min: 52, w: 300, maxW: CW, maxLines: 1 }); y = drawPara(ctx, lp, PX, y, 300, COL.ink) + 40; }
  const q = s(c.quote); if (!q) issue(c, 'quote', 'missing', '인용할 영어 원문이 없어요.');
  const qp = fitPara(ctx, c, 'quote', '“' + q.replace(/^["“]|["”]$/g, '') + '”', { size: 64, min: 46, w: 400, maxW: CW, maxLines: 3, lhr: 1.3, opt: {} });
  // 세리프로 다시 잰다
  const qlines = serifLines(ctx, qp.lines.map((l) => l.map((x) => x.t).join('')).join(' '), qp.size, CW);
  if (qlines.length > 3) issue(c, 'quote', 'too_long', '인용문이 세 줄을 넘어요.');
  setFont(ctx, 400, qp.size, 'i'); ctx.fillStyle = COL.ink;
  qlines.forEach((l, i) => ctx.fillText(l, PX, baseline(y + i * qp.lh, qp.lh, qp.size)));
  y += qlines.length * qp.lh + 22;
  ctx.fillStyle = COL.accent; ctx.fillRect(PX, y, 56, 5); y += 44;
  const kp = fitPara(ctx, c, 'ko', c.ko, { size: 44, min: 34, w: 400, maxW: CW, maxLines: 4, lhr: 1.55 });
  y = drawPara(ctx, kp, PX, y, 400, COL.ink, { accent: COL.accent, emBold: true });
  if (y > (photoH ? H - photoH - 30 : BOTTOM)) issue(c, 'ko', 'overflow', '풀이가 장을 넘어요.');
  drawProgress(ctx, c, false);
}
function serifLines(ctx, t, size, maxW) {
  setFont(ctx, 400, size, 'i'); const out = []; let cur = '';
  s(t).split(' ').forEach((w) => { const tt = cur ? cur + ' ' + w : w; if (ctx.measureText(tt).width <= maxW || !cur) cur = tt; else { out.push(cur); cur = w; } });
  if (cur) out.push(cur); return out;
}

// evidence: 사진(또는 원문 문서)을 크게, 비대칭으로. 흰 글 상자를 그 위에 "얹는다"
async function drawEvidence(ctx, c, dry) {
  const img = dry ? null : await loadPhoto(c.photo);
  ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H); drawMeta(ctx, c);
  let boxTop;
  if (c.photo) {
    const right = c.side === 'right';
    const x = right ? 160 : 0, w = W - 160, y = 120, h = 700;
    if (img) drawCover(ctx, img, x, y, w, h, c.photo_x, c.photo_y);
    else { ctx.fillStyle = '#D9D4CA'; ctx.fillRect(x, y, w, h); }
    if (s(c.tag)) {  // 위치·출처 태그: 검정 직각 상자
      setFont(ctx, 600, 26); const tw = ctx.measureText(s(c.tag)).width + 32;
      const tx = right ? W - tw - 28 : 28;
      ctx.fillStyle = COL.ink; ctx.fillRect(tx, y + 28, tw, 48);
      ctx.fillStyle = '#FFFFFF'; ctx.fillText(s(c.tag), tx + 16, baseline(y + 28, 48, 26));
    }
    boxTop = y + h - 90;
  } else if (Array.isArray(c.doc) && c.doc.length) {
    // 원문 문서: 흰 종이 위에 원문 문구를 그대로 옮긴다(화면 캡처처럼 꾸미지 않는다)
    const y = 130; let yy = y + 44;
    const lines = [];
    c.doc.forEach((t, i) => fitPara(ctx, c, `doc[${i}]`, t, { size: 36, min: 30, w: 400, maxW: CW - 88, maxLines: 4, lhr: 1.5 }).lines.forEach((l) => lines.push(l)));
    const docH = Math.min(800, Math.max(620, 60 + (s(c.doc_label) ? 64 : 0) + lines.length * 56 + 180));
    ctx.fillStyle = COL.paper; ctx.fillRect(PX - 20, y, CW + 40, docH);
    ctx.fillStyle = COL.line; ctx.fillRect(PX - 20, y, CW + 40, 2);
    if (s(c.doc_label)) { setFont(ctx, 600, 26); ctx.fillStyle = COL.mute; ctx.fillText(s(c.doc_label), PX + 24, baseline(yy, 36, 26)); yy += 64; }
    lines.forEach((l, i) => drawLine(ctx, l, PX + 24, yy + i * 56, 56, 36, 400, COL.sub, { hlInk: COL.ink }));
    if (yy + lines.length * 56 > y + docH - 100) issue(c, 'doc', 'overflow', '원문 문구가 너무 길어요.');
    boxTop = y + docH - 80;
  } else { issue(c, 'photo', 'missing', '증거 장은 photo 나 doc 이 필요해요.'); boxTop = 600; }
  // 얹는 글 상자: 흰색, 직각, 그림자 없음, 글 길이만큼만
  const maxBox = CW - 60;
  const hp = fitPara(ctx, c, 'head', c.head, { size: 48, min: 38, w: 700, maxW: maxBox - 64, maxLines: 2, lhr: 1.35 });
  const bp = s(c.body) ? fitPara(ctx, c, 'body', c.body, { size: 38, min: 32, w: 400, maxW: maxBox - 64, maxLines: 4, lhr: 1.55 }) : null;
  const wMax = Math.max(...hp.lines.map((l) => lineWidth(ctx, l, hp.size, 700)), ...(bp ? bp.lines.map((l) => lineWidth(ctx, l, bp.size, 400)) : [0]));
  const bw = Math.min(maxBox, wMax + 64), bh = 40 + hp.h + (bp ? 16 + bp.h : 0) + 40;
  const bx = c.photo && c.side === 'right' ? PX : PX + 36;
  ctx.fillStyle = COL.paper; ctx.fillRect(bx, boxTop, bw, bh);
  let y = drawPara(ctx, hp, bx + 32, boxTop + 40, 700, COL.ink, { accent: COL.accent });
  if (bp) drawPara(ctx, bp, bx + 32, y + 16, 400, COL.sub, { accent: COL.accent, emBold: true });
  if (s(c.caption)) { setFont(ctx, 500, 24); ctx.fillStyle = COL.mute; ctx.fillText(s(c.caption), bx, boxTop + bh + 44); }
  if (boxTop + bh + (s(c.caption) ? 60 : 0) > BOTTOM) issue(c, 'body', 'overflow', '글 상자가 장을 넘어요.');
  drawProgress(ctx, c);
}

// compare: "A가 아니라 B". 위(흐린 쪽)·아래(맞는 쪽) 분할
async function drawCompare(ctx, c) {
  const mid = 610;
  ctx.fillStyle = COL.split; ctx.fillRect(0, 0, W, mid);
  ctx.fillStyle = COL.bg; ctx.fillRect(0, mid, W, H - mid); drawMeta(ctx, c);
  let y = TOP + 40;
  drawLine(ctx, layout(ctx, s(c.no_label) || '이게 아니라', 28, 700, CW)[0], PX, y, 40, 28, 700, COL.mute); y += 60;
  const nh = fitPara(ctx, c, 'no_head', c.no_head, { size: 50, min: 42, w: 700, maxW: CW, maxLines: 2, lhr: 1.3 });
  nh.lines.forEach((l, i) => drawLine(ctx, l, PX, y + i * nh.lh, nh.lh, nh.size, 700, '#8A9099', { strike: true })); y += nh.h + 20;
  if (s(c.no_body)) { const p = fitPara(ctx, c, 'no_body', c.no_body, { size: 32, min: 28, w: 400, maxW: CW, maxLines: 3, lhr: 1.5 }); y = drawPara(ctx, p, PX, y, 400, '#8A9099'); }
  if (y > mid - 30) issue(c, 'no_body', 'overflow', '위쪽 글이 넘쳐요.');
  y = mid + 70;
  drawLine(ctx, layout(ctx, s(c.yes_label) || '이거예요', 28, 700, CW)[0], PX, y, 40, 28, 700, COL.accent); y += 60;
  const yh = fitPara(ctx, c, 'yes_head', c.yes_head, { size: 58, min: 46, w: 800, maxW: CW, maxLines: 2, lhr: 1.28 });
  y = drawPara(ctx, yh, PX, y, 800, COL.ink, { accent: COL.accent }) + 24;
  if (s(c.yes_body)) { const p = fitPara(ctx, c, 'yes_body', c.yes_body, { size: 36, min: 30, w: 400, maxW: CW, maxLines: 4, lhr: 1.55 }); y = drawPara(ctx, p, PX, y, 400, COL.ink, { accent: COL.accent, emBold: true }); }
  if (y > BOTTOM) issue(c, 'yes_body', 'overflow', '아래쪽 글이 넘쳐요.');
  drawProgress(ctx, c);
}

// jobs: 주간 공고 한 장. 지역·직군 라벨 크게, 공고 3~5곳
const JR = { no: 28, role: 44, roleLH: 56, co: 32, coLH: 46, pay: 36, payLH: 50, pad: 28 };
function jobRow(ctx, it) {
  setFont(ctx, 700, JR.role);
  const role = layout(ctx, s(it.role), JR.role, 700, CW - 70);
  const co = [s(it.company), s(it.where)].filter(Boolean).join(' · ');
  setFont(ctx, 400, JR.co); const coFits = ctx.measureText(co).width <= CW - 70;
  const pay = s(it.pay), dl = s(it.deadline) ? (/[0-9]/.test(s(it.deadline)) && !/마감/.test(s(it.deadline)) ? '마감 ' + s(it.deadline) : s(it.deadline)) : '';
  setFont(ctx, 600, JR.pay); let pw = ctx.measureText(pay).width; setFont(ctx, 500, 28); pw += dl ? ctx.measureText('   ' + dl).width : 0;
  const payFits = pw <= CW - 70;
  return { role, co, coFits, pay, dl, payFits, h: JR.pad * 2 + role.length * JR.roleLH + JR.coLH + JR.payLH };
}
async function drawJobs(ctx, c) {
  ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H); drawMeta(ctx, c);
  let y = TOP;
  const lp = fitPara(ctx, c, 'label', c.label, { size: 72, min: 52, w: 800, maxW: CW, maxLines: 1, lhr: 1.2 });
  y = drawPara(ctx, lp, PX, y, 800, COL.ink);
  if (s(c.fields)) { setFont(ctx, 500, 30); ctx.fillStyle = COL.sub; ctx.fillText(s(c.fields), PX, baseline(y + 8, 42, 30)); y += 54; }
  y += 30;
  const items = Array.isArray(c.items) ? c.items : [];
  if (items.length < 1 || items.length > 5) issue(c, 'items', 'count', `공고 장에는 1~5곳이 들어가요. 지금 ${items.length}곳이에요.`);
  items.forEach((it, i) => {
    const r = jobRow(ctx, it);
    if (!s(it.role) || !s(it.company) || !s(it.pay)) issue(c, `items[${i}]`, 'missing', '직무, 회사, 급여가 있어야 해요.');
    if (r.role.length > 2) issue(c, `items[${i}].role`, 'too_long', '직무명이 두 줄을 넘어요.');
    if (!r.coFits) issue(c, `items[${i}].company`, 'too_long', '회사·근무지 줄이 한 줄을 넘어요.');
    if (!r.payFits) issue(c, `items[${i}].pay`, 'too_long', '급여·마감 줄이 한 줄을 넘어요.');
    ctx.fillStyle = COL.line; ctx.fillRect(PX, y, CW, 2);
    let yy = y + JR.pad;
    setFont(ctx, 600, JR.no); ctx.fillStyle = COL.mute; ctx.fillText(s(it.no), PX, baseline(yy, JR.roleLH, JR.role));
    r.role.forEach((l) => { drawLine(ctx, l, PX + 70, yy, JR.roleLH, JR.role, 700, COL.ink); yy += JR.roleLH; });
    setFont(ctx, 400, JR.co); ctx.fillStyle = COL.sub; ctx.fillText(r.co, PX + 70, baseline(yy, JR.coLH, JR.co)); yy += JR.coLH;
    setFont(ctx, 600, JR.pay); ctx.fillStyle = COL.ink; ctx.fillText(r.pay, PX + 70, baseline(yy, JR.payLH, JR.pay));
    if (r.dl) { const px = PX + 70 + ctx.measureText(r.pay).width; setFont(ctx, 500, 28); ctx.fillStyle = COL.mute; ctx.fillText('   ' + r.dl, px, baseline(yy, JR.payLH, 28)); }
    y += r.h;
  });
  ctx.fillStyle = COL.line; ctx.fillRect(PX, y, CW, 2);
  if (s(c.note)) { setFont(ctx, 500, 24); ctx.fillStyle = COL.mute; ctx.fillText(s(c.note), PX, BOTTOM - 4); }
  if (y > BOTTOM - 40) issue(c, 'items', 'overflow', '공고가 장을 넘어요. 한 장에 넣는 수를 줄여요.');
  drawProgress(ctx, c);
}

// cta: 댓글 키워드(자료가 실제로 있을 때만) 또는 안내 문장 + 공유 대상 + 작은 프로필 카드
async function drawCta(ctx, c) {
  ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H); drawMeta(ctx, c);
  let y = TOP + 150;
  if (s(c.keyword)) {
    if (!s(c.material)) issue(c, 'material', 'missing', '댓글 키워드를 쓰려면 DM으로 보낼 자료(material)가 실제로 있어야 해요.');
    if (/\s/.test(s(c.keyword))) issue(c, 'keyword', 'not_one_word', '키워드는 한 단어예요.');
    drawLine(ctx, [{ t: '댓글에', st: 'n' }], PX, y, 76, 56, 300, COL.ink); y += 90;
    const kw = `‘${s(c.keyword)}’`;
    drawLine(ctx, [{ t: kw, st: 'hl' }, { t: ' 남기면', st: 'n' }], PX, y, 140, 112, 800, COL.ink, { hl: COL.hl }); y += 170;
    const mp = fitPara(ctx, c, 'material', `${s(c.material)} DM으로 보내드릴게요.`, { size: 48, min: 40, w: 700, maxW: CW, maxLines: 3, lhr: 1.36 });
    y = drawPara(ctx, mp, PX, y, 700, COL.ink, { accent: COL.accent });
  } else {
    const hp = fitPara(ctx, c, 'head', c.head, { size: 78, min: 54, w: 800, maxW: CW, maxLines: 3, lhr: 1.26 });
    y = drawPara(ctx, hp, PX, y, 800, COL.ink, { accent: COL.accent });
  }
  const body = (Array.isArray(c.body) ? c.body : [c.body]).filter((x) => s(x));
  y += body.length ? 40 : 0;
  body.forEach((t, i) => { const p = fitPara(ctx, c, `body[${i}]`, t, { size: 40, min: 32, w: 400, maxW: CW, maxLines: 3, lhr: 1.55 }); y = drawPara(ctx, p, PX, y, 400, COL.sub, { accent: COL.accent, emBold: true }) + 18; });
  if (s(c.share)) { y += 30; const p = fitPara(ctx, c, 'share', '→ ' + s(c.share), { size: 38, min: 30, w: 600, maxW: CW, maxLines: 2, lhr: 1.45 }); y = drawPara(ctx, p, PX, y, 600, COL.ink); }
  // 프로필 카드 목업(작게)
  const pcY = H - 96 - 150 - (s(c.notice) ? 56 : 0);
  if (y > pcY - 30) issue(c, 'body', 'overflow', '마지막 장 글이 너무 길어요.');
  ctx.fillStyle = COL.paper; ctx.fillRect(PX, pcY, CW, 150);
  ctx.fillStyle = COL.line; ctx.fillRect(PX, pcY, CW, 2); ctx.fillRect(PX, pcY + 148, CW, 2); ctx.fillRect(PX, pcY, 2, 150); ctx.fillRect(PX + CW - 2, pcY, 2, 150);
  ctx.fillStyle = COL.accent; ctx.beginPath(); ctx.arc(PX + 32 + 44, pcY + 75, 44, 0, Math.PI * 2); ctx.fill();
  setFont(ctx, 800, 30); ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.fillText('HK', PX + 76, pcY + 86); ctx.textAlign = 'left';
  setFont(ctx, 700, 32); ctx.fillStyle = COL.ink; ctx.fillText(HANDLE, PX + 144, pcY + 66);
  setFont(ctx, 400, 25); ctx.fillStyle = COL.sub; ctx.fillText(s(c.profile_sub) || '미국 한인 채용공고 · 월 화 목', PX + 144, pcY + 106);
  const bw = 136; ctx.fillStyle = COL.accent; ctx.fillRect(PX + CW - 32 - bw, pcY + 47, bw, 56);
  setFont(ctx, 700, 26); ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.fillText('팔로우', PX + CW - 32 - bw / 2, pcY + 84); ctx.textAlign = 'left';
  if (s(c.notice)) { setFont(ctx, 500, 24); ctx.fillStyle = COL.mute; ctx.fillText(s(c.notice), PX, H - 96 - 10); if (ctx.measureText(s(c.notice)).width > CW) issue(c, 'notice', 'too_long', '안내 문구가 한 줄을 넘어요.'); }
  drawProgress(ctx, c);
}

const DRAW = { cover: drawCoverCard, hook: drawHook, text: drawText, list: drawList, quote: drawQuote, evidence: drawEvidence, compare: drawCompare, jobs: drawJobs, cta: drawCta };
const TYPES = Object.keys(DRAW);

// ── 카드 검수 ──
const TEXT_FIELDS = ['title', 'kicker', 'num_line', 'text', 'sub', 'label', 'head', 'body', 'items', 'note', 'quote', 'ko', 'doc', 'tag', 'caption',
  'no_head', 'no_body', 'yes_head', 'yes_body', 'keyword', 'material', 'share', 'notice', 'fields', 'series'];
function textsOf(c) {
  const out = [];
  TEXT_FIELDS.forEach((k) => {
    const v = c[k];
    if (Array.isArray(v)) v.forEach((x, i) => { if (typeof x === 'string') out.push([`${k}[${i}]`, x]); else if (x && typeof x === 'object') Object.entries(x).forEach(([kk, vv]) => { if (typeof vv === 'string') out.push([`${k}[${i}].${kk}`, vv]); }); });
    else if (typeof v === 'string') out.push([k, v]);
  });
  return out;
}
async function checkCard(c) {
  c = { ...(c || {}) }; delete c._issues;
  if (!TYPES.includes(c.type)) return { ok: false, issues: [{ field: 'type', problem: 'unknown', detail: 'type 은 ' + TYPES.join(' | ') + ' 중 하나예요.' }] };
  const texts = textsOf(c);
  texts.forEach(([f, t]) => {
    if (EMOJI.test(t)) issue(c, f, 'emoji', '카드 안에는 이모지를 쓰지 않아요.');
    if (/…|\.\.\./.test(t)) issue(c, f, 'ellipsis', '"…"으로 끝나는 글은 쓰지 않아요. 문장을 다 써요.');
    const hit = BANNED.find((b) => plain(t).includes(b));
    if (hit) issue(c, f, 'banned', `"${hit}"는 쓰지 않아요. 말하듯 구체적으로 바꿔요.`);
  });
  if (typeof c.photo === 'string' && /^[a-z0-9-]{3,80}$/.test(c.photo) && !fs.existsSync(path.join(__dirname, 'photos', c.photo + '.jpg')))
    issue(c, 'photo', 'not_found', `photos/ 에 "${c.photo}" 사진이 없어요. photos/index.json 의 id 를 써요.`);
  const q = texts.reduce((a, [, t]) => a + (t.match(/\?/g) || []).length, 0);
  if (q > 1) issue(c, 'card', 'question_marks', `물음표가 ${q}개예요. 한 장에 하나까지만 써요.`);
  if (c.type !== 'list' && c.type !== 'jobs') {
    const em = texts.reduce((a, [, t]) => a + emCount(t), 0);
    if (em > 2) issue(c, 'card', 'too_much_emphasis', `강조가 ${em}곳이에요. 한 장에 1~2곳만 강조해요.`);
  }
  const ctx = createCanvas(W, H).getContext('2d');
  await DRAW[c.type](ctx, c, true);
  return { ok: !(c._issues && c._issues.length), issues: c._issues || [] };
}
async function renderV3(b) {
  b = b || {};
  if (b.strict !== false) {
    const r = await checkCard(b);
    if (!r.ok) throw Object.assign(new Error('카드 기준에 맞지 않아 그리지 않았어요'), { status: 422, issues: r.issues });
  }
  if (!TYPES.includes(b.type)) throw Object.assign(new Error('type 은 ' + TYPES.join(' | ')), { status: 400 });
  const canvas = createCanvas(W, H); const ctx = canvas.getContext('2d');
  await DRAW[b.type](ctx, { ...b }, false);
  return canvas.toBuffer('image/png');
}

// ── 묶음 ──
// 입력은 v2 묶음과 같은 형식(weekly · news_single · guide)을 그대로 받고, v3 구성 흐름으로 짠다.
// format: "slides" 면 slides[] 를 그대로 쓴다(장 종류를 직접 고를 때).
// 공통 선택 칸: series, photo(커버 사진), photo_y, cta{keyword, material, head, body, share}, recent_photos[](최근 10개 커버 사진)
const CONCRETE = /[0-9$]|\b(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b|[A-Z]{2,}|월|일|주/;
const mdKo = (d) => { const m = /^(\d{1,2})[./](\d{1,2})$/.exec(s(d)); return m ? `${Number(m[1])}월 ${Number(m[2])}일` : s(d); };
const isPay = (p) => /\$\s?\d/.test(s(p));

function ctaCard(b, fallback) {
  const c = b.cta || {};
  if (s(c.keyword)) return { type: 'cta', keyword: c.keyword, material: c.material, body: c.body, share: c.share || fallback.share, notice: fallback.notice };
  return { type: 'cta', head: s(c.head) || fallback.head, body: c.body || fallback.body, share: c.share || fallback.share, notice: fallback.notice };
}
function planWeeklyV3(b) {
  const jobs = Array.isArray(b.jobs) ? b.jobs : [];
  const n = jobs.length, allPay = n > 0 && jobs.every((j) => isPay(j.pay));
  const series = s(b.series) || `Job Weekly · ${s(b.week_label) || mdKo(b.date)}`;
  // 지역별로 묶고, 한 장에 5곳(넘치면 4·3곳)
  const order = [], by = new Map();
  jobs.forEach((j) => { const r = s(j.region) || '그 외 지역'; if (!by.has(r)) { by.set(r, []); order.push(r); } by.get(r).push(j); });
  const ctx = createCanvas(10, 10).getContext('2d');
  const pages = [];
  order.forEach((r) => {
    const js = by.get(r);
    const fits = (part) => part.reduce((a, j) => a + jobRow(ctx, j).h, 0) <= BOTTOM - 40 - (TOP + 87 + 54 + 30);
    let cap = 5; while (cap > 3 && !chunks(js, cap).every(fits)) cap--;
    chunks(js, cap).forEach((part) => {
      const fc = []; part.forEach((j) => { const f = s(j.field); if (f && !fc.includes(f)) fc.push(f); });
      pages.push({ type: 'jobs', label: r, fields: fc.join(' · '), items: part.map((j) => ({ no: j.no, role: j.role, company: j.company, where: j.where, pay: j.pay, deadline: j.deadline })),
        note: s(b.data_date) ? `${mdKo(b.data_date)} 기준 · 지원 전에 회사에 확인하세요` : '' });
    });
  });
  const regionLine = order.map((r) => `${r} ${by.get(r).length}`).join(' · ');
  const title = s(b.title_v3) || (allPay ? `이번 주 급여 공개된\n한인 채용공고 **${n}곳**` : `이번 주 한인 채용공고\n**${n}곳** 모았어요`);
  const cover = { type: 'cover', variant: 'tint', axis: 'region', photo: b.photo, photo_y: b.photo_y, kicker: s(b.kicker), title, num_line: [mdKo(b.data_date) && `${mdKo(b.data_date)} 기준`, regionLine].filter(Boolean).join(' · ') };
  const hook = { type: 'hook', label: '이번 주 고른 기준', text: s(b.criteria) || (allPay ? `급여가 숫자로 적힌 공고만 ${n}곳 골랐어요.` : `헤이코리안 구인구직에 올라온 공고 중 ${n}곳을 골랐어요.`),
    sub: s(b.criteria_sub) || `지역별로 나눴어요. ${regionLine}` };
  const find = s(b.find_text) || '회사명으로 헤이코리안 구인구직에서 검색하면 공고를 찾을 수 있어요';
  const cta = ctaCard(b, { head: '마음에 드는 공고,\n회사명으로 **검색해 보세요**', body: [find], share: s(b.share) || '이직 준비하는 친구에게 공유', notice: '공고 내용은 게시일 기준이에요. 지원 전에 회사에 확인하세요.' });
  return { series, cards: [cover, hook, ...pages, cta] };
}
function chunks(arr, cap) {
  const p = Math.ceil(arr.length / cap), base = Math.floor(arr.length / p), extra = arr.length % p, out = []; let at = 0;
  for (let i = 0; i < p; i++) { const k = base + (i < extra ? 1 : 0); out.push(arr.slice(at, at + k)); at += k; }
  return out;
}
function planNewsV3(b) {
  const series = s(b.series) || `US Job News · ${mdKo(b.date)}`;
  const cover = { type: 'cover', variant: b.photo ? 'photo' : 'black', photo: b.photo, photo_y: b.photo_y, kicker: s(b.eyebrow), title: [s(b.title1), s(b.title2)].filter(Boolean).join('\n'),
    num_line: [s(b.source) && `출처 ${s(b.source)}`, s(b.as_of) && `${s(b.as_of)} 기준`].filter(Boolean).join(' · ') };
  // 화요일 뉴스는 4장: 커버 → 결론·대상 → 날짜·할 일 → 마지막 장 (stella 2026-12-13)
  const act = [s(b.action), ...(Array.isArray(b.action_body) ? b.action_body.slice(0, 1) : [])].filter(Boolean).map((x) => (/[.!?요다]$/.test(x) ? (/[.!?]$/.test(x) ? x : x + '.') : x + '.')).join(' ');
  const cards = [cover,
    { type: 'text', label: '결론부터', head: s(b.what), body: [s(b.who_head) ? `${s(b.who_head)}. ${s(b.who)}` : `대상: ${s(b.who)}`] },
    { type: 'hook', size: 'xl', label: '언제부터', text: s(b.when_short) || s(b.when), sub: act ? `그래서 할 일: ${act}` : '' },
  ];
  if (b.evidence) cards.splice(3, 0, { type: 'evidence', ...b.evidence });
  cards.push(ctaCard(b, { head: s(b.end_head) || '주변에 해당되는 사람이\n있으면 보내주세요', body: [`출처 ${s(b.source)} · ${s(b.as_of)} 기준`], share: s(b.share), notice: '개인 상황은 해당 기관이나 전문가에게 확인하세요.' }));
  return { series, cards };
}
function planGuideV3(b) {
  const g = b.guide || {};
  const series = s(b.series) || (s(g.series_no) ? `미국 회사 생활 101 · ${String(g.series_no).padStart(2, '0')}` : 'Career Guide');
  const cards = [{ type: 'cover', variant: b.photo ? 'photo' : 'black', photo: b.photo, photo_y: b.photo_y, kicker: s(g.kicker), title: [s(g.title1), s(g.title2)].filter(Boolean).join('\n'), num_line: s(g.sub) }];
  if (s(g.hook)) cards.push({ type: 'hook', text: g.hook, sub: g.hook_sub });
  (Array.isArray(g.pages) ? g.pages : []).forEach((pg) => {
    if (pg.type && DRAW[pg.type]) cards.push({ ...pg });
    else if (Array.isArray(pg.rows) && pg.rows.length) cards.push({ type: 'list', head: pg.head, items: pg.rows.map((r) => `${[s(r.group), s(r.label)].filter(Boolean).join(' ')} **${s(r.value)}**`), note: s(pg.lead) || s(pg.source) });
    else cards.push({ type: 'text', label: pg.kicker, head: pg.head, body: pg.body, source: pg.source });
  });
  if (g.checklist && Array.isArray(g.checklist.items)) cards.push({ type: 'list', head: g.checklist.head, items: g.checklist.items, note: s(g.as_of) ? `${s(g.as_of)} 기준 · 개인 상황은 전문가에게 확인하세요` : '' });
  cards.push(ctaCard(b, { head: s(g.end_head) || '나중에 필요할 때\n다시 꺼내 보세요', body: g.end_body ? [g.end_body] : [], share: s(b.share) || s(g.share), notice: '' }));
  return { series, cards };
}
async function planBundleV3(b) {
  b = b || {};
  // 커버 사진 자동 고르기: photo 가 없고 photo_query 가 있으면 Pexels 에서 고른다(안 되면 photos/ 사진)
  let photoPick = null;
  if (!b.photo && s(b.photo_query)) {
    photoPick = await require('./photo-pick').pick({ query: b.photo_query, recent: b.recent_photos, allow_people: b.allow_people === true });
    b = { ...b, photo: photoPick.ok ? photoPick.photo : photoPick.fallback || undefined };
  }
  let plan;
  if (b.format === 'weekly') plan = planWeeklyV3(b);
  else if (b.format === 'news_single' || b.format === 'news') plan = planNewsV3(b);
  else if (b.format === 'guide') plan = planGuideV3(b);
  else if (b.format === 'slides') plan = { series: s(b.series), cards: (Array.isArray(b.slides) ? b.slides : []).map((x) => ({ ...x })) };
  else return { ok: false, issues: [{ field: 'format', problem: 'unknown', detail: 'format 은 weekly | news_single | guide | slides 예요.' }], warnings: [], cards: [] };
  const cards = plan.cards.filter(Boolean);
  const total = cards.length;
  cards.forEach((c, i) => { c.style = 'v3'; c.series = s(c.series) || plan.series; if (i > 0) { c.page = i + 1; c.total = total; } });
  const issues = [], warnings = [];
  for (let i = 0; i < cards.length; i++) {
    const r = await checkCard(cards[i]);
    r.issues.forEach((x) => issues.push({ ...x, field: `cards[${i}:${cards[i].type}].${x.field}` }));
  }
  // 묶음 단위 셀프 체크 (그리기를 막지는 않고 warnings 로 돌려준다)
  const [lo, hi] = b.format === 'news_single' || b.format === 'news' ? [4, 5] : [6, 10];
  if (total < lo || total > hi) warnings.push({ field: 'bundle', problem: 'slide_count', detail: `전체 ${total}장이에요. ${lo}~${hi}장을 권해요.` });
  if (total > 20) issues.push({ field: 'bundle', problem: 'too_many_slides', detail: '인스타 캐러셀은 20장까지예요.' });
  const kinds = new Set(cards.slice(1).map((c) => c.type));
  if (kinds.size <= 1) warnings.push({ field: 'bundle', problem: 'same_layout', detail: '커버를 빼면 모든 장이 같은 종류예요. 장마다 밀도를 다르게 해요.' });
  cards.forEach((c, i) => { if (i > 0 && c.type !== 'cta' && !CONCRETE.test(textsOf(c).map(([, t]) => plain(t)).join(' '))) warnings.push({ field: `cards[${i}:${c.type}]`, problem: 'no_concrete', detail: '숫자·금액·날짜·주 이름 같은 구체 정보가 없어요.' }); });
  const cover = cards[0];
  if (cover && cover.type === 'cover' && !cover.photo && cover.variant !== 'black') warnings.push({ field: 'cards[0]', problem: 'no_photo', detail: '커버에 주제와 직접 관련된 실제 사진을 넣는 게 기본이에요.' });
  if (cover && cover.photo && Array.isArray(b.recent_photos) && b.recent_photos.slice(-10).includes(cover.photo)) warnings.push({ field: 'cards[0].photo', problem: 'photo_repeat', detail: '최근 10개 커버와 같은 사진이에요.' });
  if (photoPick && !photoPick.ok) warnings.push({ field: 'photo_query', problem: 'photo_fallback', detail: `무료 사진을 쓰지 못해 우리 사진으로 대신했어요: ${photoPick.reason}` });
  const ok = issues.length === 0;
  return { ok, slides: total, issues, warnings, photo_pick: photoPick || undefined, cards: ok ? cards : [] };
}

function attach(app) {
  const one = async (req, res) => {
    try { const out = await renderV3(req.body); res.set('Content-Type', 'image/png'); res.set('Content-Length', out.length); res.send(out); }
    catch (err) { if (!err.status) console.error('Render v3 error:', err); res.status(err.status || 500).json({ error: err.message, issues: err.issues }); }
  };
  const bundle = async (req, res) => { try { res.json(await planBundleV3(req.body)); } catch (err) { res.status(500).json({ error: err.message }); } };
  app.post('/render/v3', one);
  app.post('/render/v3/bundle', bundle);
  app.post('/render/v3/check', async (req, res) => { try { res.json(await checkCard(req.body)); } catch (err) { res.status(500).json({ error: err.message }); } });
  // v2 주소에 "style": "v3" 를 넣으면 여기서 처리한다. 없으면 다음(v2) 핸들러로 넘긴다.
  app.post('/render/v2', (req, res, next) => (req.body && req.body.style === 'v3' ? one(req, res) : next()));
  app.post('/render/v2/bundle', (req, res, next) => (req.body && req.body.style === 'v3' ? bundle(req, res) : next()));
}
module.exports = attach;
module.exports.renderV3 = renderV3;
module.exports.checkCard = checkCard;
module.exports.planBundleV3 = planBundleV3;
module.exports.TYPES = TYPES;
