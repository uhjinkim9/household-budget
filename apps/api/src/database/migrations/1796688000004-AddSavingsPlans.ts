import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddSavingsPlans1796688000004 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`CREATE TABLE savings_plans (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      name varchar(100) NOT NULL,
      bank varchar(100) NOT NULL,
      monthly_amount integer NOT NULL CHECK (monthly_amount > 0),
      transfer_day integer NOT NULL CHECK (transfer_day BETWEEN 1 AND 31),
      start_date date NOT NULL,
      term_years integer NOT NULL CHECK (term_years BETWEEN 1 AND 50),
      UNIQUE (workspace_id, id)
    )`);
    await runner.query(`ALTER TABLE transactions ADD COLUMN IF NOT EXISTS savings_plan_id uuid,
      ADD CONSTRAINT fk_transactions_savings_plan FOREIGN KEY (workspace_id, savings_plan_id)
      REFERENCES savings_plans (workspace_id, id)`);
    await runner.query(`CREATE INDEX idx_transactions_savings_plan ON transactions
      (workspace_id, savings_plan_id, date) WHERE savings_plan_id IS NOT NULL`);
  }

  async down(runner: QueryRunner) {
    await runner.query("ALTER TABLE transactions DROP COLUMN savings_plan_id");
    await runner.query("DROP TABLE savings_plans");
  }
}
