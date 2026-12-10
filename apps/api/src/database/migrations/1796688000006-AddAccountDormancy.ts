import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddAccountDormancy1796688000006 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query("LOCK TABLE user_access_logs IN SHARE ROW EXCLUSIVE MODE");
    await runner.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS dormant_at timestamptz,
        ADD COLUMN IF NOT EXISTS last_accessed_at timestamptz
    `);
    await runner.query(`
      UPDATE users u SET last_accessed_at = latest.occurred_at
      FROM (
        SELECT user_id, MAX(occurred_at) AS occurred_at
        FROM user_access_logs WHERE event_type IN ('LOGIN', 'APP_OPEN')
        GROUP BY user_id
      ) latest
      WHERE u.id = latest.user_id
        AND (u.last_accessed_at IS NULL OR u.last_accessed_at < latest.occurred_at)
    `);
    await runner.query(`
      CREATE INDEX IF NOT EXISTS idx_users_dormancy_candidates ON users (last_accessed_at, id)
      WHERE dormant_at IS NULL AND last_accessed_at IS NOT NULL
    `);
    await runner.query(`
      CREATE FUNCTION record_account_last_access() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.event_type NOT IN ('LOGIN', 'APP_OPEN') THEN
          RETURN NEW;
        END IF;
        UPDATE users
        SET last_accessed_at = GREATEST(last_accessed_at, NEW.occurred_at)
        WHERE id = NEW.user_id AND dormant_at IS NULL;
        IF NOT FOUND THEN RETURN NULL; END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER track_account_last_access
      BEFORE INSERT ON user_access_logs
      FOR EACH ROW EXECUTE FUNCTION record_account_last_access()
    `);
  }

  async down(runner: QueryRunner) {
    await runner.query("DROP TRIGGER track_account_last_access ON user_access_logs");
    await runner.query("DROP FUNCTION record_account_last_access()");
    await runner.query("DROP INDEX IF EXISTS idx_users_dormancy_candidates");
    await runner.query("ALTER TABLE users DROP COLUMN dormant_at, DROP COLUMN last_accessed_at");
  }
}
