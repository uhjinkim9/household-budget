import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, Repository } from "typeorm";
import { randomBytes } from "crypto";
import {
  Workspace,
  WorkspaceInvite,
  WorkspaceMember,
  WorkspaceRole,
} from "../entities/workspace.entity";
import { WorkspaceCategory } from "../entities/workspace-category.entity";
import { recordActivity } from "../monitoring/record-activity";
import { PaymentMethod, PaymentMethodType } from "../entities/payment-method.entity";
import { DailyNote } from "../entities/daily-note.entity";
import { DiscordWebhook } from "../entities/discord-webhook.entity";
import { CardPaymentNotification } from "../entities/card-payment-notification.entity";
import { FixedExpenseNotification } from "../entities/fixed-expense-notification.entity";
import { requireActiveUser } from "../auth/require-active-user";
const DEFAULT_CATEGORIES = [
  ["식비", "#e49758"],
  ["교통", "#607cb2"],
  ["주거", "#8a6bb1"],
  ["생활", "#43836a"],
  ["구독", "#d6a32f"],
  ["저축", "#368b92"],
  ["기타", "#8b948e"],
];
@Injectable()
export class WorkspaceService {
  constructor(
    @InjectRepository(Workspace) private w: Repository<Workspace>,
    @InjectRepository(WorkspaceMember) private m: Repository<WorkspaceMember>,
    @InjectRepository(WorkspaceInvite) private i: Repository<WorkspaceInvite>,
    @InjectRepository(WorkspaceCategory)
    private c: Repository<WorkspaceCategory>,
    private db: DataSource,
  ) {}
  async list(userId: string) {
    return this.w
      .createQueryBuilder("w")
      .innerJoin(
        WorkspaceMember,
        "m",
        "m.workspace_id=w.id AND m.user_id=:userId",
        { userId },
      )
      .select([
        "w.id AS id",
        "w.name AS name",
        'w.created_by AS "createdBy"',
        'w.created_at AS "createdAt"',
        "m.role AS role",
      ])
      .orderBy("w.created_at", "ASC")
      .getRawMany();
  }
  creationDefaults() {
    return DEFAULT_CATEGORIES.map(([name, color]) => ({ name, color }));
  }
  async create(
    userId: string,
    name: string,
    categories = this.creationDefaults(),
    paymentMethods: { name: string; type: PaymentMethodType }[] = [
      { name: "현금", type: PaymentMethodType.CASH },
      { name: "이체", type: PaymentMethodType.BANK_ACCOUNT },
    ],
  ) {
    name = name.trim();
    const names = categories.map((category) => category.name.trim());
    if (name.length < 2 || name.length > 100) {
      throw new BadRequestException("가계 이름은 2~100자로 입력해주세요.");
    }
    if (!names.length || names.some((value) => !value) || new Set(names).size !== names.length) {
      throw new BadRequestException("카테고리 이름을 비워 두거나 중복해서 입력할 수 없어요.");
    }
    if (paymentMethods.some((method) => !method.name.trim())) {
      throw new BadRequestException("결제 수단 이름을 입력해주세요.");
    }
    return this.db.transaction(async (em) => {
      const w = await em.save(
        Workspace,
        em.create(Workspace, { name, createdBy: userId }),
      );
      await em.save(
        WorkspaceMember,
        em.create(WorkspaceMember, {
          workspaceId: w.id,
          userId,
          role: WorkspaceRole.OWNER,
        }),
      );
      await em.save(
        WorkspaceCategory,
        categories.map(({ color }, index) =>
          em.create(WorkspaceCategory, {
            workspaceId: w.id,
            name: names[index],
            color,
            sortOrder: index,
          }),
        ),
      );
      await em.save(PaymentMethod, paymentMethods.map(({ name, type }) =>
        em.create(PaymentMethod, { workspaceId: w.id, name: name.trim(), type }),
      ));
      await recordActivity(em, userId);
      return { ...w, role: WorkspaceRole.OWNER };
    });
  }
  async settings(userId: string, id: string) {
    await this.assertOwner(userId, id);
    const workspace = await this.w.findOneBy({ id });
    if (!workspace) throw new NotFoundException();
    const members = await this.listMemberRows(id);
    const categories = await this.c.find({
      where: { workspaceId: id },
      order: { sortOrder: "ASC", createdAt: "ASC" },
    });
    return { workspace, members, categories };
  }
  async listMembers(userId: string, workspaceId: string) {
    const access = await this.m.findOneBy({ userId, workspaceId });
    if (!access || access.role === WorkspaceRole.VIEWER)
      throw new ForbiddenException(
        "가계 구성원 목록은 가계 관리자와 편집 권한이 있는 구성원만 볼 수 있습니다.",
      );
    return this.listMemberRows(workspaceId);
  }
  private listMemberRows(workspaceId: string) {
    return this.m
      .createQueryBuilder("m")
      .innerJoin("users", "u", "u.id=m.user_id")
      .where("m.workspace_id=:id", { id: workspaceId })
      .select([
        "m.id AS id",
        'm.user_id AS "userId"',
        "m.role AS role",
        'm.joined_at AS "joinedAt"',
        "u.name AS name",
        "u.email AS email",
        'u.profile_image_url AS "profileImageUrl"',
      ])
      .orderBy("m.joined_at", "ASC")
      .getRawMany();
  }
  async listCategories(userId: string, workspaceId: string) {
    await this.assertMember(userId, workspaceId);
    return this.c.find({
      where: { workspaceId, isActive: true },
      order: { sortOrder: "ASC", createdAt: "ASC" },
    });
  }
  async update(userId: string, id: string, name: string) {
    await this.assertOwner(userId, id);
    const workspace = await this.w.findOneBy({ id });
    if (!workspace) throw new NotFoundException();
    await this.w.update(id, { name: name.trim() });
    return this.w.findOneByOrFail({ id });
  }
  async remove(userId: string, id: string) {
    await this.db.transaction(async (em) => {
      const workspace = await em.findOne(Workspace, { where: { id }, lock: { mode: "pessimistic_write" } });
      if (!workspace || !await em.existsBy(WorkspaceMember, { userId, workspaceId: id, role: WorkspaceRole.OWNER }))
        throw new NotFoundException();
      await em.query(
        "UPDATE transactions SET savings_plan_id = NULL WHERE workspace_id = $1 AND savings_plan_id IS NOT NULL",
        [id],
      );
      await em.delete(FixedExpenseNotification, { workspaceId: id });
      await em.delete(CardPaymentNotification, { workspaceId: id });
      await em.delete(DailyNote, { workspaceId: id });
      await em.delete(DiscordWebhook, { workspaceId: id });
      await em.delete(WorkspaceCategory, { workspaceId: id });
      await em.delete(WorkspaceInvite, { workspaceId: id });
      await em.delete(WorkspaceMember, { workspaceId: id });
      await em.delete(Workspace, { id });
    });
    return { id };
  }

