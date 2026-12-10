import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddBusinessDayRollover1796688000005 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query("ALTER TABLE transactions ADD COLUMN IF NOT EXISTS roll_to_business_day boolean NOT NULL DEFAULT false");
    await runner.query("ALTER TABLE savings_plans ADD COLUMN IF NOT EXISTS roll_to_business_day boolean NOT NULL DEFAULT false");
    await runner.query("ALTER TABLE payment_methods ADD COLUMN IF NOT EXISTS roll_to_business_day boolean NOT NULL DEFAULT true");
  }

  async down(runner: QueryRunner) {
    for (const table of ["transactions", "savings_plans", "payment_methods"]) {
      await runner.query(`ALTER TABLE ${table} DROP COLUMN roll_to_business_day`);
    }
  }
}
