import assert from "node:assert/strict";
import test from "node:test";
import {
  buildNoticeInput,
  dataUrlApproxKb,
  defaultNoticeRange,
  emptyNoticeDraft,
  formatKstDateTime,
  formatNoticePeriod,
  fromKstDateTimeLocal,
  hidePolicyLabel,
  isOneTimeNotice,
  NOTICE_STATUS_LABEL,
  noticeStatus,
  noticeStatusLabel,
  noticeToDraft,
  resolveNoticeCloseAction,
  thumbnailKind,
  toKstDateTimeLocal,
  toggleHideSelection,
} from "../.test-dist/noticeFormat.js";

const BOTH = {allowHideDay: true, allowHideWeek: true};
const ONE_TIME = {allowHideDay: false, allowHideWeek: false};

test("상태 배지는 비활성 → 예정 → 노출 중 → 종료 순서로 판정한다", () => {
  const now = Date.parse("2027-01-01T09:00:00.000Z");
  const base = {
    isActive: true,
    startsAt: "2027-01-01T08:00:00.000Z",
    endsAt: "2027-01-01T10:00:00.000Z",
  };
  assert.equal(noticeStatus(base, now), "active");
  assert.equal(noticeStatus(base, new Date(now)), "active");
  // 시작 시각과 같으면 노출 중, 종료 시각과 같으면 종료다.
  assert.equal(noticeStatus(base, Date.parse(base.startsAt)), "active");
  assert.equal(noticeStatus(base, Date.parse(base.endsAt)), "ended");
  assert.equal(noticeStatus(base, Date.parse(base.startsAt) - 1), "scheduled");
  assert.equal(noticeStatus(base, Date.parse(base.endsAt) + 1), "ended");
  // 비활성은 기간과 상관없이 가장 먼저 표시한다.
  assert.equal(noticeStatus({...base, isActive: false}, now), "inactive");
  assert.equal(noticeStatus({...base, isActive: false}, Date.parse(base.endsAt) + 1), "inactive");
  assert.equal(noticeStatusLabel(base, now), "노출 중");
  assert.deepEqual(NOTICE_STATUS_LABEL, {
    inactive: "비활성",
    scheduled: "예정",
    active: "노출 중",
    ended: "종료",
  });
});

test("숨김 옵션 요약과 일회용 공지 판정", () => {
  assert.equal(isOneTimeNotice(ONE_TIME), true);
  assert.equal(isOneTimeNotice({allowHideDay: true, allowHideWeek: false}), false);
  assert.equal(isOneTimeNotice({allowHideDay: false, allowHideWeek: true}), false);
  assert.equal(hidePolicyLabel(ONE_TIME), "일회용 · 닫으면 다시 안 보임");
  assert.equal(hidePolicyLabel({allowHideDay: true, allowHideWeek: false}), "하루 동안 보지 않기");
  assert.equal(hidePolicyLabel({allowHideDay: false, allowHideWeek: true}), "일주일 동안 보지 않기");
  assert.equal(hidePolicyLabel(BOTH), "하루 동안 보지 않기 · 일주일 동안 보지 않기");
});

test("닫기 동작: 일회용은 어느 닫기든 영구, 기간 숨김은 닫기 버튼과 체크박스를 고를 때만 저장한다", () => {
  // 일회용 공지: 닫기 버튼·ESC·바깥 클릭 모두 once(영구)로 저장한다.
  for (const reason of ["button", "escape", "backdrop"]) {
    for (const selection of [null, "day", "week"]) {
      assert.equal(resolveNoticeCloseAction(ONE_TIME, selection, reason), "once");
    }
  }
  // 둘 다 허용: 닫기 버튼 + 선택한 체크박스만 서버에 저장한다.
  assert.equal(resolveNoticeCloseAction(BOTH, "day", "button"), "day");
  assert.equal(resolveNoticeCloseAction(BOTH, "week", "button"), "week");
  assert.equal(resolveNoticeCloseAction(BOTH, null, "button"), null);
  // ESC·바깥 클릭은 체크박스와 상관없이 이번 화면에서만 닫는다.
  assert.equal(resolveNoticeCloseAction(BOTH, "day", "escape"), null);
  assert.equal(resolveNoticeCloseAction(BOTH, "week", "backdrop"), null);
  // 공지가 허용하지 않은 기간은 고를 수 없다.
  assert.equal(resolveNoticeCloseAction({allowHideDay: true, allowHideWeek: false}, "week", "button"), null);
  assert.equal(resolveNoticeCloseAction({allowHideDay: true, allowHideWeek: false}, "day", "button"), "day");
  assert.equal(resolveNoticeCloseAction({allowHideDay: false, allowHideWeek: true}, "day", "button"), null);
  assert.equal(resolveNoticeCloseAction({allowHideDay: false, allowHideWeek: true}, "week", "button"), "week");

  // 체크박스는 하나만 고를 수 있고, 다시 누르면 풀린다.
  assert.equal(toggleHideSelection(null, "day"), "day");
  assert.equal(toggleHideSelection("day", "week"), "week");
  assert.equal(toggleHideSelection("week", "week"), null);
  assert.equal(toggleHideSelection("day", "day"), null);
});

