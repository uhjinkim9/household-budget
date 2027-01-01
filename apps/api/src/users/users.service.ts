import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, Repository } from "typeorm";
import * as bcrypt from "bcrypt";
import { User } from "../entities/user.entity";
import {
  deleteHouseholdBudgetAccount,
  type AccountDeletionResult,
} from "./account-deletion";

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private users: Repository<User>,
    private readonly db: DataSource,
  ) {}

  async me(id: string) {
    const user = await this.users.findOneBy({ id });
    if (!user) throw new NotFoundException();
    return this.publicUser(user);
  }

  async update(
    id: string,
    data: {
      name?: string;
      profileImageUrl?: string | null;
      currentPassword?: string;
      newPassword?: string;
    },
  ) {
    const user = await this.users
      .createQueryBuilder("u")
      .addSelect("u.passwordHash")
      .where("u.id=:id", { id })
      .getOne();
    if (!user) throw new NotFoundException();
    if (data.newPassword) {
      if (
        !data.currentPassword ||
        !user.passwordHash ||
        !(await bcrypt.compare(data.currentPassword, user.passwordHash))
      )
        throw new BadRequestException("현재 비밀번호가 올바르지 않습니다.");
      user.passwordHash = await bcrypt.hash(data.newPassword, 12);
    }
    if (data.name !== undefined) user.name = data.name.trim();
    if (data.profileImageUrl !== undefined)
      user.profileImageUrl = data.profileImageUrl;
    await this.users.save(user);
    return this.publicUser(user);
  }

  async deleteAccount(id: string): Promise<AccountDeletionResult> {
    return this.db.transaction((manager) =>
      deleteHouseholdBudgetAccount(manager, id),
    );
  }

  private publicUser(user: User) {
    const name = user.name?.trim() || user.email.split("@")[0] || "사용자";
    return {
      id: user.id,
      email: user.email,
      name,
      profileImageUrl: user.profileImageUrl,
      provider: user.provider,
    };
  }
}
