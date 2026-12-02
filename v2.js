// v2.js — 캐러셀 템플릿 V2 (밝은 배경 · 축별 색)
//   POST /render/v2  { type: "cover" | "job" | "list" | "cta" | "info_*" | "weekly_*" | "news_single" | "guide_*", ... }  →  PNG 1080x1350
// 기존 /render 는 그대로 둔다. 이 파일은 server.js 에서 require('./v2')(app) 한 줄로 붙는다.
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const fetch = require('node-fetch');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const W = 1080, H = 1350, PX = 88, PT = 92, PB = 84, CW = W - PX * 2;

// ── 색 규칙 ──
const C = { ink: '#191F28', sub: '#4E5968', gray: '#8B95A1', line: '#E5E8EB', white: '#FFFFFF', green: '#00B06B' };
const AXIS = {
  region: { accent: '#0096FA', tint: '#E8F4FE', label: '지역' },
  cond:   { accent: '#00B06B', tint: '#E6F7EF', label: '조건' },
  job:    { accent: '#7C5CFC', tint: '#EFEBFE', label: '직군' },
};
const axisOf = (a) => AXIS[a] || AXIS.region;

// ── 폰트 (없는 굵기는 가까운 굵기로 대체) ──
const fontsDir = path.join(__dirname, 'fonts');
function fontFile(base) {
  for (const ext of ['.otf', '.ttf']) { const p = path.join(fontsDir, base + ext); if (fs.existsSync(p)) return p; }
  return null;
}
const FAMILY = {};
[[400, 'Pretendard-Regular'], [500, 'Pretendard-Medium'], [600, 'Pretendard-SemiBold'], [700, 'Pretendard-Bold']].forEach(([w, base]) => {
  const p = fontFile(base);
  if (p) { GlobalFonts.registerFromPath(p, 'PretV2-' + w); FAMILY[w] = 'PretV2-' + w; }
});
FAMILY[400] = FAMILY[400] || 'sans-serif';
FAMILY[700] = FAMILY[700] || FAMILY[400];
FAMILY[500] = FAMILY[500] || FAMILY[400];
FAMILY[600] = FAMILY[600] || FAMILY[700];

// ── 텍스트 도구 ──
const ASC = 0.928, CONTENT = 1.172;            // Pretendard 세로 메트릭 (em 기준)
const stripEmoji = (s) => String(s == null ? '' : s)
  .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '').replace(/[ \t]{2,}/g, ' ').trim();
const clean = stripEmoji;

function setFont(ctx, weight, size, ls) {
  ctx.font = `${size}px "${FAMILY[weight]}"`;
  ctx.letterSpacing = `${((ls == null ? -0.02 : ls) * size).toFixed(2)}px`;
}
// CSS 의 line box 와 같은 위치에 기준선을 잡는다
const baseline = (top, lineH, size) => top + (lineH - CONTENT * size) / 2 + ASC * size;
const normalLH = (size) => CONTENT * size;

