// pexels.js — 커버 사진을 Pexels에서 고른다 (2026-12-13)
//   POST /photos/pick { query, recent?[], allow_people? } → { ok, photo, id, alt, photographer, page_url } 또는 { ok:false, reason, fallback }
//   v3 묶음에서는 "photo_query": "office desk laptop" 을 넣으면 bundle 이 알아서 고른다.
// 키: Render 환경변수 PEXELS_API_KEY. 저장소·요청에 키를 적지 않는다. 키가 없으면 photos/ 사진으로 대신한다.
// 안전 장치(사진 설명 alt 로 거른다):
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
  foreign: /\b(china|chinese|japan|japanese|korea|korean|seoul|busan|tokyo|osaka|kyoto|beijing|shanghai|hong kong|taiwan|taipei|vietnam|thailand|bangkok|india|indian|mumbai|delhi|russia|moscow|ukraine|kyiv|israel|palestin\w*|gaza|iran|iraq|syria|turkey|istanbul|mexico|mexican|canada|canadian|toronto|vancouver|montreal|brazil|argentina|london|england|british|uk|paris|france|french|germany|german|berlin|italy|italian|rome|venice|milan|spain|spanish|madrid|barcelona|portugal|lisbon|amsterdam|netherlands|europe\w*|asia\w*|africa\w*|australia\w*|sydney|melbourne|dubai|singapore|lantern|lanterns|kanji|hanja|hangul|pagoda|torii)\b/i,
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

const cache = new Map();
async function search(query, key) {
  const k = query;
  const hit = cache.get(k); if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.photos;
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=portrait&size=large&per_page=60&locale=en-US`;
  const r = await fetch(url, { headers: { Authorization: key }, timeout: 10000 });
  if (!r.ok) throw new Error('pexels ' + r.status);
  const j = await r.json();
  const photos = Array.isArray(j.photos) ? j.photos : [];
  if (cache.size > 200) cache.clear();
  cache.set(k, { at: Date.now(), photos });
  return photos;
}
// recent: 최근 커버의 photo 값(Pexels 주소·"pexels:<id>"·photos id). 같은 사진은 다시 쓰지 않는다.
async function pick({ query, recent = [], allow_people = false } = {}) {
  recent = (Array.isArray(recent) ? recent : []).slice(-10).map(String);
  const bad = checkQuery(query);
  const fallback = localFallback(recent, query);
  if (bad) return { ok: false, reason: bad, fallback };
  const key = process.env.PEXELS_API_KEY;
  if (!key) return { ok: false, reason: 'PEXELS_API_KEY 가 없어요.', fallback };
  const q = finalQuery(query);
  let photos;
  try { photos = await search(q, key); } catch (e) { return { ok: false, reason: 'Pexels 검색 실패: ' + e.message, fallback }; }
  const used = new Set(recent.map((x) => (x.match(/(?:pexels:|photos\/|-)(\d{5,})/) || [])[1]).filter(Boolean));
  const rejected = {};
  for (const p of photos) {
    if (used.has(String(p.id))) { rejected.recent = (rejected.recent || 0) + 1; continue; }
    const why = rejectReason(p, allow_people);
    if (why) { rejected[why] = (rejected[why] || 0) + 1; continue; }
    return { ok: true, query: q, id: p.id, photo: p.src && (p.src.large2x || p.src.original), alt: p.alt, photographer: p.photographer, page_url: p.url, rejected };
  }
  return { ok: false, query: q, reason: '안전 기준을 통과한 사진이 없어요.', rejected, fallback };
}

function attach(app) {
  app.post('/photos/pick', async (req, res) => {
    try { res.json(await pick(req.body || {})); } catch (err) { res.status(500).json({ error: err.message }); }
  });
}
module.exports = attach;
module.exports.pick = pick;
module.exports.rejectReason = rejectReason;
module.exports.checkQuery = checkQuery;
module.exports.finalQuery = finalQuery;
