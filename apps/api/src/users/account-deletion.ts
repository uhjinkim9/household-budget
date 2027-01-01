import { UnauthorizedException } from "@nestjs/common";
import type { EntityManager } from "typeorm";

export interface AccountDeletionResult {
  deletedWorkspaces: number;
  transferredWorkspaces: number;
  leftWorkspaces: number;
}

interface WorkspaceRow {
  id: string;
  createdBy: string;
}

interface MembershipRow {
  id: string;
  userId: string;
  role: string;
}

/**
 * 단독 구성원만 남은 가계부의 모든 데이터를 삭제한다.
 *
 * workspace_id를 참조하는 테이블 가운데 DB FK(ON DELETE CASCADE)가 있는 것은
 * savings_plans·loans(loan_payments)·transactions(transaction_food_items)뿐이고
 * 나머지는 FK가 없으므로 아래 순서로 명시적으로 정리한다.
 * - transactions.savings_plan_id 는 savings_plans 를 복합 FK로 참조하므로 먼저 NULL 처리한다.
 * - loan_payments 는 loans 보다 먼저 지우고, transaction_food_items 는 transactions 보다 먼저 지운다.
 */
async function deleteWorkspaceData(manager: EntityManager, workspaceId: string) {
  const statements = [
    "UPDATE transactions SET savings_plan_id = NULL WHERE workspace_id = $1 AND savings_plan_id IS NOT NULL",
    "DELETE FROM transaction_food_items WHERE transaction_id IN (SELECT id FROM transactions WHERE workspace_id = $1)",
    "DELETE FROM loan_payments WHERE loan_id IN (SELECT id FROM loans WHERE workspace_id = $1)",
    "DELETE FROM loans WHERE workspace_id = $1",
    "DELETE FROM transactions WHERE workspace_id = $1",
    "DELETE FROM savings_plans WHERE workspace_id = $1",
    "DELETE FROM payment_methods WHERE workspace_id = $1",
    "DELETE FROM daily_notes WHERE workspace_id = $1",
    "DELETE FROM discord_webhooks WHERE workspace_id = $1",
    "DELETE FROM card_payment_notification_logs WHERE workspace_id = $1",
    "DELETE FROM fixed_expense_notification_logs WHERE workspace_id = $1",
    "DELETE FROM food_expiration_notification_logs WHERE workspace_id = $1",
    "DELETE FROM workspace_categories WHERE workspace_id = $1",
    "DELETE FROM workspace_invites WHERE workspace_id = $1",
    "DELETE FROM workspace_members WHERE workspace_id = $1",
    "DELETE FROM workspaces WHERE id = $1",
  ];
  for (const sql of statements) {
    await manager.query(sql, [workspaceId]);
  }
}

/**
 * 씀씀이표 앱 계정(users)과 그 계정이 남긴 데이터를 호출자의 DB 트랜잭션 안에서 정리한다.
 *
 * 삭제 대상은 씀씀이표 앱 내부 계정과 가계부 데이터뿐이다. Mercury Lab 통합계정
 * (Keycloak)은 건드리지 않으므로 푸 다이어리 등 다른 서비스는 그대로 이용할 수 있다.
 *
 * 가계부 처리 원칙:
 * - 남은 구성원이 없는(단독 구성원) 가계부는 가계부와 그 데이터를 모두 삭제한다.
 * - 다른 구성원이 있는 공동 가계부는 탈퇴자의 멤버십만 정리하고, 가계부와 다른
 *   구성원의 기록은 보존한다. 탈퇴자가 소유자라면 남은 구성원 중 편집 가능한
 *   구성원(없으면 조회자)에게 소유권을 위임하고 workspaces.created_by(FK)를 옮긴다.
 *   탈퇴자가 만든 초대 코드는 더 이상 쓸 수 없도록 비활성화한다.
 */
