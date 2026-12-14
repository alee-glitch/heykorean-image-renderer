# HeyKorean Image Renderer

Instagram 채용공고 이미지 자동 합성 API 서버

## API

### POST /render

**Request Body:**
```json
{
  "image_url": "https://...",
  "title": "소프트웨어 엔지니어를\n채용합니다.",
  "subtitle": "TX | 정규직"
}
```

**Response:** PNG 이미지 (1080x1350)

### GET /health

서버 상태 확인

## 로컬 실행

```bash
npm install
npm start
```

## n8n 연동

HTTP Request 노드:
- Method: POST
- URL: https://your-app.render.com/render
- Body Content Type: JSON
- Response Format: File


---

## 캐러셀 템플릿 V2 — POST /render/v2

밝은 배경 · 축별 색 규칙을 쓰는 새 템플릿. 기존 `/render` 는 그대로 동작한다.
요청 1번에 카드 1장(PNG 1080x1350)을 돌려준다. 본문은 JSON, `type` 으로 카드 종류를 고른다.

**축(axis)과 색**

| axis | 뜻 | 배경 | 강조색 |
|---|---|---|---|
| `region` | 지역 | `#E8F4FE` | `#0096FA` |
| `cond` | 조건 (비자·신입·인턴) | `#E6F7EF` | `#00B06B` |
| `job` | 직군 | `#EFEBFE` | `#7C5CFC` |

급여와 비자는 축과 상관없이 항상 초록(`#00B06B`). 모든 글자에서 이모지는 자동으로 뺀다.

### 검수 (기본으로 켜져 있음)

`/render/v2` 는 그리기 전에 카드를 검수한다. 정보가 부족하거나 글이 칸을 넘치면 그리지 않고
`422` 와 `{ "error", "issues": [{ "field", "problem", "detail" }] }` 를 돌려준다.
넘치는 글을 잘라서 내보내지 않기 위한 장치다. 선정 기준과 글자 수 한도는 `CONTENT_RULES.md` 에 있다.

- `POST /render/v2/bundle` — 공고 후보 목록을 받아 한 묶음을 짠다. 본문: `{ axis, date, day, theme, open_total, jobs: [...] }`.
  규칙을 통과한 공고만 골라 `{ ok, count, issues, rejected, cards }` 를 돌려준다. `cards` 를 순서대로 `/render/v2` 에 넣으면 된다.
  통과한 공고가 3곳이 안 되면 `ok: false` 다.
- `POST /render/v2/check` — 그리지 않고 검수만 한다. 항상 `200` 으로 `{ "ok", "issues" }` 를 돌려준다.
- 시험할 때만 본문에 `"strict": false` 를 넣어 검수를 끈다. 이때는 넘치는 글을 줄여서 그린다.

### type: "cover" — 커버

```json
{
  "type": "cover", "axis": "cond",
  "date": "11.14", "day": "토",
  "theme": "비자 스폰서",
  "count": 5, "open_total": 162,
  "logos": [ { "url": "https://data.heykorean.com/job/company/....jpeg", "name": "Solomon America GA" } ]
}
```

- 필수: `date`, `theme`
- `logos` 는 5개까지. 이미지를 못 받으면 `name` 을 글자로 적는다.
- `theme` 이 길면 한 줄에 맞게 글자 크기를 줄인다.
- 선택: `sub` (기본값은 open_total 로 만든 문장), `label` (기본값은 축 이름), `count_text`, `brand`

### type: "job" — 공고 내지

```json
{
  "type": "job", "axis": "cond", "index": 1, "total": 5,
  "date": "11.14", "theme": "비자 스폰서",
  "logo_url": "https://...", "company": "SUNG NAM PAK CPA",
  "role": "회계·세무 어시스턴트",
  "where": "뉴욕 맨해튼", "state": "NY", "employment_type": "정규직/계약직", "experience": "경력무관",
  "pay": "$40,000 ~ $120,000", "pay_unit": "연봉",
  "visa": "J-1 · E-2 · H-1B · 영주권 스폰",
  "tasks": ["택스 신고 준비 보조", "회계 · 부기"],
  "needs": ["회계 전공 졸업자 또는 인턴"],
  "extra": "40년차 맨해튼 미드타운 회계법인",
  "deadline": "마감 11월 20일"
}
```