test("KST 입력값(datetime-local)과 ISO 시각을 서로 바꾼다", () => {
  assert.equal(toKstDateTimeLocal("2027-01-01T09:00:00.000Z"), "2027-01-01T18:00");
  assert.equal(toKstDateTimeLocal("2026-12-31T15:30:00.000Z"), "2027-01-01T00:30");
  assert.equal(fromKstDateTimeLocal("2027-01-01T18:00"), "2027-01-01T09:00:00.000Z");
  assert.equal(fromKstDateTimeLocal("2027-01-01T00:30"), "2026-12-31T15:30:00.000Z");
  assert.equal(fromKstDateTimeLocal("2027-02-30T10:00"), null);
  assert.equal(fromKstDateTimeLocal("2027-01-01 18:00"), null);
  assert.equal(fromKstDateTimeLocal(""), null);
  assert.equal(toKstDateTimeLocal("not-a-date"), "");

  const range = defaultNoticeRange(Date.parse("2027-01-01T08:27:55.000Z"));
  assert.deepEqual(range, {
    startsAt: "2027-01-01T17:27",
    endsAt: "2027-01-08T17:27",
  });

  const empty = emptyNoticeDraft(Date.parse("2027-01-01T08:27:55.000Z"));
  assert.deepEqual(empty, {
    title: "",
    body: "",
    startsAtLocal: "2027-01-01T17:27",
    endsAtLocal: "2027-01-08T17:27",
    thumbnailUrl: null,
    thumbnailUrlInput: "",
    allowHideDay: true,
    allowHideWeek: true,
    isActive: true,
    priority: "0",
    ctaLabel: "",
    ctaUrl: "",
  });
});

test("KST 표시와 썸네일 종류·용량 요약", () => {
  const expected = new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Seoul",
  }).format(new Date("2027-01-01T09:00:00.000Z"));
  assert.equal(formatKstDateTime("2027-01-01T09:00:00.000Z"), expected);
  assert.equal(formatKstDateTime(null), "미정");
  assert.equal(formatKstDateTime("nope", "기록 없음"), "기록 없음");
  const expectedEnd = new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Seoul",
  }).format(new Date("2027-01-08T09:00:00.000Z"));
  assert.equal(
    formatNoticePeriod("2027-01-01T09:00:00.000Z", "2027-01-08T09:00:00.000Z"),
    `${expected} ~ ${expectedEnd}`,
  );

  assert.equal(thumbnailKind(null), "none");
  assert.equal(thumbnailKind("https://cdn.example.com/a.png"), "url");
  assert.equal(thumbnailKind("data:image/png;base64,iVBORw0KGgo="), "data");
  // 16자 base64는 12바이트 ≈ 0KB, 1000자 base64는 약 732바이트 ≈ 0.7KB
  assert.equal(dataUrlApproxKb("data:image/png;base64,AAAA"), 0);
  assert.equal(dataUrlApproxKb(`data:image/jpeg;base64,${"A".repeat(4000)}`), 2.9);
  assert.equal(dataUrlApproxKb("broken"), 0);
});

