import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsHexColor,
  IsEnum,
  IsOptional,
  IsString,
  MinLength,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { PaymentMethodType } from "../entities/payment-method.entity";
import { AuthUser } from "../auth/auth-user.decorator";
import { WorkspaceService } from "./workspace.service";
import { WorkspaceRole } from "../entities/workspace.entity";
class NameDto {
  @IsString() @MinLength(2) name!: string;
}
class CodeDto {
  @IsString() code!: string;
}
class CategoryDto {
  @IsString() @MinLength(1) @MaxLength(50) name!: string;
  @IsHexColor() color!: string;
}
class InitialPaymentMethodDto {
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsEnum(PaymentMethodType) type!: PaymentMethodType;
}
class CreateWorkspaceDto extends NameDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100)
  @ValidateNested({ each: true }) @Type(() => CategoryDto)
  categories?: CategoryDto[];

  @IsOptional() @IsArray() @ArrayMaxSize(100)
  @ValidateNested({ each: true }) @Type(() => InitialPaymentMethodDto)
  paymentMethods?: InitialPaymentMethodDto[];
}
class UpdateCategoryDto {
  @IsOptional() @IsString() @MinLength(1) name?: string;
  @IsOptional() @IsHexColor() color?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class MemberRoleDto {
  @IsEnum(WorkspaceRole) role!: WorkspaceRole;
}
@UseGuards(AuthGuard("jwt"))
@Controller("workspaces")
export class WorkspaceController {
  constructor(private s: WorkspaceService) {}
  @Get() list(@AuthUser() u: { id: string }) {
    return this.s.list(u.id);
  }
  @Get("creation-defaults") creationDefaults() {
    return this.s.creationDefaults();
  }
  @Post() create(@AuthUser() u: { id: string }, @Body() d: CreateWorkspaceDto) {
    return this.s.create(u.id, d.name, d.categories ?? undefined, d.paymentMethods ?? undefined);
  }
  @Post("join") join(@AuthUser() u: { id: string }, @Body() d: CodeDto) {
    return this.s.join(u.id, d.code);
  }
  @Get(":id/settings") settings(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
  ) {
    return this.s.settings(u.id, id);
  }
  @Get(":id/members") members(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
  ) {
    return this.s.listMembers(u.id, id);
  }
  @Get(":id/categories") categories(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
  ) {
    return this.s.listCategories(u.id, id);
  }
  @Patch(":id") update(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
    @Body() d: NameDto,
  ) {
    return this.s.update(u.id, id, d.name);
  }
  @Delete(":id") remove(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
  ) {
    return this.s.remove(u.id, id);
  }
  @Delete(":id/members/:memberId") removeMember(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
    @Param("memberId") memberId: string,
  ) {
    return this.s.removeMember(u.id, id, memberId);
  }
  @Patch(":id/members/:memberId/role") updateMemberRole(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
    @Param("memberId") memberId: string,
    @Body() d: MemberRoleDto,
  ) {
    return this.s.updateMemberRole(u.id, id, memberId, d.role);
  }

  @Post(":id/members/:memberId/transfer-ownership")
  transferOwnership(
    @AuthUser() user: { id: string },
    @Param("id") id: string,
    @Param("memberId") memberId: string,
  ) {
    return this.s.transferOwnership(user.id, id, memberId);
  }
  @Post(":id/categories") addCategory(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
    @Body() d: CategoryDto,
  ) {
    return this.s.addCategory(u.id, id, d.name, d.color);
  }
  @Patch(":id/categories/:categoryId") updateCategory(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
    @Param("categoryId") categoryId: string,
    @Body() d: UpdateCategoryDto,
  ) {
    return this.s.updateCategory(u.id, id, categoryId, d);
  }
  @Delete(":id/categories/:categoryId") removeCategory(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
    @Param("categoryId") categoryId: string,
  ) {
    return this.s.removeCategory(u.id, id, categoryId);
  }
  @Post(":id/invites") invite(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
  ) {
    return this.s.invite(u.id, id);
  }
  @Get(":id/invites") listInvites(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
  ) {
    return this.s.listInvites(u.id, id);
  }
  @Delete(":id/invites/:inviteId") revokeInvite(
    @AuthUser() u: { id: string },
    @Param("id") id: string,
    @Param("inviteId") inviteId: string,
  ) {
    return this.s.revokeInvite(u.id, id, inviteId);
  }
}
