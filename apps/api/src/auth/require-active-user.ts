import { UnauthorizedException } from "@nestjs/common";
import type { EntityManager } from "typeorm";
import { User } from "../entities/user.entity";

export function inactiveAccountError() {
  return new UnauthorizedException("사용할 수 없는 씀씀이표 계정입니다.");
}

export class DormantAccountException extends UnauthorizedException {
  constructor() {
    super({ statusCode: 401, code: "ACCOUNT_DORMANT", message: "휴면 상태인 씀씀이표 계정입니다." });
  }
}

export async function requireActiveUser(manager: EntityManager, id: string, lock = false) {
  const user = await manager.findOne(User, {
    where: { id },
    select: { id: true, email: true, name: true, accountStatus: true, sessionVersion: true },
    ...(lock ? { lock: { mode: "pessimistic_write" } } : {}),
  });
  if (!user) throw inactiveAccountError();
  if (user.accountStatus === "DORMANT") throw new DormantAccountException();
  return user;
}
