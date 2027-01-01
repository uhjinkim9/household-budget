require("reflect-metadata");
const assert = require("node:assert/strict");
const test = require("node:test");
const { randomUUID } = require("node:crypto");
const { Module, ValidationPipe } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const { getRepositoryToken } = require("@nestjs/typeorm");
const passport = require("passport");
const { NoticesController } = require("../dist/notices/notices.controller.js");
const { AdminNoticesController } = require("../dist/notices/admin-notices.controller.js");
const { NoticesService } = require("../dist/notices/notices.service.js");
const {
  parseCreateNotice,
  parseUpdateNotice,
  parseDismissNotice,
} = require("../dist/notices/notice-input.js");
const {
  isAllowedCtaUrl,
  isAllowedThumbnailUrl,
  isNoticeTimestamp,
  NOTICE_DISMISS_MODES,
  NOTICE_HIDE_DAY_MS,
  NOTICE_HIDE_WEEK_MS,
  NOTICE_THUMBNAIL_DATA_URL_MAX,
} = require("../dist/notices/notice-validation.js");
const { PopupNotice } = require("../dist/entities/popup-notice.entity.js");
const {
  PopupNoticeDismissal,
} = require("../dist/entities/popup-notice-dismissal.entity.js");
const { AdminGuard } = require("../dist/admin/admin.guard.js");
const { AdminAuthService } = require("../dist/admin/admin-auth.service.js");
const {
  API_RATE_LIMIT,
  NOTICE_ADMIN_BODY_LIMIT_BYTES,
  NOTICE_ADMIN_RATE_LIMIT,
  isAdminNoticeBodyRequest,
  isAdminNoticeWriteRequest,
  rateLimitPolicy,
} = require("../dist/common/request-guards.js");
const {
  AddPopupNotices1796688000010,
} = require("../dist/database/migrations/1796688000010-AddPopupNotices.js");

const USER_ID = "00000000-0000-4000-8000-000000000001";
const OTHER_USER_ID = "00000000-0000-4000-8000-000000000002";
const HOUR = 60 * 60 * 1000;
const DAY = NOTICE_HIDE_DAY_MS;

const adminAccess = {
  authenticated: true,
  admin: true,
  principal: {
    userId: "admin-user",
    mercurySubject: "admin-sub",
    email: "admin@example.com",
    name: "관리자",
  },
  accessToken: "admin-access-token",
};
const nonAdminAccess = {
  authenticated: true,
  admin: false,
  principal: {
    userId: "user-1",
    mercurySubject: "user-sub",
    email: "user@example.com",
    name: null,
  },
};
const loggedOutAccess = { authenticated: false, admin: false };

// 테스트마다 상태를 바꿔 가며 JWT 가드와 관리자 가드를 통과·차단한다.
const auth = {
  authenticated: true,
  user: { id: USER_ID, email: "me@example.com" },
  admin: adminAccess,
};

passport.use("jwt", {
  authenticate() {
    if (auth.authenticated) this.success(auth.user);
    else this.fail();
  },
});

function matchesWhere(row, where) {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => row[key] === value);
}

/** TypeORM Repository의 find/findOne/create/save/delete만 흉내 내는 메모리 저장소. */
function createRepo() {
  const rows = [];
  return {
    rows,
    async find(options = {}) {
      return rows.filter((row) => matchesWhere(row, options.where));
    },
    async findOne(options = {}) {
      return rows.find((row) => matchesWhere(row, options.where)) ?? null;
    },
    create(data) {
      return { ...data };
    },
    async save(entity) {
      const now = new Date();
      if (!entity.id) entity.id = randomUUID();
      if (!entity.createdAt) entity.createdAt = now;
      entity.updatedAt = now;
      const index = rows.findIndex((row) => row.id === entity.id);
      if (index >= 0) rows[index] = entity;
      else rows.push(entity);
      return entity;
    },
    async delete(criteria) {
      const index = rows.findIndex((row) => matchesWhere(row, criteria));
      if (index < 0) return { affected: 0 };
      rows.splice(index, 1);
      return { affected: 1 };
    },
  };
}

function noticeRow(overrides = {}) {
  const now = Date.now();
  return {
    id: randomUUID(),
    title: "팝업 공지",
    body: "첫 줄\n둘째 줄",
    thumbnailUrl: null,
    startsAt: new Date(now - HOUR),
    endsAt: new Date(now + HOUR),
    allowHideDay: true,
    allowHideWeek: true,
    isActive: true,
    priority: 0,
    ctaLabel: null,
    ctaUrl: null,
    createdAt: new Date(now - 60_000),
    updatedAt: new Date(now - 60_000),
    ...overrides,
  };
}

