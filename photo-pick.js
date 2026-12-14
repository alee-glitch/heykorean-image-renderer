// photo-pick.js — 커버 사진을 무료 사진 API 에서 고른다 (2026-12-13)
//   순서: Pixabay(PIXABAY_API_KEY) → Pexels(PEXELS_API_KEY) → photos/ 사진. 키는 Render 환경변수에만 둔다.
//   POST /photos/pick { query, recent?[], allow_people? } → { ok, photo, id, alt, photographer, page_url } 또는 { ok:false, reason, fallback }
//   v3 묶음에서는 "photo_query": "office desk laptop" 을 넣으면 bundle 이 알아서 고른다.
//   POST /photos/search { query, page?, allow_people? } → 안전 기준을 통과한 후보 12장 (작은 미리보기 data URL) — 본계 스튜디오 「무료 사진」
//   POST /photos/get { id } → 고른 사진 한 장 (data URL, 긴 변 1600) — 스튜디오가 자기 저장소에 보관한다
//   GET  /photos/file/pixabay-<번호>.jpg → 그 사진 (렌더용 고정 주소)
// Pixabay 사진 주소(pixabay.com/get/…)는 하루쯤 지나면 만료되고, Pixabay 는 주소를 그대로 걸어 쓰지 말라고 한다.
// 그래서 카드·장면에는 사진 번호로 된 우리 주소(/photos/file/pixabay-<번호>.jpg)를 적고, 쓸 때마다 번호로 새 주소를 받아 내려받는다.
// 안전 장치(Pexels 는 사진 설명 alt, Pixabay 는 태그로 거른다):
//   - 인물: 사람·얼굴·인물 단어가 있으면 뺀다(allow_people: true 면 허용, 그래도 얼굴 클로즈업은 뺀다)
//   - 정치·종교·국기·군경·시위, 술·담배·노출
//   - 미국 이야기에 다른 나라: 나라·외국 도시 이름, 외국 문자 간판
//   - 설명(alt)이 비어 있으면 무엇이 찍혔는지 알 수 없으니 뺀다
// 그래도 alt 가 사진을 다 설명하지는 않는다. 게시 전 스튜디오 승인에서 커버를 한 번 본다.
const fetch = require('node-fetch');
const fs = require('fs');
const path = require('path');

