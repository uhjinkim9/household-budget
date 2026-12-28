const DEFAULT_DEVELOPMENT_WEB_URL = "http://localhost:3000";

/**
 * 공개 URL 환경변수를 해석한다.
 * 개발 환경에서는 로컬 기본값을 허용하지만, 프로덕션에서는 값이 비어 있을 때
 * localhost로 조용히 대체하지 않고 명시적으로 실패한다.
 */
export function resolvePublicUrl(
  envName: string,
  value: string | undefined,
  developmentFallback: string,
  isProduction: boolean = process.env.NODE_ENV === "production",
): string {
  const configured = value?.trim();
  if (configured) return configured;
  if (isProduction) {
    throw new Error(
      `프로덕션 환경에서는 ${envName} 환경변수가 반드시 설정되어야 합니다.`,
    );
  }
  return developmentFallback;
}

export function resolveWebUrl(
  value: string | undefined = process.env.WEB_URL,
  isProduction: boolean = process.env.NODE_ENV === "production",
): string {
  return resolvePublicUrl(
    "WEB_URL",
    value,
    DEFAULT_DEVELOPMENT_WEB_URL,
    isProduction,
  );
}
