import { Column, Entity, Index, PrimaryGeneratedColumn } from "typeorm";
import type { NoticeDismissMode } from "../notices/notice-validation";

/**
 * 사용자가 팝업 공지를 닫은 기록.
 * 기기(브라우저)가 아니라 로그인 계정(users.id)에 저장하므로
 * 기기를 바꿔도 일회용 공지는 다시 뜨지 않고 숨김 기간도 유지된다.
 */
@Entity({ name: "popup_notice_dismissal", comment: "계정별 팝업 공지 닫기 기록" })
@Index("uq_popup_notice_dismissal_notice_user", ["noticeId", "userId"], {
  unique: true,
})
export class PopupNoticeDismissal {
  @PrimaryGeneratedColumn("uuid", { comment: "닫기 기록 식별자" })
  id!: string;

  @Column({
    name: "notice_id",
    type: "uuid",
    comment: "닫은 팝업 공지 식별자",
  })
  noticeId!: string;

  @Column({ name: "user_id", type: "uuid", comment: "닫은 사용자 식별자" })
  userId!: string;

  /** 어떤 방식으로 닫았는지 감사용으로 남긴다. */
  @Column({ type: "varchar", length: 10, comment: "닫기 방식" })
  mode!: NoticeDismissMode;

  /** NULL이면 영구 닫기(일회용 공지). 값이 있으면 그 시각까지 숨긴다. */
  @Column({
    name: "dismissed_until",
    type: "timestamptz",
    nullable: true,
    comment: "숨김 종료 시각(NULL이면 영구 닫기)",
  })
  dismissedUntil!: Date | null;

  @Column({
    name: "dismissed_at",
    type: "timestamptz",
    comment: "닫은 시각",
  })
  dismissedAt!: Date;
}
