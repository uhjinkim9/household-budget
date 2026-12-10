import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddDormancyReauthentication1796688000007 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status varchar(8) NOT NULL DEFAULT 'ACTIVE',
                        ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;
      UPDATE users SET account_status = 'DORMANT', session_version = 1
        WHERE dormant_at IS NOT NULL AND account_status = 'ACTIVE';
      ALTER TABLE users ADD CONSTRAINT chk_users_dormancy_state
        CHECK ((account_status = 'ACTIVE' AND dormant_at IS NULL)
            OR (account_status = 'DORMANT' AND dormant_at IS NOT NULL));
      ALTER TABLE oidc_login_attempts ADD COLUMN IF NOT EXISTS purpose varchar(10) NOT NULL DEFAULT 'login';
      ALTER TABLE oidc_login_attempts ADD CONSTRAINT chk_oidc_attempt_purpose
        CHECK (purpose IN ('login', 'reactivate'));
    `);
  }

  async down(runner: QueryRunner) {
    await runner.query(`
      ALTER TABLE oidc_login_attempts DROP CONSTRAINT chk_oidc_attempt_purpose, DROP COLUMN purpose;
      ALTER TABLE users DROP CONSTRAINT chk_users_dormancy_state, DROP COLUMN account_status, DROP COLUMN session_version;
    `);
  }
}
