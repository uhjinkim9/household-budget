import { CanActivate, ExecutionContext, Injectable, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, timingSafeEqual } from "node:crypto";

@Injectable()
export class MonitoringGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const key = this.config.get<string>("MERCURY_CURATION_MONITORING_API_KEY");
    if (!key?.trim()) throw new ServiceUnavailableException("Monitoring unavailable");
    const supplied = context.switchToHttp().getRequest().headers["x-mercury-curation-key"];
    if (typeof supplied !== "string" || !supplied) throw new UnauthorizedException();

    const digest = (value: string) => createHash("sha256").update(value).digest();
    if (!timingSafeEqual(digest(key), digest(supplied))) throw new UnauthorizedException();
    return true;
  }
}