function ellipsize(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}
function wrap(ctx, text, maxW, maxLines) {
  const lines = [];
  for (const para of String(text).split(/\n/)) {
    let cur = '';
    for (const word of para.split(' ').filter(Boolean)) {
      const test = cur ? cur + ' ' + word : word;
      if (ctx.measureText(test).width <= maxW) { cur = test; continue; }
      if (cur) { lines.push(cur); cur = ''; }
      let w = word;                                   // 한 단어가 줄보다 길면 글자 단위로 끊는다
      while (ctx.measureText(w).width > maxW && w.length > 1) {
        let n = w.length; while (n > 1 && ctx.measureText(w.slice(0, n)).width > maxW) n--;
        lines.push(w.slice(0, n)); w = w.slice(n);
      }
      cur = w;
    }
    if (cur) lines.push(cur);
  }
  if (maxLines && lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    cut[maxLines - 1] = ellipsize(ctx, cut[maxLines - 1] + '…', maxW);
    return cut;
  }
  return lines;
}
// 한 줄에 맞을 때까지 글자 크기를 줄인다
function fitSize(ctx, text, weight, size, min, ls, maxW) {
  let s = size;
  for (; s > min; s -= 2) { setFont(ctx, weight, s, ls); if (ctx.measureText(text).width <= maxW) break; }
  return s;
}
// 서로 다른 스타일의 조각을 같은 기준선에 이어 그린다. align: 'left' | 'right'
function drawSegs(ctx, segs, x, baseY, align) {
  const widths = segs.map((s) => { setFont(ctx, s.w, s.size, s.ls); return ctx.measureText(s.t).width + (s.gap || 0); });
  let cx = align === 'right' ? x - widths.reduce((a, b) => a + b, 0) : x;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  segs.forEach((s, i) => {
    setFont(ctx, s.w, s.size, s.ls); ctx.fillStyle = s.color;
    ctx.fillText(s.t, cx + (s.gap || 0), baseY); cx += widths[i];
  });
  return cx;
}
function text(ctx, t, x, top, lineH, weight, size, color, ls) {
  setFont(ctx, weight, size, ls); ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(t, x, baseline(top, lineH, size));
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// 강조 표시: 글 안의 **…** 를 굵게, 강조색으로 그린다. 가이드 장에서만 쓴다.
function parseRich(t) {
  const segs = []; const re = /\*\*([^*]+)\*\*/g; let last = 0, m; const str = String(t || '');
  while ((m = re.exec(str))) { if (m.index > last) segs.push({ t: str.slice(last, m.index), b: false }); segs.push({ t: m[1], b: true }); last = re.lastIndex; }
  if (last < str.length) segs.push({ t: str.slice(last), b: false });
  return segs;
}
const plainRich = (t) => parseRich(t).map((x) => x.t).join('');
// 조각 단위로 줄을 나눈다. 반환: 줄마다 [{ t, b }]
function wrapRich(ctx, t, maxW, size, w, wb, maxLines) {
  const words = [];   // 단어 = 조각 배열. 공백에서 끊는다.
  let cur = [];
  parseRich(t).forEach((sg) => sg.t.split(/( )/).forEach((p) => {
    if (p === ' ') { if (cur.length) words.push(cur); cur = []; } else if (p) cur.push({ t: p, b: sg.b });
  }));
  if (cur.length) words.push(cur);
  const wOf = (pieces) => pieces.reduce((a, pc) => { setFont(ctx, pc.b ? wb : w, size); return a + ctx.measureText(pc.t).width; }, 0);
  setFont(ctx, w, size); const sp = ctx.measureText(' ').width;
  const lines = []; let line = [], lw = 0;
  words.forEach((wd) => {
    const ww = wOf(wd);
    if (line.length && lw + sp + ww > maxW) { lines.push(line); line = []; lw = 0; }
    if (line.length) { line.push({ t: ' ', b: false }); lw += sp; }
    line.push(...wd); lw += ww;
  });
  if (line.length) lines.push(line);
  return maxLines ? lines.slice(0, maxLines) : lines;
}
function drawRich(ctx, line, x, top, lineH, size, w, color, wb, accent) {
  let cx = x; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const by = baseline(top, lineH, size);
  line.forEach((pc) => { setFont(ctx, pc.b ? wb : w, size); ctx.fillStyle = pc.b ? accent : color; ctx.fillText(pc.t, cx, by); cx += ctx.measureText(pc.t).width; });
}

// ── 로고 ──
const logoCache = new Map();
async function fetchLogo(url) {
  if (!url || typeof url !== 'string') return null;
  if (logoCache.has(url)) return logoCache.get(url);
  let img = null;
  try {
    let buf;
    if (url.startsWith('data:image/')) buf = Buffer.from(url.split(',')[1], 'base64');
    else if (/^https?:\/\//i.test(url)) {
      const r = await fetch(url, { timeout: 7000, headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!r.ok) throw new Error('logo ' + r.status);
      buf = await r.buffer();
    } else throw new Error('unsupported logo url');
    const flat = await sharp(buf).flatten({ background: '#ffffff' }).png().toBuffer();
    let out = flat;
    try { out = await sharp(flat).trim({ background: '#ffffff', threshold: 12 }).png().toBuffer(); } catch (e) { /* 단색 이미지 */ }
    img = await loadImage(out);
    if (!img.width || !img.height) img = null;
  } catch (e) { img = null; }
  if (logoCache.size > 300) logoCache.clear();
  logoCache.set(url, img);
  return img;
}
// 흰 타일 안에 로고를 비율 유지로 넣는다. 로고가 없으면 회사명을 글자로 적는다.
function drawTile(ctx, x, y, img, name, bordered) {
  const TW = 168, TH = 84, MW = 136, MH = 60;
  rrect(ctx, x, y, TW, TH, 18); ctx.fillStyle = C.white; ctx.fill();
  if (bordered) { rrect(ctx, x + 0.5, y + 0.5, TW - 1, TH - 1, 18); ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.stroke(); }
  if (img) {
    const k = Math.min(MW / img.width, MH / img.height);
    const w = img.width * k, h = img.height * k;
    ctx.save(); rrect(ctx, x, y, TW, TH, 18); ctx.clip();
    ctx.drawImage(img, x + (TW - w) / 2, y + (TH - h) / 2, w, h); ctx.restore();
  } else if (name) {
    setFont(ctx, 700, 22, -0.02); ctx.fillStyle = C.ink;
    const lines = wrap(ctx, clean(name), MW + 8, 2);
    const lh = 27, top = y + (TH - lines.length * lh) / 2;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    lines.forEach((l, i) => ctx.fillText(l, x + TW / 2, baseline(top + i * lh, lh, 22)));
    ctx.textAlign = 'left';
  }
}

// ── 공통: 상단 날짜 줄 (커버 · 마지막 장) ──
function drawDateRow(ctx, date, day, label, labelColor, dayColor, inkColor) {
  const by = baseline(PT, 132, 132);
  drawSegs(ctx, [
    { t: clean(date), w: 700, size: 132, ls: -0.04, color: inkColor || C.ink },
    { t: clean(day || ''), w: 600, size: 56, color: dayColor || C.gray, gap: 18 },
  ], PX, by);
  if (label) {
    setFont(ctx, 700, 44); ctx.fillStyle = labelColor; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(label, W - PX, baseline(PT + 18, normalLH(44), 44)); ctx.textAlign = 'left';
  }
}

// ── 커버 ──
async function drawCover(ctx, b) {
  const ax = axisOf(b.axis);
  ctx.fillStyle = ax.tint; ctx.fillRect(0, 0, W, H);
  drawDateRow(ctx, b.date, b.day, clean(b.label || ax.label), ax.accent);

  const LH = 175.5, top1 = 448.5;
  const theme = clean(b.theme);
  const s1 = fitSize(ctx, theme, 700, 150, 84, -0.045, CW);
  text(ctx, theme, PX, top1, LH, 700, s1, C.ink, -0.045);
  const count = b.count != null ? b.count : 5;
  drawSegs(ctx, [
    { t: clean(b.count_prefix || '공고') + ' ', w: 700, size: 150, ls: -0.045, color: C.ink },
    { t: clean(b.count_text || `${count}곳`), w: 700, size: 150, ls: -0.045, color: ax.accent },
  ], PX, baseline(top1 + LH, LH, 150));

  const sub = clean(b.sub || (b.open_total != null ? `지금 열려 있는 ${Number(b.open_total).toLocaleString('en-US')}건에서 골랐어요` : ''));
  if (sub) { setFont(ctx, 500, 40); text(ctx, ellipsize(ctx, sub, CW), PX, top1 + LH * 2 + 38, normalLH(40), 500, 40, C.sub); }

  const logos = (Array.isArray(b.logos) ? b.logos : []).slice(0, 5);
  const imgs = await Promise.all(logos.map((l) => fetchLogo(l && (l.url || l.logo))));
  logos.forEach((l, i) => drawTile(ctx, PX + i * 184, 1110, imgs[i], l && l.name, false));
  text(ctx, clean(b.brand || '헤이코리안 구인구직'), PX, 1230, normalLH(30), 600, 30, C.gray);
}

// ── 공고 내지 ──
// 급여 공개가 법으로 의무인 주 (2026-11-14 확인, 주 법 기준). 이 주의 공고는 급여 금액이 없으면 쓰지 않는다.
// 바뀌는 법이라 분기마다 다시 확인한다. 델라웨어는 2027-09-26 시행 예정.
const PAY_REQUIRED_STATES = new Set(['CA', 'CO', 'CT', 'DC', 'HI', 'IL', 'ME', 'MD', 'MA', 'MN', 'NJ', 'NY', 'VT', 'VA', 'WA']);
// 단위별로 말이 되는 금액 범위(USD). 벗어나면 잘못 적은 급여로 본다. ($1, 월급을 연봉으로 적은 $4,000 등)
const PAY_RANGE = { '시급': [7.25, 200], '일급': [60, 1500], '주급': [250, 6000], '월급': [1000, 25000], '연봉': [15000, 600000] };
// kind: 'amount' 금액 있음 · 'nego' 협의 등 금액 없음 · 'none' 비어 있음.  bad: 금액이 있는데 믿을 수 없는 이유
function payInfo(pay, unit) {
  const t = clean(pay), u = clean(unit);
  if (!t) return { kind: 'none' };
  const nums = (t.match(/[0-9][0-9,]*(?:\.[0-9]+)?/g) || []).map((n) => Number(n.replace(/,/g, '')));
  if (!nums.length) return { kind: 'nego' };
  const range = PAY_RANGE[u];
  if (!range) return { kind: 'amount', nums, bad: `급여 단위가 "${u || '없음'}"이에요. 시급, 일급, 주급, 월급, 연봉 중 하나여야 해요.` };
  const lo = Math.min(...nums), hi = Math.max(...nums);
  if (lo < range[0]) {
    const hint = u === '연봉' && hi >= PAY_RANGE['월급'][0] && hi <= PAY_RANGE['월급'][1] ? ' 월급을 연봉으로 잘못 적은 공고일 수 있어요.' : '';
    return { kind: 'amount', nums, bad: `${u} $${lo.toLocaleString('en-US')}는 실제 급여로 볼 수 없어요.${hint}` };
  }
  if (hi > range[1]) return { kind: 'amount', nums, bad: `${u} $${hi.toLocaleString('en-US')}는 실제 급여로 볼 수 없어요. 단위가 잘못됐을 수 있어요.` };
  return { kind: 'amount', nums };
}
const isRealPay = (pay, unit) => { const i = payInfo(pay, unit); return i.kind === 'amount' && !i.bad; };
const arr = (v) => (Array.isArray(v) ? v : (v ? String(v).split(/\n/) : [])).map(clean).filter(Boolean);

// 내용이 넘치면 단계적으로 줄인다: 부가 설명 제거 → 항목 1줄 → 항목 수 축소
function planJob(ctx, b, level) {
  const maxLines = level >= 1 ? 1 : 2;
  const maxTasks = level >= 3 ? 2 : 3, maxNeeds = level >= 2 ? 1 : 2;
  const ops = []; let y = PT + 84 + 44;                     // 로고 줄 아래
  const add = (h, fn) => { ops.push({ y, fn }); y += h; };

  setFont(ctx, 500, 34);
  const co = ellipsize(ctx, clean(b.company), CW);
  if (co) add(normalLH(34) + 10, (yy) => text(ctx, co, PX, yy, normalLH(34), 500, 34, C.gray));

  let rs = 82; setFont(ctx, 700, rs, -0.035);
  let role = wrap(ctx, clean(b.role), CW);
  if (role.length > 2) { rs = 68; setFont(ctx, 700, rs, -0.035); role = wrap(ctx, clean(b.role), CW, 2); }
  const rlh = rs * 1.18;
  add(role.length * rlh, (yy) => role.forEach((l, i) => text(ctx, l, PX, yy + i * rlh, rlh, 700, rs, C.ink, -0.035)));

  const meta = [b.where, b.employment_type, b.experience].map(clean).filter(Boolean).join(' · ');
  if (meta) { y += 20; setFont(ctx, 500, 34); const m = ellipsize(ctx, meta, CW); add(normalLH(34), (yy) => text(ctx, m, PX, yy, normalLH(34), 500, 34, C.sub)); }

  const pay = clean(b.pay), unit = clean(b.pay_unit);
  if (pay) {
    y += 38;
    if (isRealPay(pay, unit)) {
      const ps = fitSize(ctx, pay, 700, 62, 44, -0.03, CW - 110);
      add(normalLH(62), (yy) => drawSegs(ctx, [
        { t: pay, w: 700, size: ps, ls: -0.03, color: C.green },
        { t: unit, w: 500, size: 34, color: C.green, gap: 16 },
      ], PX, baseline(yy, normalLH(62), 62)));
    } else add(normalLH(46), (yy) => text(ctx, pay, PX, yy, normalLH(46), 600, 46, C.sub));
  }
  const visa = clean(b.visa);
  if (visa) { y += 10; setFont(ctx, 600, 34); const v = ellipsize(ctx, visa, CW); add(normalLH(34), (yy) => text(ctx, v, PX, yy, normalLH(34), 600, 34, C.green)); }

  y += 40; add(1, (yy) => { ctx.fillStyle = C.line; ctx.fillRect(PX, yy, CW, 1); }); y += 36;

  const accent = axisOf(b.axis).accent;
  const block = (label, items) => {
    if (!items.length) return;
    add(normalLH(28) + 14, (yy) => text(ctx, label, PX, yy, normalLH(28), 600, 28, C.gray));
    const LH = 37 * 1.45;
    items.forEach((it, idx) => {
      setFont(ctx, 500, 37);
      const lines = wrap(ctx, it, CW - 30, maxLines);
      add(lines.length * LH + 8, (yy) => {
        ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(PX + 4.5, yy + 0.6 * 37 + 4.5, 4.5, 0, Math.PI * 2); ctx.fill();
        lines.forEach((l, i) => text(ctx, l, PX + 30, yy + i * LH, LH, 500, 37, C.ink));
      });
    });
    y += 32;
  };
  block(clean(b.tasks_label || '하는 일'), arr(b.tasks).slice(0, maxTasks));
  block(clean(b.needs_label || '필요한 것'), arr(b.needs).slice(0, maxNeeds));

  const extra = clean(b.extra);
  if (extra && level < 1) { setFont(ctx, 500, 32); const e = ellipsize(ctx, extra, CW); add(normalLH(32), (yy) => text(ctx, e, PX, yy, normalLH(32), 500, 32, C.sub)); }
  return { ops, end: y };
}
async function drawJob(ctx, b) {
  ctx.fillStyle = C.white; ctx.fillRect(0, 0, W, H);
  const img = await fetchLogo(b.logo_url);
  drawTile(ctx, PX, PT, img, b.company, true);
  if (b.index && b.total) {
    drawSegs(ctx, [
      { t: String(b.index).padStart(2, '0'), w: 700, size: 30, color: C.ink },
      { t: ' / ' + String(b.total).padStart(2, '0'), w: 500, size: 30, color: C.gray },
    ], W - PX, baseline(PT + (84 - normalLH(30)) / 2, normalLH(30), 30), 'right');
  }
  const footTop = H - PB - normalLH(30);
  let plan;
  for (let level = 0; level <= 3; level++) { plan = planJob(ctx, b, level); if (plan.end <= footTop - 20) break; }
  plan.ops.forEach((o) => o.fn(o.y));

  const dl = clean(b.deadline);
  if (dl) text(ctx, dl, PX, footTop, normalLH(30), 600, 30, C.gray);
  const tag = [clean(b.date), clean(b.theme)].filter(Boolean).join(' · ');
  if (tag) { setFont(ctx, 600, 30); ctx.fillStyle = C.gray; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(tag, W - PX, baseline(footTop, normalLH(30), 30)); ctx.textAlign = 'left'; }
}

// ── 목록 장 ──
// 상세 카드로 쓰기엔 원문이 짧은 업종(식당, 네일, 병원 사무 등)용. 한 장에 5곳까지, 공고의 등록 칸 값만 싣는다.
function drawList(ctx, b) {
  const ax = axisOf(b.axis);
  ctx.fillStyle = C.white; ctx.fillRect(0, 0, W, H);
  text(ctx, clean(b.theme), PX, PT, normalLH(52), 700, 52, ax.accent, -0.035);
  if (b.page && b.pages) {
    drawSegs(ctx, [
      { t: String(b.page).padStart(2, '0'), w: 700, size: 30, color: C.ink },
      { t: ' / ' + String(b.pages).padStart(2, '0'), w: 500, size: 30, color: C.gray },
    ], W - PX, baseline(PT + (normalLH(52) - normalLH(30)) / 2, normalLH(30), 30), 'right');
  }
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 5);
  const top = 206, rowH = 200, start = Number(b.start_index) || 1, tx = PX + 76;
  items.forEach((it, i) => {
    const y = top + i * rowH;
    if (i > 0) { ctx.fillStyle = C.line; ctx.fillRect(PX, y, CW, 1); }
    text(ctx, String(start + i).padStart(2, '0'), PX, y + 44, 62, 700, 30, ax.accent);
    const role = clean(it.role);
    const rs = fitSize(ctx, role, 700, 52, 38, -0.035, W - PX - tx);
    text(ctx, role, tx, y + 34, 62, 700, rs, C.ink, -0.035);
    const dl = clean(it.deadline);
    drawSegs(ctx, [
      { t: clean(it.pay), w: 700, size: 38, ls: -0.03, color: C.green },
      { t: clean(it.pay_unit), w: 500, size: 30, color: C.green, gap: 12 },
      { t: dl ? '  ·  ' + dl : '', w: 500, size: 30, color: C.gray },
    ], tx, baseline(y + 100, 46, 38));
    setFont(ctx, 500, 30);
    const sub = ellipsize(ctx, [clean(it.company), clean(it.city)].filter(Boolean).join(' · '), W - PX - tx);
    text(ctx, sub, tx, y + 150, normalLH(30), 500, 30, C.gray);
  });
  const footTop = H - PB - normalLH(30);
  text(ctx, clean(b.brand || '헤이코리안 구인구직'), PX, footTop, normalLH(30), 600, 30, C.gray);
  const tag = clean(b.date);
  if (tag) { setFont(ctx, 600, 30); ctx.fillStyle = C.gray; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(tag + ' 기준', W - PX, baseline(footTop, normalLH(30), 30)); ctx.textAlign = 'left'; }
}

// ── 정보 컨텐츠 ──
// 취업·비자·노동 정책 소식. 커버는 검정, 내지는 흰 바탕, 마지막 장은 출처와 기준일.
const DARK = '#191F28', DARK_SUB = '#B0B8C1', DARK_GRAY = '#6B7684';
const INFO_ACCENT = '#3182F6';
function drawInfoCover(ctx, b) {
  ctx.fillStyle = DARK; ctx.fillRect(0, 0, W, H);
  // 날짜는 작게. 독자에게 필요한 건 제목이다.
  // label 을 주면(예: "US JOB NEWS") 강조색으로 쓰고 날짜를 뒤에 작게 붙인다
  const lb = clean(b.label);
  drawSegs(ctx, [
    { t: lb || '정보', w: lb ? 700 : 600, size: 30, ls: lb ? 0.06 : -0.02, color: lb ? INFO_ACCENT : DARK_GRAY },
    { t: clean(b.date) ? '  ·  ' + clean(b.date) : '', w: 600, size: 30, color: DARK_GRAY },
  ], PX, baseline(PT + (84 - normalLH(30)) / 2, normalLH(30), 30));
  const LH = 150, top1 = 470;
  const eyebrow = clean(b.eyebrow);
  if (eyebrow) { setFont(ctx, 700, 48, -0.03); text(ctx, ellipsize(ctx, eyebrow, CW), PX, top1 - 92, 64, 700, 48, INFO_ACCENT, -0.03); }
  [clean(b.title1), clean(b.title2)].filter(Boolean).forEach((t, i) => {
    const s1 = fitSize(ctx, t, 700, 128, 84, -0.045, CW);
    text(ctx, t, PX, top1 + i * LH, LH, 700, s1, C.white, -0.045);
  });
  const sub = clean(b.sub);
  if (sub) {
    setFont(ctx, 500, 40);
    wrap(ctx, sub, CW, 2).forEach((l, i) => text(ctx, l, PX, top1 + LH * 2 + 44 + i * 58, 58, 500, 40, DARK_SUB));
  }
  const tag = [clean(b.kind), clean(b.status)].filter(Boolean).join(' · ');
  if (tag) {
    setFont(ctx, 600, 30);
    const tw = ctx.measureText(tag).width + 44, ty = 1110;
    rrect(ctx, PX, ty, tw, 60, 30); ctx.strokeStyle = DARK_GRAY; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, tag, PX + 22, ty + (60 - normalLH(30)) / 2, normalLH(30), 600, 30, DARK_SUB);
  }
  text(ctx, clean(b.brand || '헤이코리안 구인구직'), PX, 1230, normalLH(30), 600, 30, DARK_GRAY);
}
function planInfoPage(ctx, b, size) {
  const ops = []; let y = PT + 84 + 40;
  const add = (h, fn) => { ops.push({ y, fn }); y += h; };
  const head = clean(b.head);
  const G = b.style === 'guide';
  const hs = G ? 62 : 68, hLH = G ? 80 : 84;
  setFont(ctx, 700, hs, -0.035);
  const hl = wrap(ctx, head, CW, 3);
  add(hl.length * hLH, (yy) => hl.forEach((l, i) => text(ctx, l, PX, yy + i * hLH, hLH, 700, hs, C.ink, -0.035)));
  y += 44; add(1, (yy) => { ctx.fillStyle = C.line; ctx.fillRect(PX, yy, CW, 1); }); y += 44;
  if (G) {
    // 가이드 본문: 글자를 줄이고 행간을 넓힌다. **…** 는 강조색.
    const LHg = Math.round(size * 1.72);
    arr(b.body).slice(0, 4).forEach((para) => {
      const lines = wrapRich(ctx, para, CW - 34, size, 500, 700, 5);
      add(lines.length * LHg + 40 + (b._sp || 0), (yy) => {
        ctx.fillStyle = b.accent || INFO_ACCENT; ctx.beginPath(); ctx.arc(PX + 5, yy + LHg / 2, 5, 0, Math.PI * 2); ctx.fill();
        lines.forEach((l, i) => drawRich(ctx, l, PX + 34, yy + i * LHg, LHg, size, 500, C.sub, 700, b.accent || INFO_ACCENT));
      });
    });
    return { ops, end: y };
  }
  const LH = Math.round(size * 1.55);
  arr(b.body).slice(0, 4).forEach((para) => {
    setFont(ctx, 500, size);
    const lines = wrap(ctx, para, CW - 30, 4);
    add(lines.length * LH + 26, (yy) => {
      ctx.fillStyle = b.accent || INFO_ACCENT; ctx.beginPath(); ctx.arc(PX + 4.5, yy + 0.62 * size + 4.5, 4.5, 0, Math.PI * 2); ctx.fill();
      lines.forEach((l, i) => text(ctx, l, PX + 30, yy + i * LH, LH, 500, size, C.sub));
    });
  });
  return { ops, end: y };
}
// 금액 비교 장: 제목에 결론, 아래는 "대상 → 금액" 두 열. 금액이 가장 크다.
// rows: [{ group?, label, sub?, value, delta? }], note: { tag, text } (미확정 안 등), lead: 단위·기준 한 줄
const TBL = { valueW: 250, gap: 32 };
function planTablePage(ctx, b, scale) {
  const ops = []; let y = PT + 84 + 36;
  const add = (h, fn) => { ops.push({ y, fn }); y += h; };
  const hs = Math.round(64 * scale), hLH = Math.round(hs * 1.25);
  setFont(ctx, 700, hs, -0.035);
  const hl = wrap(ctx, clean(b.head), CW, 2);
  add(hl.length * hLH, (yy) => hl.forEach((l, i) => text(ctx, l, PX, yy + i * hLH, hLH, 700, hs, C.ink, -0.035)));
  const lead = clean(b.lead);
  if (lead) { y += 18; add(normalLH(32), (yy) => text(ctx, lead, PX, yy, normalLH(32), 500, 32, C.gray)); }
  y += Math.round(36 * scale);
  const labW = CW - TBL.valueW - TBL.gap;
  const G = b.style === 'guide';
  const ls = Math.round((G ? 33 : 37) * scale), lLH = Math.round(ls * (G ? 1.4 : 1.3)), vs = Math.round((G ? 54 : 64) * scale), ss = Math.round((G ? 26 : 28) * scale);
  let lastGroup = null;
  (Array.isArray(b.rows) ? b.rows : []).forEach((r, idx) => {
    const g = clean(r.group);
    if (g && g !== lastGroup) {
      if (lastGroup !== null) y += Math.round(18 * scale);
      add(normalLH(30) + 14, (yy) => text(ctx, g, PX, yy, normalLH(30), 700, 30, b.accent || INFO_ACCENT));
      lastGroup = g;
    }
    setFont(ctx, 600, ls, -0.02);
    const ll = wrap(ctx, clean(r.label), labW, 2);
    const sub = clean(r.sub);
    const leftH = ll.length * lLH + (sub ? normalLH(ss) + 6 : 0);
    const delta = clean(r.delta);
    const rightH = Math.round(vs * 1.15) + (delta ? normalLH(28) + 4 : 0);
    const rowH = Math.max(leftH, rightH);
    const pad = Math.round((G ? 26 : 22) * scale + (G ? (b._sp || 0) / 2 : 0));
    add(rowH + pad * 2 + 1, (yy) => {
      ctx.fillStyle = C.line; ctx.fillRect(PX, yy, CW, 1);
      const top = yy + 1 + pad;
      ll.forEach((l, i) => text(ctx, l, PX, top + i * lLH, lLH, 600, ls, C.ink, -0.02));
      if (sub) text(ctx, sub, PX, top + ll.length * lLH + 6, normalLH(ss), 500, ss, C.gray);
      setFont(ctx, 700, vs, -0.03); ctx.fillStyle = r.em ? (b.accent || INFO_ACCENT) : C.ink; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(clean(r.value), W - PX, baseline(top, Math.round(vs * 1.15), vs));
      if (delta) { setFont(ctx, 700, 28); ctx.fillStyle = /^\+/.test(delta) ? (b.accent || INFO_ACCENT) : C.gray;
        ctx.fillText(delta, W - PX, baseline(top + Math.round(vs * 1.15) + 4, normalLH(28), 28)); }
      ctx.textAlign = 'left';
    });
  });
  add(1, (yy) => { ctx.fillStyle = C.line; ctx.fillRect(PX, yy, CW, 1); });
  const note = b.note && (clean(b.note.text) || clean(b.note.tag)) ? b.note : null;
  if (note) {
    y += Math.round(36 * scale);
    const ns = G ? 30 : 32, nLH = G ? 50 : 48;
    setFont(ctx, 500, ns);
    const nl = G ? wrapRich(ctx, note.text, CW - 64, ns, 500, 700, 3) : wrap(ctx, clean(note.text), CW - 64, 3);
    const tagH = clean(note.tag) ? normalLH(28) + 12 : 0;
    const boxH = 32 * 2 + tagH + nl.length * nLH;
    add(boxH, (yy) => {
      rrect(ctx, PX, yy, CW, boxH, 24); ctx.fillStyle = G ? '#EAF7F0' : '#F2F4F6'; ctx.fill();
      let ty = yy + 32;
      if (tagH) { text(ctx, clean(note.tag), PX + 32, ty, normalLH(28), 700, 28, G ? (b.accent || INFO_ACCENT) : C.sub); ty += tagH; }
      nl.forEach((l, i) => G ? drawRich(ctx, l, PX + 32, ty + i * nLH, nLH, ns, 500, C.sub, 700, b.accent || INFO_ACCENT) : text(ctx, l, PX + 32, ty + i * nLH, nLH, 500, ns, C.sub));
    });
  }
  return { ops, end: y };
}
// 장 머리글. example 이 있으면 옆에 "예시" 표시를 붙인다(가상 사례라는 걸 밝힌다).
function drawKicker(ctx, b, size) {
  const kicker = clean(b.kicker), top = PT + (84 - normalLH(size)) / 2;
  let x = PX;
  if (kicker) { text(ctx, kicker, PX, top, normalLH(size), 600, size, b.accent || INFO_ACCENT); setFont(ctx, 600, size); x += ctx.measureText(kicker).width + 18; }
  const ex = b.example === true ? '예시' : clean(b.example);
  if (ex) {
    setFont(ctx, 700, 24); const tw = ctx.measureText(ex).width + 28, th = 42, ty = PT + (84 - th) / 2;
    rrect(ctx, x, ty, tw, th, 21); ctx.strokeStyle = C.gray; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, ex, x + 14, ty + (th - normalLH(24)) / 2, normalLH(24), 700, 24, C.sub);
  }
}
function drawInfoFooter(ctx, b) {
  const footTop = H - PB - normalLH(30);
  const fn = clean(b.foot_note);
  if (fn) { setFont(ctx, 500, 26); text(ctx, ellipsize(ctx, fn, CW), PX, footTop - 46, normalLH(26), 500, 26, C.gray); }
  const src = clean(b.source);
  if (src) { setFont(ctx, 600, 26); text(ctx, ellipsize(ctx, '출처 ' + src, CW - 200), PX, footTop, normalLH(30), 600, 26, C.gray); }
  const tag = clean(b.date);
  if (tag) { setFont(ctx, 600, 26); ctx.fillStyle = C.gray; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(tag + ' · ' + (clean(b.foot_label) || '정보'), W - PX, baseline(footTop, normalLH(30), 26)); ctx.textAlign = 'left'; }
  return footTop - (fn ? 46 : 0);
}
// 가이드 장은 아래 남는 여백의 절반을 줄·문단 사이에 나눠 쓴다(장 아래가 비어 보이지 않게).
const spreadOf = (left, n) => (n > 0 && left > 0 ? Math.min(Math.floor(left * 0.5 / n), 90) : 0);
function drawTablePage(ctx, b) {
  ctx.fillStyle = C.white; ctx.fillRect(0, 0, W, H);
  drawKicker(ctx, b, 30);
  if (b.index && b.total) {
    drawSegs(ctx, [
      { t: String(b.index).padStart(2, '0'), w: 700, size: 28, color: C.ink },
      { t: ' / ' + String(b.total).padStart(2, '0'), w: 500, size: 28, color: C.gray },
    ], W - PX, baseline(PT + (84 - normalLH(28)) / 2, normalLH(28), 28), 'right');
  }
  const limit = drawInfoFooter(ctx, b) - 30;
  let plan;
  let sc0 = 1;
  for (const sc of [1, 0.94, 0.88, 0.82]) { sc0 = sc; plan = planTablePage(ctx, b, sc); if (plan.end <= limit) break; }
  if (b.style === 'guide') { const sp = spreadOf(limit - plan.end, (b.rows || []).length); if (sp) plan = planTablePage(ctx, { ...b, _sp: sp }, sc0); }
  plan.ops.forEach((o) => o.fn(o.y));
}
function drawInfoPage(ctx, b) {
  ctx.fillStyle = C.white; ctx.fillRect(0, 0, W, H);
  drawKicker(ctx, b, 32);
  if (b.index && b.total) {
    drawSegs(ctx, [
      { t: String(b.index).padStart(2, '0'), w: 700, size: 30, color: C.ink },
      { t: ' / ' + String(b.total).padStart(2, '0'), w: 500, size: 30, color: C.gray },
    ], W - PX, baseline(PT + (84 - normalLH(30)) / 2, normalLH(30), 30), 'right');
  }
  const limit = drawInfoFooter(ctx, b) - 30;
  let plan;
  let size0 = 40;
  for (const size of (b.style === 'guide' ? [34, 32, 30] : [40, 37, 34])) { size0 = size; plan = planInfoPage(ctx, b, size); if (plan.end <= limit) break; }
  if (b.style === 'guide') { const sp = spreadOf(limit - plan.end, arr(b.body).slice(0, 4).length); if (sp) plan = planInfoPage(ctx, { ...b, _sp: sp }, size0); }
  plan.ops.forEach((o) => o.fn(o.y));
}
function drawInfoEnd(ctx, b) {
  ctx.fillStyle = DARK; ctx.fillRect(0, 0, W, H);
  drawDateRow(ctx, b.date, b.day, '정보', INFO_ACCENT, DARK_GRAY, C.white);
  const top = 449, LH = 118 * 1.22;
  text(ctx, clean(b.end_head1 || '저장해두고'), PX, top, LH, 700, 118, C.white, -0.04);
  text(ctx, clean(b.end_head2 || '필요할 때 보세요'), PX, top + LH, LH, 700, 118, C.white, -0.04);
  let y = top + LH * 2 + 56;
  text(ctx, '출처', PX, y, normalLH(28), 600, 28, DARK_GRAY); y += normalLH(28) + 14;
  (Array.isArray(b.sources) ? b.sources : []).slice(0, 3).forEach((sr) => {
    const t = [clean(sr.name), clean(sr.title)].filter(Boolean).join(' · ');
    setFont(ctx, 500, 32); text(ctx, ellipsize(ctx, t, CW), PX, y, 48, 500, 32, DARK_SUB); y += 48;
  });
  const footTop = H - PB - normalLH(30);
  const dd = String(b.as_of || b.data_date || '').split('.');
  const asOf = dd.length === 2 ? `${Number(dd[0])}월 ${Number(dd[1])}일` : clean(b.as_of);
  setFont(ctx, 500, 30);
  text(ctx, ellipsize(ctx, `${asOf} 기준 내용이에요. 개인 상황은 전문가에게 확인하세요.`, CW), PX, footTop - 48, normalLH(30), 500, 30, DARK_GRAY);
  text(ctx, clean(b.brand || '헤이코리안 구인구직'), PX, footTop, normalLH(30), 600, 30, DARK_GRAY);
}