- 필수: `role`, `company`, `where`, `state`(주 코드 2글자), `pay`, `tasks` 2개 이상, `needs` 1개 이상
- 급여는 단위별 인정 범위 안에 있어야 한다. `$1`, `연봉 $4,000` 같은 값은 거절한다.
- 급여 공개 의무 주(`PAY_REQUIRED_STATES`)는 급여 금액이 없으면 거절한다.
- 그 밖의 주에서 `pay` 가 "면접 후 협의"면 초록 대신 회색으로 적는다.
- `tasks` 는 3개, `needs` 는 2개까지. 내용이 넘치면 부가 설명(`extra`) 제거 → 항목 1줄 처리 → 항목 수 축소 순으로 줄인다.

### type: "cta" — 마지막 장

```json
{ "type": "cta", "axis": "cond", "date": "11.14", "day": "토", "open_total": 162 }
```

- 필수: `date`
- 선택: `headline_pre`, `headline_num`, `headline_post`, `body` (3줄까지), `note` (안내 줄, 빈 문자열이면 생략), `foot`

### 폰트

`fonts/` 에 Pretendard Regular · Medium · SemiBold · Bold 가 있어야 디자인대로 나온다.
Medium · SemiBold 가 없으면 Regular · Bold 로 대체해서 그린다.

---

## 주 3회 형식 (2026-11-30 추가)

월 = 주간 공고 모음(`weekly`), 화 = 채용 시장·정책 뉴스(`news_single` 한 장 또는 `info` 캐러셀), 목 = 직장인 실무 가이드(`guide`).
기존 type·format 은 그대로 동작한다. 새 형식도 같은 규칙을 따른다: 그리기 전에 실제 폰트로 재서 넘치면 `/render/v2` 가 `422` 와 `issues` 를 돌려주고, 글을 자르지 않는다. 이모지는 그리지 않는다.

**호출 순서는 기존과 같다**: `POST /render/v2/bundle` 에 묶음 JSON → `{ ok, count, slides, issues, rejected, cards }` → `cards` 를 순서대로 `POST /render/v2` 에 넣어 PNG 를 받는다. `ok: false` 면 `issues` 를 보고 고친다.

### 커버 구분

| 형식 | 커버 | 바탕 | 라벨 |
|---|---|---|---|
| 주간 공고 모음 | `weekly_cover` | 파랑 `#1B64DA`, 큰 숫자 | 글자 `WEEKLY JOBS` |
| 뉴스 | `news_single` / `info_cover` + `label` | 검정 `#191F28` | 파란 글자 `US JOB NEWS` |
| 실무 가이드 | `guide_cover` | 밝은 회색 `#F2F4F6` | 초록 상자 `CAREER GUIDE` |

### format: "weekly" — 주간 공고 모음

```json
{
  "format": "weekly", "date": "12.07", "day": "월", "data_date": "12.07", "week_label": "12월 1째주",
  "title": "이번 주 급여 공개 채용공고", "count": 18,
  "regions": [ { "name": "뉴욕·뉴저지", "count": 11, "fields": "사무·회계 · 마케팅" } ],
  "highlights": [ { "no": "03", "role": "수출입 서류 담당 (한영)", "company": "Northgate Logistics", "where": "Carlstadt, NJ",
                    "pay": "$60,000–$80,000/년", "deadline": "12/15", "reason": "H-1B · 영주권 스폰서 명시" } ],
  "jobs": [ { "id": "1207-01", "no": "01", "region": "뉴욕·뉴저지", "field": "사무·회계", "role": "회계 스태프 (신입 가능)",
              "company": "Bluestone CPA Group", "where": "Fort Lee, NJ", "pay": "$55,000–$65,000/년", "deadline": "12/15",
              "logo_url": "", "source_url": "https://job.heykorean.com/job/view/..." } ],
  "find_text": "회사명으로 헤이코리안 구인구직에서 검색하면 공고를 찾을 수 있어요",
  "end_head": "검색해 보세요",
  "caption": "캡션 전문 (선택)",
  "stories": [ { "no": "01", "text": "회계 스태프 · Bluestone CPA Group · Fort Lee, NJ", "link": "https://job.heykorean.com/job/view/..." } ]
}
```

