import { createHash, timingSafeEqual } from "node:crypto";
import { Controller, Headers, HttpCode, Post, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AccountDormancyService } from "./account-dormancy.service";

@Controller("internal/dormancy")
export class AccountDormancyController {
  constructor(private readonly config: ConfigService, private readonly dormancy: AccountDormancyService) {}

  @Post("run")
  @HttpCode(200)
  async run(@Headers("x-internal-cron-token") supplied?: string) {
    const expected = this.config.get<string>("INTERNAL_CRON_TOKEN");
    if (!expected?.trim()) throw new ServiceUnavailableException();
    const digest = (value: string) => createHash("sha256").update(value).digest();
    if (typeof supplied !== "string" || !timingSafeEqual(digest(expected), digest(supplied))) {
      throw new UnauthorizedException();
    }
    if (this.config.get("DORMANCY_ENABLED") !== "true") return { enabled: false, transitioned: 0 };
    return { enabled: true, transitioned: await this.dormancy.transitionInactiveAccounts(new Date()) };
  }
}
