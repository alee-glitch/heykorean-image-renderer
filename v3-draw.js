// v3-draw.js — 캐러셀 V3 카드 그리기 (서버와 브라우저가 같이 쓴다, 2026-12-13)
//   서버(v3.js): @napi-rs/canvas + 등록한 Pretendard/Noto Serif 로 PNG 를 만든다.
//   브라우저(콘텐츠 스튜디오 부계 탭): 같은 코드로 <canvas> 에 그려 직접 편집 화면으로 쓴다.
//   그래서 이 파일에는 fs·sharp·fetch 가 없다. 폰트 이름과 사진 불러오기는 env 로 받는다.
//     env.font(w, size, serif)  → ctx.font 문자열 (serif: 'i' 기울임 | 'r' 바로)
//     env.loadPhoto(src)        → Promise<그릴 수 있는 이미지 | null>
//   직접 편집 값 (모두 선택, 없으면 예전과 똑같이 그린다):
//     card.ed = { "<칸>": { dx, dy, size, weight, color, align, w } }   칸 = title · kicker · text · sub · head · body[0] · items[2] …
//     card.photo_x / photo_y (0~100 초점), card.photo_zoom (100~300 %)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.HKV3Draw = factory;
}(typeof self !== 'undefined' ? self : this, function makeV3(env) {
const W = 1080, H = 1350, PX = 84, CW = W - PX * 2;
const COL = {
  bg: '#FAF8F4', paper: '#FFFFFF', ink: '#191F28', sub: '#5B6470', mute: '#9AA1AB', line: '#E7E3DB',
  accent: '#0096FA', hl: '#BFE3FF', black: '#000000', split: '#EEEBE4',
};
// 주간 공고 커버 바탕: 축별 옅은 색 (기존 결정)
const TINT = { region: '#E8F4FE', cond: '#E6F7EF', job: '#EFEBFE' };
const HANDLE = '@heykorean.job';
const WORDMARK = 'HeyKorean Job';
const COVER_STYLE = 'fade'; // 주간 공고 사진 커버의 글 받침 (stella 선택 전 기본값)
// 마지막 장 프로필 사진 = 실제 @heykorean.job 인스타 프로필 (돋보기 캐릭터, 176px, 2026-12-13 stella)
const AVATAR = 'data:image/jpeg;base64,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';


// ── 폰트 (env 가 정한다) ──
function setFont(ctx, w, size, serif) {
  if (serif) { ctx.font = env.font(400, size, serif === 'i' ? 'i' : 'r'); ctx.letterSpacing = '0px'; return; }
  ctx.font = env.font(w, size);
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
// ── 직접 편집 값 (스튜디오) ──
// 색은 스튜디오 HKEdit 팔레트와 같은 이름·값 (어두운 바탕 / 밝은 바탕)
const ED_COLORS = { white: ['#FFFFFF', '#FFFFFF'], ink: ['#191F28', '#191F28'], blue: ['#4DB8FF', '#0096FA'], sky: ['#7CC8FF', '#3FA9F5'], navy: ['#0B2540', '#0B2540'], gray: ['#B0B8C1', '#6B7684'] };
const ED_WEIGHTS = [300, 400, 500, 600, 700, 800];
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };
// card.ed[field] 를 안전한 값만 남겨 돌려준다. 없으면 null (그러면 예전과 똑같이 그린다)
function edOf(c, field) {
  const e = c && c.ed && typeof c.ed === 'object' ? c.ed[field] : null;
  if (!e || typeof e !== 'object') return null;
  const o = {};
  const dx = num(e.dx, -W, W), dy = num(e.dy, -H, H), size = num(e.size, 16, 200), w = num(e.w, 120, CW);
  if (dx) o.dx = Math.round(dx); if (dy) o.dy = Math.round(dy);
  if (size) o.size = Math.round(size); if (w) o.w = Math.round(w);
  if (ED_WEIGHTS.includes(Number(e.weight))) o.weight = Number(e.weight);
  if (ED_COLORS[e.color]) o.color = e.color;
  if (e.align === 'center' || e.align === 'right' || e.align === 'left') o.align = e.align;
  return Object.keys(o).length ? o : null;
}
const isLight = (col) => /^#fff/i.test(col) || /^rgba?\(\s*255\s*,\s*255\s*,\s*255/.test(col);
function edColor(e, col) { return e && e.color ? ED_COLORS[e.color][isLight(col) ? 0 : 1] : col; }
// 스튜디오가 고를 수 있게 그린 자리를 남긴다 (c._boxes). PNG 에는 아무 영향이 없다.
function box(c, key, x, y, w, h, extra) { if (c) (c._boxes = c._boxes || []).push(Object.assign({ key, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }, extra || {})); }

// 문단 하나: 크기를 줄여 가며 maxLines 안에 넣는다. 못 넣으면 issue.
// 직접 편집으로 글자 크기를 정했으면 줄이지 않는다(그 크기로 넘치면 issue 로 알려 준다).
function fitPara(ctx, c, field, t, { size, min, w, maxW, maxLines, lhr = 1.3, opt = {} }) {
  const e = edOf(c, field);
  if (e && e.size) { size = e.size; min = e.size; }
  if (e && e.weight) w = e.weight;
  if (e && e.w) maxW = e.w;
  let sz = size, lines;
  for (; ; sz -= 2) {
    lines = layout(ctx, t, sz, w, maxW, opt);
    if (lines.length <= maxLines || sz - 2 < min) break;
  }
  if (lines.length > maxLines) issue(c, field, 'too_long', `${maxLines}줄을 넘어요. 글을 줄여 주세요.`);
  const p = { lines, size: sz, lh: Math.round(sz * lhr), h: lines.length * Math.round(sz * lhr) };
  if (c) Object.defineProperties(p, { c: { value: c }, field: { value: field }, ed: { value: e }, ew: { value: w }, maxW: { value: maxW }, opt: { value: opt } });
  return p;
}
// 직접 편집: 굵기·색·정렬·위치는 그 문단에만. 다음 요소 자리는 옮기지 않는다(dy 만큼 같이 밀리지 않게).
function drawPara(ctx, p, x, top, w, color, opt) {
  const e = p.ed;
  if (!e) {
    p.lines.forEach((l, i) => drawLine(ctx, l, x, top + i * p.lh, p.lh, p.size, w, color, opt));
    if (p.c) box(p.c, p.field, x, top, Math.max(0, ...p.lines.map((l) => lineWidth(ctx, l, p.size, w, opt || {}))), p.h, { maxW: p.maxW, size: p.size, weight: w });
    return top + p.h;
  }
  const ww = e.weight || w, col = edColor(e, color), x0 = x + (e.dx || 0), y0 = top + (e.dy || 0);
  let bw = 0;
  p.lines.forEach((l, i) => {
    const lw = lineWidth(ctx, l, p.size, ww, opt || {}); bw = Math.max(bw, lw);
    const off = e.align === 'center' ? (p.maxW - lw) / 2 : e.align === 'right' ? p.maxW - lw : 0;
    drawLine(ctx, l, x0 + off, y0 + i * p.lh, p.lh, p.size, ww, col, opt);
  });
  box(p.c, p.field, x0 + (e.align === 'center' ? (p.maxW - bw) / 2 : e.align === 'right' ? p.maxW - bw : 0), y0, bw, p.h, { maxW: p.maxW, size: p.size, weight: ww, ed: true });
  if (x0 < 0 || y0 < 0 || x0 + (e.align ? p.maxW : bw) > W || y0 + p.h > H) issue(p.c, p.field, 'out_of_frame', '글이 카드 밖으로 나가요. 위치를 다시 잡아 주세요.');
  return top + p.h;
}
function issue(c, field, problem, detail) { (c._issues = c._issues || []).push({ field, problem, detail }); }


// ── 사진 ──
const loadPhoto = (src) => (src && typeof src === 'string' ? env.loadPhoto(src) : Promise.resolve(null));
// 사진을 상자에 꽉 채운다(잘라서). fy = 세로 초점 0~100
function drawCover(ctx, img, x, y, w, h, fx = 50, fy = 50, zoom) {
  const z = num(zoom, 100, 300);
  const r = Math.max(w / img.width, h / img.height) * (z ? z / 100 : 1);
  const sw = w / r, sh = h / r;
  const sx = (img.width - sw) * (fx / 100), sy = (img.height - sh) * (fy / 100);
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
function photoAt(ctx, c, img, x, y, w, h) {
  drawCover(ctx, img, x, y, w, h, c.photo_x, c.photo_y, c.photo_zoom);
  box(c, 'photo', x, y, w, h, { iw: img.width, ih: img.height });
}
// 사진 위 글: 하단 그라데이션(0→60%)만
function bottomFade(ctx, from = 0.42, to = 0.6) {
  const g = ctx.createLinearGradient(0, H * from, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${to})`);
  ctx.fillStyle = g; ctx.fillRect(0, H * from, W, H * (1 - from));
}
// 커버: 글이 시작하는 높이(아래 60% 안쪽)부터 충분히 어둡게 (본계 커버 .c3-cfade 와 같은 역할)
function coverFade(ctx) {
  const from = H * 0.3, g = ctx.createLinearGradient(0, from, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.35, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0.85)');
  ctx.fillStyle = g; ctx.fillRect(0, from, W, H - from);
}
// 위 가장자리 글(시리즈명·워드마크)이 밝은 하늘 위에서도 읽히게 살짝
function topFade(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, 240);
  g.addColorStop(0, 'rgba(0,0,0,0.38)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 240);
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
  // 주간 공고 커버(tint + 사진)도 사진을 카드 전체에 깐다 (12-13 stella: 오른쪽 위 사진이 오류처럼 보임).
  // 글이 읽히게 하는 방법 = COVER_STYLE: fade(아래 어둡게) | dim(전체 고르게 어둡게) | band(아래 단색 띠)
  const full = variant === 'tint' && c.photo && img;
  const cs = full ? (c.cover_style || COVER_STYLE) : null;
  const dark = variant !== 'tint' || (full && cs !== 'band');
  ctx.fillStyle = variant === 'tint' ? (TINT[c.axis] || TINT.region) : COL.black; ctx.fillRect(0, 0, W, H);
  if (variant === 'photo' && img) { photoAt(ctx, c, img, 0, 0, W, H); coverFade(ctx); }
  if (full) {
    photoAt(ctx, c, img, 0, 0, W, H);
    if (cs === 'dim') { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 0, W, H); }
    else if (cs === 'fade') coverFade(ctx); // 위 가장자리에 글이 없어져서 topFade 는 안 쓴다
  }
  let bandTop = null;
  const ink = dark ? '#FFFFFF' : COL.ink, soft = dark ? 'rgba(255,255,255,0.82)' : COL.sub;
  const numLine = s(c.num_line);
  if (numLine) { setFont(ctx, 600, 30); if (ctx.measureText(plain(numLine)).width > CW) issue(c, 'num_line', 'too_long', '아래 숫자 줄이 한 줄을 넘어요.'); }
  if (variant === 'black') {
    // 정보 커버: 위 가장자리 시리즈명·워드마크, 위쪽 1/3 에 제목, 아래 끝에 숫자 한 줄 (그대로)
    setFont(ctx, 500, META); ctx.textBaseline = 'alphabetic'; ctx.fillStyle = soft; ctx.textAlign = 'left';
    if (s(c.series)) ctx.fillText(s(c.series), PX, 74);
    setFont(ctx, 800, 26); ctx.fillStyle = ink; ctx.textAlign = 'right'; ctx.fillText(WORDMARK, W - PX, 74); ctx.textAlign = 'left';
    const title = fitPara(ctx, c, 'title', c.title, { size: 100, min: 76, w: 800, maxW: CW, maxLines: 2, lhr: 1.2 });
    const kick = s(c.kicker) ? fitPara(ctx, c, 'kicker', c.kicker, { size: 56, min: 44, w: 300, maxW: CW, maxLines: 2, lhr: 1.3 }) : null;
    let y = 380;
    if (kick) y = drawPara(ctx, kick, PX, y, 300, soft) + 22;
    drawPara(ctx, title, PX, y, 800, ink, { accent: COL.accent });
    if (numLine) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(PX, H - 190, 64, 4);
      drawLine(ctx, layout(ctx, numLine, 32, 600, CW)[0] || [], PX, H - 166, 44, 32, 600, ink, { accent: COL.accent });
    }
    return;
  }
  // 사진·공고 커버 = 본계 캐러셀 커버와 같은 배치 (12-14 stella "텍스트 위치가 낮아 보여"):
  //   아래 어두운 쪽에 위에서부터 [시리즈명(파랑) … 워드마크] → 윗줄 → 큰 제목 → 숫자 한 줄(부제)
  //   맨 아래 COVER_FOOT px 는 비운다 (피드에서 조회수 표시가 제목을 가리지 않는 자리)
  const COVER_FOOT = 190;
  const accent = dark ? '#7CC8FF' : COL.accent;
  const title = fitPara(ctx, c, 'title', c.title, { size: 112, min: 78, w: 800, maxW: CW, maxLines: 2, lhr: 1.18 });
  const kick = s(c.kicker) ? fitPara(ctx, c, 'kicker', c.kicker, { size: 50, min: 40, w: 400, maxW: CW, maxLines: 2, lhr: 1.3 }) : null;
  const sub = numLine ? layout(ctx, numLine, 34, 500, CW)[0] || [] : null;
  const catH = 40, catGap = 30, kickGap = 16, subGap = 30;
  const stackH = catH + catGap + (kick ? kick.h + kickGap : 0) + title.h + (sub ? subGap + 46 : 0);
  if (full && cs === 'band') {
    const need = COVER_FOOT + stackH + 84;
    bandTop = H - need; ctx.fillStyle = TINT[c.axis] || TINT.region; ctx.fillRect(0, bandTop, W, need);
  }
  let y = H - COVER_FOOT - stackH;
  // 카테고리 줄: 시리즈명 왼쪽(파랑), 워드마크 오른쪽
  ctx.textBaseline = 'alphabetic';
  setFont(ctx, 700, 30); ctx.fillStyle = dark ? '#5AB4F5' : COL.accent; ctx.textAlign = 'left';
  if (s(c.series)) ctx.fillText(s(c.series), PX, y + 31);
  setFont(ctx, 800, 28); ctx.fillStyle = ink; ctx.textAlign = 'right';
  ctx.fillText(WORDMARK, W - PX, y + 31); ctx.textAlign = 'left';
  y += catH + catGap;
  if (kick) y = drawPara(ctx, kick, PX, y, 400, soft) + kickGap;
  y = drawPara(ctx, title, PX, y, 800, ink, { accent });
  if (sub) drawLine(ctx, sub, PX, y + subGap, 46, 34, 500, soft, { accent });
  if (H - COVER_FOOT - stackH < 300) issue(c, 'title', 'overflow', '커버 글이 너무 길어요.');
}

// hook: 한 문장 크게. label 은 작은 머리말("결론부터", "누구에게")
async function drawHook(ctx, c, dry) {
  const img = dry ? null : await loadPhoto(c.photo);
  const dark = !!c.photo;
  ctx.fillStyle = dark ? COL.black : COL.bg; ctx.fillRect(0, 0, W, H);
  if (img) { photoAt(ctx, c, img, 0, 0, W, H); bottomFade(ctx, 0.35); }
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
    const he = hp.ed || {}, hw = he.weight || 800, hx = PX + (he.dx || 0), hy = y + (he.dy || 0); let hbw = 0;
    hp.lines.forEach((l, i) => {
      const lw = lineWidth(ctx, l, hp.size, hw); hbw = Math.max(hbw, lw + 44);
      ctx.fillStyle = COL.ink; ctx.fillRect(hx, hy + i * (hp.lh + 8), lw + 44, hp.lh + 8);
      drawLine(ctx, l, hx + 22, hy + i * (hp.lh + 8) + 4, hp.lh, hp.size, hw, edColor(hp.ed, '#FFFFFF'), { accent: '#7CC8FF' });
    });
    box(c, 'head', hx, hy, hbw, hp.lines.length * (hp.lh + 8), { maxW: hp.maxW, size: hp.size, weight: hw, ed: !!hp.ed });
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
  if (img) photoAt(ctx, c, img, 0, H - photoH, W, photoH);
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
    if (img) photoAt(ctx, c, img, x, y, w, h);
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
// 공고 줄: 글자를 줄이고 줄 간격을 넓혀 덜 답답하게 (12-13 stella, 예전 role 44 · co 32 · pay 36 · pad 28)
const JR = { no: 24, role: 38, roleLH: 54, co: 27, coLH: 44, pay: 30, payLH: 46, pad: 32, dl: 24 };
function jobRow(ctx, it) {
  setFont(ctx, 700, JR.role);
  const role = layout(ctx, s(it.role), JR.role, 700, CW - 70);
  const co = [s(it.company), s(it.where)].filter(Boolean).join(' · ');
  setFont(ctx, 400, JR.co); const coFits = ctx.measureText(co).width <= CW - 70;
  const pay = s(it.pay), dl = s(it.deadline) ? (/[0-9]/.test(s(it.deadline)) && !/마감/.test(s(it.deadline)) ? '마감 ' + s(it.deadline) : s(it.deadline)) : '';
  setFont(ctx, 600, JR.pay); let pw = ctx.measureText(pay).width; setFont(ctx, 500, JR.dl); pw += dl ? ctx.measureText('   ' + dl).width : 0;
  const payFits = pw <= CW - 70;
  return { role, co, coFits, pay, dl, payFits, h: JR.pad * 2 + role.length * JR.roleLH + JR.coLH + JR.payLH };
}
async function drawJobs(ctx, c) {
  ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H); drawMeta(ctx, c);
  let y = TOP;
  const lp = fitPara(ctx, c, 'label', c.label, { size: 64, min: 48, w: 800, maxW: CW, maxLines: 1, lhr: 1.2 });
  y = drawPara(ctx, lp, PX, y, 800, COL.ink);
  if (s(c.fields)) { setFont(ctx, 500, 28); ctx.fillStyle = COL.sub; ctx.fillText(s(c.fields), PX, baseline(y + 8, 42, 30)); y += 54; }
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
    if (r.dl) { const px = PX + 70 + ctx.measureText(r.pay).width; setFont(ctx, 500, JR.dl); ctx.fillStyle = COL.mute; ctx.fillText('   ' + r.dl, px, baseline(yy, JR.payLH, JR.dl)); }
    y += r.h;
  });
  ctx.fillStyle = COL.line; ctx.fillRect(PX, y, CW, 2);
  if (s(c.note)) { setFont(ctx, 500, 24); ctx.fillStyle = COL.mute; ctx.fillText(s(c.note), PX, BOTTOM - 4); }
  if (y > BOTTOM - 40) issue(c, 'items', 'overflow', '공고가 장을 넘어요. 한 장에 넣는 수를 줄여요.');
  drawProgress(ctx, c);
}

// cta: 댓글 키워드(자료가 실제로 있을 때만) 또는 안내 문장 + 공유 대상 + 작은 프로필 카드
async function drawCta(ctx, c, dry) {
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
  const av = dry ? null : await loadPhoto(AVATAR);
  if (av) {
    ctx.save(); ctx.beginPath(); ctx.arc(PX + 76, pcY + 75, 44, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(av, PX + 32, pcY + 31, 88, 88); ctx.restore();
    ctx.strokeStyle = COL.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(PX + 76, pcY + 75, 44, 0, Math.PI * 2); ctx.stroke();
  } else {
    ctx.fillStyle = COL.accent; ctx.beginPath(); ctx.arc(PX + 32 + 44, pcY + 75, 44, 0, Math.PI * 2); ctx.fill();
    setFont(ctx, 800, 30); ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.fillText('HK', PX + 76, pcY + 86); ctx.textAlign = 'left';
  }
  setFont(ctx, 700, 32); ctx.fillStyle = COL.ink; ctx.fillText(HANDLE, PX + 144, pcY + 66);
  setFont(ctx, 400, 25); ctx.fillStyle = COL.sub; ctx.fillText(s(c.profile_sub) || '미국 한인 채용공고 · 월 화 목', PX + 144, pcY + 106);
  // 가짜 「팔로우」 버튼은 뺐다 (누를 수 없는 버튼처럼 보여서, 3차 리뷰 7-1)
  if (s(c.notice)) { setFont(ctx, 500, 24); ctx.fillStyle = COL.mute; ctx.fillText(s(c.notice), PX, H - 96 - 10); if (ctx.measureText(s(c.notice)).width > CW) issue(c, 'notice', 'too_long', '안내 문구가 한 줄을 넘어요.'); }
  drawProgress(ctx, c);
}

const DRAW = { cover: drawCoverCard, hook: drawHook, text: drawText, list: drawList, quote: drawQuote, evidence: drawEvidence, compare: drawCompare, jobs: drawJobs, cta: drawCta };
const TYPES = Object.keys(DRAW);
return { W, H, PX, CW, COL, TINT, TOP, BOTTOM, DRAW, TYPES, EMOJI, BANNED, s, issue, plain, parseRich, emCount, layout, jobRow, setFont };
}));
