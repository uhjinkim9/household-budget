import { BadRequestException } from "@nestjs/common";
import {
  isAllowedCtaUrl,
  isAllowedThumbnailUrl,
  isNoticeTimestamp,
  NOTICE_BODY_MAX,
  NOTICE_CTA_LABEL_MAX,
  NOTICE_CTA_URL_MAX,
  NOTICE_DISMISS_MODES,
  NOTICE_PRIORITY_MAX,
  NOTICE_PRIORITY_MIN,
  NOTICE_THUMBNAIL_URL_MAX,
  NOTICE_TITLE_MAX,
  type NoticeDismissMode,
} from "./notice-validation";

/**
 * 팝업 공지 요청 본문 검증.
 * 프로젝트의 다른 관리자 API(admin-query.ts)처럼 본문을 직접 읽어 규칙을 확인한다.
 * 모르는 항목이 있으면 조용히 버리지 않고 400으로 거부한다.
 */

export type CreateNoticeInput = {
  title: string;
  body: string;
  thumbnailUrl: string | null;
  startsAt: string;
  endsAt: string;
  allowHideDay: boolean;
  allowHideWeek: boolean;
  isActive: boolean;
  priority: number;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

export type UpdateNoticeInput = Partial<CreateNoticeInput>;

type UnknownRecord = Record<string, unknown>;

const NOTICE_FIELDS = new Set<string>([
  "title",
  "body",
  "thumbnailUrl",
  "startsAt",
  "endsAt",
  "allowHideDay",
  "allowHideWeek",
  "isActive",
  "priority",
  "ctaLabel",
  "ctaUrl",
]);

function asRecord(value: unknown): UnknownRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new BadRequestException("요청 본문은 JSON 객체여야 해요.");
  return value as UnknownRecord;
}

function assertKnownFields(body: UnknownRecord, allowed: Set<string>) {
  for (const key of Object.keys(body)) {
    if (!allowed.has(key))
      throw new BadRequestException(`알 수 없는 항목이에요: ${key}`);
  }
}

function readTitle(value: unknown): string {
  if (typeof value !== "string")
    throw new BadRequestException("공지 제목을 입력해 주세요.");
  const title = value.trim();
  if (!title) throw new BadRequestException("공지 제목을 입력해 주세요.");
  if (title.length > NOTICE_TITLE_MAX)
    throw new BadRequestException(
      `공지 제목은 ${NOTICE_TITLE_MAX}자 이하로 입력해 주세요.`,
    );
  return title;
}

function readBody(value: unknown): string {
  if (typeof value !== "string")
    throw new BadRequestException("공지 본문을 입력해 주세요.");
  // 줄바꿈은 그대로 두고 앞뒤 공백(빈 줄)만 정리한다.
  const body = value.replace(/\r\n/g, "\n").trim();
  if (!body) throw new BadRequestException("공지 본문을 입력해 주세요.");
  if (body.length > NOTICE_BODY_MAX)
    throw new BadRequestException(
      `공지 본문은 ${NOTICE_BODY_MAX}자 이하로 입력해 주세요.`,
    );
  return body;
}

function readThumbnail(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (
    typeof value !== "string" ||
    value.length > NOTICE_THUMBNAIL_URL_MAX ||
    !isAllowedThumbnailUrl(value)
  )
    throw new BadRequestException(
      "썸네일은 https:// 이미지 주소 또는 500KB 이하의 png·jpeg·webp·gif 이미지만 쓸 수 있어요.",
    );
  return value;
}

function readTimestamp(value: unknown, label: string): string {
  if (!isNoticeTimestamp(value))
    throw new BadRequestException(
      `${label}은(는) 시간대가 포함된 ISO 8601 시각으로 입력해 주세요.`,
    );
  return value;
}

function readBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean")
    throw new BadRequestException(`${label}은(는) true 또는 false여야 해요.`);
  return value;
}

function readPriority(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < NOTICE_PRIORITY_MIN ||
    value > NOTICE_PRIORITY_MAX
  )
    throw new BadRequestException(
      `우선순위는 ${NOTICE_PRIORITY_MIN}~${NOTICE_PRIORITY_MAX} 사이 정수로 입력해 주세요.`,
    );
  return value;
}

function readCtaLabel(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string")
    throw new BadRequestException("CTA 라벨은 문자열로 입력해 주세요.");
  if (value.length > NOTICE_CTA_LABEL_MAX)
    throw new BadRequestException(
      `CTA 라벨은 ${NOTICE_CTA_LABEL_MAX}자 이하로 입력해 주세요.`,
    );
  return value;
}

