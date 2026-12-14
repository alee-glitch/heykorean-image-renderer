// 무료 사진 찾기·보관 (Pixabay 를 흉내 낸 가짜 응답으로 시험한다. 실제 API 는 부르지 않는다)
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const sharp = require('sharp');

const calls = [];
let deleted = new Set();
let jpg;
const fake = async (url) => {
  calls.push(url);
  const u = new URL(url);
  const json = (j) => ({ ok: true, status: 200, json: async () => j, buffer: async () => Buffer.from(JSON.stringify(j)) });
  if (u.hostname === 'pixabay.com' && u.pathname === '/api/') {
    const id = u.searchParams.get('id');
    const hit = (n, tags) => ({ id: n, tags, imageWidth: 2000, imageHeight: 3000, largeImageURL: `https://cdn.example/large-${n}.jpg`, webformatURL: `https://cdn.example/web-${n}.jpg`, user: 'someone', pageURL: `https://pixabay.com/photos/x-${n}/` });
    if (id) return json({ hits: deleted.has(id) ? [] : [hit(Number(id), 'office, desk')] });
    const hits = [hit(1, 'woman, office'), hit(2, 'office, desk, laptop'), hit(3, 'flag, usa')];
    for (let n = 10; n < 30; n++) hits.push(hit(n, 'skyline, city, buildings'));
    return json({ hits });
  }
  if (u.hostname === 'cdn.example') return { ok: true, status: 200, buffer: async () => jpg };
  return { ok: false, status: 404 };
};
require.cache[require.resolve('node-fetch')] = { id: 'node-fetch', filename: 'node-fetch', loaded: true, exports: fake };
process.env.PIXABAY_API_KEY = 'test-key';
process.env.RENDER_EXTERNAL_URL = 'https://renderer.example';
const px = require(path.join('..', 'photo-pick'));

test.before(async () => { jpg = await sharp({ create: { width: 1200, height: 1800, channels: 3, background: '#336699' } }).jpeg().toBuffer(); });

test('후보: 안전 기준을 통과한 사진만, 12장씩, 작은 미리보기', async () => {
  const r = await px.search({ query: 'office building' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.photos.length, 12);
  assert.ok(!r.photos.some((p) => ['pixabay-1', 'pixabay-3'].includes(p.id)), '사람·국기 사진은 빠진다');
  assert.strictEqual(r.photos[0].id, 'pixabay-2', '태그에 office 가 붙은 사진이 먼저');
  assert.ok(r.photos[0].thumb.startsWith('data:image/jpeg;base64,'));
  assert.strictEqual(r.more, true);
  const r2 = await px.search({ query: 'office building', page: 2 });
  assert.strictEqual(r2.photos.length, 9);
  assert.strictEqual(r2.more, false);
});
test('한국어 낱말은 영어로 바꿔 찾고, 모르는 낱말이면 영어로 적어 달라고 한다', async () => {
  const r = await px.search({ query: '사무실' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.query, 'office');
  const r2 = await px.search({ query: '고양이 사진' });
  assert.strictEqual(r2.ok, false);
  assert.match(r2.reason, /영어/);
});
test('적은 낱말 그대로 찾는다 ("new york" 을 붙이지 않음), 가로 사진도 받는다', async () => {
  calls.length = 0;
  await px.search({ query: 'garage' });
  const u = new URL(calls.find((c) => c.includes('pixabay.com/api/') && c.includes('q=')));
  assert.strictEqual(u.searchParams.get('q'), 'garage');
  assert.strictEqual(u.searchParams.get('orientation'), 'all');
});
test('태그에 검색 낱말이 붙은 사진이 먼저, 없으면 알려 준다', async () => {
  const r = await px.search({ query: 'desk' });
  assert.strictEqual(r.photos[0].id, 'pixabay-2');
  assert.strictEqual(r.photos[0].match, 'all');
  assert.strictEqual(r.exact, 1);
  assert.match(r.note, /1장/);
  const r2 = await px.search({ query: 'garage' });
  assert.strictEqual(r2.exact, 0);
  assert.match(r2.note, /없어서/);
});
test('고른 사진: 보관용 JPEG + 만료되지 않는 우리 주소', async () => {
  const r = await px.get({ id: 'pixabay-2' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.file_url, 'https://renderer.example/photos/file/pixabay-2.jpg');
  const meta = await sharp(Buffer.from(r.data.split(',')[1], 'base64')).metadata();
  assert.ok(Math.max(meta.width, meta.height) <= 1600);
  assert.ok(!r.data.includes('cdn.example'));
});
test('자동 커버(pick)도 Pixabay 임시 주소 대신 우리 주소를 적는다', async () => {
  const r = await px.pick({ query: 'office building' });
  assert.strictEqual(r.ok, true);
  assert.match(r.photo, /^https:\/\/renderer\.example\/photos\/file\/pixabay-\d+\.jpg$/);
});
test('우리 주소는 번호로 새로 받아 그린다 (만료 없음)', async () => {
  const buf = await px.localFile('https://renderer.example/photos/file/pixabay-12.jpg');
  assert.ok(Buffer.isBuffer(buf) && buf.length > 100);
  assert.strictEqual(px.localFile('https://pixabay.com/get/abc_1280.jpg'), null);
  assert.ok(calls.some((c) => /[?&]id=12\b/.test(c)));
});
test('Pixabay 에서 지워진 사진은 이유를 알려 준다', async () => {
  deleted.add('99');
  const r = await px.get({ id: 'pixabay-99' });
  assert.strictEqual(r.ok, false);
  assert.match(r.reason, /지워졌/);
  assert.strictEqual((await px.get({ id: '../etc' })).ok, false);
});