// ── 마지막 장 ──
function drawCta(ctx, b) {
  const ax = axisOf(b.axis);
  ctx.fillStyle = ax.tint; ctx.fillRect(0, 0, W, H);
  drawDateRow(ctx, b.date, b.day, clean(b.label || ax.label), ax.accent);
  const LH = 118 * 1.22, top = 449;
  const hasTotal = b.open_total != null && b.open_total !== '';
  const custom = b.headline_pre || b.headline_num || b.headline_post;
  const num = clean(b.headline_num || (hasTotal ? `${Number(b.open_total).toLocaleString('en-US')}건` : ''));
  const pre = clean(b.headline_pre || (hasTotal || custom ? '지금' : '다른 공고도'));
  const post = clean(b.headline_post || (hasTotal || custom ? '열려 있어요' : '더 있어요'));
  drawSegs(ctx, [
    { t: pre + (num ? ' ' : ''), w: 700, size: 118, ls: -0.04, color: C.ink },
    { t: num, w: 700, size: 118, ls: -0.04, color: ax.accent },
  ], PX, baseline(top, LH, 118));
  text(ctx, post, PX, top + LH, LH, 700, 118, C.ink, -0.04);
  const tail = ['지역과 직군으로 걸러서 보려면', '프로필 링크로 가면 돼요.'];
  const body = arr(b.body && b.body.length ? b.body : (hasTotal && b.count ? [`${b.count}곳은 그중 일부예요.`, ...tail] : tail)).slice(0, 3);
  body.forEach((l, i) => text(ctx, l, PX, top + LH * 2 + 40 + i * 64, 64, 500, 40, C.sub));
  const footTop = H - PB - normalLH(30);
  const dd = String(b.data_date || '').split('.');
  const asOf = dd.length === 2 ? `${Number(dd[0])}월 ${Number(dd[1])}일` : '게시일';
  const note = clean(b.note == null ? `공고 내용은 ${asOf} 기준이에요. 지원 전에 회사에 확인하세요.` : b.note);
  if (note) { setFont(ctx, 500, 30); text(ctx, ellipsize(ctx, note, CW), PX, footTop - 48, normalLH(30), 500, 30, C.gray); }
  text(ctx, clean(b.foot || '저장해두고 관심 있는 공고에 지원하세요'), PX, footTop, normalLH(30), 600, 30, C.gray);
}

