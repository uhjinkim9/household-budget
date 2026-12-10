import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class FeedbackService {
  constructor(private readonly config: ConfigService) {}

  async submit(user: { id: string; email: string }, message: string) {
    const configuredUrl = this.config.get<string>("DEVELOPER_DISCORD_WEBHOOK_URL")?.trim();
    if (!configuredUrl) {
      throw new ServiceUnavailableException("개발자 문의 채널이 아직 설정되지 않았어요.");
    }

    let webhook: URL;
    try {
      webhook = new URL(configuredUrl);
      if (webhook.protocol !== "https:" || webhook.port || webhook.username || webhook.password ||
          !/^(?:(?:canary|ptb)\.)?discord\.com$|^discordapp\.com$/.test(webhook.hostname) ||
          !/^\/api\/webhooks\/\d+\/[\w-]+\/?$/.test(webhook.pathname)) {
        throw new Error();
      }
    } catch {
      throw new ServiceUnavailableException("개발자 문의 채널 설정을 확인해 주세요.");
    }

    const content = [
      "🛠️ **개발자 요청**",
      "앱: **씀씀이표**",
      `작성자 이메일: ${user.email}`,
      `요청자 ID: \`${user.id}\``,
      "",
      message,
    ].join("\n");

    try {
      const response = await fetch(webhook, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          allowed_mentions: { parse: [] },
        }),
      });
      if (!response.ok) throw new Error();
    } catch {
      throw new ServiceUnavailableException("문의를 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
    }

    return { sent: true };
  }
}
