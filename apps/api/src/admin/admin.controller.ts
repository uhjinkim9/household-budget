import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { AdminRequest } from "./admin-auth.service";
import { AdminGuard } from "./admin.guard";
import {
  parseAccessCursor,
  parseActiveMinutes,
  parseActivityDate,
  parseAdminDays,
  parseAfterCursor,
  parseInactiveAccountDelete,
} from "./admin-query";
import { AdminService } from "./admin.service";

/**
 * 씀씀이표 관리자 콘솔 API.
 * 기존 Curation Space(/monitoring/v1)는 호환을 위해 유지하고, 이 경로는
 * Keycloak 관리자(mercury-admin)의 앱 세션으로만 접근한다.
 */
@Controller("admin")
@UseGuards(AdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get("me")
  @Header("Cache-Control", "no-store")
  me(@Req() request: AdminRequest) {
    return { admin: true, ...request.adminPrincipal };
  }

  /** 최근 N일(KST) 사용자 활성도(전체 통합 계정·활성 사용자·일별 신규/활성). */
  @Get("metrics/activity")
  @Header("Cache-Control", "no-store")
  activity(@Query("days") days?: string) {
    return this.admin.activity(parseAdminDays(days, { max: 90 }));
  }

  /**
   * 가입한 통합 계정 목록.
   * date(YYYY-MM-DD, KST)를 주면 그날 활성으로 집계된 계정만 반환한다.
   */
  @Get("metrics/accounts")
  @Header("Cache-Control", "no-store")
  accounts(@Query("after") after?: string, @Query("date") date?: string) {
    return this.admin.accounts(
      parseAfterCursor(after, 255),
      parseActivityDate(date),
    );
  }

  /** 최근 접속 기록(로그인·앱 진입). */
  @Get("metrics/access")
  @Header("Cache-Control", "no-store")
  accessLogs(@Query("after") after?: string) {
    return this.admin.accessLogs(parseAccessCursor(after));
  }

  /** N일 이상 미접속 계정과 씀씀이표 휴면 상태. */
  @Get("metrics/inactive")
  @Header("Cache-Control", "no-store")
  inactive(@Query("days") days?: string, @Query("after") after?: string) {
    return this.admin.inactiveAccounts(
      parseAdminDays(days, { max: 365 }),
      parseAfterCursor(after, 512),
    );
  }

  /**
   * 30일 이상 미접속 계정 영구 삭제.
   * 관리자 헤더와 확인 이메일이 일치할 때만 실행하며, 서버가 비활성 기간과
   * 소유한 가계가 없는지 한 번 더 검증한다.
   */
  @Post("metrics/inactive/delete")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  deleteInactiveAccount(
    @Headers("x-mercury-admin-action") action: string | undefined,
    @Body() body: unknown,
  ) {
    const { id, email } = parseInactiveAccountDelete(action, body);
    return this.admin.deleteInactiveAccount(id, email);
  }

  /** Mercury Identity의 최근 활동 집계(앱별·시간대). */
  @Get("presence/summary")
  @Header("Cache-Control", "no-store")
  presence(
    @Req() request: AdminRequest,
    @Query("activeWithinMinutes") minutes?: string,
  ) {
    return this.admin.presenceSummary(
      request.adminAccessToken!,
      parseActiveMinutes(minutes),
    );
  }
}