  async transferOwnership(userId: string, workspaceId: string, memberId: string) {
    await this.assertOwner(userId, workspaceId);
    return this.db.transaction(async (em) => {
      const target = await em.findOneBy(WorkspaceMember, { id: memberId, workspaceId });
      if (!target || target.userId === userId) throw new BadRequestException("이전할 구성원을 선택해 주세요.");
      for (const id of [userId, target.userId].sort()) await requireActiveUser(em, id, true);
      const workspace = await em.findOne(Workspace, {
        where: { id: workspaceId }, lock: { mode: "pessimistic_write" },
      });
      const [owner, recipient] = await Promise.all([
        em.findOne(WorkspaceMember, {
          where: { userId, workspaceId, role: WorkspaceRole.OWNER }, lock: { mode: "pessimistic_write" },
        }),
        em.findOne(WorkspaceMember, {
          where: { id: memberId, workspaceId, userId: target.userId }, lock: { mode: "pessimistic_write" },
        }),
      ]);
      if (!workspace || workspace.createdBy !== userId || !owner || recipient?.role !== WorkspaceRole.MEMBER)
        throw new BadRequestException("현재 소유자는 구성원에게만 소유권을 이전할 수 있어요.");
      await em.update(Workspace, workspaceId, { createdBy: recipient.userId });
      await em.update(WorkspaceMember, owner.id, { role: WorkspaceRole.MEMBER });
      await em.update(WorkspaceMember, recipient.id, { role: WorkspaceRole.OWNER });
      return { id: workspaceId };
    });
  }
  async removeMember(userId: string, workspaceId: string, memberId: string) {
    await this.assertOwner(userId, workspaceId);
    const target = await this.m.findOneBy({ id: memberId, workspaceId });
    if (!target) throw new NotFoundException();
    if (target.role === WorkspaceRole.OWNER)
      throw new BadRequestException("가계 소유자는 삭제할 수 없습니다.");
    const result = await this.m.delete({ id: target.id, role: target.role });
    if (!result.affected) throw new BadRequestException("구성원 권한이 변경되었어요.");
    return { id: memberId };
  }
  async updateMemberRole(
    userId: string,
    workspaceId: string,
    memberId: string,
    role: WorkspaceRole,
  ) {
    await this.assertOwner(userId, workspaceId);
    const target = await this.m.findOneBy({ id: memberId, workspaceId });
    if (!target) throw new NotFoundException();
    if (target.role === WorkspaceRole.OWNER)
      throw new BadRequestException("가계 소유자의 권한은 변경할 수 없습니다.");
    if (![WorkspaceRole.MEMBER, WorkspaceRole.VIEWER].includes(role))
      throw new BadRequestException(
        "구성원 또는 조회자 권한만 지정할 수 있습니다.",
      );
    const result = await this.m.update({ id: target.id, role: target.role }, { role });
    if (!result.affected) throw new BadRequestException("구성원 권한이 변경되었어요.");
    return { ...target, role };
  }
  async addCategory(
    userId: string,
    workspaceId: string,
    name: string,
    color: string,
  ) {
    await this.assertOwner(userId, workspaceId);
    const count = await this.c.countBy({ workspaceId });
    return this.db.transaction(async (manager) => {
      const category = await manager.save(this.c.create({
        workspaceId,
        name: name.trim(),
        color,
        sortOrder: count,
      }));
      await recordActivity(manager, userId, category.createdAt);
      return category;
    });
  }
  async updateCategory(
    userId: string,
    workspaceId: string,
    id: string,
    data: { name?: string; color?: string; isActive?: boolean },
  ) {
    await this.assertOwner(userId, workspaceId);
    const category = await this.c.findOneBy({ id, workspaceId });
    if (!category) throw new NotFoundException();
    if (data.name !== undefined) category.name = data.name.trim();
    if (data.color !== undefined) category.color = data.color;
    if (data.isActive !== undefined) category.isActive = data.isActive;
    return this.db.transaction(async (manager) => {
      const saved = await manager.save(category);
      await recordActivity(manager, userId);
      return saved;
    });
  }
  async removeCategory(userId: string, workspaceId: string, id: string) {
    await this.assertOwner(userId, workspaceId);
    const category = await this.c.findOneBy({ id, workspaceId });
    if (!category) throw new NotFoundException();
    await this.c.remove(category);
    return { id };
  }
  async invite(userId: string, workspaceId: string) {
    await this.assertOwner(userId, workspaceId);
    return this.i.save(
      this.i.create({
        workspaceId,
        createdBy: userId,
        inviteCode: randomBytes(5).toString("hex").toUpperCase(),
      }),
    );
  }
  async listInvites(userId: string, workspaceId: string) {
    await this.assertOwner(userId, workspaceId);
    return this.i.find({
      where: { workspaceId },
      order: { createdAt: "DESC" },
    });
  }
  async revokeInvite(userId: string, workspaceId: string, inviteId: string) {
    await this.assertOwner(userId, workspaceId);
    const invite = await this.i.findOneBy({ id: inviteId, workspaceId });
    if (!invite) throw new NotFoundException();
    invite.isActive = false;
    await this.i.save(invite);
    return { id: inviteId };
  }
  async join(userId: string, code: string) {
    return this.db.transaction(async (em) => {
      const invite = await em.findOneBy(WorkspaceInvite, {
        inviteCode: code.trim().toUpperCase(), isActive: true,
      });
      if (!invite) throw new BadRequestException("유효하지 않은 초대 코드입니다.");
      const workspace = await em.findOne(Workspace, {
        where: { id: invite.workspaceId }, lock: { mode: "pessimistic_write" },
      });
      if (!workspace) throw new BadRequestException("유효하지 않은 초대 코드입니다.");
      const currentInvite = await em.findOne(WorkspaceInvite, {
        where: { id: invite.id, isActive: true }, lock: { mode: "pessimistic_write" },
      });
      if (!currentInvite || (currentInvite.expiresAt && currentInvite.expiresAt < new Date()) ||
        (currentInvite.maxUses !== null && currentInvite.usedCount >= currentInvite.maxUses))
        throw new BadRequestException("유효하지 않은 초대 코드입니다.");
      await em.createQueryBuilder().insert().into(WorkspaceMember)
        .values({ workspaceId: workspace.id, userId, role: WorkspaceRole.MEMBER }).orIgnore().execute();
      await em.increment(WorkspaceInvite, { id: invite.id }, "usedCount", 1);
      return workspace;
    });
  }
  private async assertMember(userId: string, workspaceId: string) {
    if (!(await this.m.findOneBy({ userId, workspaceId })))
      throw new NotFoundException();
  }
  private async assertOwner(userId: string, workspaceId: string) {
    const member = await this.m.findOneBy({ userId, workspaceId });
    if (!member || member.role !== WorkspaceRole.OWNER)
      throw new BadRequestException("가계 소유자만 변경할 수 있습니다.");
  }
}