| 칸 | 필수 | 설명 |
|---|---|---|
| `date`, `day` | 필수 | 게시 예정일(뉴욕) `MM.DD`, 요일 |
| `data_date` | 권장 | 공고를 모은 날 `MM.DD`. 커버 라벨·목록 장 아래에 "12월 7일 기준"으로 들어간다 |
| `week_label` | 권장 | "12월 1째주" |
| `title` | 선택 | 없으면 12곳 이상 "이번 주 급여 공개 채용공고", 미만 "이번 주 주요 채용공고". 제목에 "급여 공개"가 있으면 모든 공고에 금액이 있어야 한다 |
| `count` | 선택 | 넣으면 `jobs` 수와 같아야 한다 |
| `regions` | 선택 | 지역 안내 장. 없으면 `jobs` 로 만든다(지역 순서는 공고에 처음 나온 순서). 넣으면 곳 수가 `jobs` 와 맞아야 한다. 6개까지 |
| `highlights` | 선택 | 눈여겨볼 공고 0~2곳. `no` 는 `jobs` 에 있는 번호여야 한다. 없으면 하이라이트 장을 넣지 않는다 |
| `jobs[]` | 필수 8곳 이상 | `no`, `region`, `role`, `company`, `where`, `pay` 필수. `deadline` 은 "12/15"면 "마감 12/15", "상시 채용"처럼 숫자가 없으면 그대로 그린다. `pay` 는 받은 문자열 그대로 그린다 |
| `find_text` | 권장 | 지역 안내 장과 마지막 장에 들어간다(마지막 장에서 3줄까지). `HK.weekly` 기본값은 "회사명으로 헤이코리안 구인구직에서 검색하면 공고를 찾을 수 있어요". @heykorean.job 은 공고 링크를 스토리·하이라이트로 공유하지 않으므로(2026-12-08) 하이라이트 안내를 넣지 않는다 |
| `jobs[].source_text` | 권장 | 원문 묶음("회사 칸: …", "제목 칸: …", 근무지 주소·주·고용형태·경력·급여·비자·마감일 칸 + "본문:"). `HK.send` 와 같은 형식이고 `HK.weekly` 가 채운다. 렌더 서버는 그리지 않고, n8n 사실 확인 단계가 원문 대조에 쓴다 |
| `caption` | 선택 | 캡션 전문. 렌더 서버는 쓰지 않고 n8n 이 시안에 그대로 쓴다 |
| `stories` | 선택 | 스토리 문구 배열 `[{ "no": "01", "text": "…", "link": "https://…" }]`. 렌더 서버는 쓰지 않고 n8n 이 스토리 하이라이트 시안에 쓴다 |
| `guide_head`, `end_head`, `sub` | 선택 | 지역 안내 장 제목(기본 "지역별로 모았어요"), 마지막 장 둘째 줄(렌더 서버 기본 "번호로 찾아보세요", `HK.weekly` 는 "검색해 보세요"를 넘긴다. 118px 한 줄이라 한글 8자 안쪽), 커버 아래 한 줄 |

장 구성: `weekly_cover` → `weekly_guide` → `weekly_highlight`(있으면) → `weekly_list` × N → `cta`.
목록 장은 지역마다 새 장으로 넘기고, 한 장 4곳(직무명이 두 줄이거나 급여와 마감이 한 줄에 안 들어가는 공고가 그 지역에 있으면 3곳)씩 고르게 나눈다(예: 11곳 → 4·4·3, 5곳 → 3·2).
전체 20장을 넘거나 공고가 8곳 미만이면 `ok: false`.

### format: "news_single" — 뉴스 한 장

```json
{
  "format": "news_single", "date": "12.08", "day": "화",
  "eyebrow": "뉴저지 노동부 발표", "title1": "뉴저지 최저시급", "title2": "1월부터 $16.48",
  "what": "대부분 근로자의 최저시급이 $15.92에서 $16.48로 올라요",
  "who": "뉴저지에서 일하는 대부분 근로자. 소규모·계절 사업장은 $16.25",
  "when": "2027년 1월 1일부터",
  "action": "1월 첫 급여명세서의 시급이 바뀌었는지 확인하세요",
  "source": "뉴저지 노동부", "as_of": "12월 8일"
}
```

필수: `title1`, `what`, `who`, `when`, `action`, `source`, `as_of`. 네 칸은 각각 두 줄까지. 카드 type 은 `news_single` 한 장이다.

뉴스 캐러셀(3~5장)은 기존 `format: "info"` 를 쓰고 `info.label` 에 `"US JOB NEWS"` 를 넣는다. 커버 라벨이 파란 글자로 바뀌고 내지 아래 표시가 "· 뉴스"가 된다.