// 카드에 싣지 않는 표현. 성별·나이 조건은 미국 고용 차별 금지 규정에 걸릴 수 있고,
// 신분 무관·현금 지급은 계정이 불법 고용을 알선하는 것처럼 보이게 한다.
const BLOCKED = [
  { re: /(여성|남성|여자|남자)\s*(분|직원|만|우대|환영|구함|모집)|[0-9]{2}\s*(세|살)\s*(이하|미만|까지)|[2-6]0\s*대|미혼|기혼|용모\s*단정|외모/, why: '성별, 나이, 결혼 여부, 외모 조건이 들어 있어요. 이런 조건이 있는 공고는 쓰지 않아요.' },
  { re: /신분\s*(무관|불문|상관\s*없|안\s*봄)|캐[시쉬]\s*(지급|페이)|현금\s*지급|세금\s*보고\s*(안|없)/, why: '신분 무관, 현금 지급 같은 표현이 들어 있어요. 이런 조건이 있는 공고는 쓰지 않아요.' },
];

// ── 검수 ──
// 잘라서 버티는 건 마지막 안전장치다. 기준에 못 미치거나 넘치는 카드는 그리지 않고 사유를 돌려준다.
const koLen = (t) => String(t).replace(/\s/g, '').length;
function checkCard(b) {
  b = b || {};
  const ctx = createCanvas(10, 10).getContext('2d');
  const issues = [];
  const px = (t, w, size, ls) => { setFont(ctx, w, size, ls); return ctx.measureText(clean(t)).width; };
  const over = (field, t, w, size, ls, max, what) => {
    const width = px(t, w, size, ls);
    if (width > max) {
      const per = px('가나다라마바사아자차', w, size, ls) / 10;
      issues.push({ field, problem: 'too_long', text: clean(t), detail: `${what} 한 줄을 넘어요. 한글 기준 약 ${Math.ceil((width - max) / per)}자 줄여야 해요.` });
    }
  };
  const need = (field, ok, detail) => { if (!ok) issues.push({ field, problem: 'missing', detail }); };

  if (b.type === 'job') {
    const tasks = arr(b.tasks), needs = arr(b.needs);
    need('role', clean(b.role), '직무명이 없어요.');
    need('company', clean(b.company), '회사명이 없어요.');
    need('where', clean(b.where), '근무지가 없어요.');
    const state = clean(b.state).toUpperCase();
    need('state', /^[A-Z]{2}$/.test(state), '근무지의 주 코드(state)가 없어요. 예: NY');
    const pi = payInfo(b.pay, b.pay_unit);
    need('pay', pi.kind !== 'none', '급여가 없어요. 금액이 없으면 "면접 후 협의"로 적어요.');
    if (pi.bad) issues.push({ field: 'pay', problem: 'invalid_pay', detail: pi.bad + ' 이 공고는 쓰지 않아요.' });
    if (pi.kind !== 'amount' && PAY_REQUIRED_STATES.has(state)) issues.push({ field: 'pay', problem: 'pay_required', detail: `${state}는 급여 공개가 의무인 주예요. 급여 금액이 없는 공고는 쓰지 않아요.` });
    need('tasks', tasks.length >= 2, `하는 일이 ${tasks.length}개예요. 최소 2개가 필요해요.`);
    need('tasks', tasks.length < 2 || koLen(tasks.join('')) >= 14, '하는 일이 너무 짧아요. 무슨 일을 하는지 알 수 있을 만큼 적어요.');
    need('needs', needs.length >= 1, '필요한 것이 없어요. 최소 1개가 필요해요.');
    if (tasks.length > 3) issues.push({ field: 'tasks', problem: 'too_many', detail: `하는 일이 ${tasks.length}개예요. 3개까지만 들어가요.` });
    if (needs.length > 2) issues.push({ field: 'needs', problem: 'too_many', detail: `필요한 것이 ${needs.length}개예요. 2개까지만 들어가요.` });
    if (clean(b.role)) over('role', b.role, 700, 82, -0.035, CW, '직무명이');
    if (clean(b.company)) over('company', b.company, 500, 34, -0.02, CW, '회사명이');
    const meta = [b.where, b.employment_type, b.experience].map(clean).filter(Boolean).join(' · ');
    if (meta) over('meta', meta, 500, 34, -0.02, CW, '지역·고용형태·경력 줄이');
    if (clean(b.pay) && isRealPay(b.pay, b.pay_unit)) over('pay', b.pay, 700, 62, -0.03, CW - 110, '급여가');
    if (clean(b.visa)) over('visa', b.visa, 600, 34, -0.02, CW, '비자 줄이');
    tasks.forEach((t, i) => over(`tasks[${i}]`, t, 500, 37, -0.02, CW - 30, '하는 일 항목이'));
    needs.forEach((t, i) => over(`needs[${i}]`, t, 500, 37, -0.02, CW - 30, '필요한 것 항목이'));
    if (clean(b.extra)) over('extra', b.extra, 500, 32, -0.02, CW, '부가 설명이');
    const cardText = [b.role, b.extra, ...tasks, ...needs].map(clean).join(' / ');
    const hit = BLOCKED.find((r) => r.re.test(cardText));
    if (hit) issues.push({ field: 'card', problem: 'not_allowed', detail: hit.why });
    if (!issues.length) {
      const plan = planJob(ctx, b, 0);
      if (plan.end > H - PB - normalLH(30) - 20) issues.push({ field: 'card', problem: 'overflow', detail: '내용이 카드 높이를 넘어요. 항목을 줄여요.' });
    }
  } else if (b.type === 'list') {
    const items = Array.isArray(b.items) ? b.items : [];
    need('theme', clean(b.theme), '주제가 없어요.');
    need('items', items.length >= 1 && items.length <= 5, `목록 한 장에는 1~5곳이 들어가요. 지금 ${items.length}곳이에요.`);
    items.forEach((it, i) => {
      const f = `items[${i}]`;
      need(f, clean(it.role) && clean(it.company) && clean(it.city), '직무, 회사, 근무 도시가 모두 있어야 해요.');
      const pi = payInfo(it.pay, it.pay_unit);
      // 목록 장은 급여를 나란히 놓고 보는 형식이라 금액이 있는 공고만 싣는다
      if (pi.kind !== 'amount') issues.push({ field: f, problem: 'pay_required', detail: '목록 형식에는 급여 금액이 있는 공고만 실어요.' });
      else if (pi.bad) issues.push({ field: f, problem: 'invalid_pay', detail: pi.bad + ' 이 공고는 쓰지 않아요.' });
      if (clean(it.role)) over(f + '.role', it.role, 700, 38, -0.035, CW - 76, '직무명이');
      const hit = BLOCKED.find((r) => r.re.test(clean(it.role)));
      if (hit) issues.push({ field: f, problem: 'not_allowed', detail: hit.why });
    });
  } else if (b.type === 'cover') {
    need('date', clean(b.date), '날짜가 없어요.');
    need('theme', clean(b.theme), '주제가 없어요.');
    const logos = Array.isArray(b.logos) ? b.logos : [];
    const count = b.count != null ? Number(b.count) : 5;
    // 로고는 5개까지 그린다. 목록형(6~15곳)은 앞 5곳 로고만 넘기지만, 표지를 직접 그리는 호출이 로고를 전부 보내도 통과한다.
    need('logos', logos.length === Math.min(count, 5) || logos.length === count, `로고가 ${logos.length}개인데 공고는 ${count}곳이에요. 로고는 ${Math.min(count, 5)}개(또는 ${count}개)여야 해요.`);
    const sub = b.sub || (b.open_total != null ? `지금 열려 있는 ${Number(b.open_total).toLocaleString('en-US')}건에서 골랐어요` : '');
    if (sub) over('sub', sub, 500, 40, -0.02, CW, '커버 설명 줄이');
  } else if (b.type === 'info_cover') {
    need('date', clean(b.date), '날짜가 없어요.');
    need('title1', clean(b.title1), '커버 제목 첫 줄이 없어요.');
    [['title1', b.title1], ['title2', b.title2]].forEach(([f, t]) => { if (clean(t) && px(t, 700, 84, -0.045) > CW) issues.push({ field: f, problem: 'too_long', detail: '커버 제목 한 줄이 너무 길어요. 한 줄 8자 안쪽으로 써요.' }); });
    if (clean(b.sub)) { const w = px(b.sub, 500, 40, -0.02); if (w > CW * 2) issues.push({ field: 'sub', problem: 'too_long', detail: '커버 설명이 두 줄을 넘어요.' }); }
  } else if (b.type === 'info_page' && Array.isArray(b.rows) && b.rows.length) {
    need('head', clean(b.head), '제목이 없어요.');
    if (clean(b.head) && px(b.head, 700, 60, -0.035) > CW * 2) issues.push({ field: 'head', problem: 'too_long', detail: '제목이 두 줄을 넘어요.' });
    if (b.rows.length > 6) issues.push({ field: 'rows', problem: 'too_many', detail: `표는 6줄까지예요. 지금 ${b.rows.length}줄이에요.` });
    b.rows.forEach((r, i) => {
      need(`rows[${i}]`, clean(r.label) && clean(r.value), '대상과 금액이 모두 있어야 해요.');
      if (clean(r.value) && px(r.value, 700, 64, -0.03) > TBL.valueW) issues.push({ field: `rows[${i}].value`, problem: 'too_long', detail: '금액 칸이 넘쳐요. $00.00 형식으로 써요.' });
      if (clean(r.label) && px(r.label, 600, 30, -0.02) > (CW - TBL.valueW - TBL.gap) * 2) issues.push({ field: `rows[${i}].label`, problem: 'too_long', detail: '대상 이름이 두 줄을 넘어요.' });
    });
    if (!issues.length) { const plan = planTablePage(ctx, b, 0.82); if (plan.end > H - PB - normalLH(30) - 76) issues.push({ field: 'rows', problem: 'overflow', detail: '표가 장을 넘어요. 줄을 줄이거나 장을 나눠요.' }); }
    const hit = BLOCKED.find((r) => r.re.test([b.head, ...b.rows.map((x) => x.label)].map(clean).join(' ')));
    if (hit) issues.push({ field: 'rows', problem: 'not_allowed', detail: hit.why });
  } else if (b.type === 'info_page') {
    need('head', clean(b.head), '소제목이 없어요.');
    const body = arr(b.body);
    need('body', body.length >= 1 && body.length <= 4, `본문은 1~4개예요. 지금 ${body.length}개예요.`);
    if (clean(b.head)) { const w = px(b.head, 700, 68, -0.035); if (w > CW * 3) issues.push({ field: 'head', problem: 'too_long', detail: '소제목이 세 줄을 넘어요.' }); }
    if (!issues.length) { const plan = planInfoPage(ctx, b, 34); if (plan.end > H - PB - normalLH(30) - 30) issues.push({ field: 'body', problem: 'overflow', detail: '본문이 장을 넘어요. 줄이거나 장을 나눠요.' }); }
    const hit = BLOCKED.find((r) => r.re.test([b.head, ...body].map(clean).join(' ')));
    if (hit) issues.push({ field: 'body', problem: 'not_allowed', detail: hit.why });
  } else if (b.type === 'info_end') {
    need('date', clean(b.date), '날짜가 없어요.');
    need('sources', Array.isArray(b.sources) && b.sources.length >= 1, '출처가 없어요. 1차 자료를 1개 이상 적어요.');
    need('as_of', clean(b.as_of || b.data_date), '기준일이 없어요.');
  } else if (b.type === 'cta') {
    need('date', clean(b.date), '날짜가 없어요.');
    arr(b.body).forEach((t, i) => over(`body[${i}]`, t, 500, 40, -0.02, CW, '본문 줄이'));
  } else if (checkNewCard(b, issues, px, over, need)) {
    // 주간 모음 · 뉴스 단일 · 실무 가이드 (checkNewCard 안에서 검수)
  } else {
    issues.push({ field: 'type', problem: 'missing', detail: 'type 은 ' + TYPES.join(' | ') + ' 중 하나예요.' });
  }
  return { ok: issues.length === 0, issues };
}

