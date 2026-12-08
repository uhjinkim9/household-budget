# 씀씀이표

씀씀이표는 가족이나 동거인과 지출을 함께 기록하고, 이번 달 돈의 흐름을 한눈에 확인하는 공유 가계부입니다.

[씀씀이표 열기](https://household-budget.mercury-lab.uk/)

## 주요 기능

- **가계 공유** — Mercury Lab 통합 로그인으로 시작하고, 초대 코드로 가계에 참여할 수 있어요. 가계별로 구성원의 편집·조회 권한을 관리할 수 있습니다.
- **새 가계 만들기** — 가계 이름을 정하고 기본 카테고리를 확인하세요. 카테고리 편집과 카드·현금 등록은 선택 사항이며, 마지막 화면에서 내용을 확인하고 생성합니다.
- **대시보드와 캘린더** — 현재 예산과 계산 상세, 이번 달 소비, 카드별 사용액을 확인할 수 있어요. 날짜를 눌러 일반 지출, 정기 지출, 예산, 메모를 기록할 수 있습니다.
- **거래 내역** — 기간과 결제 수단으로 거래를 걸러 합계를 확인하세요. 이전 내역은 복사해 다시 등록할 수 있고, 방금 등록한 지출은 완료 알림에서 잠시 되돌릴 수 있습니다.
- **지출 리포트** — 월별 지출을 카테고리별로 보고, 카테고리를 선택해 해당 거래를 확인할 수 있어요. 식비에 식재료를 기록하면 자주 구매한 품목도 볼 수 있습니다.
- **카드·현금과 알림** — 신용카드, 체크카드, 계좌, 현금을 가계별로 관리할 수 있어요. Discord 웹훅을 연결하면 카드 결제일, 정기 지출 예정일, 식재료 유통기한 알림을 받을 수 있습니다.

## 모바일 홈 화면에 설치하기 (PWA)

휴대폰 브라우저에서 [씀씀이표](https://household-budget.mercury-lab.uk/)를 열어 주세요. 설치하면 홈 화면의 계산기 아이콘으로 바로 실행할 수 있어요.

### 아이폰 · Safari

1. Safari의 **공유** 메뉴를 엽니다.
2. **홈 화면에 추가**를 선택합니다.
3. **웹 앱으로 열기** 옵션이 보이면 켠 뒤 **추가**를 누릅니다.

[Apple 공식 설치 안내](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios)

### 안드로이드 · Chrome

1. 오른쪽 위 **⋮** 메뉴를 엽니다.
2. **홈 화면에 추가**에서 **설치**를 선택합니다. 브라우저 버전에 따라 **앱 설치**가 바로 표시될 수 있습니다.
3. 화면의 안내에 따라 설치를 완료합니다.

[Chrome 공식 설치 안내](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)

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
