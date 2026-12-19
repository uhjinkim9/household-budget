import type { MigrationInterface, QueryRunner } from "typeorm";

export class OptionalLoanSchedule1796688000009 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`ALTER TABLE loans
      ALTER COLUMN maturity_date DROP NOT NULL,
      ALTER COLUMN payment_day DROP NOT NULL`);
  }

  async down(runner: QueryRunner) {
    await runner.query(`ALTER TABLE loans
      ALTER COLUMN maturity_date SET NOT NULL,
      ALTER COLUMN payment_day SET NOT NULL`);
  }
}
