import type { MigrationInterface, QueryRunner } from "typeorm";

export class DropNotificationImportTables1796438400000
  implements MigrationInterface
{
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "notification_imports"');
    await queryRunner.query('DROP TABLE IF EXISTS "notification_import_devices"');
  }

  async down(): Promise<void> {
    throw new Error("Restore the notification import tables from a database backup.");
  }
}