### format: "guide" — 실무 가이드 (표지 포함 3~5장)

```json
{
  "format": "guide", "date": "12.10", "day": "목", "data_date": "12월 10일",
  "guide": {
    "title1": "오퍼 레터,", "title2": "서명 전에 볼 것", "sub": "연봉 숫자만 보면 놓치는 조건 세 가지",
    "pages": [
      { "kicker": "독자가 겪는 문제", "head": "연봉은 같은데 실제로 받는 돈이 달라요", "body": ["…", "…"] },
      { "kicker": "사례와 비교", "example": true, "head": "같은 $60,000, 두 회사 비교", "lead": "가상 예시 · 1년 기준",
        "rows": [ { "group": "A 회사", "label": "건강보험료 직원 부담", "sub": "본인만 가입", "value": "$1,200" } ] },
      { "kicker": "해결 방법", "head": "서명 전에 이메일로 물어보세요", "body": ["…"] }
    ],
    "checklist": { "head": "서명 전 체크리스트", "items": ["…", "…", "…"] },
    "as_of": "12월 10일"
  }
}
```

- 가이드 내지·체크리스트는 정보 내지보다 본문 글자를 줄이고(본문 34, 표 이름 33, 금액 54, 체크 항목 36) 행간을 넓혔다. 장 아래 남는 여백의 절반은 줄·문단 사이에 나눠 쓴다(한 칸에 90px 까지).
- 강조: `body`, `note.text`, 체크리스트 `items` 안의 `**…**` 는 굵게, 초록(`#00A661`)으로 그린다. 표 줄에 `"em": true` 를 넣으면 그 줄 금액이 초록이 된다. 한 장에 2~4곳만 쓴다(숫자·기한·대상).
- 장 구성: `guide_cover` → `guide_page` × 1~3 → `guide_checklist`.
- `guide_page` 는 기존 정보 내지와 같은 칸(`head`, `lead`, `body` 1~4개 또는 `rows` 표 6줄까지, `note`)을 쓰고, `kicker`(단계)가 필수다. 가상 사례면 `"example": true`(또는 표시할 글자)를 넣어 머리글 옆에 "예시"를 붙인다.
- `guide_checklist` 는 항목 3~7개, 항목마다 두 줄까지. 아래에 "{as_of} 기준이에요. 개인 상황은 해당 기관이나 전문가에게 확인하세요."가 들어간다.

### 새 카드 type 한눈에

| type | 쓰는 곳 | 필수 칸 |
|---|---|---|
| `weekly_cover` | 주간 표지 | `title`, `count` |
| `weekly_guide` | 지역 안내 | `regions` |
| `weekly_highlight` | 눈여겨볼 공고 | `items` 1~2 (`no`, `role`, `company`, `where`, `pay`) |
| `weekly_list` | 지역별 목록 | `region`, `items` 1~4 |
| `news_single` | 뉴스 한 장 | 위 표 참고 |
| `guide_cover` | 가이드 표지 | `title1` |
| `guide_page` | 가이드 내지 | `kicker`, `head`, `body` 또는 `rows` |
| `guide_checklist` | 가이드 마지막 장 | `items` 3~7 |

기존 `info_cover` 에는 `label` 칸이 추가됐다(없으면 예전처럼 "정보").

`HK.weekly` 로 만든 주간 묶음은 공고가 1~2곳뿐인 지역을 "그 외 지역"으로 합치고, 지역 → 직군 → 원래 순서로 정렬한 뒤 번호를 매긴다.

목록형 표지(`cover`)의 `logos` 는 `min(count, 5)`개 또는 `count`개면 통과한다. 그리는 로고는 앞 5개다.

## V3 템플릿 (2026-12-13, 시험 중)

stella의 「캐러셀 디자인·기획 시스템 v1」을 따르는 새 템플릿이다. **넣을 때만 켜진다**: 요청에 `"style": "v3"` 가 없으면 지금까지처럼 v2가 그린다.