function readCtaUrl(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string")
    throw new BadRequestException("CTA URL은 문자열로 입력해 주세요.");
  if (value.length > NOTICE_CTA_URL_MAX || !isAllowedCtaUrl(value))
    throw new BadRequestException(
      "CTA URL은 /로 시작하는 내부 경로 또는 https:// 주소만 쓸 수 있어요.",
    );
  return value;
}

/** 어드민 팝업 공지 생성 입력. */
export function parseCreateNotice(body: unknown): CreateNoticeInput {
  const record = asRecord(body);
  assertKnownFields(record, NOTICE_FIELDS);

  if (!("title" in record))
    throw new BadRequestException("공지 제목을 입력해 주세요.");
  if (!("body" in record))
    throw new BadRequestException("공지 본문을 입력해 주세요.");
  if (!("startsAt" in record))
    throw new BadRequestException("노출 시작 시각을 입력해 주세요.");
  if (!("endsAt" in record))
    throw new BadRequestException("노출 종료 시각을 입력해 주세요.");

  return {
    title: readTitle(record.title),
    body: readBody(record.body),
    thumbnailUrl: readThumbnail(record.thumbnailUrl),
    startsAt: readTimestamp(record.startsAt, "노출 시작 시각"),
    endsAt: readTimestamp(record.endsAt, "노출 종료 시각"),
    allowHideDay:
      record.allowHideDay === undefined
        ? true
        : readBoolean(record.allowHideDay, "하루 동안 보지 않기 옵션"),
    allowHideWeek:
      record.allowHideWeek === undefined
        ? true
        : readBoolean(record.allowHideWeek, "일주일 동안 보지 않기 옵션"),
    isActive:
      record.isActive === undefined
        ? true
        : readBoolean(record.isActive, "활성 여부"),
    priority:
      record.priority === undefined ? 0 : readPriority(record.priority),
    ctaLabel: readCtaLabel(record.ctaLabel),
    ctaUrl: readCtaUrl(record.ctaUrl),
  };
}

/**
 * 어드민 팝업 공지 수정 입력. 보낸 항목만 담아 돌려준다.
 * thumbnailUrl·ctaLabel·ctaUrl은 null을 보내면 지운다.
 */
export function parseUpdateNotice(body: unknown): UpdateNoticeInput {
  const record = asRecord(body);
  assertKnownFields(record, NOTICE_FIELDS);

  const input: UpdateNoticeInput = {};
  if (record.title !== undefined) input.title = readTitle(record.title);
  if (record.body !== undefined) input.body = readBody(record.body);
  if (record.thumbnailUrl !== undefined)
    input.thumbnailUrl = readThumbnail(record.thumbnailUrl);
  if (record.startsAt !== undefined)
    input.startsAt = readTimestamp(record.startsAt, "노출 시작 시각");
  if (record.endsAt !== undefined)
    input.endsAt = readTimestamp(record.endsAt, "노출 종료 시각");
  if (record.allowHideDay !== undefined)
    input.allowHideDay = readBoolean(
      record.allowHideDay,
      "하루 동안 보지 않기 옵션",
    );
  if (record.allowHideWeek !== undefined)
    input.allowHideWeek = readBoolean(
      record.allowHideWeek,
      "일주일 동안 보지 않기 옵션",
    );
  if (record.isActive !== undefined)
    input.isActive = readBoolean(record.isActive, "활성 여부");
  if (record.priority !== undefined)
    input.priority = readPriority(record.priority);
  if (record.ctaLabel !== undefined)
    input.ctaLabel = readCtaLabel(record.ctaLabel);
  if (record.ctaUrl !== undefined) input.ctaUrl = readCtaUrl(record.ctaUrl);
  return input;
}

/** 사용자가 팝업 공지를 닫는 방식(`once` | `day` | `week`). */
export function parseDismissNotice(body: unknown): NoticeDismissMode {
  const record = asRecord(body);
  assertKnownFields(record, new Set(["mode"]));
  const mode = record.mode;
  if (
    typeof mode !== "string" ||
    !(NOTICE_DISMISS_MODES as readonly string[]).includes(mode)
  )
    throw new BadRequestException("닫기 방식이 올바르지 않아요.");
  return mode as NoticeDismissMode;
}
