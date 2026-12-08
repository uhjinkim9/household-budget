import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateMercuryUsageActivity1796688000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`CREATE TABLE mercury_usage_activity (
      activity_date date NOT NULL,
      mercury_subject varchar(255) NOT NULL,
      PRIMARY KEY (activity_date, mercury_subject)
    )`);
  }

  async down(runner: QueryRunner) {
    await runner.query("DROP TABLE mercury_usage_activity");
  }
}
