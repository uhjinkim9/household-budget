import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * 홈(/home) 팝업 공지와 사용자별 닫기 기록.
 * - popup_notice: 어드민이 관리하는 공지(기간·숨김 옵션·활성·우선순위·CTA·썸네일).
 * - popup_notice_dismissal: 계정별 닫기 기록. dismissed_until이 NULL이면 영구 닫기(일회용 공지).
 */
export class AddPopupNotices1796688000010 implements MigrationInterface {
  name = "AddPopupNotices1796688000010";

  async up(runner: QueryRunner) {
    await runner.query(`CREATE TABLE IF NOT EXISTS popup_notice (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title varchar(100) NOT NULL,
      body text NOT NULL,
      thumbnail_url text,
      starts_at timestamptz NOT NULL,
      ends_at timestamptz NOT NULL,
      allow_hide_day boolean NOT NULL DEFAULT true,
      allow_hide_week boolean NOT NULL DEFAULT true,
      is_active boolean NOT NULL DEFAULT true,
      priority integer NOT NULL DEFAULT 0,
      cta_label varchar(30),
      cta_url varchar(1024),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_popup_notice_period CHECK (ends_at > starts_at),
      CONSTRAINT ck_popup_notice_priority CHECK (priority >= -1000 AND priority <= 1000)
    )`);
    await runner.query(
      "CREATE INDEX IF NOT EXISTS idx_popup_notice_active ON popup_notice (is_active, priority DESC, created_at DESC)",
    );
    await runner.query(`CREATE TABLE IF NOT EXISTS popup_notice_dismissal (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      notice_id uuid NOT NULL REFERENCES popup_notice(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mode varchar(10) NOT NULL,
      dismissed_until timestamptz,
      dismissed_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_popup_notice_dismissal_mode CHECK (mode IN ('once', 'day', 'week'))
    )`);
    await runner.query(
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_popup_notice_dismissal_notice_user ON popup_notice_dismissal (notice_id, user_id)",
    );
    await runner.query(
      "CREATE INDEX IF NOT EXISTS idx_popup_notice_dismissal_user ON popup_notice_dismissal (user_id)",
    );
  }

  async down(runner: QueryRunner) {
    await runner.query("DROP TABLE IF EXISTS popup_notice_dismissal");
    await runner.query("DROP TABLE IF EXISTS popup_notice");
  }
}
