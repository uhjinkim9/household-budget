import { Column, Entity, Index, PrimaryGeneratedColumn } from "typeorm";
import { TimestampEntity } from "./base.entity";

/**
 * 홈(/home)에 띄우는 팝업 공지.
 * 썸네일은 별도 저장소 없이 https URL 또는 검증을 통과한 data URL을 그대로 보관한다.
 */
@Entity({ name: "popup_notice", comment: "홈 팝업 공지" })
@Index("idx_popup_notice_active", ["isActive", "priority"])
export class PopupNotice extends TimestampEntity {
  @PrimaryGeneratedColumn("uuid", { comment: "팝업 공지 식별자" })
  id!: string;

  @Column({ type: "varchar", length: 100, comment: "공지 제목" })
  title!: string;

  /** 줄바꿈을 그대로 유지해 표시한다. HTML로 해석하지 않는다. */
  @Column({ type: "text", comment: "공지 본문" })
  body!: string;

  /** https:// 이미지 주소 또는 500KB 이하 image/png|jpeg|webp|gif data URL. */
  @Column({
    name: "thumbnail_url",
    type: "text",
    nullable: true,
    comment: "공지 썸네일 이미지 주소 또는 data URL",
  })
  thumbnailUrl!: string | null;

  @Column({ name: "starts_at", type: "timestamptz", comment: "노출 시작 시각" })
  startsAt!: Date;

  @Column({ name: "ends_at", type: "timestamptz", comment: "노출 종료 시각" })
  endsAt!: Date;

  /** '하루 동안 보지 않기' 선택 박스를 보여줄지. */
  @Column({
    name: "allow_hide_day",
    type: "boolean",
    default: true,
    comment: "하루 동안 보지 않기 옵션 허용",
  })
  allowHideDay!: boolean;

  /** '일주일 동안 보지 않기' 선택 박스를 보여줄지. */
  @Column({
    name: "allow_hide_week",
    type: "boolean",
    default: true,
    comment: "일주일 동안 보지 않기 옵션 허용",
  })
  allowHideWeek!: boolean;

  /** 꺼두면 기간 안이라도 홈에 뜨지 않는다(임시 내리기·임시 저장). */
  @Column({
    name: "is_active",
    type: "boolean",
    default: true,
    comment: "노출 활성 여부",
  })
  isActive!: boolean;

  /** 클수록 먼저 노출. 같으면 최신 등록 순. */
  @Column({
    type: "integer",
    default: 0,
    comment: "노출 우선순위(클수록 먼저)",
  })
  priority!: number;

  @Column({
    name: "cta_label",
    type: "varchar",
    length: 30,
    nullable: true,
    comment: "하단 버튼 라벨",
  })
  ctaLabel!: string | null;

  /** `/...` 내부 경로 또는 `https://...` 외부 링크. */
  @Column({
    name: "cta_url",
    type: "varchar",
    length: 1024,
    nullable: true,
    comment: "하단 버튼 이동 주소",
  })
  ctaUrl!: string | null;
}
