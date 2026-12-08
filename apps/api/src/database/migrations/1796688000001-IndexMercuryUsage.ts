import type { MigrationInterface, QueryRunner } from "typeorm";

export class IndexMercuryUsage1796688000001 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`CREATE INDEX idx_mercury_usage_first_sync
      ON user_identity_links (created_at) WHERE status = 'LINKED' AND linked_at IS NOT NULL`);
  }

  async down(runner: QueryRunner) {
    await runner.query("DROP INDEX idx_mercury_usage_first_sync");
  }
}
