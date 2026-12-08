import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddRecurringDeletionScopes1796688000003 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`ALTER TABLE transactions
      ADD COLUMN IF NOT EXISTS recurrence_stop_date date,
      ADD COLUMN IF NOT EXISTS recurrence_exceptions text[] NOT NULL DEFAULT '{}'`);
  }

  async down(runner: QueryRunner) {
    await runner.query("ALTER TABLE transactions DROP COLUMN recurrence_stop_date, DROP COLUMN recurrence_exceptions");
  }
}
