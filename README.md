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
  "find_text": "공고 링크는 스토리 하이라이트 '이번 주 공고'에서 번호로 찾을 수 있어요",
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
| `find_text` | 권장 | 지역 안내 장과 마지막 장에 들어간다(마지막 장에서 3줄까지) |
| `jobs[].source_text` | 권장 | 원문 묶음("회사 칸: …", "제목 칸: …", 근무지 주소·주·고용형태·경력·급여·비자·마감일 칸 + "본문:"). `HK.send` 와 같은 형식이고 `HK.weekly` 가 채운다. 렌더 서버는 그리지 않고, n8n 사실 확인 단계가 원문 대조에 쓴다 |
| `caption` | 선택 | 캡션 전문. 렌더 서버는 쓰지 않고 n8n 이 시안에 그대로 쓴다 |
| `stories` | 선택 | 스토리 문구 배열 `[{ "no": "01", "text": "…", "link": "https://…" }]`. 렌더 서버는 쓰지 않고 n8n 이 스토리 하이라이트 시안에 쓴다 |
| `guide_head`, `end_head`, `sub` | 선택 | 지역 안내 장 제목(기본 "지역별로 모았어요"), 마지막 장 둘째 줄(기본 "번호로 찾아보세요"), 커버 아래 한 줄 |

장 구성: `weekly_cover` → `weekly_guide` → `weekly_highlight`(있으면) → `weekly_list` × N → `cta`.
목록 장은 지역마다 새 장으로 넘기고, 한 장 4곳(직무명이 두 줄이거나 급여와 마감이 한 줄에 안 들어가는 공고가 그 지역에 있으면 3곳)씩 고르게 나눈다(예: 11곳 → 4·4·3, 5곳 → 3·2).
전체 10장을 넘거나 공고가 8곳 미만이면 `ok: false`. 인스타 Graph API 는 캐러셀을 10장까지만 받는다(앱에서 직접 올릴 때는 20장). 고정 장(커버·지역 안내·하이라이트·마지막 장)이 3~4장이라 목록 장은 6~7장, 공고는 보통 24곳 안팎까지 들어간다. 지역이 많거나 긴 줄이 있으면 더 적다.

### format: "news_single" — 뉴스 한 장

```json
{
  "format": "news_single", "date": "12.08", "day": "화",
  "eyebrow": "뉴저지 노동부 발표", "title1": "뉴저지 최저시급", "title2": "1월부터 $16.48",
  "what": "대부분 근로자의 최저시급이 $15.92에서 $16.48로 올라요",
  "who": "뉴저지에서 일하는 대부분 근로자. 소규모·계절 사업장은 $16.25",
  "when": "2027년 1월 1일부터",
  "action": "1월 첫 급여명세서의 시급이 바뀌었는지 확인하세요",
  "source": "뉴저지 노동부", "as_of": "12월 8일",
  "sources": [
    { "name": "뉴저지 노동부", "title": "New Jersey Minimum Wage to Increase to $16.48/Hour",
      "url": "https://www.nj.gov/labor/lwdhome/press/2026/20260929_min_wage.shtml" }
  ]
}
```

필수: `title1`, `what`, `who`, `when`, `action`, `source`, `as_of`. 네 칸은 각각 두 줄까지. 카드 type 은 `news_single` 한 장이다.

`sources` 는 렌더 서버가 그리지 않는다. 카드 아래 출처 표시는 `source` 한 줄이고, `sources` 는 n8n 사실 확인용이다(아래 "사실 확인 출처").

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
    "as_of": "12월 10일",
    "sources": [
      { "name": "미국 노동부", "title": "Exemptions from overtime pay", "url": "https://www.dol.gov/agencies/whd/overtime" }
    ]
  }
}
```

- 장 구성: `guide_cover` → `guide_page` × 1~3 → `guide_checklist`.
- `guide.sources` 는 n8n 사실 확인용이다(아래 "사실 확인 출처"). 묶음 맨 위 `sources` 에 넣어도 된다.
- `guide_page` 는 기존 정보 내지와 같은 칸(`head`, `lead`, `body` 1~4개 또는 `rows` 표 6줄까지, `note`)을 쓰고, `kicker`(단계)가 필수다. 가상 사례면 `"example": true`(또는 표시할 글자)를 넣어 머리글 옆에 "예시"를 붙인다.
- `guide_checklist` 는 항목 3~7개, 항목마다 두 줄까지. 아래에 "{as_of} 기준이에요. 개인 상황은 해당 기관이나 전문가에게 확인하세요."가 들어간다.

### 사실 확인 출처 (`sources`) — news_single · guide

렌더 서버는 이 칸을 보지 않는다. n8n 1D 가 묶음을 받으면 렌더 전에 각 `url` 의 원문을 직접 받아 카드 장마다 숫자·날짜·시행일·적용 대상·확정/제안 구분을 대조하고, 하나라도 맞지 않으면 시안을 만들지 않고 슬랙에 실패 알림을 보낸다.

| 필드 | 필수 | 내용 |
|---|---|---|
| `sources[].name` | 예 | 기관 이름. 슬랙 시안의 출처 목록에 그대로 나온다 |
| `sources[].url` | 예 | 1차 자료 페이지 주소(USCIS, DOL, BLS, IRS, 주 노동부·주지사실, 연방관보). PDF 가 아닌 HTML 페이지 |
| `sources[].title` | 선택 | 원문 제목. 사람이 볼 때 참고용 |
| `source_texts[]` | 선택 | `{ "url", "text" }`. 페이지가 스크립트로 그려져서 받은 본문이 300자 미만일 때만 이 글을 대신 쓴다 |

- news_single 은 묶음 맨 위 `sources`, guide 는 `guide.sources`(없으면 맨 위 `sources`).
- 출처가 없거나 원문을 받지 못하면 그 출처에 기댄 내용은 모두 사실 확인 실패로 본다.
- 카드 아래 "○월 ○일 기준"(`as_of`)은 카드를 만든 날이라 대조하지 않는다.
- 가이드의 `"example": true` 장은 가상 회사·금액은 대조하지 않고, 그 장이 설명하는 제도·법·용어만 대조한다.
- weekly 는 `sources` 대신 공고마다 `source_text`(공고 원문)로 대조한다. `HK.weekly` 가 채운다.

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
