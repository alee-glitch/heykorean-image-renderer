const test = require('node:test');
const assert = require('node:assert');
const v3 = require('../v3');

const probs = (r) => r.issues.map((i) => i.problem);

test('금지어·이모지·"…"는 막는다', async () => {
  assert.ok(probs(await v3.checkCard({ type: 'hook', text: '비자 서류 총정리' })).includes('banned'));
  assert.ok(probs(await v3.checkCard({ type: 'hook', text: '이번 주 공고 12곳 \u{1F525}' })).includes('emoji'));
  assert.ok(probs(await v3.checkCard({ type: 'hook', text: '이번 주 공고가…' })).includes('ellipsis'));
});
test('강조는 한 장에 두 곳까지', async () => {
  const r = await v3.checkCard({ type: 'hook', text: '**하나** **둘** **셋** 강조' });
  assert.ok(probs(r).includes('too_much_emphasis'));
  assert.ok((await v3.checkCard({ type: 'hook', text: '연봉은 같은데 **$3,000** 차이' })).ok);
});
test('물음표는 한 장에 하나까지', async () => {
  assert.ok(probs(await v3.checkCard({ type: 'hook', text: '이직할까? 말까?' })).includes('question_marks'));
});
test('댓글 키워드는 보낼 자료가 있어야 한다', async () => {
  assert.ok(probs(await v3.checkCard({ type: 'cta', keyword: '공고' })).includes('missing'));
  assert.ok((await v3.checkCard({ type: 'cta', keyword: '공고', material: '이번 주 공고 원문 링크 모음을' })).ok);
  assert.ok(probs(await v3.checkCard({ type: 'cta', keyword: '공고 링크', material: '링크를' })).includes('not_one_word'));
});
test('넘치면 자르지 않고 막는다', async () => {
  const long = '아주 긴 커버 제목이 세 줄을 넘어가도록 계속해서 길게 쓰는 경우에는 그리지 않고 고쳐 달라고 해요';
  assert.ok(probs(await v3.checkCard({ type: 'cover', variant: 'black', title: long })).includes('too_long'));
});
test('주간 묶음: 커버·기준·공고 장·마지막 장, 한 장 5곳 이하', async () => {
  const jobs = Array.from({ length: 12 }, (_, i) => ({ no: String(i + 1).padStart(2, '0'), region: i < 8 ? '뉴욕·뉴저지' : '캘리포니아', role: '회계 스태프', company: 'Sample Co', where: 'Fort Lee, NJ', pay: '$55,000/년', deadline: '12/15' }));
  const r = await v3.planBundleV3({ format: 'weekly', date: '12.14', data_date: '12.13', week_label: '12월 2주차', jobs });
  assert.ok(r.ok, JSON.stringify(r.issues));
  assert.strictEqual(r.cards[0].type, 'cover');
  assert.strictEqual(r.cards[1].type, 'hook');
  assert.strictEqual(r.cards[r.cards.length - 1].type, 'cta');
  r.cards.filter((c) => c.type === 'jobs').forEach((c) => assert.ok(c.items.length <= 5));
  assert.ok(r.cards.every((c) => c.style === 'v3'));
  assert.ok(r.cards.slice(1).every((c) => c.page && c.total === r.cards.length));
});
test('뉴스 묶음은 4장, 장 종류가 섞인다', async () => {
  const r = await v3.planBundleV3({ format: 'news_single', date: '12.15', title1: '뉴저지 최저시급', title2: '1월부터 $16.48', what: '최저시급이 $16.48로 올라요', who: '뉴저지 대부분 근로자', when: '2027년 1월 1일부터', action: '1월 급여명세서를 확인하세요', source: '뉴저지 노동부', as_of: '12월 15일' });
  assert.ok(r.ok, JSON.stringify(r.issues));
  assert.strictEqual(r.slides, 4);
  assert.ok(new Set(r.cards.map((c) => c.type)).size >= 3);
});
test('PNG 를 그린다', async () => {
  const buf = await v3.renderV3({ type: 'list', head: '서명 전 체크리스트', items: ['건강보험료 직원 부담액', '401(k) 매칭', 'PTO 일수'], page: 2, total: 6, series: 'Career Guide' });
  assert.strictEqual(buf.slice(1, 4).toString(), 'PNG');
});
test('photos/ 사진은 이름으로 쓴다', async () => {
  const id = require('../photos/index.json')[0].id;
  const buf = await v3.renderV3({ type: 'cover', variant: 'photo', photo: id, title: '이번 주 공고 **12곳**' });
  assert.strictEqual(buf.slice(1, 4).toString(), 'PNG');
});

