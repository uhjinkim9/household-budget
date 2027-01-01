import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { PopupNoticeDismissal } from "../entities/popup-notice-dismissal.entity";
import { PopupNotice } from "../entities/popup-notice.entity";
import type {
  CreateNoticeInput,
  UpdateNoticeInput,
} from "./notice-input";
import {
  NOTICE_HIDE_DAY_MS,
  NOTICE_HIDE_WEEK_MS,
  checkNoticeCta,
  checkNoticePeriod,
  isDismissalActive,
  isNoticeInPeriod,
  type NoticeDismissMode,
} from "./notice-validation";

/** 일반 사용자에게 내려주는 팝업 공지. */
export type PopupNoticeView = {
  id: string;
  title: string;
  body: string;
  thumbnailUrl: string | null;
  startsAt: string;
  endsAt: string;
  allowHideDay: boolean;
  allowHideWeek: boolean;
  priority: number;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

/** 어드민 콘솔에서 보는 팝업 공지(활성 여부·시각 포함). */
export type AdminPopupNoticeView = PopupNoticeView & {
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type DismissNoticeResult = {
  noticeId: string;
  mode: NoticeDismissMode;
  /** null이면 영구히 다시 보지 않는다. */
  dismissedUntil: string | null;
};

function toView(entity: PopupNotice): PopupNoticeView {
  return {
    id: entity.id,
    title: entity.title,
    body: entity.body,
    thumbnailUrl: entity.thumbnailUrl ?? null,
    startsAt: entity.startsAt.toISOString(),
    endsAt: entity.endsAt.toISOString(),
    allowHideDay: entity.allowHideDay,
    allowHideWeek: entity.allowHideWeek,
    priority: entity.priority,
    ctaLabel: entity.ctaLabel ?? null,
    ctaUrl: entity.ctaUrl ?? null,
  };
}

function toAdminView(entity: PopupNotice): AdminPopupNoticeView {
  return {
    ...toView(entity),
    isActive: entity.isActive,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

function toDismissResult(entity: PopupNoticeDismissal): DismissNoticeResult {
  return {
    noticeId: entity.noticeId,
    mode: entity.mode,
    dismissedUntil: entity.dismissedUntil
      ? entity.dismissedUntil.toISOString()
      : null,
  };
}

/** 우선순위 내림차순, 같으면 최신 등록 순. */
function byPriority(a: PopupNotice, b: PopupNotice): number {
  return (
    b.priority - a.priority ||
    b.createdAt.getTime() - a.createdAt.getTime() ||
    b.id.localeCompare(a.id)
  );
}

@Injectable()
export class NoticesService {
  constructor(
    @InjectRepository(PopupNotice)
    private readonly notices: Repository<PopupNotice>,
    @InjectRepository(PopupNoticeDismissal)
    private readonly dismissals: Repository<PopupNoticeDismissal>,
  ) {}

  /**
   * 홈(/home)에 띄울 수 있는 공지 목록.
   * 활성(isActive)이고 노출 기간 안이며, 이 사용자가 영구히 닫지 않았고
   * 기간 숨김도 아직 끝나지 않은 공지만 우선순위 순으로 돌려준다.
   */
  async listActive(
    userId: string,
    now: Date = new Date(),
  ): Promise<PopupNoticeView[]> {
    const [rows, dismissals] = await Promise.all([
      this.notices.find({ where: { isActive: true } }),
      this.dismissals.find({ where: { userId } }),
    ]);
    const dismissedByNotice = new Map(
      dismissals.map((row) => [row.noticeId, row] as const),
    );
    return rows
      .filter((notice) => isNoticeInPeriod(notice, now))
      .filter((notice) => {
        const dismissal = dismissedByNotice.get(notice.id);
        return !dismissal || !isDismissalActive(dismissal, now);
      })
      .sort(byPriority)
      .map(toView);
  }

  /**
   * 공지 닫기.
   * - 일회용 공지(allowHideDay·allowHideWeek 모두 false): `once`만 허용, dismissedUntil=NULL(영구).
   * - 기간 숨김을 허용한 공지: `day`(24시간) / `week`(7일)만 허용.
   *   체크박스 없이 닫기만 누른 경우는 서버에 남기지 않고 화면에서만 닫는다(웹에서 처리).
   */
  async dismiss(
    userId: string,
    noticeId: string,
    mode: NoticeDismissMode,
    now: Date = new Date(),
  ): Promise<DismissNoticeResult> {
    const notice = await this.notices.findOne({ where: { id: noticeId } });
    if (!notice) throw new NotFoundException("공지를 찾을 수 없어요.");

    const oneTime = !notice.allowHideDay && !notice.allowHideWeek;
    let dismissedUntil: Date | null;
    if (mode === "once") {
      if (!oneTime)
        throw new BadRequestException(
          "일회용 공지에서만 닫기만으로 다시 보지 않게 할 수 있어요. 숨김 기간을 선택해 주세요.",
        );
      dismissedUntil = null;
    } else if (mode === "day") {
      if (!notice.allowHideDay)
        throw new BadRequestException(
          "이 공지에는 '하루 동안 보지 않기' 옵션이 없어요.",
        );
      dismissedUntil = new Date(now.getTime() + NOTICE_HIDE_DAY_MS);
    } else if (mode === "week") {
      if (!notice.allowHideWeek)
        throw new BadRequestException(
          "이 공지에는 '일주일 동안 보지 않기' 옵션이 없어요.",
        );
      dismissedUntil = new Date(now.getTime() + NOTICE_HIDE_WEEK_MS);
    } else {
      throw new BadRequestException("닫기 방식이 올바르지 않아요.");
    }

    const existing = await this.dismissals.findOne({
      where: { noticeId, userId },
    });
    if (existing && existing.dismissedUntil === null) {
      // 이미 영구히 닫은 공지는 더 짧은 숨김 기간으로 덮어쓰지 않는다.
      return toDismissResult(existing);
    }
    const row = existing ?? this.dismissals.create({ noticeId, userId });
    row.mode = mode;
    row.dismissedUntil = dismissedUntil;
    row.dismissedAt = now;
    const saved = await this.dismissals.save(row);
    return toDismissResult(saved);
  }

  /** 어드민 목록: 기간·활성 여부와 무관하게 모든 공지를 우선순위 순으로. */
  async listAll(): Promise<AdminPopupNoticeView[]> {
    const rows = await this.notices.find();
    return [...rows].sort(byPriority).map(toAdminView);
  }

  async create(input: CreateNoticeInput): Promise<AdminPopupNoticeView> {
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    const periodError = checkNoticePeriod(startsAt, endsAt);
    if (periodError) throw new BadRequestException(periodError);
    const cta = checkNoticeCta(input.ctaLabel, input.ctaUrl);
    if (!cta.ok) throw new BadRequestException(cta.message);

    const entity = this.notices.create({
      title: input.title,
      body: input.body,
      thumbnailUrl: input.thumbnailUrl,
      startsAt,
      endsAt,
      allowHideDay: input.allowHideDay,
      allowHideWeek: input.allowHideWeek,
      isActive: input.isActive,
      priority: input.priority,
      ctaLabel: cta.ctaLabel,
      ctaUrl: cta.ctaUrl,
    });
    return toAdminView(await this.notices.save(entity));
  }

  async update(
    id: string,
    input: UpdateNoticeInput,
  ): Promise<AdminPopupNoticeView> {
    const notice = await this.notices.findOne({ where: { id } });
    if (!notice) throw new NotFoundException("공지를 찾을 수 없어요.");
    if (Object.keys(input).length === 0)
      throw new BadRequestException("변경할 항목이 없어요.");

    if (input.title !== undefined) notice.title = input.title;
    if (input.body !== undefined) notice.body = input.body;
    if (input.thumbnailUrl !== undefined)
      notice.thumbnailUrl = input.thumbnailUrl;
    if (input.startsAt !== undefined) notice.startsAt = new Date(input.startsAt);
    if (input.endsAt !== undefined) notice.endsAt = new Date(input.endsAt);
    if (input.allowHideDay !== undefined)
      notice.allowHideDay = input.allowHideDay;
    if (input.allowHideWeek !== undefined)
      notice.allowHideWeek = input.allowHideWeek;
    if (input.isActive !== undefined) notice.isActive = input.isActive;
    if (input.priority !== undefined) notice.priority = input.priority;

    // CTA는 한쪽만 바꾸더라도 기존 값과 합친 결과가 유효해야 한다.
    const cta = checkNoticeCta(
      input.ctaLabel !== undefined ? input.ctaLabel : notice.ctaLabel,
      input.ctaUrl !== undefined ? input.ctaUrl : notice.ctaUrl,
    );
    if (!cta.ok) throw new BadRequestException(cta.message);
    notice.ctaLabel = cta.ctaLabel;
    notice.ctaUrl = cta.ctaUrl;

    const periodError = checkNoticePeriod(notice.startsAt, notice.endsAt);
    if (periodError) throw new BadRequestException(periodError);

    return toAdminView(await this.notices.save(notice));
  }

  async remove(id: string): Promise<void> {
    const result = await this.notices.delete({ id });
    if (!result.affected) throw new NotFoundException("공지를 찾을 수 없어요.");
  }
}
