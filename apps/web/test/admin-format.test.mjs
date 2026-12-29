import assert from "node:assert/strict";
import test from "node:test";
import {
  accessEventLabel,
  accountStatusLabel,
  formatAdminDate,
  formatAdminDateTime,
  serviceLabel,
} from "../.test-dist/adminFormat.js";

test("admin lists label account status and access events in Korean", () => {
  assert.equal(accountStatusLabel("DORMANT"), "휴면");
  assert.equal(accountStatusLabel("ACTIVE"), "활성");
  assert.equal(accountStatusLabel("UNKNOWN"), "미확인");
  assert.equal(accountStatusLabel(null), "미확인");

  assert.equal(accessEventLabel("login"), "로그인");
  assert.equal(accessEventLabel("LOGIN"), "로그인");
  assert.equal(accessEventLabel("access"), "앱 접속");
  assert.equal(accessEventLabel("APP_OPEN"), "앱 접속");
});

test("presence service codes use the product names", () => {
  assert.equal(serviceLabel("household-budget"), "씀씀이표");
  assert.equal(serviceLabel("poo-diary"), "푸 다이어리");
  assert.equal(serviceLabel("curation"), "큐레이션");
  assert.equal(serviceLabel("new-service"), "new-service");
});

test("admin timestamps render in Korea time and fall back when missing", () => {
  const value = "2026-12-29T04:00:00.000Z";
  const expected = new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "Asia/Seoul",
  }).format(new Date(value));
  assert.equal(formatAdminDateTime(value), expected);
  assert.equal(formatAdminDateTime(null), "기록 없음");
  assert.equal(formatAdminDateTime("not-a-date"), "기록 없음");
  assert.equal(formatAdminDateTime(null, "접속 기록 없음"), "접속 기록 없음");

  const signup = "2026-01-02T15:30:00.000Z"; // KST로는 1월 3일
  assert.match(formatAdminDate(signup), /2026/);
  assert.equal(formatAdminDate(null), "미확인");
});