// ── 직접 편집 값 (스튜디오, 2026-12-13) ──
const D = require('../v3-draw');
test('ed 가 없으면 예전과 같은 자리, ed 가 있으면 그 칸만 옮긴다', async () => {
  const base = { type: 'text', label: '결론부터', head: '최저시급이 **$16.48**로 올라요', body: ['뉴저지 대부분 근로자가 대상이에요.', '1월 급여명세서를 확인하세요.'] };
  const a = await v3.renderV3(base);
  const b = await v3.renderV3({ ...base, ed: {} });
  assert.ok(a.equals(b), '빈 ed 는 그림을 바꾸지 않는다');
  const c = await v3.renderV3({ ...base, ed: { head: { dy: 120, size: 60, color: 'blue' } } });
  assert.ok(!a.equals(c));
});
test('글자 크기를 직접 정해 넘치면 막는다 (자동으로 줄이지 않는다)', async () => {
  const r = await v3.checkCard({ type: 'hook', text: '연봉은 같은데 실수령액이 다른 이유를 한 장에 정리했어요', ed: { text: { size: 190 } } });
  assert.ok(probs(r).includes('too_long'));
});
test('카드 밖으로 옮기면 막는다', async () => {
  const r = await v3.checkCard({ type: 'hook', text: '연봉은 같은데 **$3,000** 차이', ed: { text: { dx: 900 } } });
  assert.ok(probs(r).includes('out_of_frame'));
});
test('이상한 ed 값은 무시한다', async () => {
  const base = { type: 'hook', text: '연봉은 같은데 **$3,000** 차이' };
  const a = await v3.renderV3(base);
  const b = await v3.renderV3({ ...base, ed: { text: { color: 'red', weight: 950, align: 'justify', dx: 'x' } } });
  assert.ok(a.equals(b));
});
test('마지막 장에 가짜 팔로우 버튼이 없다', () => {
  assert.ok(!require('fs').readFileSync(require('path').join(__dirname, '..', 'v3-draw.js'), 'utf8').includes("fillText('팔로우'"));
});
test('그리기 코드는 node 전용 모듈 없이 돈다 (브라우저용)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'v3-draw.js'), 'utf8');
  assert.ok(!/require\(/.test(src));
  assert.strictEqual(typeof D, 'function');
});
test('/render/v2/check 에 v3 카드가 오면 v3 기준으로 검수한다 (한 장 다시 렌더)', async () => {
  const express = require('express'); const app = express(); app.use(express.json({ limit: '5mb' }));
  v3(app); require('../v2')(app);
  const srv = app.listen(0); const port = srv.address().port;
  const post = (b) => fetch(`http://127.0.0.1:${port}/render/v2/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  try {
    assert.ok((await post({ style: 'v3', type: 'hook', text: '연봉은 같은데 **$3,000** 차이' })).ok);
    assert.ok(probs(await post({ style: 'v3', type: 'hook', text: '총정리' })).includes('banned'));
    assert.ok(!(await post({ type: 'hook', text: 'x' })).ok, 'style 없으면 v2 검수 그대로');
  } finally { srv.close(); }
});
test('사진 커버는 본계 커버처럼 맨 아래 190px 를 비우고, 시리즈명은 제목 위에 둔다', async () => {
  const { createCanvas } = require('@napi-rs/canvas');
  const D = require('../v3-draw')({ font: (w, size) => `${size}px sans-serif`, loadPhoto: async () => null });
  for (const variant of ['photo', 'tint']) {
    const c = { type: 'cover', variant, series: 'US Job News', kicker: '미국 노동부 발표', title: 'H-1B 임금 기준,\n2월 9일부터 올라요', num_line: '출처 미국 노동부 · 12월 14일 기준' };
    await D.DRAW.cover(createCanvas(D.W, D.H).getContext('2d'), c, true);
    const t = c._boxes.find((b) => b.key === 'title');
    assert.ok(t.y + t.h <= D.H - 190 - 46, `${variant}: 제목이 너무 낮아요 (${t.y + t.h})`);
    const k = c._boxes.find((b) => b.key === 'kicker');
    assert.ok(k.y < t.y, '윗줄은 제목 위');
  }
});
