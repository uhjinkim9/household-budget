import { UnauthorizedException } from "@nestjs/common";
import type { EntityManager } from "typeorm";
import { User } from "../entities/user.entity";

export function inactiveAccountError() {
  return new UnauthorizedException("휴면 상태이거나 사용할 수 없는 씀씀이표 계정입니다.");
}

export async function requireActiveUser(manager: EntityManager, id: string, lock = false) {
  const user = await manager.findOne(User, {
    where: { id },
    select: { id: true, email: true, name: true, dormantAt: true },
    ...(lock ? { lock: { mode: "pessimistic_write" } } : {}),
  });
  if (!user || user.dormantAt) throw inactiveAccountError();
  return user;
}