// ── 묶음 검수 ──
// 공고 후보를 받아 규칙을 통과한 것만으로 한 묶음(커버 + 내지 + 마지막 장)을 짠다.
// 커버의 "N곳"이 실제 카드 수와 어긋나지 않도록, 그리기 전에 반드시 이걸 거친다.
function planBundle(b) {
  b = b || {};
  const issues = [], rejected = [];
  const meta = { axis: b.axis, date: b.date, day: b.day, theme: b.theme };
  // 주 3회 형식은 theme 이 없다
  if (b.format === 'weekly' || b.format === 'news_single' || b.format === 'guide') {
    if (!clean(b.date)) issues.push({ field: 'bundle', problem: 'missing', detail: '날짜가 필요해요.' });
    if (b.format === 'weekly') return planWeekly(b, meta, issues);
    if (b.format === 'news_single') return planNewsSingleBundle(b, meta, issues);
    return planGuide(b, meta, issues);
  }
  if (!clean(b.date) || !clean(b.theme)) issues.push({ field: 'bundle', problem: 'missing', detail: '날짜와 주제가 필요해요.' });
  if (b.format === 'list') return planList(b, meta, issues);
  if (b.format === 'info') return planInfo(b, meta, issues);
  const max = Math.min(Number(b.max) || 5, 5), min = Number(b.min) || 3;
  const seen = new Set(), perCat = {}, picked = [];
  for (const j of Array.isArray(b.jobs) ? b.jobs : []) {
    const card = { ...j, ...meta, type: 'job' };
    const name = clean(j.company);
    const key = name.toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
    const res = checkCard(card);
    let why = res.ok ? null : res.issues.map((i) => i.detail).join(' ');
    if (!why && seen.has(key)) why = '같은 회사가 이미 묶음에 있어요.';
    const cat = clean(j.category);
    if (!why && cat && (perCat[cat] || 0) >= 2) why = '같은 직군이 이미 2곳 있어요.';
    if (!why && picked.length >= max) why = `묶음은 ${max}곳까지예요.`;
    if (why) { rejected.push({ company: name, role: clean(j.role), source_url: j.source_url, reason: why }); continue; }
    seen.add(key); if (cat) perCat[cat] = (perCat[cat] || 0) + 1; picked.push(card);
  }
  if (picked.length < min) issues.push({ field: 'bundle', problem: 'too_few', detail: `기준을 통과한 공고가 ${picked.length}곳이에요. ${min}곳이 안 되면 이 주제는 건너뛰어요.` });
  const withPay = picked.filter((c) => isRealPay(c.pay, c.pay_unit)).length;
  if (picked.length && withPay * 2 < picked.length) issues.push({ field: 'bundle', problem: 'pay_ratio', detail: `급여 금액이 있는 공고가 ${picked.length}곳 중 ${withPay}곳이에요. 절반 이상이어야 해요.` });
  const ok = issues.length === 0;
  const cards = !ok ? [] : [
    { ...meta, type: 'cover', count: picked.length, open_total: b.open_total, logos: picked.map((c) => ({ url: c.logo_url, name: c.company })) },
    ...picked.map((c, i) => ({ ...c, index: i + 1, total: picked.length })),
    { ...meta, type: 'cta', open_total: b.open_total, count: picked.length, data_date: b.data_date },
  ];
  return { ok, count: picked.length, issues, rejected, cards };
}

// 목록형 묶음: 원문이 짧은 업종. 5~15곳, 한 장에 5곳까지, 장은 고르게 나눈다.
function planList(b, meta, issues) {
  const rejected = [], picked = [], seen = new Set();
  const max = Math.min(Number(b.max) || 15, 15), min = Math.max(Number(b.min) || 5, 5);
  for (const j of Array.isArray(b.jobs) ? b.jobs : []) {
    const item = { role: j.role, company: j.company, city: j.where, pay: j.pay, pay_unit: j.pay_unit, deadline: j.deadline, source_url: j.source_url };
    const name = clean(j.company);
    const key = name.toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
    const res = checkCard({ type: 'list', theme: meta.theme, items: [item] });
    let why = res.ok ? null : res.issues.map((i) => i.detail).join(' ');
    if (!why && seen.has(key)) why = '같은 회사가 이미 묶음에 있어요.';
    if (!why && picked.length >= max) why = `목록형은 ${max}곳까지예요.`;
    if (why) { rejected.push({ company: name, role: clean(j.role), source_url: j.source_url, reason: why }); continue; }
    seen.add(key); picked.push({ ...item, logo_url: j.logo_url });
  }
  if (picked.length < min) issues.push({ field: 'bundle', problem: 'too_few', detail: `기준을 통과한 공고가 ${picked.length}곳이에요. 목록형은 ${min}곳이 안 되면 이 주제는 건너뛰어요.` });
  const ok = issues.length === 0;
  if (!ok) return { ok, count: picked.length, issues, rejected, cards: [] };
  const pages = Math.ceil(picked.length / 5), base = Math.floor(picked.length / pages), extra = picked.length % pages;
  const lists = []; let at = 0;
  for (let p = 0; p < pages; p++) {
    const n = base + (p < extra ? 1 : 0);
    lists.push({ ...meta, type: 'list', page: p + 1, pages, start_index: at + 1, items: picked.slice(at, at + n).map(({ logo_url, ...it }) => it) });
    at += n;
  }
  const cards = [
    { ...meta, type: 'cover', count: picked.length, open_total: b.open_total, logos: picked.slice(0, 5).map((c) => ({ url: c.logo_url, name: c.company })) },
    ...lists,
    { ...meta, type: 'cta', open_total: b.open_total, count: picked.length, data_date: b.data_date },
  ];
  return { ok, count: picked.length, issues, rejected, cards };
}

// 정보 묶음: 표지 포함 3~5장. b.info = { eyebrow, title1, title2, sub, kind, status,
//   pages: [{ kicker, head, lead?, rows?[{group,label,sub,value,delta}], note?{tag,text}, body?[], source }],
//   sources: [{ name, title, url }], as_of, end?: true }
// 마지막 장은 따로 "저장하세요" 장을 두지 않고, 다시 볼 표나 공고 읽는 예시 장으로 끝낸다.
// 기준일과 전문가 확인 안내는 마지막 장 아래에 작게 붙는다.
function planInfo(b, meta, issues) {
  const inf = b.info || {};
  const pages = Array.isArray(inf.pages) ? inf.pages : [];
  const withEnd = inf.end === true;
  const total = 1 + pages.length + (withEnd ? 1 : 0);
  if (pages.length < 2 || total > 5) issues.push({ field: 'pages', problem: 'count', detail: `표지 포함 3~5장이에요. 지금 ${total}장이에요.` });
  const asOf = clean(inf.as_of || b.data_date);
  const cover = { ...meta, type: 'info_cover', label: inf.label, eyebrow: inf.eyebrow, title1: inf.title1, title2: inf.title2, sub: inf.sub, kind: inf.kind, status: inf.status };
  const footLabel = inf.foot_label || (/NEWS/i.test(clean(inf.label)) ? '뉴스' : '');
  const inner = pages.map((pg, i) => ({ ...meta, type: 'info_page', foot_label: footLabel, kicker: pg.kicker, head: pg.head, lead: pg.lead, rows: pg.rows, note: pg.note, body: pg.body, source: pg.source, index: i + 1, total: pages.length,
    foot_note: !withEnd && i === pages.length - 1 && asOf ? `${asOf} 기준이에요. 개인 상황은 해당 기관이나 전문가에게 확인하세요.` : '' }));
  const end = withEnd ? [{ ...meta, type: 'info_end', sources: inf.sources, as_of: asOf }] : [];
  const rejected = [];
  [cover, ...inner, ...end].forEach((c, i) => { const r = checkCard(c); if (!r.ok) r.issues.forEach((x) => issues.push({ ...x, field: (i === 0 ? 'cover' : i > pages.length ? 'end' : `pages[${i - 1}]`) + '.' + x.field })); });
  const ok = issues.length === 0;
  return { ok, count: pages.length, issues, rejected, cards: ok ? [cover, ...inner, ...end] : [] };
}

// ── 주 3회 형식 (월 주간 공고 모음 · 화 뉴스 · 목 실무 가이드) ──
// 피드에서 세 종류가 한눈에 구별되게 커버 바탕과 배치를 다르게 한다.
//   WEEKLY JOBS  파란 바탕(공고)   · 큰 숫자
//   US JOB NEWS  검정 바탕(뉴스)   · 기존 정보 커버에 label
//   CAREER GUIDE 밝은 회색 바탕(가이드) · 초록 라벨 상자
const WEEKLY = { bg: '#1B64DA', sub: '#C9DCFB', dim: '#8FB5F2', accent: '#1B64DA', tint: '#E8F3FF' };
const GUIDE = { bg: '#F2F4F6', accent: '#00A661' };
const NEWS_LABEL = 'US JOB NEWS';
const dlText = (d) => { const t = clean(d); return !t ? '' : /[0-9]/.test(t) && !/마감/.test(t) ? '마감 ' + t : t; };
const mdText = (d) => { const m = /^(\d{1,2})\.(\d{1,2})$/.exec(clean(d)); return m ? `${Number(m[1])}월 ${Number(m[2])}일` : clean(d); };
const pageIdx = (ctx, b, size) => {
  if (!(b.index && b.total)) return;
  drawSegs(ctx, [
    { t: String(b.index).padStart(2, '0'), w: 700, size, color: C.ink },
    { t: ' / ' + String(b.total).padStart(2, '0'), w: 500, size, color: C.gray },
  ], W - PX, baseline(PT + (84 - normalLH(size)) / 2, normalLH(size), size), 'right');
};
const footBrand = (ctx, b, right) => {
  const footTop = H - PB - normalLH(30);
  text(ctx, clean(b.brand || '헤이코리안 구인구직'), PX, footTop, normalLH(30), 600, 30, C.gray);
  if (right) { setFont(ctx, 600, 28); ctx.fillStyle = C.gray; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(right, W - PX, baseline(footTop, normalLH(30), 28)); ctx.textAlign = 'left'; }
  return footTop;
};