export async function deleteHouseholdBudgetAccount(
  manager: EntityManager,
  userId: string,
): Promise<AccountDeletionResult> {
  // 다른 요청의 계정 변경·가계부 작업과 겹치지 않도록 사용자 행부터 잠근다.
  const users: { id: string; email: string }[] = await manager.query(
    "SELECT id, email FROM users WHERE id = $1 FOR UPDATE",
    [userId],
  );
  if (!users.length) {
    throw new UnauthorizedException("사용자 정보를 찾을 수 없습니다.");
  }

  const memberships: { workspaceId: string; role: string }[] =
    await manager.query(
      `SELECT workspace_id AS "workspaceId", upper(role::text) AS role
       FROM workspace_members
       WHERE user_id = $1
       FOR UPDATE`,
      [userId],
    );
  const created: { id: string }[] = await manager.query(
    "SELECT id FROM workspaces WHERE created_by = $1 FOR UPDATE",
    [userId],
  );
  const workspaceIds = [
    ...new Set([
      ...memberships.map((membership) => membership.workspaceId),
      ...created.map((workspace) => workspace.id),
    ]),
  ];
  const workspaces: WorkspaceRow[] = workspaceIds.length
    ? await manager.query(
        `SELECT id, created_by AS "createdBy"
         FROM workspaces
         WHERE id = ANY($1::uuid[])
         ORDER BY id
         FOR UPDATE`,
        [workspaceIds],
      )
    : [];

  let deletedWorkspaces = 0;
  let transferredWorkspaces = 0;
  let leftWorkspaces = 0;

  for (const workspace of workspaces) {
    const myRole = memberships.find(
      (membership) => membership.workspaceId === workspace.id,
    )?.role;
    const others: MembershipRow[] = await manager.query(
      `SELECT id, user_id AS "userId", upper(role::text) AS role
       FROM workspace_members
       WHERE workspace_id = $1 AND user_id <> $2
       ORDER BY joined_at ASC, id ASC
       FOR UPDATE`,
      [workspace.id, userId],
    );

    if (!others.length) {
      await deleteWorkspaceData(manager, workspace.id);
      deletedWorkspaces += 1;
      continue;
    }

    let owner = others.find((member) => member.role === "OWNER");
    let promoted = false;
    if (!owner) {
      // 편집 가능한 구성원을 우선하고, 없으면 조회자를 소유자로 올린다.
      const recipient =
        others.find((member) => member.role === "MEMBER") ??
        others.find((member) => member.role === "VIEWER") ??
        others[0];
      await manager.query(
        "UPDATE workspace_members SET role = 'OWNER' WHERE id = $1 AND workspace_id = $2",
        [recipient.id, workspace.id],
      );
      owner = { ...recipient, role: "OWNER" };
      promoted = true;
    }
    // workspaces.created_by 는 users 를 참조하는 FK라서 탈퇴자를 가리키는 값을 남길 수 없다.
    if (workspace.createdBy === userId || (promoted && myRole === "OWNER")) {
      await manager.query("UPDATE workspaces SET created_by = $2 WHERE id = $1", [
        workspace.id,
        owner.userId,
      ]);
    }
    // 탈퇴자가 만든 활성 초대 코드로 다른 사람이 계속 참여하지 못하게 막는다.
    await manager.query(
      `UPDATE workspace_invites
       SET is_active = false
       WHERE workspace_id = $1 AND created_by = $2 AND is_active = true`,
      [workspace.id, userId],
    );
    await manager.query(
      "DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2",
      [workspace.id, userId],
    );
    if (promoted) transferredWorkspaces += 1;
    if (myRole) leftWorkspaces += 1;
  }

  // 계정에 딸린 세션·활동 기록·중앙 계정 연결을 정리한 뒤 마지막에 사용자 행을 지운다.
  const accountStatements: { sql: string; params: unknown[] }[] = [
    {
      sql: "DELETE FROM refresh_sessions WHERE user_id = $1",
      params: [userId],
    },
    {
      sql: "DELETE FROM oidc_sessions WHERE user_id = $1",
      params: [userId],
    },
    {
      sql: "DELETE FROM user_access_logs WHERE user_id = $1",
      params: [userId],
    },
    {
      // 팝업 공지 닫기 기록도 계정(users.id) 기준으로 남으므로 함께 지운다.
      sql: "DELETE FROM popup_notice_dismissal WHERE user_id = $1",
      params: [userId],
    },
    {
      sql: `DELETE FROM mercury_usage_activity
            WHERE mercury_subject IN (
              SELECT mercury_subject FROM user_identity_links WHERE user_id = $1
            )`,
      params: [userId],
    },
    {
      // user_identity_links.user_id 는 ON DELETE RESTRICT 이므로 사용자보다 먼저 지운다.
      sql: "DELETE FROM user_identity_links WHERE user_id = $1",
      params: [userId],
    },
    {
      sql: "DELETE FROM users WHERE id = $1",
      params: [userId],
    },
  ];
  for (const statement of accountStatements) {
    await manager.query(statement.sql, statement.params);
  }

  return { deletedWorkspaces, transferredWorkspaces, leftWorkspaces };
}