const BLOCK = {
  people: /\b(man|men|woman|women|person|people|persons|guy|girl|boy|lady|gentleman|child|children|kid|kids|baby|teen|teenager|couple|family|crowd|portrait|face|faces|selfie|model|businessman|businesswoman|worker|workers|employee|employees|student|students|smiling|smile|posing|hand|hands|human)\b/i,
  closeup: /\b(portrait|face|faces|selfie|close-?up of (a|an) (man|woman|person))\b/i,
  politics: /\b(flag|flags|banner|protest|protester|rally|march|demonstration|election|vote|voting|ballot|politic\w*|president|senator|congress|capitol|parliament|government|campaign|trump|biden|harris|democrat\w*|republican\w*|maga|liberal|conservative|activis\w*|propaganda|patriot\w*|nationalis\w*|independence day|4th of july|fourth of july)\b/i,
  religion: /\b(church|churches|cathedral|chapel|mosque|temple|synagogue|shrine|monastery|cross|crucifix|bible|quran|koran|torah|pray|prayer|praying|worship|religio\w*|jesus|christ|buddha|buddhist|hindu|islam\w*|muslim|jewish|christian\w*|catholic|priest|monk|nun|rosary|hijab|easter|christmas|ramadan|diwali|hanukkah)\b/i,
  conflict: /\b(military|soldier|army|war|weapon|gun|guns|rifle|police|cop|officer|riot|fire truck|ambulance|accident|crash|blood|injur\w*)\b/i,
  vice: /\b(beer|wine|alcohol|liquor|cocktail|drunk|bar counter|cigarette|cigar|smoking|smoke|vape|cannabis|marijuana|weed|casino|gambl\w*|bikini|lingerie|nude|naked|underwear|swimsuit)\b/i,
  // 미국 이야기에 다른 나라가 보이면 안 된다
  foreign: /\b(china|chinese|japan|japanese|korea|korean|seoul|busan|tokyo|osaka|kyoto|beijing|shanghai|hong kong|taiwan|taipei|vietnam|thailand|bangkok|india|indian|mumbai|delhi|russia|moscow|ukraine|kyiv|israel|palestin\w*|gaza|iran|iraq|syria|turkey|istanbul|mexico|mexican|canada|canadian|toronto|vancouver|montreal|brazil|argentina|london|england|british|uk|paris|france|french|germany|german|berlin|italy|italian|rome|venice|milan|spain|spanish|madrid|barcelona|portugal|lisbon|amsterdam|netherlands|europe\w*|asia\w*|africa\w*|australia\w*|sydney|melbourne|dubai|singapore|switzerland|swiss|alps|alpine|zermatt|valais|matterhorn|iceland\w*|belgium|belgian|austria\w*|vienna|salzburg|bavaria\w*|norway|norwegian|sweden|swedish|denmark|danish|finland|ireland|irish|scotland|scottish|wales|poland|polish|czech|prague|greece|greek|croatia|hungary|budapest|tuscany|provence|faroe|dutch|scandinavia\w*|nordic|lantern|lanterns|kanji|hanja|hangul|pagoda|torii)\b/i,
};
// 쿼리 자체에도 같은 단어가 있으면 검색하지 않는다
function checkQuery(q) {
  const t = String(q || '').trim();
  if (!t || t.length > 60) return '검색어가 비었거나 너무 길어요.';
  if (/[^\x20-\x7E]/.test(t)) return '검색어는 영어로 적어요.';
  for (const [k, re] of Object.entries(BLOCK)) if (k !== 'people' && k !== 'closeup' && re.test(t)) return `검색어에 쓰지 않는 단어가 있어요(${k}).`;
  return null;
}
function rejectReason(p, allowPeople) {
  const alt = String(p.alt || '').trim();
  if (alt.length < 8) return 'no_alt';
  for (const [k, re] of Object.entries(BLOCK)) {
    if (k === 'people' && allowPeople) continue;
    if (re.test(alt)) return k;
  }
  if ((p.height || 0) < 1350 || (p.width || 0) < 1080) return 'too_small';
  return null;
}
// 미국 배경이 되도록, 장소가 없는 검색어에는 "new york" 을 붙인다(사람 없는 사물·책상 검색어는 그대로)
const PLACE = /\b(new york|nyc|manhattan|brooklyn|queens|new jersey|los angeles|california|chicago|texas|atlanta|seattle|usa|american|us)\b/i;
const OBJECT = /\b(desk|laptop|document|documents|paper|paperwork|calculator|keyboard|notebook|coffee|mailbox|envelope|calendar|money|dollar|receipt|form|forms|pen|phone|screen|monitor|chair|office interior|workspace|folder)\b/i;
function finalQuery(q) { const t = String(q).trim(); return PLACE.test(t) || OBJECT.test(t) ? t : `${t} new york`; }

const LOCAL = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'photos', 'index.json'), 'utf8')).filter((x) => x.people === '없음' || x.people === '조금'); } catch (e) { return []; } })();
function localFallback(recent = [], seed = '') {
  const pool = LOCAL.filter((x) => !recent.includes(x.id));
  const list = pool.length ? pool : LOCAL;
  if (!list.length) return null;
  let h = 0; for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length].id;
}