// 주간 커버
const WC = { titleSize: 96, titleLH: 116, titleTop: 300, countSize: 300, unitSize: 120, countBase: 1010 };
function weeklyLabel(b) {
  return [clean(b.week_label), clean(b.data_date) ? mdText(b.data_date) + ' 기준' : ''].filter(Boolean).join('  ·  ');
}
function drawWeeklyCover(ctx, b) {
  ctx.fillStyle = WEEKLY.bg; ctx.fillRect(0, 0, W, H);
  const rest = weeklyLabel(b);
  drawSegs(ctx, [
    { t: 'WEEKLY JOBS', w: 700, size: 30, ls: 0.06, color: C.white },
    { t: rest ? '  ·  ' + rest : '', w: 600, size: 30, color: WEEKLY.sub },
  ], PX, baseline(PT + (84 - normalLH(30)) / 2, normalLH(30), 30));
  setFont(ctx, 700, WC.titleSize, -0.045);
  wrap(ctx, clean(b.title), CW, 2).forEach((l, i) => text(ctx, l, PX, WC.titleTop + i * WC.titleLH, WC.titleLH, 700, WC.titleSize, C.white, -0.045));
  drawSegs(ctx, [
    { t: String(b.count), w: 700, size: WC.countSize, ls: -0.05, color: C.white },
    { t: '곳', w: 700, size: WC.unitSize, ls: -0.03, color: WEEKLY.sub, gap: 14 },
  ], PX - 10, WC.countBase);
  const sub = clean(b.sub);
  if (sub) text(ctx, sub, PX, 1080, normalLH(38), 500, 38, WEEKLY.sub);
  text(ctx, clean(b.brand || '헤이코리안 구인구직'), PX, 1230, normalLH(30), 600, 30, WEEKLY.dim);
}

// 주간 안내: 지역별 곳 수와 주요 직군 + 공고 찾는 법. 기존 표 장을 그대로 쓴다.
function weeklyGuideAsTable(b) {
  return {
    ...b, type: 'info_page', accent: WEEKLY.accent, kicker: 'WEEKLY JOBS', foot_label: '주간 공고',
    head: clean(b.head) || '지역별로 모았어요',
    lead: clean(b.lead) || [clean(b.week_label), clean(b.data_date) ? mdText(b.data_date) + ' 기준' : ''].filter(Boolean).join(' · '),
    rows: (Array.isArray(b.regions) ? b.regions : []).map((r) => ({ label: r.name, sub: r.fields, value: `${r.count}곳` })),
    note: clean(b.find_text) ? { tag: '공고 찾는 법', text: b.find_text } : null,
    source: '',
  };
}

// 주간 하이라이트: 눈에 띄는 공고 1~2곳
function planHighlight(ctx, b, it) {
  const ops = []; let y = 0;
  const add = (h, fn) => { ops.push({ y, fn }); y += h; };
  add(normalLH(32) + 10, (yy, x) => text(ctx, clean(it.no), x, yy, normalLH(32), 700, 32, WEEKLY.accent));
  setFont(ctx, 700, 60, -0.035);
  const rl = wrap(ctx, clean(it.role), CW, 2);
  add(rl.length * 74, (yy, x) => rl.forEach((l, i) => text(ctx, l, x, yy + i * 74, 74, 700, 60, C.ink, -0.035)));
  y += 8;
  const co = [clean(it.company), clean(it.where)].filter(Boolean).join(' · ');
  add(normalLH(36) + 26, (yy, x) => text(ctx, co, x, yy, normalLH(36), 500, 36, C.sub));
  const pay = clean(it.pay), dl = dlText(it.deadline);
  setFont(ctx, 700, 56, -0.03); const pw = ctx.measureText(pay).width;
  setFont(ctx, 500, 34); const dw = ctx.measureText('   ' + dl).width;
  const oneLine = pw + dw <= CW;
  add(70 + (oneLine ? 0 : 48), (yy, x) => {
    text(ctx, pay, x, yy, 70, 700, 56, C.green, -0.03);
    if (dl) { if (oneLine) { setFont(ctx, 500, 34); ctx.fillStyle = C.gray; ctx.fillText('   ' + dl, x + pw, baseline(yy, 70, 34) - 5); }
      else text(ctx, dl, x, yy + 70, 48, 500, 34, C.gray); }
  });
  const reason = clean(it.reason);
  if (reason) {
    y += 24;
    const tagW = (setFont(ctx, 700, 30), ctx.measureText('근거').width + 26);
    setFont(ctx, 500, 34);
    const rl2 = wrap(ctx, reason, CW - 48 - tagW, 2);
    const bh = 30 * 2 + rl2.length * 50;
    add(bh, (yy, x) => {
      rrect(ctx, x, yy, CW, bh, 20); ctx.fillStyle = WEEKLY.tint; ctx.fill();
      text(ctx, '근거', x + 24, yy + 30 + (50 - normalLH(30)) / 2, normalLH(30), 700, 30, WEEKLY.accent);
      rl2.forEach((l, i) => text(ctx, l, x + 24 + tagW, yy + 30 + i * 50, 50, 500, 34, C.ink));
    });
  }
  return { ops, h: y };
}
function drawWeeklyHighlight(ctx, b) {
  ctx.fillStyle = C.white; ctx.fillRect(0, 0, W, H);
  text(ctx, clean(b.kicker) || '눈여겨볼 공고', PX, PT + (84 - normalLH(30)) / 2, normalLH(30), 600, 30, WEEKLY.accent);
  pageIdx(ctx, b, 28);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 2);
  let y = PT + 84 + 48;
  items.forEach((it, i) => {
    if (i > 0) { y += 56; ctx.fillStyle = C.line; ctx.fillRect(PX, y, CW, 1); y += 64; }
    const p = planHighlight(ctx, b, it);
    p.ops.forEach((o) => o.fn(y + o.y, PX)); y += p.h;
  });
  footBrand(ctx, b, clean(b.data_date) ? mdText(b.data_date) + ' 기준' : '');
}

// 주간 목록: 지역별 장, 한 장 4곳(줄이 길면 3곳)
const WL = { top: PT + 84 + 64, roleSize: 46, roleLH: 58, coSize: 32, paySize: 40, dlSize: 31, pad: 32 };
function weeklyRowPlan(ctx, it) {
  setFont(ctx, 700, WL.roleSize, -0.035);
  const tx = 76, avail = CW - tx;
  const roleLines = wrap(ctx, clean(it.role), avail, 9);
  setFont(ctx, 500, WL.coSize);
  const co = [clean(it.company), clean(it.where)].filter(Boolean).join(' · ');
  const coW = ctx.measureText(co).width;
  setFont(ctx, 700, WL.paySize, -0.03); const pw = ctx.measureText(clean(it.pay)).width;
  const dl = dlText(it.deadline);
  setFont(ctx, 500, WL.dlSize); const dw = ctx.measureText('   ' + dl).width;
  const payOne = pw + dw <= avail;
  const h = WL.pad * 2 + roleLines.length * WL.roleLH + 8 + normalLH(WL.coSize) + 14 + 52 + (payOne ? 0 : 44);
  return { roleLines, co, coFits: coW <= avail, payFits: pw <= avail && (payOne || dw <= avail), payOne, dl, h, tall: roleLines.length > 1 || !payOne };
}
function drawWeeklyList(ctx, b) {
  ctx.fillStyle = C.white; ctx.fillRect(0, 0, W, H);
  text(ctx, clean(b.region), PX, PT, normalLH(52), 700, 52, WEEKLY.accent, -0.035);
  const fields = clean(b.fields);
  if (fields) { setFont(ctx, 500, 30); if (ctx.measureText(fields).width <= CW) text(ctx, fields, PX, PT + normalLH(52) + 6, normalLH(30), 500, 30, C.gray); }
  if (b.page && b.pages) {
    drawSegs(ctx, [
      { t: String(b.page).padStart(2, '0'), w: 700, size: 28, color: C.ink },
      { t: ' / ' + String(b.pages).padStart(2, '0'), w: 500, size: 28, color: C.gray },
    ], W - PX, baseline(PT + (normalLH(52) - normalLH(28)) / 2, normalLH(28), 28), 'right');
  }
  let y = WL.top;
  (Array.isArray(b.items) ? b.items : []).forEach((it, i) => {
    const r = weeklyRowPlan(ctx, it);
    ctx.fillStyle = C.line; ctx.fillRect(PX, y, CW, 1);
    let yy = y + WL.pad;
    const tx = PX + 76;
    text(ctx, clean(it.no), PX, yy, WL.roleLH, 700, 34, WEEKLY.accent);
    r.roleLines.forEach((l, k) => text(ctx, l, tx, yy + k * WL.roleLH, WL.roleLH, 700, WL.roleSize, C.ink, -0.035));
    yy += r.roleLines.length * WL.roleLH + 8;
    text(ctx, r.co, tx, yy, normalLH(WL.coSize), 500, WL.coSize, C.sub); yy += normalLH(WL.coSize) + 14;
    text(ctx, clean(it.pay), tx, yy, 52, 700, WL.paySize, C.green, -0.03);
    if (r.dl) {
      if (r.payOne) { setFont(ctx, 700, WL.paySize, -0.03); const pw = ctx.measureText(clean(it.pay)).width;
        setFont(ctx, 500, WL.dlSize); ctx.fillStyle = C.gray; ctx.fillText('   ' + r.dl, tx + pw, baseline(yy, 52, WL.dlSize) - 3); }
      else text(ctx, r.dl, tx, yy + 52, 44, 500, WL.dlSize, C.gray);
    }
    y += r.h;
  });
  ctx.fillStyle = C.line; ctx.fillRect(PX, y, CW, 1);
  footBrand(ctx, b, clean(b.data_date) ? mdText(b.data_date) + ' 기준' : '');
}
const WEEKLY_LIST_LIMIT = () => H - PB - normalLH(30) - 40;

// 뉴스 단일 이미지 (화요일 단신)
const NEWS_CELLS = [['what', '무엇이 달라졌나'], ['who', '누구에게'], ['when', '언제부터'], ['action', '지금 확인할 것']];
const NS = { labelW: 236, size: 34, lh: 48, pad: 30 };
function planNewsSingle(ctx, b) {
  const ops = []; let y = 0;
  const add = (h, fn) => { ops.push({ y, fn }); y += h; };
  const eyebrow = clean(b.eyebrow);
  if (eyebrow) add(64, (yy) => text(ctx, eyebrow, PX, yy, 64, 700, 44, INFO_ACCENT, -0.03));
  [clean(b.title1), clean(b.title2)].filter(Boolean).forEach((t) => {
    const s = fitSize(ctx, t, 700, 104, 76, -0.045, CW);
    add(124, (yy) => text(ctx, t, PX, yy, 124, 700, s, C.white, -0.045));
  });
  y += 48;
  NEWS_CELLS.forEach(([k, label]) => {
    setFont(ctx, 500, NS.size);
    const lines = wrap(ctx, clean(b[k]), CW - NS.labelW, 9);
    const h = NS.pad * 2 + lines.length * NS.lh;
    add(h, (yy) => {
      ctx.fillStyle = '#2B323C'; ctx.fillRect(PX, yy, CW, 1);
      text(ctx, label, PX, yy + NS.pad, NS.lh, 700, 28, DARK_SUB);
      lines.forEach((l, i) => text(ctx, l, PX + NS.labelW, yy + NS.pad + i * NS.lh, NS.lh, 500, NS.size, C.white));
    });
  });
  add(1, (yy) => { ctx.fillStyle = '#2B323C'; ctx.fillRect(PX, yy, CW, 1); });
  return { ops, h: y };
}
function drawNewsSingle(ctx, b) {
  ctx.fillStyle = DARK; ctx.fillRect(0, 0, W, H);
  drawSegs(ctx, [
    { t: NEWS_LABEL, w: 700, size: 30, ls: 0.06, color: INFO_ACCENT },
    { t: clean(b.date) ? '  ·  ' + clean(b.date) : '', w: 600, size: 30, color: DARK_GRAY },
  ], PX, baseline(PT + (84 - normalLH(30)) / 2, normalLH(30), 30));
  const p = planNewsSingle(ctx, b);
  const top = PT + 84 + 72;
  p.ops.forEach((o) => o.fn(top + o.y));
  const footTop = H - PB - normalLH(30);
  const src = [clean(b.source) ? '출처 ' + clean(b.source) : '', clean(b.as_of) ? clean(b.as_of) + ' 기준' : ''].filter(Boolean).join(' · ');
  if (src) text(ctx, src, PX, footTop - 46, normalLH(28), 500, 28, DARK_SUB);
  text(ctx, clean(b.brand || '헤이코리안 구인구직'), PX, footTop, normalLH(30), 600, 30, DARK_GRAY);
}