- `POST /render/v3/bundle` (또는 `/render/v2/bundle` + `"style": "v3"`) → `{ ok, slides, issues, warnings, cards }`. 돌려받은 `cards` 에는 `style: "v3"` 가 붙어 있어서, 지금처럼 `/render/v2` 에 순서대로 넣으면 v3로 그려진다.
- 입력은 v2 묶음 형식(`weekly`, `news_single`, `guide`)을 그대로 받는다. `format: "slides"` 면 `slides[]` 에 장을 직접 적는다.
- 공통 선택 칸: `photo`(커버 사진, https 주소 또는 data URL), `photo_y`(0~100 세로 초점), `series`(위 가장자리 시리즈명), `cta: { keyword, material, head, body, share }`, `recent_photos[]`(최근 커버 사진, 같은 사진이면 경고).
- 뉴스 추가 칸(선택): `when_short`(크게 쓸 날짜, 예 "2027년\n1월 1일"), `who_head`, `action_body[]`, `evidence`. 가이드 추가 칸(선택): `guide.kicker`, `guide.hook`, `guide.hook_sub`, `guide.series_no`, `pages[].type`(아래 장 종류를 직접 지정).

장 종류(`type`)

| type | 쓰는 곳 | 주요 칸 |
|---|---|---|
| `cover` | 표지. `variant`: `photo`(사진 + 하단 그라데이션), `black`(정보), `tint`(공고, 축별 옅은 색 + 오른쪽 위 사진) | `title`(2줄까지, `\n` 으로 직접 끊기), `kicker`(Light 윗줄), `num_line`(아래 숫자 한 줄) |
| `hook` | 한 문장 크게. `size: "xl"` 은 날짜·숫자 | `label`, `text`, `sub` |
| `text` | 머리 + 짧은 문단 | `label`, `head`, `body[]` 4개까지, `source` |
| `list` | 상자 제목 + 번호 리스트 3~20줄 | `head`, `items[]`, `note` |
| `quote` | 영어 원문 인용(세리프) + 풀이 | `label`("하나"), `quote`, `ko`, `photo` |
| `evidence` | 사진이나 원문 문서 + 얹는 글 상자 | `photo` 또는 `doc[]`(+`doc_label`), `tag`, `head`, `body`, `caption`, `side` |
| `compare` | "A가 아니라 B" 위아래 분할 | `no_head`, `no_body`, `yes_head`, `yes_body` |
| `jobs` | 주간 공고 한 장 1~5곳 | `label`(지역), `fields`, `items[]` |
| `cta` | 마지막 장 + 작은 프로필 카드 | `keyword`+`material` 또는 `head`, `body[]`, `share`, `notice` |

글 표시: `**단어**` = 브랜드 블루, `==단어==` = 형광펜 상자, `"English"` = 세리프 인용.

검수(그리기 전에 막는다): 이모지, "…", 금지어(알아보세요·총정리·핵심 포인트·꿀팁 대방출·완벽 가이드·여러분), 한 장 물음표 2개 이상, 강조 3곳 이상(리스트·공고 장 제외), 넘침. 댓글 키워드는 `material`(DM으로 보낼 자료)이 없으면 막는다.
경고(`warnings`, 막지는 않는다): 6~10장 밖, 커버 빼고 모든 장이 같은 종류, 구체 정보(숫자·금액·날짜·주) 없는 장, 사진 없는 커버, 최근 10개와 같은 커버 사진.

폰트: Pretendard Light·ExtraBold, Noto Serif(영어 인용)를 `fonts/` 에 더했다. 모두 SIL OFL.

#### 콘텐츠 스튜디오 직접 편집 (2026-12-13)

- 그리기 코드는 `v3-draw.js` 하나다. 서버(`v3.js`)와 콘텐츠 스튜디오 부계 탭(브라우저 `<canvas>`)이 같은 파일을 쓴다. 이 파일에는 `fs`·`sharp`·`fetch` 를 넣지 않는다(폰트 이름과 사진 불러오기는 바깥에서 넘긴다).
- 카드에 넣을 수 있는 직접 편집 칸(모두 선택. 없으면 예전과 똑같은 PNG):
  - `ed: { "<칸>": { dx, dy, size, weight, color, align, w } }` — 칸 이름은 `title`, `kicker`, `text`, `sub`, `head`, `body[0]`, `items[2]`, `ko`, `note`, `yes_head` 처럼 검수 메시지의 `field` 와 같다. `dx`/`dy` 는 px(그 칸만 옮기고 아래 칸은 그대로), `size` 를 정하면 자동으로 줄이지 않고 넘치면 `too_long` 으로 막는다. `color` 는 `white`·`ink`·`blue`·`sky`·`navy`·`gray`(스튜디오 팔레트), `weight` 300~800, `align` `left`·`center`·`right`, `w` 줄 너비 px. 카드 밖으로 나가면 `out_of_frame` 으로 막는다.
  - `photo_x`, `photo_y`(0~100 초점), `photo_zoom`(100~300 %).
  - `require_photo: true` — 사진을 못 불러오면 사진 없이 그리지 않고 422 로 멈춘다(스튜디오가 한 장만 다시 렌더할 때 쓴다).