// 오류 문장에 요청 주소(키 포함)가 섞이지 않게 한다
const safeErr = (e) => (/^(pixabay|pexels) \d{3}$/.test(e.message) ? e.message : (e.code || e.type || 'network error'));
// 이 서버 주소 (Render 가 RENDER_EXTERNAL_URL 을 넣어 준다)
const SELF = String(process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || 'https://heykorean-image-renderer.onrender.com').replace(/\/+$/, '');
const FILE_RE = /^(?:https:\/\/[^/]+)?\/photos\/file\/(pixabay-\d{1,12})\.jpg$/;
const fileUrl = (id) => `${SELF}/photos/file/${id}.jpg`;
const cache = new Map();
async function cached(k, fn, ttl = 6 * 3600 * 1000) {
  const hit = cache.get(k); if (hit && Date.now() - hit.at < ttl) return hit.v;
  const v = await fn(); if (cache.size > 200) cache.clear(); cache.set(k, { at: Date.now(), v }); return v;
}
// Pixabay 한 장 → 같은 모양. photo 는 만료되지 않는 우리 주소, src·thumb 는 지금만 쓰는 Pixabay 주소
const fromPixabay = (h) => ({ id: 'pixabay-' + h.id, alt: String(h.tags || ''), width: h.imageWidth, height: h.imageHeight, photo: fileUrl('pixabay-' + h.id), src: h.largeImageURL, thumb: h.webformatURL, photographer: h.user, page_url: h.pageURL });
// 두 서비스의 결과를 같은 모양으로 맞춘다: { id, alt, width, height, photo, photographer, page_url }
const PROVIDERS = [
  { name: 'pixabay', env: 'PIXABAY_API_KEY', async search(q, key, { orientation = 'vertical', perPage = 100 } = {}) {
      const url = `https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&image_type=photo&orientation=${orientation}&safesearch=true&min_width=1080&min_height=1350&per_page=${perPage}&lang=en`;
      const r = await fetch(url, { timeout: 10000 }); if (!r.ok) throw new Error('pixabay ' + r.status);
      const j = await r.json();
      return (j.hits || []).map(fromPixabay);
    } },
  { name: 'pexels', env: 'PEXELS_API_KEY', async search(q, key) {
      const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&orientation=portrait&size=large&per_page=60&locale=en-US`;
      const r = await fetch(url, { headers: { Authorization: key }, timeout: 10000 }); if (!r.ok) throw new Error('pexels ' + r.status);
      const j = await r.json();
      return (j.photos || []).map((p) => ({ id: 'pexels-' + p.id, alt: p.alt, width: p.width, height: p.height, photo: p.src && (p.src.large2x || p.src.original), photographer: p.photographer, page_url: p.url }));
    } },
];
// recent: 최근 커버의 photo 값이나 id. 같은 사진은 다시 쓰지 않는다.
async function pick({ query, recent = [], allow_people = false } = {}) {
  recent = (Array.isArray(recent) ? recent : []).slice(-10).map(String);
  const bad = checkQuery(query);
  const fallback = localFallback(recent, query);
  if (bad) return { ok: false, reason: bad, fallback };
  const q = finalQuery(query);
  const tried = [];
  for (const pv of PROVIDERS) {
    const key = process.env[pv.env]; if (!key) continue;
    let photos;
    try { photos = await cached(pv.name + '|' + q, () => pv.search(q, key)); } catch (e) { tried.push(`${pv.name} 검색 실패(${safeErr(e)})`); continue; }
    const rejected = {};
    for (const p of photos) {
      const num = p.id.split('-')[1];
      if (recent.some((r) => r === p.id || r === p.photo || r.includes(num))) { rejected.recent = (rejected.recent || 0) + 1; continue; }
      const why = rejectReason(p, allow_people);
      if (why) { rejected[why] = (rejected[why] || 0) + 1; continue; }
      return { ok: true, provider: pv.name, query: q, id: p.id, photo: p.photo, alt: p.alt, photographer: p.photographer, page_url: p.page_url, rejected };
    }
    tried.push(`${pv.name}: 안전 기준을 통과한 사진 없음 ${JSON.stringify(rejected)}`);
  }
  return { ok: false, query: q, reason: tried.length ? tried.join(' / ') : '사진 API 키(PIXABAY_API_KEY 또는 PEXELS_API_KEY)가 없어요.', fallback };
}

// ── 번호로 사진 받기 (만료된 주소 대신) ──
async function pixabayById(id) {
  const m = /^pixabay-(\d{1,12})$/.exec(String(id || '')); if (!m) throw new Error('사진 번호 형식이 달라요');
  const key = process.env.PIXABAY_API_KEY; if (!key) throw new Error('PIXABAY_API_KEY 가 없어요');
  // Pixabay 주소는 하루쯤 가므로 3시간만 기억한다
  return cached('id|' + m[1], async () => {
    const r = await fetch(`https://pixabay.com/api/?key=${encodeURIComponent(key)}&id=${m[1]}`, { timeout: 10000 });
    if (!r.ok) throw new Error('pixabay ' + r.status);
    const h = ((await r.json()).hits || [])[0];
    if (!h) throw new Error('Pixabay 에서 사진이 지워졌어요');
    return fromPixabay(h);
  }, 3 * 3600 * 1000);
}
const files = new Map();   // 사진 번호 → JPEG (최근 30장)
async function download(url) {
  const r = await fetch(url, { timeout: 15000, headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error('photo ' + r.status);
  return r.buffer();
}
async function photoFile(id) {
  if (files.has(id)) return files.get(id);
  const p = await pixabayById(id);
  const buf = await download(p.src);
  if (files.size >= 30) files.delete(files.keys().next().value);
  files.set(id, buf);
  return buf;
}
// 카드 photo 가 우리 고정 주소면 이 서버 안에서 바로 받는다 (v3.js loadPhoto)
function localFile(src) { const m = FILE_RE.exec(String(src || '')); return m ? photoFile(m[1]) : null; }

// 스튜디오 「무료 사진」: 후보 여러 장. 안전 기준은 pick 과 같다
//   (2026-12-14) 정확도: 적은 낱말 그대로 찾고("new york" 을 붙이지 않는다), 가로 사진도 받고,
//   태그에 검색 낱말이 다 붙은 사진을 먼저 보여 준다. 하나도 없으면 note 로 알려 준다. 한국어 낱말은 KO 로 바꾼다.
const PAGE = 12;
const KO = {
  '차고': 'garage', '주차장': 'parking garage', '주차': 'parking', '집': 'house', '주택': 'house', '아파트': 'apartment building', '건물': 'building',
  '화물': 'cargo', '컨테이너': 'shipping container', '트럭': 'truck', '택배': 'package delivery', '상자': 'boxes', '박스': 'boxes', '이사': 'moving boxes', '창고': 'warehouse',
  '사무실': 'office', '책상': 'office desk', '서류': 'documents', '계약서': 'contract', '세금': 'tax', '돈': 'money', '은행': 'bank', '영수증': 'receipt', '카드': 'credit card',
  '컴퓨터': 'laptop', '노트북': 'laptop', '휴대폰': 'smartphone', '전화': 'phone', '달력': 'calendar', '편지': 'mail', '우편함': 'mailbox', '열쇠': 'keys',
  '지하철': 'subway', '공항': 'airport', '비행기': 'airplane', '버스': 'bus', '기차': 'train', '자동차': 'car', '차': 'car', '도로': 'road', '고속도로': 'highway',
  '주유소': 'gas station', '신호등': 'traffic light', '횡단보도': 'crosswalk', '다리': 'bridge', '거리': 'street', '공원': 'park', '눈': 'snow', '비': 'rain',
  '봄': 'spring', '여름': 'summer', '가을': 'autumn', '겨울': 'winter', '밤': 'night', '부엌': 'kitchen', '주방': 'kitchen', '방': 'room', '침실': 'bedroom', '거실': 'living room',
  '세탁실': 'laundry room', '세탁기': 'washing machine', '커피': 'coffee', '식당': 'restaurant', '마트': 'grocery store', '슈퍼마켓': 'supermarket', '병원': 'hospital', '약국': 'pharmacy',
  '학교': 'school', '도서관': 'library', '뉴욕': 'new york', '맨해튼': 'manhattan', '브루클린': 'brooklyn', '퀸즈': 'queens', '뉴저지': 'new jersey',
};
// 한국어가 섞이면 낱말마다 영어로 바꾼다. 모르는 낱말이 있으면 { unknown } 을 준다
function toEnglish(q) {
  const t = String(q || '').trim();
  if (!/[가-힣]/.test(t)) return { q: t };
  if (KO[t]) return { q: KO[t] };
  const out = [], unknown = [];
  for (const w of t.split(/\s+/)) {
    if (!/[가-힣]/.test(w)) { out.push(w); continue; }
    const hit = KO[w] || KO[w.replace(/(은|는|이|가|을|를|의|에|에서|사진)$/, '')];
    if (hit) out.push(hit); else unknown.push(w);
  }
  return unknown.length ? { unknown } : { q: out.join(' ') };
}
const STOP = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'at', 'for', 'with', 'and', 'to', 'photo', 'photos', 'picture']);
const stem = (w) => (w.length > 3 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).map(stem);
// 태그에 검색 낱말이 몇 개 붙었나 → 'all' | 'some' | 'none'
function matchOf(query, alt) {
  const qw = [...new Set(words(query))]; if (!qw.length) return 'none';
  const tw = new Set(words(alt));
  const n = qw.filter((w) => tw.has(w)).length;
  return n === qw.length ? 'all' : n ? 'some' : 'none';
}
const RANK = { all: 0, some: 1, none: 2 };
// 미국 이야기라서, 태그에 미국 장소가 붙은 사진을 (맞는 정도가 같을 때) 앞으로
const US = /\b(usa|america|american|united states|new york|nyc|manhattan|brooklyn|queens|bronx|new jersey|los angeles|california|chicago|texas|florida|boston|seattle|san francisco|washington|atlanta|minnesota|colorado|denver|michigan|ohio|pennsylvania|philadelphia|virginia|carolina|georgia|oregon|arizona|nevada|las vegas|hawaii|alaska|maine|vermont|massachusetts|connecticut|illinois|wisconsin|iowa|utah|montana|tennessee|kentucky|louisiana|new orleans|miami|houston|dallas|detroit|portland)\b/i;
// 맞는 정도 → 미국 장소 태그 → 세로 사진 → Pixabay 순서
function rankPhotos(query, list) {
  return list.map((p, i) => ({ p, i, m: matchOf(query, p.alt), us: US.test(String(p.alt || '')) ? 0 : 1, land: (p.width || 0) > (p.height || 0) }))
    .sort((a, b) => RANK[a.m] - RANK[b.m] || a.us - b.us || a.land - b.land || a.i - b.i)
    .map((x) => ({ ...x.p, match: x.m, landscape: x.land }));
}
async function search({ query, page = 1, allow_people = false } = {}) {
  const tr = toEnglish(query);
  if (tr.unknown) return { ok: false, reason: `"${tr.unknown.join(' ')}"${tr.unknown.length > 1 ? '는' : '은(는)'} 아직 영어로 못 바꿔요. 영어로 적어 주세요 (예: garage, house, office desk).` };
  const bad = checkQuery(tr.q); if (bad) return { ok: false, reason: bad };
  const key = process.env.PIXABAY_API_KEY; if (!key) return { ok: false, reason: 'PIXABAY_API_KEY 가 없어요.' };
  const q = tr.q.toLowerCase();
  let photos;
  try { photos = await cached('pixabay-all|' + q, () => PROVIDERS[0].search(q, key, { orientation: 'all', perPage: 200 })); } catch (e) { return { ok: false, reason: `Pixabay 검색 실패(${safeErr(e)})` }; }
  const okList = rankPhotos(q, photos.filter((p) => !rejectReason(p, allow_people === true)));
  const exact = okList.filter((p) => p.match === 'all').length;
  const pg = Math.max(1, Math.min(20, Math.floor(Number(page) || 1)));
  const slice = okList.slice((pg - 1) * PAGE, pg * PAGE);
  const sharp = require('sharp');
  const out = await Promise.all(slice.map(async (p) => {
    let thumb = null;
    try { thumb = 'data:image/jpeg;base64,' + (await sharp(await download(p.thumb)).resize({ width: 300, height: 450, fit: 'inside' }).jpeg({ quality: 72 }).toBuffer()).toString('base64'); } catch (e) { thumb = null; }
    return { id: p.id, alt: p.alt, width: p.width, height: p.height, photographer: p.photographer, page_url: p.page_url, thumb, match: p.match, landscape: p.landscape };
  }));
  const note = !okList.length ? null
    : !exact ? `"${q}" 태그가 붙은 사진이 없어서 비슷한 사진을 보여 줘요. 다른 낱말로도 찾아 보세요.`
    : exact < okList.length && pg * PAGE > exact ? `"${q}" 태그가 붙은 사진은 ${exact}장이에요. 그 뒤는 비슷한 사진이에요.` : null;
  return { ok: true, provider: 'pixabay', query: q, asked: String(query).trim(), page: pg, more: okList.length > pg * PAGE, total: okList.length, exact, skipped: photos.length - okList.length, note, photos: out.filter((p) => p.thumb) };
}
// 고른 사진 한 장: 스튜디오가 보관할 JPEG(긴 변 1600) + 렌더용 고정 주소
async function get({ id } = {}) {
  let p, buf;
  try { p = await pixabayById(id); buf = await photoFile(p.id); } catch (e) { return { ok: false, reason: /^pixabay \d{3}$/.test(e.message) || /[가-힣]/.test(e.message) ? e.message : safeErr(e) }; }
  const jpg = await require('sharp')(buf).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
  return { ok: true, id: p.id, alt: p.alt, width: p.width, height: p.height, photographer: p.photographer, page_url: p.page_url, file_url: p.photo, data: 'data:image/jpeg;base64,' + jpg.toString('base64') };
}

