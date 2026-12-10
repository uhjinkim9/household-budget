# 씀씀이표

> 가족·동거인과 함께 쓰는 웹 가계부 — 이번 달 돈의 흐름을 한눈에

**[씀씀이표 열기](https://household-budget.mercury-lab.uk/)** · [소개 글 보기](https://blog.naver.com/rtqa/224510393593)

가계부를 쓰다 보면 단순한 지출 기록을 넘어, 매달 반복되는 고정비와 변동비, 그리고 카드별 실적까지 한 번에 보고 싶을 때가 많습니다. 기존 앱들은 기능이 무겁거나 가족·구성원과 함께 관리하기에 아쉬운 부분이 있어, 직접 웹 기반 공유 가계부 **씀씀이표**를 만들었습니다.

Mercury Lab 통합 계정으로 로그인하면 개인 지출과 공유 가계를 전환해 가며 관리할 수 있습니다. 초대 코드로 가계에 참여하고, 구성원마다 편집·조회 권한을 나눌 수 있습니다.

## 화면으로 보는 사용법

### 1. 대시보드와 가계 캘린더

![대시보드 — 이번 달 지표, 가계 캘린더, 카드별 사용액](docs/images/dashboard.png)

대시보드에 들어가면 이번 달 핵심 지표를 네 가지 카드로 확인할 수 있습니다.

- **현재 예산** — 이번 달 남은 예산과 오늘까지의 체크카드 소비 반영 현황
- **이번 달 소비** — 정기 지출과 일반 지출을 합산한 총 소비액
- **정기 지출** — 매월 반복되는 구독·고정 지출
- **일반 지출** — 이번 달 발생한 변동 지출

중앙의 **가계 캘린더**에서는 예산, 정기 지출, 일반 지출, 메모를 색상으로 구분해 날짜별 흐름을 볼 수 있습니다. 일/주/월/연 단위 전환과 항목별 필터를 지원하며, 날짜를 눌러 바로 그날의 지출을 기록할 수도 있습니다.

우측 패널에서는 등록해 둔 카드별 **이번 달 사용액과 월 실적 목표 달성률**이 표시됩니다. 우측 상단 **+ 지출 기록** 버튼으로 어느 화면에서든 바로 지출을 추가할 수 있습니다.

### 2. 거래 내역

![거래 내역 — 정기 지출과 일반 지출 분리 조회](docs/images/transactions.png)

거래 내역 화면에서는 매달 자동으로 잡히는 **정기 지출**과 그때그때 입력하는 **일반 지출**을 분리해서 보여줍니다. 기간과 결제 수단으로 걸러 합계를 확인할 수 있어 특정 카드나 현금으로 나간 내역만 골라 보기도 편합니다.

이전 내역은 복사해 다시 등록할 수 있고, 방금 등록한 지출은 완료 알림에서 잠시 되돌릴 수 있습니다.

### 3. 지출 리포트

![지출 리포트 — 도넛 차트와 카테고리별 비중](docs/images/reports.png)

지출 리포트에서는 이번 달 총지출과 가장 비중이 큰 카테고리, 지출이 발생한 카테고리 수를 요약해 줍니다. 도넛 차트와 막대 그래프로 카테고리별 비율을 직관적으로 확인할 수 있고, 각 카테고리를 눌러 해당 지출 내역으로 바로 이동합니다.

식비에 식재료를 기록해 두면 자주 구매한 품목도 함께 볼 수 있습니다.

### 4. 카드·현금 관리와 가계 구성원

![카드·현금 관리 — 결제 수단과 월 실적 목표](docs/images/cards.png)

신용카드, 체크카드, 계좌, 현금을 가계별로 등록해 두고 카드사, 결제일, 연회비, 월 실적 목표를 함께 관리할 수 있습니다.

**가계 구성원** 메뉴에서는 함께 가계를 관리하는 멤버와 권한(가계 관리자·구성원·조회자)을 확인합니다. 가계는 이름과 기본 카테고리로 새로 만들 수 있고, 카테고리 편집과 카드·현금 등록은 만드는 중에 하거나 나중에 해도 됩니다.

## 모바일에서 앱처럼 쓰기 (PWA)

휴대폰 브라우저에서 [씀씀이표](https://household-budget.mercury-lab.uk/)를 열어 주세요. 설치하면 홈 화면의 계산기 아이콘으로 바로 실행할 수 있습니다.

### 아이폰 · 아이패드 · Safari

1. Safari의 **공유** 메뉴를 엽니다.
2. **홈 화면에 추가**를 선택합니다.
3. **웹 앱으로 열기** 옵션이 보이면 켠 뒤 **추가**를 누릅니다.

[Apple 공식 설치 안내](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios)

### 안드로이드 · Chrome

1. 오른쪽 위 **⋮** 메뉴를 엽니다.
2. **홈 화면에 추가**에서 **설치**를 선택합니다. 브라우저 버전에 따라 **앱 설치**가 바로 표시될 수 있습니다.
3. 화면의 안내에 따라 설치를 완료합니다.

[Chrome 공식 설치 안내](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)

### 안드로이드 · 삼성 인터넷

1. 오른쪽 아래 **메뉴(≡)** 버튼을 누릅니다.
2. **현재 페이지 추가 → 홈 화면**을 선택하거나, 주소창 오른쪽의 **설치(↓)** 아이콘을 누릅니다.

### PC · Chrome / Microsoft Edge

1. 주소창 오른쪽 끝의 **설치(모니터+↓ / 앱 설치)** 아이콘을 클릭합니다.
2. 아이콘이 보이지 않으면 오른쪽 위 **메뉴(⋮ 또는 ···) → 저장 및 공유(또는 앱) → 앱으로 설치**를 선택합니다.

## Discord로 알림 받기

가계별로 Discord 채널 웹훅을 연결해 두면, 지출·예산이 등록될 때마다 지정한 채널로 알림이 옵니다. 가족이나 구성원과 함께 쓰는 공유 가계부라면 누가 언제 얼마를 썼는지 채팅방에서 자연스럽게 공유할 수 있습니다.

같은 웹훅으로 **카드 결제일**, **정기 지출 예정일**, **식재료 유통기한** 알림도 받습니다.

**연결 방법**

1. Discord 서버에서 알림을 받을 채널의 **채널 설정 → 연동 → 웹후크 만들기**로 이동해 웹훅 URL을 복사합니다.
2. 씀씀이표에서 **설정(⚙️) → 가계 관리 → 내가 만든 가계 → 편집**으로 들어갑니다.
3. 하단 **Discord 웹훅** 항목의 **웹훅 URL** 입력란에 복사한 URL을 붙여 넣고 저장합니다.
4. 저장 후 **테스트 메시지**를 보내 채널에 알림이 정상 도착하는지 확인합니다.

## 시작하기

1. `.env.example`을 `.env`로 복사합니다.
2. `docker compose up -d`로 PostgreSQL을 실행합니다. 다른 프로젝트 DB와 충돌하지 않도록 호스트의 `5433` 포트를 사용합니다.
3. `npm install` 후 `npm run dev`를 실행합니다.
4. 웹은 `http://localhost:3000`, API 문서는 `http://localhost:4000/docs`입니다.

웹은 API 연결 전에도 데모 데이터로 대시보드를 표시합니다. 캘린더는 `C:/workspace/calendar-mercury-lab`을 로컬 패키지로 참조합니다.

## 배포

### Curation Space 운영 모니터링

클러스터 내부 API Service에 `GET /monitoring/v1/usage?days=30&to=2026-12-08`로 요청합니다. 이 경로는 일반 API의 `/api` 접두사 없이 제공됩니다. `days`는 1~90일(기본 30), `to`는 포함할 마지막 날짜(기본 KST 오늘)입니다.

```http
GET /monitoring/v1/usage?days=1&to=2026-12-08
X-Mercury-Curation-Key: <shared-secret>
```

```json
{
  "generatedAt": "2026-12-08T00:00:00.000Z",
  "timezone": "Asia/Seoul",
  "range": { "startDate": "2026-12-08", "endDate": "2026-12-08", "days": 1 },
  "totals": { "registeredUsers": 120, "activeUsers": 8 },
  "daily": [{ "date": "2026-12-08", "activeUsers": 8, "newUsers": 1 }]
}
```

- `registeredUsers`는 현재 로컬 계정이 존재하고 Mercury 연결이 완료된 전체 사용자 수입니다. `newUsers`는 이 사용자들의 최초 서비스 동기화 기록(`user_identity_links.created_at`)을 KST 일자별로 집계합니다.
- `activeUsers`는 연결된 Mercury 사용자 중 거래(예산 포함), 카테고리, 메모, 결제 수단을 생성·수정하거나 가계를 생성한 고유 사용자 수입니다. 기록에 입력한 날짜 대신 API 저장 시각을 사용합니다. 일별 집계는 같은 날 한 번, 전체 집계는 조회 기간에 한 번만 셉니다. 활동 없는 날짜도 0으로 표시합니다.
- 활동 집계는 설치 이후부터 누적됩니다. 기존 기록에는 실제 수정자를 복원할 정보가 없어 과거 활동은 채우지 않습니다. 미연결 legacy·device 사용자, 조회 및 삭제 작업은 활동에 포함하지 않습니다.
- 서버에 `MERCURY_CURATION_MONITORING_API_KEY`가 미설정이면 503, 요청 키가 누락되거나 틀리면 401입니다. 응답은 집계값만 포함합니다. Curation Space는 같은 값을 별도 Secret으로 보관합니다.

### 큐레이션 관리자용 미접속 계정 조회

큐레이션 서버에서 클러스터 내부 API Service로 요청합니다.

```http
GET /monitoring/v1/inactive-accounts
X-Mercury-Curation-Key: <shared-secret>
```

```json
{
  "generatedAt": "2026-12-10T00:00:00.000Z",
  "inactiveDays": 30,
  "cutoff": "2026-11-10T00:00:00.000Z",
  "accounts": [
    { "email": "member@example.com", "lastAccessedAt": "2026-11-07T08:30:00.000Z" }
  ],
  "nextCursor": null
}
```

- 연결된 통합 계정 중 마지막 로그인 또는 앱 접속이 조회 시각 기준 30일 이상 지난 계정을 반환합니다. 접속 로그가 없으면 연결 완료 시각으로 판단하고 `lastAccessedAt`은 `null`입니다. 관리자 화면에는 이 값을 ‘접속 기록 없음’으로 표시하세요.
- 한 번에 최대 50건이 반환됩니다. `nextCursor`가 있으면 다음 요청의 `after`에 전달하세요. 잘못된 커서는 400, 서버 키 미설정은 503, 요청 키 누락·불일치는 401입니다.
- 큐레이션 서버의 관리자 인증을 거쳐 이메일을 제공하고, 공유 키는 서버에만 보관하세요. API 응답에는 `Cache-Control: no-store`가 적용됩니다.

### 로그인과 앱 접속 로그

로그인 및 앱 접속 이벤트는 내부 `user_access_logs` 테이블에 저장합니다. `LOGIN`은 인증 후 앱 세션이 발급됐을 때, `APP_OPEN`은 로그인 상태에서 웹앱을 새로 열거나 새로고침해 인증된 화면에 진입했을 때 남습니다. 탭 내부의 화면 이동과 토큰 갱신은 기록하지 않습니다. 로그에는 계정 ID, 이벤트 유형, 서버 시각만 저장하며 운영 모니터링 응답에는 포함하지 않습니다.

로그인한 사용자는 `GET /api/auth/access-history?limit=30&type=LOGIN`으로 본인의 최근 이력을 조회할 수 있습니다. 쿠키 기반 앱 세션이 필요하며 `limit`은 1~100건(기본 30건)입니다. `type`을 생략하면 로그인과 앱 접속을 함께 조회합니다. 응답은 최신순이며 UTC 시각을 반환합니다.

```json
{
  "items": [{ "type": "LOGIN", "occurredAt": "2026-12-09T00:00:00.000Z" }]
}
```

### 이미지 빌드와 배포

프론트엔드와 API는 독립 이미지로 빌드되며 동일한 릴리스 태그로 함께 배포됩니다.

```bash
docker build -f apps/api/Dockerfile -t household-budget-api .
docker build -f apps/web/Dockerfile -t household-budget-web .
docker run --rm -p 4000:4000 --env-file .env household-budget-api
docker run --rm -p 3000:3000 household-budget-web
```

`main` 브랜치에 push하면 GitHub Actions가 `ghcr.io/<owner>/household-budget-api`와 `ghcr.io/<owner>/household-budget-web` 이미지를 빌드하고, `uhjinkim9/helm-chart` 저장소의 `charts/namespace-household-budget/household-budget/values.yaml`에서 두 이미지 태그를 함께 갱신합니다. 저장소에는 다음 GitHub Actions secret이 필요합니다.

- `GITOPS_TOKEN`: Helm 저장소를 수정할 수 있는 토큰
- `DISCORD_WEBHOOK`: 배포 결과 알림 webhook

Helm Deployment에는 최소한 `DATABASE_URL`, `JWT_SECRET`, `API_KEY_ENCRYPTION_SECRET`을 secret으로 주입하고 서비스의 target port를 3000으로 지정해야 합니다. 운영 환경에서는 `DB_SYNCHRONIZE=false` 사용을 권장합니다.