async function createNoticesApp(t, { notices = [], dismissals = [] } = {}) {
  const noticeRepo = createRepo();
  noticeRepo.rows.push(...notices);
  const dismissalRepo = createRepo();
  dismissalRepo.rows.push(...dismissals);

  class NoticesHttpTestModule {}
  Module({
    controllers: [NoticesController, AdminNoticesController],
    providers: [
      NoticesService,
      AdminGuard,
      { provide: AdminAuthService, useValue: { resolve: async () => auth.admin } },
      { provide: getRepositoryToken(PopupNotice), useValue: noticeRepo },
      { provide: getRepositoryToken(PopupNoticeDismissal), useValue: dismissalRepo },
    ],
  })(NoticesHttpTestModule);

  const app = await NestFactory.create(NoticesHttpTestModule, { logger: false });
  app.setGlobalPrefix("api");
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const base = `${await app.getUrl()}/api`;
  return { app, base, noticeRepo, dismissalRepo, service: app.get(NoticesService) };
}

function call(base, method, path, body) {
  return fetch(`${base}${path}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

const validCreateBody = () => {
  const now = Date.now();
  return {
    title: "  새 소식이에요  ",
    body: "첫 줄\n둘째 줄",
    startsAt: new Date(now - HOUR).toISOString(),
    endsAt: new Date(now + DAY).toISOString(),
    allowHideDay: true,
    allowHideWeek: false,
    isActive: true,
    priority: 5,
    thumbnailUrl: "https://cdn.example.com/notice.png",
    ctaLabel: "자세히 보기",
    ctaUrl: "/stats",
  };
};

test("공지 검증 규칙은 시간대가 있는 시각, https/data 썸네일, 내부 경로·https CTA만 허용한다", () => {
  assert.equal(isNoticeTimestamp("2027-01-01T09:00:00.000Z"), true);
  assert.equal(isNoticeTimestamp("2027-01-01T18:00:00+09:00"), true);
  assert.equal(isNoticeTimestamp("2027-01-01T18:00:00"), false);
  assert.equal(isNoticeTimestamp("2027-01-01"), false);
  assert.equal(isNoticeTimestamp("2027-02-30T10:00:00Z"), false);
  assert.equal(isNoticeTimestamp(""), false);
  assert.equal(isNoticeTimestamp(null), false);

  const tinyPng = "data:image/png;base64,iVBORw0KGgo=";
  assert.equal(isAllowedThumbnailUrl("https://cdn.example.com/a.webp"), true);
  assert.equal(isAllowedThumbnailUrl(tinyPng), true);
  assert.equal(isAllowedThumbnailUrl("data:image/gif;base64,R0lGODlhAQABAAAAACw="), true);
  assert.equal(isAllowedThumbnailUrl("http://cdn.example.com/a.png"), false);
  assert.equal(isAllowedThumbnailUrl("javascript:alert(1)"), false);
  assert.equal(isAllowedThumbnailUrl("//cdn.example.com/a.png"), false);
  assert.equal(isAllowedThumbnailUrl("data:text/html;base64,PHNjcmlwdD4="), false);
  assert.equal(isAllowedThumbnailUrl("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isAllowedThumbnailUrl("https://user:pass@cdn.example.com/a.png"), false);
  // 500KB(512,000바이트) 이하는 통과, 넘으면 거부한다.
  assert.equal(
    isAllowedThumbnailUrl(`data:image/jpeg;base64,${"A".repeat(682667)}=`),
    true,
  );
  assert.equal(
    isAllowedThumbnailUrl(`data:image/jpeg;base64,${"A".repeat(682668)}`),
    false,
  );
  assert.equal(
    isAllowedThumbnailUrl(`data:image/jpeg;base64,${"A".repeat(NOTICE_THUMBNAIL_DATA_URL_MAX)}`),
    false,
  );

  assert.equal(isAllowedCtaUrl("/profile"), true);
  assert.equal(isAllowedCtaUrl("/transactions?type=SPENDING#top"), true);
  assert.equal(isAllowedCtaUrl("https://example.com/notice?id=1"), true);
  assert.equal(isAllowedCtaUrl("//evil.example.com"), false);
  assert.equal(isAllowedCtaUrl("/\\evil.example.com"), false);
  assert.equal(isAllowedCtaUrl("javascript:alert(1)"), false);
  assert.equal(isAllowedCtaUrl("data:text/html,<script>alert(1)</script>"), false);
  assert.equal(isAllowedCtaUrl("http://example.com"), false);
  assert.equal(isAllowedCtaUrl("https://user:pass@example.com"), false);
  assert.equal(isAllowedCtaUrl(""), false);

  assert.deepEqual(NOTICE_DISMISS_MODES, ["once", "day", "week"]);
});

test("공지 입력 검증은 모르는 항목과 잘못된 타입·값을 거부한다", () => {
  const created = parseCreateNotice(validCreateBody());
  assert.equal(created.title, "새 소식이에요");
  assert.equal(created.body, "첫 줄\n둘째 줄");
  assert.equal(created.priority, 5);

  // 기본값: 숨김 옵션 둘 다 허용, 활성, 우선순위 0, 썸네일·CTA 없음.
  const minimal = parseCreateNotice({
    title: "기본값 공지",
    body: "본문",
    startsAt: new Date().toISOString(),
    endsAt: new Date(Date.now() + HOUR).toISOString(),
  });
  assert.equal(minimal.allowHideDay, true);
  assert.equal(minimal.allowHideWeek, true);
  assert.equal(minimal.isActive, true);
  assert.equal(minimal.priority, 0);
  assert.equal(minimal.thumbnailUrl, null);
  assert.equal(minimal.ctaLabel, null);
  assert.equal(minimal.ctaUrl, null);

  const rejects = (fn, value) => assert.throws(() => fn(value), (error) => error.status === 400);
  for (const patch of [
    { unknown: true },
    { isPinned: true },
    { title: "   " },
    { title: "가".repeat(101) },
    { body: "   " },
    { body: "가".repeat(2001) },
    { title: 123 },
    { body: null },
    { startsAt: "2027-01-01T09:00:00" },
    { endsAt: "2027-02-30T10:00:00Z" },
    { startsAt: undefined },
    { priority: 1001 },
    { priority: -1001 },
    { priority: 1.5 },
    { priority: "5" },
    { allowHideDay: "true" },
    { isActive: 1 },
    { thumbnailUrl: "javascript:alert(1)" },
    { thumbnailUrl: "http://cdn.example.com/a.png" },
    { thumbnailUrl: "data:text/html;base64,PHNjcmlwdD4=" },
    { thumbnailUrl: `data:image/png;base64,${"A".repeat(NOTICE_THUMBNAIL_DATA_URL_MAX)}` },
    { ctaUrl: "javascript:alert(1)" },
    { ctaUrl: "http://example.com" },
    { ctaUrl: "//evil.example.com" },
    { ctaLabel: "가".repeat(31) },
    { ctaUrl: 123 },
    { ctaLabel: 123 },
  ]) {
    const payload = { ...validCreateBody(), ...patch };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete payload[key];
    }
    rejects(parseCreateNotice, payload);
  }
  rejects(parseCreateNotice, null);
  rejects(parseCreateNotice, []);
  rejects(parseCreateNotice, "text");

  // 수정은 보낸 항목만 담고, null로 썸네일·CTA를 지운다.
  assert.deepEqual(parseUpdateNotice({}), {});
  assert.deepEqual(parseUpdateNotice({ isActive: false, priority: 20, ctaLabel: null, ctaUrl: null }), {
    isActive: false,
    priority: 20,
    ctaLabel: null,
    ctaUrl: null,
  });
  assert.deepEqual(parseUpdateNotice({ thumbnailUrl: null }), { thumbnailUrl: null });
  rejects(parseUpdateNotice, { title: null });
  rejects(parseUpdateNotice, { unknown: true });

  assert.equal(parseDismissNotice({ mode: "once" }), "once");
  assert.equal(parseDismissNotice({ mode: "day" }), "day");
  assert.equal(parseDismissNotice({ mode: "week" }), "week");
  for (const body of [{ mode: "forever" }, { mode: "" }, {}, { mode: "day", extra: 1 }, null]) {
    rejects(parseDismissNotice, body);
  }
});

test("어드민 공지 API는 로그인하지 않으면 401, 관리자가 아니면 403으로 막는다", async (t) => {
  const notice = noticeRow();
  const { base } = await createNoticesApp(t, { notices: [notice] });

  auth.authenticated = true;
  auth.admin = loggedOutAccess;
  for (const [method, path] of [
    ["GET", "/admin/notices"],
    ["POST", "/admin/notices"],
    ["PATCH", `/admin/notices/${notice.id}`],
    ["DELETE", `/admin/notices/${notice.id}`],
  ]) {
    const response = await call(
      base,
      method,
      path,
      method === "POST" || method === "PATCH" ? validCreateBody() : undefined,
    );
    assert.equal(response.status, 401, `${method} ${path}`);
  }

  auth.admin = nonAdminAccess;
  for (const [method, path] of [
    ["GET", "/admin/notices"],
    ["POST", "/admin/notices"],
    ["PATCH", `/admin/notices/${notice.id}`],
    ["DELETE", `/admin/notices/${notice.id}`],
  ]) {
    const response = await call(
      base,
      method,
      path,
      method === "POST" || method === "PATCH" ? validCreateBody() : undefined,
    );
    assert.equal(response.status, 403, `${method} ${path}`);
  }

  auth.admin = adminAccess;
  const list = await call(base, "GET", "/admin/notices");
  assert.equal(list.status, 200);
  assert.equal((await list.json()).notices.length, 1);
});

test("어드민은 공지를 만들고, 우선순위 순으로 보고, 고치고, 지울 수 있다", async (t) => {
  auth.authenticated = true;
  auth.admin = adminAccess;
  const first = noticeRow({ title: "먼저 등록한 공지", priority: 1 });
  const second = noticeRow({ title: "나중 공지", priority: 9 });
  const { base, noticeRepo } = await createNoticesApp(t, { notices: [first, second] });

  const list = await call(base, "GET", "/admin/notices");
  assert.equal(list.status, 200);
  assert.equal(list.headers.get("cache-control"), "no-store");
  const listedNotices = (await list.json()).notices;
  assert.deepEqual(listedNotices.map((notice) => notice.id), [second.id, first.id]);
  assert.equal(listedNotices[0].isActive, true);
  assert.equal(typeof listedNotices[0].createdAt, "string");

  const created = await call(base, "POST", "/admin/notices", validCreateBody());
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("cache-control"), "no-store");
  const notice = await created.json();
  assert.equal(notice.title, "새 소식이에요");
  assert.equal(notice.body, "첫 줄\n둘째 줄");
  assert.equal(notice.allowHideDay, true);
  assert.equal(notice.allowHideWeek, false);
  assert.equal(notice.isActive, true);
  assert.equal(notice.priority, 5);
  assert.equal(notice.thumbnailUrl, "https://cdn.example.com/notice.png");
  assert.equal(notice.ctaLabel, "자세히 보기");
  assert.equal(notice.ctaUrl, "/stats");
  assert.equal(notice.dismissedUntil, undefined);
  assert.match(notice.id, /^[0-9a-f-]{36}$/);
  assert.equal(noticeRepo.rows.length, 3);

  const patched = await call(base, "PATCH", `/admin/notices/${notice.id}`, {
    isActive: false,
    priority: 20,
    ctaLabel: null,
    ctaUrl: null,
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.headers.get("cache-control"), "no-store");
  const patchedNotice = await patched.json();
  assert.equal(patchedNotice.isActive, false);
  assert.equal(patchedNotice.priority, 20);
  assert.equal(patchedNotice.ctaLabel, null);
  assert.equal(patchedNotice.ctaUrl, null);
  assert.equal(patchedNotice.title, "새 소식이에요");

  // 썸네일은 null로 지울 수 있다.
  const cleared = await call(base, "PATCH", `/admin/notices/${notice.id}`, {
    thumbnailUrl: null,
  });
  assert.equal(cleared.status, 200);
  assert.equal((await cleared.json()).thumbnailUrl, null);

  const empty = await call(base, "PATCH", `/admin/notices/${notice.id}`, {});
  assert.equal(empty.status, 400);

  const removed = await call(base, "DELETE", `/admin/notices/${notice.id}`);
  assert.equal(removed.status, 204);
  assert.equal(removed.headers.get("cache-control"), "no-store");
  const again = await call(base, "DELETE", `/admin/notices/${notice.id}`);
  assert.equal(again.status, 404);
  const missing = await call(base, "PATCH", `/admin/notices/${randomUUID()}`, {
    title: "없는 공지",
  });
  assert.equal(missing.status, 404);
  const badId = await call(base, "DELETE", "/admin/notices/not-a-uuid");
  assert.equal(badId.status, 400);

  const finalList = await call(base, "GET", "/admin/notices");
  assert.equal(
    (await finalList.json()).notices.some((row) => row.id === notice.id),
    false,
  );
});

test("어드민 공지 저장은 기간·CTA·제목·썸네일 규칙을 어기면 400으로 거부한다", async (t) => {
  auth.authenticated = true;
  auth.admin = adminAccess;
  const existing = noticeRow();
  const { base } = await createNoticesApp(t, { notices: [existing] });

  const now = Date.now();
  const invalidBodies = [
    // 종료 시각이 시작 시각보다 빠름
    { ...validCreateBody(), startsAt: new Date(now + HOUR).toISOString(), endsAt: new Date(now).toISOString() },
    // 시작·종료가 같음
    { ...validCreateBody(), startsAt: new Date(now).toISOString(), endsAt: new Date(now).toISOString() },
    // 시간대 없는 시각
    { ...validCreateBody(), startsAt: "2027-01-01T09:00:00" },
    // 허용하지 않는 CTA 주소
    { ...validCreateBody(), ctaUrl: "javascript:alert(1)" },
    { ...validCreateBody(), ctaUrl: "http://example.com" },
    { ...validCreateBody(), ctaUrl: "//evil.example.com" },
    // CTA 라벨만 있고 주소 없음
    { ...validCreateBody(), ctaUrl: null },
    // CTA 주소만 있고 라벨 없음
    { ...validCreateBody(), ctaLabel: null },
    // 공백뿐인 제목
    { ...validCreateBody(), title: "   " },
    // 허용하지 않는 썸네일(700,000자 상한은 본문 파서에서 직접 검증한다)
    { ...validCreateBody(), thumbnailUrl: "http://cdn.example.com/a.png" },
    { ...validCreateBody(), thumbnailUrl: "data:text/html;base64,PHNjcmlwdD4=" },
    // 정렬 범위 밖
    { ...validCreateBody(), priority: -1001 },
    // 모르는 필드
    { ...validCreateBody(), isPinned: true },
  ];
  for (const [index, payload] of invalidBodies.entries()) {
    const response = await call(base, "POST", "/admin/notices", payload);
    assert.equal(response.status, 400, `case ${index}: ${JSON.stringify(payload).slice(0, 120)}`);
  }

  // 수정 시에도 기존 값과 합친 결과가 유효해야 한다(기간 역전).
  const reversed = await call(base, "PATCH", `/admin/notices/${existing.id}`, {
    endsAt: new Date(existing.startsAt.getTime() - 1).toISOString(),
  });
  assert.equal(reversed.status, 400);

  const halfCta = await call(base, "PATCH", `/admin/notices/${existing.id}`, {
    ctaLabel: "이동",
  });
  assert.equal(halfCta.status, 400);

  // 500KB 이하 이미지 data URL 썸네일은 저장된다.
  const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
  const accepted = await call(base, "POST", "/admin/notices", {
    ...validCreateBody(),
    thumbnailUrl: dataUrl,
    ctaLabel: null,
    ctaUrl: null,
  });
  assert.equal(accepted.status, 201);
  assert.equal((await accepted.json()).thumbnailUrl, dataUrl);
});

test("활성 공지 API는 기간·활성·우선순위와 사용자별 닫기 기록을 반영한다", async (t) => {
  auth.authenticated = true;
  auth.admin = adminAccess;
  const now = Date.now();
  const high = noticeRow({ title: "우선순위 높음", priority: 10, createdAt: new Date(now - 5 * DAY) });
  const low = noticeRow({ title: "우선순위 낮음", priority: 5, createdAt: new Date(now - DAY) });
  const samePriorityOld = noticeRow({ title: "동률-먼저", priority: 1, createdAt: new Date(now - 2 * DAY) });
  const samePriorityNew = noticeRow({ title: "동률-나중", priority: 1, createdAt: new Date(now - HOUR) });
  const scheduled = noticeRow({ startsAt: new Date(now + HOUR), endsAt: new Date(now + DAY) });
  const ended = noticeRow({ startsAt: new Date(now - DAY), endsAt: new Date(now - 1) });
  const startsExactlyNow = noticeRow({ startsAt: new Date(now), endsAt: new Date(now + HOUR) });
  const endsExactlyNow = noticeRow({ startsAt: new Date(now - HOUR), endsAt: new Date(now) });
  const inactive = noticeRow({ isActive: false });
  const permanentlyClosed = noticeRow({ title: "영구 닫음", priority: 50 });
  const dayHidden = noticeRow({ title: "하루 숨김", priority: 60 });
  const expiredHide = noticeRow({ title: "숨김 만료", priority: 70 });

  const { base, service } = await createNoticesApp(t, {
    notices: [
      low,
      scheduled,
      high,
      ended,
      startsExactlyNow,
      endsExactlyNow,
      inactive,
      samePriorityOld,
      samePriorityNew,
      permanentlyClosed,
      dayHidden,
      expiredHide,
    ],
    dismissals: [
      { id: randomUUID(), noticeId: permanentlyClosed.id, userId: USER_ID, mode: "once", dismissedUntil: null, dismissedAt: new Date(now - DAY) },
      { id: randomUUID(), noticeId: dayHidden.id, userId: USER_ID, mode: "day", dismissedUntil: new Date(now + HOUR), dismissedAt: new Date(now) },
      { id: randomUUID(), noticeId: expiredHide.id, userId: USER_ID, mode: "week", dismissedUntil: new Date(now - 1), dismissedAt: new Date(now - 8 * DAY) },
    ],
  });

  const response = await call(base, "GET", "/notices/active");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  const ids = body.notices.map((notice) => notice.id);
  assert.deepEqual(ids, [
    expiredHide.id,
    high.id,
    low.id,
    samePriorityNew.id,
    samePriorityOld.id,
    startsExactlyNow.id,
  ]);
  assert.equal(body.notices.some((notice) => notice.id === dayHidden.id), false);
  assert.equal(body.notices.some((notice) => notice.id === permanentlyClosed.id), false);
  assert.equal(body.notices.some((notice) => notice.id === inactive.id), false);
  assert.equal(body.notices.some((notice) => notice.id === scheduled.id), false);
  assert.equal(body.notices.some((notice) => notice.id === ended.id), false);
  assert.equal(body.notices.some((notice) => notice.id === endsExactlyNow.id), false);

  const view = body.notices.find((notice) => notice.id === high.id);
  assert.deepEqual(Object.keys(view).sort(), [
    "allowHideDay",
    "allowHideWeek",
    "body",
    "ctaLabel",
    "ctaUrl",
    "endsAt",
    "id",
    "priority",
    "startsAt",
    "thumbnailUrl",
    "title",
  ]);
  assert.equal(view.isActive, undefined);

  // 숨김 만료 시각이 지나면 다시 보인다(서비스에 기준 시각을 넘겨 정확히 확인).
  const notYet = await service.listActive(USER_ID, new Date(now - 2));
  assert.equal(notYet.some((notice) => notice.id === expiredHide.id), false);
  const rightAfterExpiry = await service.listActive(USER_ID, new Date(now));
  assert.equal(rightAfterExpiry.some((notice) => notice.id === expiredHide.id), true);

  // 다른 사용자에게는 영구 닫은 공지도 그대로 보인다.
  const otherUser = await service.listActive(OTHER_USER_ID, new Date(now));
  assert.equal(otherUser.some((notice) => notice.id === permanentlyClosed.id), true);
  assert.equal(otherUser.some((notice) => notice.id === dayHidden.id), true);
});

test("활성 공지 조회와 닫기는 로그인하지 않으면 401이다", async (t) => {
  auth.authenticated = true;
  auth.admin = adminAccess;
  const notice = noticeRow();
  const { base } = await createNoticesApp(t, { notices: [notice] });

  auth.authenticated = false;
  const active = await call(base, "GET", "/notices/active");
  assert.equal(active.status, 401);
  const dismiss = await call(base, "POST", `/notices/${notice.id}/dismiss`, { mode: "day" });
  assert.equal(dismiss.status, 401);
  auth.authenticated = true;
});

test("일회용 공지는 닫으면 그 사용자에게 영구히 다시 안 뜬다", async (t) => {
  auth.authenticated = true;
  auth.admin = adminAccess;
  const oneTime = noticeRow({
    title: "일회용 공지",
    allowHideDay: false,
    allowHideWeek: false,
  });
  const { base, dismissalRepo } = await createNoticesApp(t, { notices: [oneTime] });

  const dismissed = await call(base, "POST", `/notices/${oneTime.id}/dismiss`, { mode: "once" });
  assert.equal(dismissed.status, 200);
  assert.equal(dismissed.headers.get("cache-control"), "no-store");
  assert.deepEqual(await dismissed.json(), {
    noticeId: oneTime.id,
    mode: "once",
    dismissedUntil: null,
  });
  assert.equal(dismissalRepo.rows.length, 1);
  assert.equal(dismissalRepo.rows[0].userId, USER_ID);
  assert.equal(dismissalRepo.rows[0].dismissedUntil, null);

  const active = await call(base, "GET", "/notices/active");
  assert.deepEqual((await active.json()).notices, []);
});

test("하루·일주일 숨김은 그 기간 동안만 공지를 숨기고, 허용하지 않은 방식은 400이다", async (t) => {
  auth.authenticated = true;
  auth.admin = adminAccess;
  const dayOnly = noticeRow({
    title: "하루만 허용",
    allowHideDay: true,
    allowHideWeek: false,
    endsAt: new Date(Date.now() + 30 * DAY),
  });
  const weekOnly = noticeRow({
    title: "일주일만 허용",
    allowHideDay: false,
    allowHideWeek: true,
    endsAt: new Date(Date.now() + 30 * DAY),
  });
  const { base, dismissalRepo, service } = await createNoticesApp(t, {
    notices: [dayOnly, weekOnly],
  });

  const before = Date.now();
  const day = await call(base, "POST", `/notices/${dayOnly.id}/dismiss`, { mode: "day" });
  assert.equal(day.status, 200);
  const dayUntil = Date.parse((await day.json()).dismissedUntil);
  assert.ok(dayUntil >= before + DAY - 5000 && dayUntil <= Date.now() + DAY + 5000);
  assert.equal(dismissalRepo.rows.length, 1);
  assert.equal(dismissalRepo.rows[0].mode, "day");

  const week = await call(base, "POST", `/notices/${weekOnly.id}/dismiss`, { mode: "week" });
  assert.equal(week.status, 200);
  const weekUntil = Date.parse((await week.json()).dismissedUntil);
  assert.ok(
    weekUntil >= before + NOTICE_HIDE_WEEK_MS - 5000 &&
      weekUntil <= Date.now() + NOTICE_HIDE_WEEK_MS + 5000,
  );

  // 기간이 지나면 다시 뜬다.
  const hiding = await call(base, "GET", "/notices/active");
  assert.deepEqual((await hiding.json()).notices, []);
  const afterDay = await service.listActive(USER_ID, new Date(dayUntil + 1));
  assert.deepEqual(afterDay.map((notice) => notice.id), [dayOnly.id]);
  const exactlyAtEnd = await service.listActive(USER_ID, new Date(dayUntil));
  assert.equal(exactlyAtEnd.some((notice) => notice.id === dayOnly.id), true);
  const oneMsBefore = await service.listActive(USER_ID, new Date(dayUntil - 1));
  assert.equal(oneMsBefore.some((notice) => notice.id === dayOnly.id), false);

  // 허용하지 않은 모드는 거절한다.
  const weekOnDayOnly = await call(base, "POST", `/notices/${dayOnly.id}/dismiss`, { mode: "week" });
  assert.equal(weekOnDayOnly.status, 400);
  const dayOnWeekOnly = await call(base, "POST", `/notices/${weekOnly.id}/dismiss`, { mode: "day" });
  assert.equal(dayOnWeekOnly.status, 400);
  const onceOnRegular = await call(base, "POST", `/notices/${dayOnly.id}/dismiss`, { mode: "once" });
  assert.equal(onceOnRegular.status, 400);
  // 거절된 요청은 기존 닫기 기록을 바꾸지 않는다.
  assert.equal(dismissalRepo.rows.length, 2);
  assert.equal(dismissalRepo.rows.find((row) => row.noticeId === dayOnly.id).mode, "day");

  // 같은 공지를 다시 닫으면 새 행이 아니라 기존 기록을 갱신한다.
  const beforeAgain = Date.now();
  const again = await call(base, "POST", `/notices/${dayOnly.id}/dismiss`, { mode: "day" });
  assert.equal(again.status, 200);
  assert.equal(dismissalRepo.rows.length, 2);
  assert.ok(Date.parse((await again.json()).dismissedUntil) >= beforeAgain + DAY - 5000);

  // 잘못된 입력
  for (const [path, payload, expected] of [
    [`/notices/${randomUUID()}/dismiss`, { mode: "day" }, 404],
    ["/notices/not-a-uuid/dismiss", { mode: "day" }, 400],
    [`/notices/${dayOnly.id}/dismiss`, { mode: "forever" }, 400],
    [`/notices/${dayOnly.id}/dismiss`, {}, 400],
    [`/notices/${dayOnly.id}/dismiss`, { mode: "day", extra: true }, 400],
  ]) {
    const response = await call(base, "POST", path, payload);
    assert.equal(response.status, expected, `${path} ${JSON.stringify(payload)}`);
  }
});

test("서비스는 기준 시각으로 24시간·7일을 정확히 계산하고 영구 닫기를 덮어쓰지 않는다", async (t) => {
  auth.authenticated = true;
  auth.admin = adminAccess;
  const now = new Date("2027-01-01T09:00:00.000Z");
  const widePeriod = {
    startsAt: new Date(now.getTime() - DAY),
    endsAt: new Date(now.getTime() + 400 * DAY),
  };
  const dayNotice = noticeRow({ allowHideDay: true, allowHideWeek: false, ...widePeriod });
  const weekNotice = noticeRow({ allowHideDay: true, allowHideWeek: true, ...widePeriod });
  const oneTime = noticeRow({ allowHideDay: false, allowHideWeek: false, ...widePeriod });
  const { service, noticeRepo } = await createNoticesApp(t, {
    notices: [dayNotice, weekNotice, oneTime],
  });

  const day = await service.dismiss(USER_ID, dayNotice.id, "day", now);
  assert.equal(day.dismissedUntil, new Date(now.getTime() + DAY).toISOString());
  const week = await service.dismiss(USER_ID, weekNotice.id, "week", now);
  assert.equal(week.dismissedUntil, new Date(now.getTime() + NOTICE_HIDE_WEEK_MS).toISOString());
  const once = await service.dismiss(USER_ID, oneTime.id, "once", now);
  assert.equal(once.dismissedUntil, null);
  assert.equal(once.mode, "once");

  // 일회용 공지를 관리자가 나중에 기간 숨김 가능으로 바꿔도, 이미 영구히 닫은 사용자에게는 그대로다.
  noticeRepo.rows.find((row) => row.id === oneTime.id).allowHideDay = true;
  const kept = await service.dismiss(USER_ID, oneTime.id, "day", now);
  assert.equal(kept.dismissedUntil, null);
  const active = await service.listActive(USER_ID, new Date(now.getTime() + 365 * DAY));
  assert.equal(active.some((notice) => notice.id === oneTime.id), false);
  assert.equal(active.some((notice) => notice.id === dayNotice.id), true);
  assert.equal(active.some((notice) => notice.id === weekNotice.id), true);

  // 다른 사용자·다른 기준 시각에는 영향이 없다.
  const otherUser = await service.listActive(OTHER_USER_ID, new Date(now.getTime() + 1));
  assert.equal(otherUser.length, 3);

  await assert.rejects(
    () => service.dismiss(USER_ID, randomUUID(), "day", now),
    (error) => error.status === 404,
  );
});

test("공지 테이블 마이그레이션은 기간·숨김 옵션·우선순위와 계정별 닫기 기록을 만든다", async () => {
  const statements = [];
  const runner = { query: async (sql) => statements.push(sql) };
  const migration = new AddPopupNotices1796688000010();
  assert.equal(migration.name, "AddPopupNotices1796688000010");
  await migration.up(runner);

  const upSql = statements.join("\n");
  assert.match(upSql, /CREATE TABLE IF NOT EXISTS popup_notice \(/);
  assert.match(upSql, /starts_at timestamptz NOT NULL/);
  assert.match(upSql, /ends_at timestamptz NOT NULL/);
  assert.match(upSql, /allow_hide_day boolean NOT NULL DEFAULT true/);
  assert.match(upSql, /allow_hide_week boolean NOT NULL DEFAULT true/);
  assert.match(upSql, /is_active boolean NOT NULL DEFAULT true/);
  assert.match(upSql, /priority integer NOT NULL DEFAULT 0/);
  assert.match(upSql, /thumbnail_url text/);
  assert.match(upSql, /CHECK \(ends_at > starts_at\)/);
  assert.match(upSql, /CHECK \(priority >= -1000 AND priority <= 1000\)/);
  assert.match(upSql, /CREATE TABLE IF NOT EXISTS popup_notice_dismissal \(/);
  assert.match(upSql, /notice_id uuid NOT NULL REFERENCES popup_notice\(id\) ON DELETE CASCADE/);
  assert.match(upSql, /user_id uuid NOT NULL REFERENCES users\(id\) ON DELETE CASCADE/);
  assert.match(upSql, /dismissed_until timestamptz/);
  assert.match(upSql, /CHECK \(mode IN \('once', 'day', 'week'\)\)/);
  assert.match(
    upSql,
    /CREATE UNIQUE INDEX IF NOT EXISTS uq_popup_notice_dismissal_notice_user ON popup_notice_dismissal \(notice_id, user_id\)/,
  );
  assert.equal(statements.length, 5);

  await migration.down(runner);
  assert.equal(statements.length, 7);
  assert.match(statements[5], /DROP TABLE IF EXISTS popup_notice_dismissal/);
  assert.match(statements[6], /DROP TABLE IF EXISTS popup_notice/);
});

test("어드민 공지 저장 라우트만 큰 본문 한도와 별도 요청 한도를 쓴다", () => {
  assert.equal(NOTICE_ADMIN_BODY_LIMIT_BYTES, 2 * 1024 * 1024);
  assert.equal(NOTICE_ADMIN_RATE_LIMIT, 30);

  assert.equal(isAdminNoticeBodyRequest("POST", "/api/admin/notices"), true);
  assert.equal(isAdminNoticeBodyRequest("PATCH", `/api/admin/notices/${randomUUID()}`), true);
  assert.equal(isAdminNoticeBodyRequest("PATCH", "/api/admin/notices/"), true);
  assert.equal(isAdminNoticeBodyRequest("DELETE", `/api/admin/notices/${randomUUID()}`), false);
  assert.equal(isAdminNoticeBodyRequest("GET", "/api/admin/notices"), false);
  assert.equal(isAdminNoticeBodyRequest("POST", "/api/admin/notices-x"), false);
  assert.equal(isAdminNoticeBodyRequest("POST", "/api/notices/abc/dismiss"), false);

  assert.equal(isAdminNoticeWriteRequest("POST", "/api/admin/notices"), true);
  assert.equal(isAdminNoticeWriteRequest("PATCH", `/api/admin/notices/${randomUUID()}`), true);
  assert.equal(isAdminNoticeWriteRequest("DELETE", `/api/admin/notices/${randomUUID()}`), true);
  assert.equal(isAdminNoticeWriteRequest("GET", "/api/admin/notices"), false);
  assert.equal(isAdminNoticeWriteRequest("POST", "/api/admin/notices/abc/dismiss"), false);

  assert.deepEqual(rateLimitPolicy("POST", "/api/admin/notices"), {
    bucket: "notice-admin",
    limit: NOTICE_ADMIN_RATE_LIMIT,
  });
  assert.deepEqual(rateLimitPolicy("PATCH", `/api/admin/notices/${randomUUID()}?x=1`), {
    bucket: "notice-admin",
    limit: NOTICE_ADMIN_RATE_LIMIT,
  });
  assert.deepEqual(rateLimitPolicy("DELETE", `/api/admin/notices/${randomUUID()}`), {
    bucket: "notice-admin",
    limit: NOTICE_ADMIN_RATE_LIMIT,
  });
  assert.deepEqual(rateLimitPolicy("GET", "/api/admin/notices"), {
    bucket: "api",
    limit: API_RATE_LIMIT,
  });
  assert.deepEqual(rateLimitPolicy("POST", "/api/notices/abc/dismiss"), {
    bucket: "api",
    limit: API_RATE_LIMIT,
  });
});