// 실무 가이드
function drawGuideCover(ctx, b) {
  ctx.fillStyle = GUIDE.bg; ctx.fillRect(0, 0, W, H);
  // 라벨은 초록 상자(다른 두 커버는 글자 라벨이라 한눈에 구별된다)
  setFont(ctx, 700, 30, 0.06); const lw = ctx.measureText('CAREER GUIDE').width + 44, lh = 60, ly = PT + (84 - lh) / 2;
  rrect(ctx, PX, ly, lw, lh, 12); ctx.fillStyle = GUIDE.accent; ctx.fill();
  text(ctx, 'CAREER GUIDE', PX + 22, ly + (lh - normalLH(30)) / 2, normalLH(30), 700, 30, C.white, 0.06);
  if (clean(b.date)) { setFont(ctx, 600, 30); ctx.fillStyle = C.gray; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(clean(b.date), W - PX, baseline(PT + (84 - normalLH(30)) / 2, normalLH(30), 30)); ctx.textAlign = 'left'; }
  const LH = 150, top1 = 520;
  ctx.fillStyle = GUIDE.accent; ctx.fillRect(PX, top1 - 70, 72, 10);
  [clean(b.title1), clean(b.title2)].filter(Boolean).forEach((t, i) => {
    const s = fitSize(ctx, t, 700, 124, 84, -0.045, CW);
    text(ctx, t, PX, top1 + i * LH, LH, 700, s, C.ink, -0.045);
  });
  const sub = clean(b.sub);
  if (sub) { setFont(ctx, 500, 40); wrap(ctx, sub, CW, 2).forEach((l, i) => text(ctx, l, PX, top1 + LH * 2 + 44 + i * 58, 58, 500, 40, C.sub)); }
  text(ctx, clean(b.brand || '헤이코리안 구인구직'), PX, 1230, normalLH(30), 600, 30, C.gray);
}
const guideAsInfo = (b) => ({ ...b, type: 'info_page', style: 'guide', accent: GUIDE.accent, foot_label: '가이드' });
const CK = { size: 36, lh: 58, box: 40, gap: 34, textX: 68 };
function planChecklist(ctx, b) {
  const ops = []; let y = PT + 84 + 36;
  const add = (h, fn) => { ops.push({ y, fn }); y += h; };
  setFont(ctx, 700, 64, -0.035);
  const hl = wrap(ctx, clean(b.head) || '이것만 확인하세요', CW, 2);
  add(hl.length * 80, (yy) => hl.forEach((l, i) => text(ctx, l, PX, yy + i * 80, 80, 700, 64, C.ink, -0.035)));
  // 내지와 같이 제목 아래 선을 긋고 항목을 내려서 시작한다
  y += 44; add(1, (yy) => { ctx.fillStyle = C.line; ctx.fillRect(PX, yy, CW, 1); }); y += 56;
  arr(b.items).forEach((it) => {
    const lines = wrapRich(ctx, it, CW - CK.textX, CK.size, 500, 700, 9);
    add(lines.length * CK.lh + CK.gap + (b._sp || 0), (yy) => {
      rrect(ctx, PX, yy + (CK.lh - CK.box) / 2, CK.box, CK.box, 10); ctx.strokeStyle = GUIDE.accent; ctx.lineWidth = 3.5; ctx.stroke();
      lines.forEach((l, i) => drawRich(ctx, l, PX + CK.textX, yy + i * CK.lh, CK.lh, CK.size, 500, C.ink, 700, GUIDE.accent));
    });
  });
  return { ops, end: y };
}
function drawGuideChecklist(ctx, b) {
  ctx.fillStyle = C.white; ctx.fillRect(0, 0, W, H);
  drawKicker(ctx, { kicker: clean(b.kicker) || '체크리스트', accent: GUIDE.accent }, 30);
  pageIdx(ctx, b, 28);
  const fb = { ...b, foot_label: '가이드', foot_note: b.foot_note || (clean(b.as_of) ? `${clean(b.as_of)} 기준이에요. 개인 상황은 해당 기관이나 전문가에게 확인하세요.` : '개인 상황은 해당 기관이나 전문가에게 확인하세요.') };
  const limit = drawInfoFooter(ctx, fb) - 30;
  let plan = planChecklist(ctx, b);
  const sp = spreadOf(limit - plan.end, arr(b.items).length);
  if (sp) plan = planChecklist(ctx, { ...b, _sp: sp });
  plan.ops.forEach((o) => o.fn(o.y));
}

// ── 새 형식 검수 ──
function checkNewCard(b, issues, px, over, need) {
  const ctx = createCanvas(10, 10).getContext('2d');
  const foot = H - PB - normalLH(30);
  if (b.type === 'weekly_cover') {
    need('title', clean(b.title), '제목이 없어요.');
    need('count', Number(b.count) > 0, '공고 수(count)가 없어요.');
    if (clean(b.title) && px(b.title, 700, WC.titleSize, -0.045) > CW * 2 - 40) issues.push({ field: 'title', problem: 'too_long', detail: '커버 제목이 두 줄을 넘어요.' });
    const lab = 'WEEKLY JOBS  ·  ' + weeklyLabel(b);
    if (px(lab, 600, 30) > CW) issues.push({ field: 'week_label', problem: 'too_long', detail: '커버 위 라벨 줄이 한 줄을 넘어요. week_label 을 줄여요.' });
    if (clean(b.sub)) over('sub', b.sub, 500, 38, -0.02, CW, '커버 설명이');
  } else if (b.type === 'weekly_guide') {
    const t = weeklyGuideAsTable(b);
    need('regions', t.rows.length >= 1, '지역 목록이 없어요.');
    if (t.rows.length) checkCard(t).issues.forEach((x) => issues.push(x));
  } else if (b.type === 'weekly_highlight') {
    const items = Array.isArray(b.items) ? b.items : [];
    need('items', items.length >= 1 && items.length <= 2, `눈여겨볼 공고는 1~2곳이에요. 지금 ${items.length}곳이에요.`);
    let total = 0;
    items.forEach((it, i) => {
      const f = `items[${i}]`;
      need(f, clean(it.no) && clean(it.role) && clean(it.company) && clean(it.where) && clean(it.pay), '번호, 직무, 회사, 근무지, 급여가 모두 있어야 해요.');
      if (clean(it.role) && px(it.role, 700, 60, -0.035) > CW * 2) issues.push({ field: f + '.role', problem: 'too_long', detail: '직무명이 두 줄을 넘어요.' });
      over(f + '.company', [clean(it.company), clean(it.where)].filter(Boolean).join(' · '), 500, 36, -0.02, CW, '회사·근무지 줄이');
      if (clean(it.pay)) over(f + '.pay', it.pay, 700, 56, -0.03, CW, '급여가');
      if (clean(it.reason)) { setFont(ctx, 700, 30); const tw = ctx.measureText('근거').width + 26; if (px(it.reason, 500, 34) > (CW - 48 - tw) * 2) issues.push({ field: f + '.reason', problem: 'too_long', detail: '근거가 두 줄을 넘어요.' }); }
      total += planHighlight(ctx, b, it).h + (i ? 120 : 0);
    });
    if (!issues.length && PT + 84 + 48 + total > foot - 30) issues.push({ field: 'items', problem: 'overflow', detail: '내용이 장을 넘어요. 1곳만 넣거나 근거를 줄여요.' });
  } else if (b.type === 'weekly_list') {
    const items = Array.isArray(b.items) ? b.items : [];
    need('region', clean(b.region), '지역명이 없어요.');
    need('items', items.length >= 1 && items.length <= 4, `목록 한 장에는 1~4곳이 들어가요. 지금 ${items.length}곳이에요.`);
    let y = WL.top;
    items.forEach((it, i) => {
      const f = `items[${i}]`;
      need(f, clean(it.no) && clean(it.role) && clean(it.company) && clean(it.where) && clean(it.pay), '번호, 직무, 회사, 근무지, 급여가 모두 있어야 해요.');
      const r = weeklyRowPlan(ctx, it);
      if (r.roleLines.length > 2) issues.push({ field: f + '.role', problem: 'too_long', detail: '직무명이 두 줄을 넘어요.' });
      if (!r.coFits) issues.push({ field: f + '.company', problem: 'too_long', detail: '회사·근무지 줄이 한 줄을 넘어요. 회사명을 줄여요.' });
      if (!r.payFits) issues.push({ field: f + '.pay', problem: 'too_long', detail: '급여 줄이 한 줄을 넘어요.' });
      y += r.h;
    });
    if (!issues.length && y > WEEKLY_LIST_LIMIT()) issues.push({ field: 'items', problem: 'overflow', detail: '목록이 장을 넘어요. 한 장에 3곳 이하로 나눠요.' });
  } else if (b.type === 'news_single') {
    need('title1', clean(b.title1), '제목 첫 줄이 없어요.');
    [['title1', b.title1], ['title2', b.title2]].forEach(([f, t]) => { if (clean(t) && px(t, 700, 76, -0.045) > CW) issues.push({ field: f, problem: 'too_long', detail: '제목 한 줄이 너무 길어요.' }); });
    if (clean(b.eyebrow)) over('eyebrow', b.eyebrow, 700, 44, -0.03, CW, '위 한 줄이');
    NEWS_CELLS.forEach(([k, label]) => {
      need(k, clean(b[k]), `"${label}" 칸이 비어 있어요.`);
      if (clean(b[k]) && px(b[k], 500, NS.size) > (CW - NS.labelW) * 2 - 20) issues.push({ field: k, problem: 'too_long', detail: `"${label}" 칸이 두 줄을 넘어요.` });
    });
    need('source', clean(b.source), '출처 기관명이 없어요.');
    need('as_of', clean(b.as_of), '기준일이 없어요.');
    if (clean(b.source) || clean(b.as_of)) over('source', ['출처 ' + clean(b.source), clean(b.as_of) + ' 기준'].join(' · '), 500, 28, -0.02, CW, '출처 줄이');
    if (!issues.length && PT + 84 + 72 + planNewsSingle(ctx, b).h > foot - 46 - 30) issues.push({ field: 'card', problem: 'overflow', detail: '내용이 장을 넘어요. 칸 글을 줄여요.' });
    const hit = BLOCKED.find((r) => r.re.test(NEWS_CELLS.map(([k]) => clean(b[k])).join(' ')));
    if (hit) issues.push({ field: 'card', problem: 'not_allowed', detail: hit.why });
  } else if (b.type === 'guide_cover') {
    need('title1', clean(b.title1), '커버 제목 첫 줄이 없어요.');
    [['title1', b.title1], ['title2', b.title2]].forEach(([f, t]) => { if (clean(t) && px(t, 700, 84, -0.045) > CW) issues.push({ field: f, problem: 'too_long', detail: '커버 제목 한 줄이 너무 길어요. 한 줄 8자 안쪽으로 써요.' }); });
    if (clean(b.sub) && px(b.sub, 500, 40, -0.02) > CW * 2) issues.push({ field: 'sub', problem: 'too_long', detail: '커버 설명이 두 줄을 넘어요.' });
  } else if (b.type === 'guide_page') {
    need('kicker', clean(b.kicker), '단계 표시(kicker)가 없어요. 예: 독자가 겪는 문제 / 사례와 비교 / 해결 방법');
    checkCard(guideAsInfo(b)).issues.forEach((x) => issues.push(x));
  } else if (b.type === 'guide_checklist') {
    const items = arr(b.items);
    need('items', items.length >= 3 && items.length <= 7, `체크 항목은 3~7개예요. 지금 ${items.length}개예요.`);
    items.forEach((t, i) => { if (px(plainRich(t), 600, CK.size) > (CW - CK.textX) * 2 - 20) issues.push({ field: `items[${i}]`, problem: 'too_long', detail: '체크 항목이 두 줄을 넘어요.' }); });
    if (clean(b.head) && px(b.head, 700, 64, -0.035) > CW * 2) issues.push({ field: 'head', problem: 'too_long', detail: '제목이 두 줄을 넘어요.' });
    if (!issues.length && planChecklist(ctx, b).end > foot - 46 - 30) issues.push({ field: 'items', problem: 'overflow', detail: '체크리스트가 장을 넘어요. 항목을 줄여요.' });
  } else return false;
  return true;
}

