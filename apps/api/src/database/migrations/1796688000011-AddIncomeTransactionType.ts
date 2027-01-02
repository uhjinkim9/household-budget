import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * 거래 유형에 수입(INCOME)을 추가합니다.
 * - 기존 transactions 행은 변경하지 않고 enum 값만 추가합니다.
 * - PostgreSQL은 enum 값을 삭제할 수 없으므로 down은 아무것도 하지 않습니다.
 */
export class AddIncomeTransactionType1796688000011 implements MigrationInterface {
  name = "AddIncomeTransactionType1796688000011";

  async up(runner: QueryRunner) {
    await runner.query(
      `ALTER TYPE "public"."transactions_type_enum" ADD VALUE IF NOT EXISTS 'INCOME'`,
    );
  }

  async down() {
    // INCOME 값이 이미 저장된 행이 있을 수 있어 되돌리지 않습니다.
  }
}