- 마지막 장 프로필 카드의 가짜 「팔로우」 버튼은 뺐다(눌리지 않는 버튼처럼 보여서).
테스트: `npm test`.

### 커버 사진 (`photos/`)

stella가 직접 찍은 영상에서 뽑은 정지 화면 33장(1080px, 위치 정보 없음)이다. `photo` 에 `photos/index.json` 의 `id`(예 `"manhattan-skyline-from-new-jersey"`)를 적으면 서버가 바로 쓴다. 없는 이름이면 그리지 않고 `not_found` 로 막는다. 얼굴이 크게 나온 4장은 공개 저장소라서 넣지 않았다. https 주소나 data URL 도 그대로 받는다.
화요일 뉴스(`news_single`)는 4장이다: 커버 → 결론부터(+대상) → 언제부터(+할 일) → 마지막 장.

### 커버 사진 자동 고르기 (Pixabay · Pexels)

v3 묶음에 `"photo_query": "office desk laptop"`(영어 검색어)를 넣고 `photo` 를 비우면 Pixabay(먼저)나 Pexels 에서 세로 사진을 골라 커버에 넣는다. 응답의 `photo_pick` 에 고른 사진(`id`, `alt`, `photographer`, `page_url`)과 걸러진 수가 들어간다. 따로 고를 때는 `POST /photos/pick { query, recent[], allow_people }`.

- 키: Render 환경변수 `PIXABAY_API_KEY`(먼저 씀), `PEXELS_API_KEY`(Pexels 신규 발급이 2026-12 현재 막혀 있음). 저장소·요청·지시문에는 적지 않는다. 키가 없거나 검색이 실패하면 `photos/` 사진(인물 없음·조금)으로 대신하고 `warnings` 에 `photo_fallback` 을 남긴다.
- 거르는 것(Pexels 는 사진 설명 alt, Pixabay 는 태그 기준. Pixabay 는 safesearch 도 켠다): 사람·얼굴(기본), 국기·정치·시위, 종교, 군경·사고, 술·담배·노출, 다른 나라 이름·외국 도시·외국 글자 간판, 설명 없는 사진, 1080x1350보다 작은 사진. 검색어에 이런 단어가 있으면 검색하지 않는다.
- **만료 없는 사진 주소 (2026-12-14)**: Pixabay 사진 주소(`pixabay.com/get/…`)는 하루쯤 지나면 만료되고 그대로 걸어 쓰면 안 된다. 그래서 고른 사진은 카드에 `https://<이 서버>/photos/file/pixabay-<번호>.jpg` 로 적는다. 이 주소는 쓸 때마다 번호로 Pixabay 에 새 주소를 물어 내려받는다(최근 30장은 메모리에 둠). v3 카드는 이 서버 안에서 바로 받아 그린다. 이전 카드(만료 주소)는 다시 그리면 사진이 빠질 수 있다.
- **본계 스튜디오 「무료 사진」**: `POST /photos/search { query, page }` → 같은 안전 기준을 통과한 후보 12장(미리보기 data URL, `more`) · `POST /photos/get { id }` → 고른 사진 JPEG data URL(긴 변 1600, 스튜디오가 보관) + `file_url`(렌더용 고정 주소). n8n 커넥터 도구 photo_search · photo_get 이 부른다.
- 장소가 없는 검색어에는 "new york" 을 붙인다(책상·서류 같은 사물 검색어는 그대로).
- `recent_photos` 에 최근 10개 커버의 `photo` 값을 넣으면 같은 사진을 다시 고르지 않는다.
- alt 가 사진을 다 설명하지는 않으므로, 게시 전 스튜디오 승인에서 커버를 한 번 본다.
- 두 곳 모두 상업적 사용·출처 표기 없이 가능하고, 사진을 모아 재배포하지 않는다(그래서 파일을 저장소에 넣지 않고 렌더할 때만 받아 쓴다).
- `tools/hk-jobs.js` 의 `HK.send`, `HK.weekly` 는 meta 에 `style`, `photo_query`, `series`, `cta` 같은 v3 칸이 있으면 묶음에 그대로 넣는다.
