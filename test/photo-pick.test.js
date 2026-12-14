const test = require('node:test');
const assert = require('node:assert');
const px = require('../photo-pick');
const ph = (alt, w = 3000, h = 4500) => ({ alt, width: w, height: h });

test('인물·국기·종교·정치·외국 사진은 뺀다', () => {
  assert.strictEqual(px.rejectReason(ph('A woman working on a laptop'), false), 'people');
  assert.strictEqual(px.rejectReason(ph('American flag waving over a building'), false), 'politics');
  assert.strictEqual(px.rejectReason(ph('Japanese flag on a street'), false), 'politics');
  assert.strictEqual(px.rejectReason(ph('Old church tower in the city'), false), 'religion');
  assert.strictEqual(px.rejectReason(ph('Busy street in Tokyo at night'), false), 'foreign');
  assert.strictEqual(px.rejectReason(ph('Neon street with Korean signs'), false), 'foreign');
  assert.strictEqual(px.rejectReason(ph(''), false), 'no_alt');
  assert.strictEqual(px.rejectReason(ph('Empty office desk with laptop', 800, 1000), false), 'too_small');
});
test('사람 허용이어도 얼굴 클로즈업·정치는 뺀다', () => {
  assert.strictEqual(px.rejectReason(ph('Portrait of a smiling man'), true), 'closeup');
  assert.strictEqual(px.rejectReason(ph('People at a protest rally'), true), 'politics');
  assert.strictEqual(px.rejectReason(ph('People walking on a Manhattan sidewalk'), true), null);
});
test('괜찮은 사진은 통과', () => {
  assert.strictEqual(px.rejectReason(ph('Empty office desk with laptop and coffee cup'), false), null);
  assert.strictEqual(px.rejectReason(ph('Manhattan skyline at sunset from New Jersey'), false), null);
});
test('검색어 검사와 장소 붙이기', () => {
  assert.ok(px.checkQuery('election day'));
  assert.ok(px.checkQuery('사무실'));
  assert.strictEqual(px.checkQuery('office building'), null);
  assert.strictEqual(px.finalQuery('office building'), 'office building new york');
  assert.strictEqual(px.finalQuery('laptop on desk'), 'laptop on desk');
  assert.strictEqual(px.finalQuery('brooklyn street'), 'brooklyn street');
});
test('맞는 정도: 태그 낱말 기준, 복수형도 같은 낱말', () => {
  assert.strictEqual(px.matchOf('garage', 'multi-storey parking garage, building'), 'all');
  assert.strictEqual(px.matchOf('houses', 'house, home, architecture'), 'all');
  assert.strictEqual(px.matchOf('garage door', 'garage, car'), 'some');
  assert.strictEqual(px.matchOf('house', 'lighthouse, coast'), 'none');
  const r = px.rankPhotos('garage', [ph('skyline, city'), ph('garage, car', 5000, 3000), ph('parking garage, concrete')]);
  assert.deepStrictEqual(r.map((p) => p.alt), ['parking garage, concrete', 'garage, car', 'skyline, city'], '맞는 사진 먼저, 같으면 세로 먼저');
  assert.strictEqual(r[1].landscape, true);
});
test('같은 맞는 정도면 미국 장소 태그가 먼저, 유럽 마을은 뺀다', () => {
  const r = px.rankPhotos('house', [ph('house, meadow, flowers'), ph('house, porch, maine, usa', 5000, 3000)]);
  assert.strictEqual(r[0].alt, 'house, porch, maine, usa');
  assert.strictEqual(px.rejectReason(ph('mountain, village, houses, alps, zermatt, valais'), false), 'foreign');
  assert.strictEqual(px.rejectReason(ph('cottage, iceland, rural, house'), false), 'foreign');
});
test('한국어 → 영어', () => {
  assert.deepStrictEqual(px.toEnglish('차고'), { q: 'garage' });
  assert.deepStrictEqual(px.toEnglish('뉴욕 집'), { q: 'new york house' });
  assert.deepStrictEqual(px.toEnglish('garage'), { q: 'garage' });
  assert.ok(px.toEnglish('고양이').unknown);
});
test('키가 없으면 photos/ 사진으로 대신한다', async () => {
  delete process.env.PEXELS_API_KEY; delete process.env.PIXABAY_API_KEY;
  const r = await px.pick({ query: 'office building' });
  assert.strictEqual(r.ok, false);
  assert.ok(r.fallback && require('fs').existsSync(require('path').join(__dirname, '..', 'photos', r.fallback + '.jpg')));
});
test('Pixabay 태그도 같은 기준으로 거른다', () => {
  assert.strictEqual(px.rejectReason(ph('flag, usa, america, patriotic'), false), 'politics');
  assert.strictEqual(px.rejectReason(ph('office, desk, laptop, workplace'), false), null);
  assert.strictEqual(px.rejectReason(ph('business, woman, office'), false), 'people');
});
test('검색 실패 이유에 키가 섞이지 않는다', async () => {
  process.env.PIXABAY_API_KEY = 'TESTKEY-should-not-leak';
  const realFetch = require.cache[require.resolve('node-fetch')];
  const r = await px.pick({ query: 'office building' });   // 이 환경에서는 네트워크가 막혀 실패한다
  delete process.env.PIXABAY_API_KEY;
  assert.ok(!JSON.stringify(r).includes('TESTKEY'), JSON.stringify(r));
});
