import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateUserAccessLogs1796688000002 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      CREATE TABLE user_access_logs (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        event_type varchar(16) NOT NULL CHECK (event_type IN ('LOGIN', 'APP_OPEN')),
        occurred_at timestamptz NOT NULL DEFAULT statement_timestamp()
      )
    `);
    await runner.query(`
      CREATE INDEX idx_user_access_logs_user_time
      ON user_access_logs (user_id, occurred_at DESC)
    `);
  }

  async down(runner: QueryRunner) {
    await runner.query("DROP TABLE user_access_logs");
  }
}
