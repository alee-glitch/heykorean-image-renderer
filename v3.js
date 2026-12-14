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

// 그리기는 v3-draw.js (브라우저 스튜디오와 같은 코드). 여기는 폰트 등록·사진 불러오기·검수·묶음 짜기.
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

const fontOf = (w, size, serif) => (serif ? `${size}px "${serif === 'i' ? SERIF_I : SERIF}"` : `${size}px "${FAM[w] || FAM[400]}"`);

// ── 사진 ──
const photoCache = new Map();
async function loadPhoto(src) {
  if (!src || typeof src !== 'string') return null;
  if (photoCache.has(src)) return photoCache.get(src);
  let img = null;
  try {
    let buf;
    const kept = require('./photo-pick').localFile(src);   // 우리 고정 주소(/photos/file/pixabay-N.jpg): 번호로 새로 받는다
    const local = !kept && /^[a-z0-9-]{3,80}$/.test(src) && path.join(__dirname, 'photos', src + '.jpg');
    if (kept) buf = await kept;
    else if (local) { if (!fs.existsSync(local)) throw new Error('photos/ 에 없는 사진: ' + src); buf = fs.readFileSync(local); }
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

const D = require('./v3-draw')({ font: fontOf, loadPhoto });
const { W, H, TOP, BOTTOM, DRAW, TYPES, EMOJI, BANNED, s, plain, emCount, jobRow, issue } = D;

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
  // 스튜디오에서 한 장만 다시 렌더할 때(require_photo): 사진을 못 불러오면 사진 없는 카드로 바꿔 그리지 않고 멈춘다.
  // (Pixabay 주소는 오래 지나면 열리지 않을 수 있다)
  if (b.require_photo && b.photo && !(await loadPhoto(b.photo))) throw Object.assign(new Error('커버 사진을 불러오지 못해 그리지 않았어요. 사진을 바꿔 주세요.'), { status: 422, issues: [{ field: 'photo', problem: 'unreachable', detail: '사진 주소가 열리지 않아요.' }] });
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
  // 스튜디오 「한 장 다시 렌더」(n8n job_card_rerender)는 /render/v2/check 로 먼저 검수한다. v3 카드가 v2 검수로 가면
  // 「type 은 cover | job …」로 늘 막혀서, style v3 면 여기서 v3 기준으로 검수한다 (2026-12-13).
  app.post('/render/v2/check', async (req, res, next) => {
    if (!(req.body && req.body.style === 'v3')) return next();
    try { res.json(await checkCard(req.body)); } catch (err) { res.status(500).json({ error: err.message }); }
  });
}
module.exports = attach;
module.exports.renderV3 = renderV3;
module.exports.checkCard = checkCard;
module.exports.planBundleV3 = planBundleV3;
module.exports.TYPES = TYPES;
