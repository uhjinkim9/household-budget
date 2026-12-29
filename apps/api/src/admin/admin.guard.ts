import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { AdminAuthService, type AdminRequest } from "./admin-auth.service";

/**
 * 관리자 콘솔 API 보호.
 * - 앱 세션이 없으면 401(웹은 OIDC 로그인으로 보냄)
 * - 로그인은 했지만 mercury-admin 역할이 없으면 403
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly adminAuth: AdminAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    const access = await this.adminAuth.resolve(request);
    if (!access.authenticated) {
      throw new UnauthorizedException("로그인이 필요합니다.");
    }
    if (!access.admin) {
      throw new ForbiddenException({
        statusCode: 403,
        error: "Forbidden",
        message: "Mercury 관리자 권한이 있는 계정이 필요합니다.",
        email: access.principal.email,
      });
    }
    request.adminPrincipal = access.principal;
    request.adminAccessToken = access.accessToken;
    return true;
  }
}