test("편집 초안을 서버 입력으로 바꾸며 잘못된 값을 안내 문구로 거른다", () => {
  const draft = {
    ...emptyNoticeDraft(Date.parse("2027-01-01T08:27:55.000Z")),
    title: "  1월 점검 안내  ",
    body: "첫 줄\n둘째 줄\n",
    startsAtLocal: "2027-01-02T09:00",
    endsAtLocal: "2027-01-03T09:00",
    priority: "7",
    thumbnailUrl: "https://cdn.example.com/notice.png",
    ctaLabel: " 자세히 보기 ",
    ctaUrl: "/stats",
    isActive: false,
    allowHideWeek: false,
  };
  const built = buildNoticeInput(draft);
  assert.equal(built.ok, true);
  assert.deepEqual(built.input, {
    title: "1월 점검 안내",
    body: "첫 줄\n둘째 줄",
    thumbnailUrl: "https://cdn.example.com/notice.png",
    startsAt: "2027-01-02T00:00:00.000Z",
    endsAt: "2027-01-03T00:00:00.000Z",
    allowHideDay: true,
    allowHideWeek: false,
    isActive: false,
    priority: 7,
    ctaLabel: "자세히 보기",
    ctaUrl: "/stats",
  });

  // 빈 우선순위는 0, 빈 CTA는 null, data URL 썸네일은 그대로.
  const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
  const minimal = buildNoticeInput({
    ...draft,
    priority: " ",
    ctaLabel: "",
    ctaUrl: "",
    thumbnailUrl: dataUrl,
    thumbnailUrlInput: "",
  });
  assert.equal(minimal.ok, true);
  assert.equal(minimal.input.priority, 0);
  assert.equal(minimal.input.ctaLabel, null);
  assert.equal(minimal.input.ctaUrl, null);
  assert.equal(minimal.input.thumbnailUrl, dataUrl);

  const expectError = (patch) => {
    const result = buildNoticeInput({...draft, ...patch});
    assert.equal(result.ok, false, JSON.stringify(patch));
    assert.ok(result.message.length > 0);
  };
  expectError({title: "   "});
  expectError({title: "가".repeat(101)});
  expectError({body: "\n  "});
  expectError({body: "가".repeat(2001)});
  expectError({startsAtLocal: ""});
  expectError({endsAtLocal: "2027-02-30T09:00"});
  // 종료가 시작과 같거나 빠르면 거부한다.
  expectError({endsAtLocal: "2027-01-02T09:00"});
  expectError({endsAtLocal: "2027-01-02T08:59"});
  expectError({priority: "1.5"});
  expectError({priority: "abc"});
  expectError({priority: "1001"});
  expectError({priority: "-1001"});
  // CTA는 라벨·URL을 함께 입력해야 하고, 위험한 주소는 거부한다.
  expectError({ctaUrl: ""});
  expectError({ctaLabel: ""});
  expectError({ctaUrl: "javascript:alert(1)"});
  expectError({ctaUrl: "http://example.com"});
  expectError({ctaUrl: "//evil.example.com"});
  expectError({ctaLabel: "가".repeat(31)});
  // 썸네일은 https 또는 이미지 data URL만 허용한다.
  expectError({thumbnailUrl: "http://cdn.example.com/a.png"});
  expectError({thumbnailUrl: "javascript:alert(1)"});
  expectError({thumbnailUrl: "data:text/html;base64,PHNjcmlwdD4="});
});

test("저장된 공지를 편집 초안으로 되돌리고, https URL과 업로드 이미지를 구분한다", () => {
  const notice = {
    title: "공지",
    body: "본문",
    startsAt: "2027-01-01T09:00:00.000Z",
    endsAt: "2027-01-08T09:00:00.000Z",
    thumbnailUrl: "https://cdn.example.com/a.png",
    allowHideDay: true,
    allowHideWeek: false,
    isActive: true,
    priority: 5,
    ctaLabel: "열기",
    ctaUrl: "/stats",
  };
  const draft = noticeToDraft(notice);
  assert.equal(draft.startsAtLocal, "2027-01-01T18:00");
  assert.equal(draft.endsAtLocal, "2027-01-08T18:00");
  assert.equal(draft.thumbnailUrlInput, "https://cdn.example.com/a.png");
  assert.equal(draft.priority, "5");
  assert.equal(draft.allowHideWeek, false);
  // 되돌린 초안은 그대로 다시 저장할 수 있다.
  const roundTrip = buildNoticeInput(draft);
  assert.equal(roundTrip.ok, true);
  assert.equal(roundTrip.input.startsAt, notice.startsAt);
  assert.equal(roundTrip.input.endsAt, notice.endsAt);
  assert.equal(roundTrip.input.ctaLabel, "열기");

  const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
  const uploaded = noticeToDraft({
    ...notice,
    thumbnailUrl: dataUrl,
    ctaLabel: null,
    ctaUrl: null,
  });
  assert.equal(uploaded.thumbnailUrl, dataUrl);
  assert.equal(uploaded.thumbnailUrlInput, "");
  assert.equal(uploaded.ctaLabel, "");
  assert.equal(uploaded.ctaUrl, "");

  const cleared = noticeToDraft({...notice, thumbnailUrl: null});
  assert.equal(cleared.thumbnailUrl, null);
  assert.equal(cleared.thumbnailUrlInput, "");
});