// ── 새 형식 묶음 ──
// 주간 공고 모음: 커버 → 지역 안내 → 하이라이트(있으면) → 지역별 목록 → 마지막 장. 전체 20장까지.
function planWeekly(b, meta, issues) {
  const ctx = createCanvas(10, 10).getContext('2d');
  const jobs = Array.isArray(b.jobs) ? b.jobs : [];
  const count = b.count != null ? Number(b.count) : jobs.length;
  if (jobs.length < 8) issues.push({ field: 'jobs', problem: 'too_few', detail: `주간 모음은 8곳 이상이에요. 지금 ${jobs.length}곳이에요.` });
  if (count !== jobs.length) issues.push({ field: 'count', problem: 'mismatch', detail: `count 는 ${count}인데 공고는 ${jobs.length}곳이에요. 수가 같아야 해요.` });
  const title = clean(b.title) || (jobs.length >= 12 ? '이번 주 급여 공개 채용공고' : '이번 주 주요 채용공고');
  if (/급여\s*공개/.test(title)) {
    const noPay = jobs.filter((j) => { const pi = payInfo(j.pay, ''); return pi.kind !== 'amount'; });
    if (noPay.length) issues.push({ field: 'title', problem: 'pay_missing', detail: `제목이 "급여 공개"인데 급여 금액이 없는 공고가 ${noPay.length}곳 있어요: ${noPay.map((j) => clean(j.no)).join(', ')}` });
  }
  // 지역 순서: regions 에 적힌 순서, 그다음 공고에 처음 나온 순서
  const order = []; const by = new Map();
  (Array.isArray(b.regions) ? b.regions : []).forEach((r) => { if (clean(r.name) && !by.has(clean(r.name))) { by.set(clean(r.name), []); order.push(clean(r.name)); } });
  jobs.forEach((j) => { const r = clean(j.region) || '기타'; if (!by.has(r)) { by.set(r, []); order.push(r); } by.get(r).push(j); });
  const regions = Array.isArray(b.regions) && b.regions.length ? b.regions : order.map((r) => {
    const js = by.get(r); const fc = {};
    js.forEach((j) => { const f = clean(j.field); if (f) fc[f] = (fc[f] || 0) + 1; });
    return { name: r, count: js.length, fields: Object.entries(fc).sort((a, c) => c[1] - a[1]).slice(0, 3).map((x) => x[0]).join('·') };
  });
  regions.forEach((r, i) => { const n = (by.get(clean(r.name)) || []).length; if (Number(r.count) !== n) issues.push({ field: `regions[${i}]`, problem: 'mismatch', detail: `${clean(r.name)} 은 ${r.count}곳으로 적혔는데 공고는 ${n}곳이에요.` }); });
  // 목록 장: 지역마다 한 장 4곳(긴 줄이 있으면 3곳), 고르게 나눈다
  const lists = [];
  order.forEach((r) => {
    const js = by.get(r); if (!js.length) return;
    const tall = js.some((j) => weeklyRowPlan(ctx, j).tall);
    const cap = tall ? 3 : 4, pages = Math.ceil(js.length / cap), base = Math.floor(js.length / pages), extra = js.length % pages;
    let at = 0;
    for (let p = 0; p < pages; p++) {
      const n = base + (p < extra ? 1 : 0); const part = js.slice(at, at + n); at += n;
      const fc = []; part.forEach((j) => { const f = clean(j.field); if (f && !fc.includes(f)) fc.push(f); });
      lists.push({ ...meta, type: 'weekly_list', data_date: b.data_date, region: r, fields: fc.join(' · '),
        items: part.map((j) => ({ no: j.no, role: j.role, company: j.company, where: j.where, pay: j.pay, deadline: j.deadline, source_url: j.source_url, id: j.id })) });
    }
  });
  lists.forEach((c, i) => { c.page = i + 1; c.pages = lists.length; });
  const highlights = Array.isArray(b.highlights) ? b.highlights.filter(Boolean) : [];
  if (highlights.length > 2) issues.push({ field: 'highlights', problem: 'too_many', detail: `눈여겨볼 공고는 2곳까지예요. 지금 ${highlights.length}곳이에요.` });
  highlights.forEach((h, i) => { if (!jobs.some((j) => clean(j.no) === clean(h.no))) issues.push({ field: `highlights[${i}]`, problem: 'mismatch', detail: `${clean(h.no)}번은 공고 목록에 없어요.` }); });
  // 마지막 장 본문: find_text 를 줄 단위로 나눈다 (3줄까지)
  setFont(ctx, 500, 40);
  const findLines = clean(b.find_text) ? wrap(ctx, clean(b.find_text), CW, 9) : [];
  if (findLines.length > 3) issues.push({ field: 'find_text', problem: 'too_long', detail: '공고 찾는 법 문장이 마지막 장에서 세 줄을 넘어요.' });
  const cards = [
    { ...meta, type: 'weekly_cover', week_label: b.week_label, data_date: b.data_date, title, count: jobs.length, sub: b.sub },
    { ...meta, type: 'weekly_guide', week_label: b.week_label, data_date: b.data_date, head: b.guide_head, regions, find_text: b.find_text },
    ...(highlights.length ? [{ ...meta, type: 'weekly_highlight', data_date: b.data_date, items: highlights.slice(0, 2) }] : []),
    ...lists,
    { ...meta, axis: 'region', type: 'cta', label: 'WEEKLY JOBS', data_date: b.data_date, headline_pre: '이번 주', headline_num: `${jobs.length}곳`, headline_post: clean(b.end_head) || '번호로 찾아보세요',
      body: findLines.slice(0, 3), note: '공고 내용은 게시일 기준이에요. 지원 전에 회사에 확인하세요.' },
  ];
  if (cards.length > 20) issues.push({ field: 'bundle', problem: 'too_many_slides', detail: `전체 ${cards.length}장이에요. 인스타 캐러셀은 20장까지라 공고를 줄여야 해요.` });
  cards.forEach((c, i) => { const r = checkCard(c); if (!r.ok) r.issues.forEach((x) => issues.push({ ...x, field: `cards[${i}:${c.type}].` + x.field })); });
  const ok = issues.length === 0;
  return { ok, count: jobs.length, slides: cards.length, issues, rejected: [], cards: ok ? cards : [] };
}
function planNewsSingleBundle(b, meta, issues) {
  const card = { ...meta, ...b, type: 'news_single' };
  delete card.format;
  const r = checkCard(card); r.issues.forEach((x) => issues.push(x));
  const ok = issues.length === 0;
  return { ok, count: 1, slides: 1, issues, rejected: [], cards: ok ? [card] : [] };
}
// 실무 가이드: 표지 + 내지 1~3장 + 체크리스트 = 3~5장
function planGuide(b, meta, issues) {
  const g = b.guide || {};
  const pages = Array.isArray(g.pages) ? g.pages : [];
  const total = 1 + pages.length + 1;
  if (pages.length < 1 || total > 5) issues.push({ field: 'pages', problem: 'count', detail: `표지 포함 3~5장이에요. 지금 ${total}장이에요.` });
  const asOf = clean(g.as_of || b.data_date);
  const cover = { ...meta, type: 'guide_cover', title1: g.title1, title2: g.title2, sub: g.sub };
  const inner = pages.map((pg, i) => ({ ...meta, type: 'guide_page', kicker: pg.kicker, example: pg.example, head: pg.head, lead: pg.lead, rows: pg.rows, note: pg.note, body: pg.body, source: pg.source, index: i + 1, total: pages.length + 1 }));
  const ck = { ...meta, type: 'guide_checklist', kicker: g.checklist && g.checklist.kicker, head: g.checklist && g.checklist.head, items: g.checklist && g.checklist.items, as_of: asOf, index: pages.length + 1, total: pages.length + 1 };
  [cover, ...inner, ck].forEach((c, i) => { const r = checkCard(c); if (!r.ok) r.issues.forEach((x) => issues.push({ ...x, field: (i === 0 ? 'cover' : i > pages.length ? 'checklist' : `pages[${i - 1}]`) + '.' + x.field })); });
  const ok = issues.length === 0;
  return { ok, count: pages.length, slides: total, issues, rejected: [], cards: ok ? [cover, ...inner, ck] : [] };
}

// ── 진입점 ──
const TYPES = ['cover', 'job', 'list', 'cta', 'info_cover', 'info_page', 'info_end',
  'weekly_cover', 'weekly_guide', 'weekly_highlight', 'weekly_list', 'news_single', 'guide_cover', 'guide_page', 'guide_checklist'];
async function renderV2(b) {
  b = b || {};
  if (!TYPES.includes(b.type)) throw Object.assign(new Error('type 은 ' + TYPES.join(' | ') + ' 중 하나'), { status: 400 });
  // strict 가 기본. 기준 미달·넘침이 있으면 그리지 않는다. 시험용으로만 "strict": false 를 쓴다.
  if (b.strict !== false) {
    const res = checkCard(b);
    if (!res.ok) throw Object.assign(new Error('카드 기준에 맞지 않아 그리지 않았어요'), { status: 422, issues: res.issues });
  }
  const canvas = createCanvas(W, H); const ctx = canvas.getContext('2d');
  if (b.type === 'cover') await drawCover(ctx, b);
  else if (b.type === 'job') await drawJob(ctx, b);
  else if (b.type === 'list') drawList(ctx, b);
  else if (b.type === 'info_cover') drawInfoCover(ctx, b);
  else if (b.type === 'info_page') (Array.isArray(b.rows) && b.rows.length ? drawTablePage : drawInfoPage)(ctx, b);
  else if (b.type === 'info_end') drawInfoEnd(ctx, b);
  else if (b.type === 'weekly_cover') drawWeeklyCover(ctx, b);
  else if (b.type === 'weekly_guide') drawTablePage(ctx, weeklyGuideAsTable(b));
  else if (b.type === 'weekly_highlight') drawWeeklyHighlight(ctx, b);
  else if (b.type === 'weekly_list') drawWeeklyList(ctx, b);
  else if (b.type === 'news_single') drawNewsSingle(ctx, b);
  else if (b.type === 'guide_cover') drawGuideCover(ctx, b);
  else if (b.type === 'guide_page') (Array.isArray(b.rows) && b.rows.length ? drawTablePage : drawInfoPage)(ctx, guideAsInfo(b));
  else if (b.type === 'guide_checklist') drawGuideChecklist(ctx, b);
  else drawCta(ctx, b);
  return canvas.toBuffer('image/png');
}

module.exports = function attach(app) {
  app.post('/render/v2', async (req, res) => {
    try {
      const out = await renderV2(req.body);
      res.set('Content-Type', 'image/png'); res.set('Content-Length', out.length); res.send(out);
    } catch (err) {
      if (!err.status) console.error('Render v2 error:', err);
      res.status(err.status || 500).json({ error: err.message, issues: err.issues });
    }
  });
  // 공고 후보 목록을 받아 한 묶음을 짠다. cards 를 순서대로 /render/v2 에 넣으면 된다.
  app.post('/render/v2/bundle', (req, res) => {
    try { res.json(planBundle(req.body)); } catch (err) { res.status(500).json({ error: err.message }); }
  });
  // 그리지 않고 검수만 한다. 항상 200 으로 { ok, issues } 를 돌려준다.
  app.post('/render/v2/check', (req, res) => {
    try { res.json(checkCard(req.body)); } catch (err) { res.status(500).json({ error: err.message }); }
  });
};
module.exports.renderV2 = renderV2;
module.exports.checkCard = checkCard;
module.exports.planBundle = planBundle;
module.exports.payInfo = payInfo;
module.exports.PAY_REQUIRED_STATES = PAY_REQUIRED_STATES;
