import type { EntityManager } from "typeorm";

// Called in the same transaction as the successful user-initiated write.
export async function recordActivity(manager: EntityManager, userId: string, at?: Date) {
  await manager.query(
    `INSERT INTO mercury_usage_activity (activity_date, mercury_subject)
     SELECT (COALESCE($2::timestamptz, statement_timestamp()) AT TIME ZONE 'Asia/Seoul')::date,
            mercury_subject
     FROM user_identity_links
     WHERE user_id = $1 AND status = 'LINKED' AND linked_at IS NOT NULL
     ON CONFLICT (activity_date, mercury_subject) DO NOTHING`,
    [userId, at ?? null],
  );
}