function attach(app) {
  app.post('/photos/search', async (req, res) => {
    try { res.json(await search(req.body || {})); } catch (err) { res.status(500).json({ ok: false, reason: safeErr(err) }); }
  });
  app.post('/photos/get', async (req, res) => {
    try { res.json(await get(req.body || {})); } catch (err) { res.status(500).json({ ok: false, reason: safeErr(err) }); }
  });
  app.get('/photos/file/:name', async (req, res) => {
    const m = /^(pixabay-\d{1,12})\.jpg$/.exec(req.params.name || '');
    if (!m) return res.status(404).json({ error: 'not found' });
    try { const buf = await photoFile(m[1]); res.set('Content-Type', 'image/jpeg'); res.set('Cache-Control', 'public, max-age=86400'); res.send(buf); }
    catch (err) { res.status(/지워졌/.test(err.message) ? 404 : 502).json({ error: /[가-힣]/.test(err.message) ? err.message : safeErr(err) }); }
  });
  app.post('/photos/pick', async (req, res) => {
    try { res.json(await pick(req.body || {})); } catch (err) { res.status(500).json({ error: err.message }); }
  });
}
module.exports = attach;
module.exports.pick = pick;
module.exports.rejectReason = rejectReason;
module.exports.checkQuery = checkQuery;
module.exports.finalQuery = finalQuery;
module.exports.search = search;
module.exports.matchOf = matchOf;
module.exports.rankPhotos = rankPhotos;
module.exports.toEnglish = toEnglish;
module.exports.get = get;
module.exports.localFile = localFile;
module.exports.fileUrl = fileUrl;
