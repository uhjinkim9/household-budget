import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import * as bcrypt from "bcrypt";
import { isUUID } from "class-validator";
import {
  createHash,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify as verifySignature,
} from "crypto";
import type { JsonWebKey as CryptoJsonWebKey } from "crypto";
import { DataSource, LessThan, Repository, type EntityManager } from "typeorm";
import { OidcLoginAttempt } from "../entities/oidc-login-attempt.entity";
import { OidcSession } from "../entities/oidc-session.entity";
import {
  DormantAccountException,
  requireActiveUser,
} from "./require-active-user";
import { hasMercuryAdminRole } from "./admin-role";
import { AuthService } from "./auth.service";
import { RefreshSession } from "../entities/refresh-session.entity";
import {
  IdentityLinkStatus,
  IdentityMigrationStatus,
  UserIdentityLink,
} from "../entities/user-identity-link.entity";
import { AuthProvider, User } from "../entities/user.entity";
import { WorkspaceMember } from "../entities/workspace.entity";
import { MercuryIdentityService } from "./mercury-identity.service";
import { OidcTokenCryptoService } from "./oidc-token-crypto.service";
import {
  createPkceChallenge,
  hasAudience,
  isAdminReturnUrl,
  safeAppReturnUrl,
} from "./oidc-security";

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  end_session_endpoint?: string;
}

export interface OidcClaims {
  sub: string;
  nbf?: number;
  iss: string;
  aud: string | string[];
  exp: number;
  nonce?: string;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  preferred_username?: string;
  realm_access?: { roles?: string[] };
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  id_token: string;
  expires_in: number;
  refresh_expires_in?: number;
}

type OidcJwk = CryptoJsonWebKey & { kid?: string };

@Injectable()
export class OidcService {
  private readonly issuer: string;
  private readonly clientId: string;
  private readonly redirectUri: string;
  private discoveryCache?: Discovery;
  private jwksCache?: { keys: OidcJwk[]; expiresAt: number };

  constructor(
    config: ConfigService,
    @InjectRepository(OidcLoginAttempt)
    private readonly attempts: Repository<OidcLoginAttempt>,
    @InjectRepository(OidcSession)
    private readonly sessions: Repository<OidcSession>,
    @InjectRepository(UserIdentityLink)
    private readonly links: Repository<UserIdentityLink>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly crypto: OidcTokenCryptoService,
    private readonly identity: MercuryIdentityService,
    private readonly auth: AuthService,
  ) {
    this.issuer = config.get<string>("OIDC_ISSUER", "").replace(/\/$/, "");
    this.clientId = config.get<string>(
      "OIDC_CLIENT_ID",
      "household-budget-web",
    );
    this.redirectUri = config.get<string>("OIDC_REDIRECT_URI", "");
  }

  async begin(
    returnUrl = "/home",
    screen: "login" | "register" = "login",
    purpose: OidcLoginAttempt["purpose"] = "login",
    forceLogin = false,
  ) {
    this.assertConfigured();
    await this.attempts.delete({ expiresAt: LessThan(new Date()) });
    const state = this.randomValue();
    const nonce = this.randomValue();
    const codeVerifier = this.randomValue(64);
    const attempt = await this.attempts.save(
      this.attempts.create({
        stateHash: this.hash(state),
        nonce,
        codeVerifier,
        returnUrl: safeAppReturnUrl(returnUrl),
        purpose,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      }),
    );
    const discovery = await this.discovery();
    const url =
      screen === "register"
        ? new URL(`${this.issuer}/protocol/openid-connect/registrations`)
        : new URL(discovery.authorization_endpoint);
    url.search = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: "code",
      scope: "openid profile email roles mercury-api-audience",
      state,
      nonce,
      code_challenge: createPkceChallenge(codeVerifier),
      code_challenge_method: "S256",
    }).toString();
    if (purpose === "reactivate") {
      url.searchParams.set("prompt", "login");
      url.searchParams.set("max_age", "0");
    } else if (forceLogin) {
      // 관리자 콘솔에서 일반 계정 세션을 관리자 계정으로 바꿀 때 Keycloak 로그인 화면을 강제한다.
      url.searchParams.set("prompt", "login");
    }
    return { attemptId: attempt.id, url: url.toString() };
  }

  async callback(attemptId: string, code: string, state: string) {
    this.assertConfigured();
    const attempt = await this.attempts.findOneBy({ id: attemptId });
    if (
      !attempt ||
      attempt.expiresAt.getTime() <= Date.now() ||
      !this.timingSafeEqual(attempt.stateHash, this.hash(state))
    ) {
      if (attempt) await this.attempts.delete(attempt.id);
      throw new BadRequestException(
        "OIDC state가 유효하지 않거나 로그인 시도가 만료되었습니다.",
      );
    }

    const tokens = await this.exchangeCode(code, attempt.codeVerifier);
    const idClaims = await this.verifyJwt(tokens.id_token, this.clientId);
    if (idClaims.nonce !== attempt.nonce) {
      await this.attempts.delete(attempt.id);
      throw new BadRequestException("OIDC nonce가 일치하지 않습니다.");
    }
    const accessClaims = await this.verifyJwt(
      tokens.access_token,
      "mercury-api",
    );
    if (accessClaims.sub !== idClaims.sub)
      throw new UnauthorizedException(
        "OIDC 토큰 사용자 식별자가 일치하지 않습니다.",
      );
    const roles = accessClaims.realm_access?.roles ?? [];
    if (
      !roles.some((role) => role === "mercury-user" || role === "mercury-admin")
    )
      throw new UnauthorizedException("Mercury 플랫폼 접근 권한이 없습니다.");

    const consumed = await this.attempts.delete(attempt.id);
    if (!consumed.affected) throw new BadRequestException("이미 사용된 로그인 요청입니다.");

    const link = await this.links.findOneBy({ mercurySubject: idClaims.sub });
    if (attempt.purpose === "reactivate") {
      const authTime = idClaims.auth_time;
      if (typeof authTime !== "number" || !Number.isInteger(authTime) ||
          authTime < Math.floor(attempt.createdAt.getTime() / 1000) - 5 ||
          authTime > Math.floor(Date.now() / 1000) + 60 ||
          link?.status !== IdentityLinkStatus.LINKED || !link.userId) {
        throw new UnauthorizedException("휴면 계정의 통합 로그인 재인증을 확인할 수 없습니다.");
      }
      const userId = link.userId;
      return this.dataSource.transaction(async (manager) => {
        const user = await manager.findOne(User, {
          where: { id: userId }, lock: { mode: "pessimistic_write" },
        });
        const currentLink = await manager.findOneBy(UserIdentityLink, {
          id: link.id, userId, mercurySubject: idClaims.sub, status: IdentityLinkStatus.LINKED,
        });
        if (!currentLink || !user) {
          throw new UnauthorizedException("통합 계정에 연결된 씀씀이표 계정을 찾을 수 없습니다.");
        }
        if (user.accountStatus === "DORMANT") {
          await manager.update(User, userId, { accountStatus: "ACTIVE", dormantAt: null });
        }
        const oidcSession = await this.storeSession(manager, tokens, idClaims.sub, userId);
        const appSession = await this.auth.issueForUser(userId, manager);
        return {
          kind: "reactivated" as const, userId, oidcSessionId: oidcSession.id,
          returnUrl: attempt.returnUrl, appSession,
        };
      });
    }
    const email = idClaims.email?.trim().toLowerCase() ?? null;
    // /admin으로 돌아가는 로그인이면서 검증된 mercury-admin이면, 로컬 가계부 계정
    // 연결(user_identity_links)이 충돌하거나 미완성 상태여도 관리자 전용 세션으로
    // 로그인을 허용한다. 로컬 계정 병합·이메일 소유권 규칙은 그대로 둔다.
    const allowAdminOnly =
      attempt.purpose === "login" &&
      isAdminReturnUrl(attempt.returnUrl) &&
      hasMercuryAdminRole(accessClaims);
    const preLink = await this.links.findOneBy({ mercurySubject: idClaims.sub });
    const preLinkedUserId = preLink?.status === IdentityLinkStatus.LINKED ? preLink.userId : null;
    const preExisting = !preLinkedUserId && email
      ? await this.users.findOneBy({ email })
      : null;
    const preLocalUserId = preLinkedUserId ?? preExisting?.id;
    if (preLocalUserId && !allowAdminOnly) {
      await requireActiveUser(this.dataSource.manager, preLocalUserId);
    }
    await this.identity.sync(tokens.access_token);

    const outcome = await this.completeLogin(
      tokens,
      idClaims,
      email,
      allowAdminOnly,
    );
    return { ...outcome, returnUrl: attempt.returnUrl };
  }

  /**
   * OIDC 로그인 결과를 로컬 사용자·연결 정보에 반영한다.
   * users.email, user_identity_links.mercury_subject, user_identity_links.user_id
   * 유니크 인덱스에 동시 로그인이 부딪히면 한 번 다시 해석한다.
   */
  private async completeLogin(
    tokens: TokenResponse,
    idClaims: OidcClaims,
    email: string | null,
    allowAdminOnly = false,
  ) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const outcome = await this.dataSource.transaction((manager) =>
          this.resolveLogin(manager, tokens, idClaims, email, allowAdminOnly),
        );
        // 로컬 계정 연결 대신 관리자 전용 세션으로 돌아가는 신호(null)거나
        // link-required로 끝나야 할 요청이면 관리자 세션만 발급한다.
        return outcome ?? (await this.issueAdminOnlySession(tokens, idClaims));
      } catch (error) {
        if (this.isUniqueViolation(error)) {
          if (attempt === 0) continue;
          if (allowAdminOnly)
            return this.issueAdminOnlySession(tokens, idClaims);
          throw new ConflictException(
            "계정 연결 정보가 동시에 변경되었습니다. 잠시 후 다시 로그인해 주세요.",
          );
        }
        if (
          allowAdminOnly &&
          (error instanceof ConflictException ||
            error instanceof DormantAccountException)
        ) {
          return this.issueAdminOnlySession(tokens, idClaims);
        }
        throw error;
      }
    }
  }

  /**
   * 로컬 가계부 계정과 연결하지 않는 관리자 콘솔 전용 OIDC 세션.
   * userId가 null이라 일반 앱 세션·API(/api/users/me 등)로는 쓸 수 없다.
   */
  private async issueAdminOnlySession(
    tokens: TokenResponse,
    idClaims: OidcClaims,
  ) {
    const oidcSession = await this.dataSource.transaction((manager) =>
      this.storeSession(manager, tokens, idClaims.sub, null),
    );
    return {
      kind: "admin-only" as const,
      mercurySubject: idClaims.sub,
      oidcSessionId: oidcSession.id,
    };
  }

  private isUniqueViolation(error: unknown) {
    if (!error || typeof error !== "object") return false;
    const candidate = error as { code?: unknown; driverError?: { code?: unknown } };
    return candidate.code === "23505" || candidate.driverError?.code === "23505";
  }

  private async resolveLogin(
    manager: EntityManager,
    tokens: TokenResponse,
    idClaims: OidcClaims,
    email: string | null,
    allowAdminOnly = false,
  ) {
    const subject = idClaims.sub;
    let subjectLink = await manager.findOneBy(UserIdentityLink, { mercurySubject: subject });
    if (subjectLink?.status === IdentityLinkStatus.LINKED && subjectLink.userId) {
      await requireActiveUser(manager, subjectLink.userId, true);
      const oidcSession = await this.storeSession(manager, tokens, subject, subjectLink.userId);
      return {
        kind: "authenticated" as const,
        userId: subjectLink.userId,
        oidcSessionId: oidcSession.id,
      };
    }

    const existing = email ? await manager.findOneBy(User, { email }) : null;
    if (existing) {
      await requireActiveUser(manager, existing.id, true);
      // 잠금을 잡은 뒤 다시 읽어 동시 콜백이 먼저 만든 연결을 반영한다.
      subjectLink = await manager.findOneBy(UserIdentityLink, { mercurySubject: subject });
      if (subjectLink?.status === IdentityLinkStatus.LINKED && subjectLink.userId) {
        await requireActiveUser(manager, subjectLink.userId, true);
        const oidcSession = await this.storeSession(manager, tokens, subject, subjectLink.userId);
        return {
          kind: "authenticated" as const,
          userId: subjectLink.userId,
          oidcSessionId: oidcSession.id,
        };
      }

      let pendingLink: UserIdentityLink | null = subjectLink ?? null;
      const occupied = await manager.findOneBy(UserIdentityLink, { userId: existing.id });
      if (occupied && occupied.id !== pendingLink?.id) {
        if (occupied.status === IdentityLinkStatus.LINKED) {
          const sameVerifiedEmail =
            idClaims.email_verified === true &&
            email !== null &&
            occupied.observedEmail?.trim().toLowerCase() === email;
          if (!sameVerifiedEmail) {
            // /admin 복귀 로그인의 mercury-admin은 로컬 가계부 계정을 바꾸지 않고
            // 관리자 전용 세션으로만 로그인한다.
            if (allowAdminOnly) return null;
            throw new ConflictException(
              "이미 다른 Mercury 계정에 연결된 씀씀이표 계정입니다. 기존에 연결된 Mercury 계정으로 로그인해 주세요.",
            );
          }
          // 기존 연결도 같은 이메일로 만들어졌고 현재 중앙 계정의 이메일도 검증됐다면,
          // Keycloak 계정이 다시 만들어져 sub가 바뀐것으로 보고 연결을 현재 sub로 옮긴다.
          // (이메일이 다른 계정으로 연결된 기존 회원은 위에서 차단한다.)
          if (pendingLink) await manager.delete(UserIdentityLink, pendingLink.id);
          await manager.delete(OidcSession, { userId: existing.id });
          occupied.mercurySubject = subject;
          occupied.observedEmail = email;
          occupied.lastError = null;
          await manager.save(UserIdentityLink, occupied);
          const oidcSession = await this.storeSession(manager, tokens, subject, existing.id);
          return {
            kind: "authenticated" as const,
            userId: existing.id,
            oidcSessionId: oidcSession.id,
          };
        }
        if (allowAdminOnly) return null;
        // 아직 소유권이 확인되지 않은 연결(PENDING·FAILED 등)만 현재 중앙 계정으로 다시 귀속한다.
        if (pendingLink) await manager.delete(UserIdentityLink, pendingLink.id);
        pendingLink = occupied;
      }
      // 같은 이메일의 로컬 계정이 있지만 연결이 없어 link-required가 될 요청도
      // 관리자 콘솔 복귀라면 로컬 연결 행을 만들지 않고 관리자 전용 세션으로 보낸다.
      if (allowAdminOnly) return null;
      pendingLink ??= manager.create(UserIdentityLink, { mercurySubject: subject });
      Object.assign(pendingLink, {
        mercurySubject: subject,
        userId: existing.id,
        observedEmail: email,
        status: IdentityLinkStatus.PENDING,
        migrationStatus: IdentityMigrationStatus.NOT_STARTED,
        linkedAt: null,
        migratedAt: null,
        lastError: null,
      });
      await manager.save(UserIdentityLink, pendingLink);
      const oidcSession = await this.storeSession(manager, tokens, subject, null);
      return {
        kind: "link-required" as const,
        oidcSessionId: oidcSession.id,
      };
    }

    if (!email || idClaims.email_verified !== true) {
      if (allowAdminOnly) return null;
      throw new BadRequestException(
        "검증된 이메일이 없는 중앙 계정은 신규 가입할 수 없습니다.",
      );
    }
    const user = await manager.save(
      User,
      manager.create(User, {
        email,
        name: idClaims.name?.trim() || email.split("@")[0],
        passwordHash: null,
        provider: AuthProvider.MERCURY_OIDC,
      }),
    );
    await manager.save(
      UserIdentityLink,
      manager.create(UserIdentityLink, {
        mercurySubject: subject,
        userId: user.id,
        observedEmail: email,
        status: IdentityLinkStatus.LINKED,
        migrationStatus: IdentityMigrationStatus.COMPLETED,
        linkedAt: new Date(),
        migratedAt: new Date(),
      }),
    );
    const oidcSession = await this.storeSession(manager, tokens, subject, user.id);
    return {
      kind: "authenticated" as const,
      userId: user.id,
      oidcSessionId: oidcSession.id,
    };
  }

  async linkExisting(oidcSessionId: string, password: string) {
    const session = await this.sessions.findOneBy({ id: oidcSessionId });
    if (
      !session ||
      (session.refreshExpiresAt &&
        session.refreshExpiresAt.getTime() <= Date.now())
    )
      throw new UnauthorizedException("OIDC 연결 세션이 만료되었습니다.");
    const link = await this.links.findOneBy({
      mercurySubject: session.mercurySubject,
    });
    if (!link?.userId)
      throw new BadRequestException("연결할 기존 계정이 없습니다.");
    if (link.status === IdentityLinkStatus.LINKED) {
      // 동시 제출 등으로 이미 연결이 끝난 경우에는 그 계정으로 로그인시킨다.
      await requireActiveUser(this.dataSource.manager, link.userId);
      return { userId: link.userId };
    }
    const occupied = await this.links.findOneBy({
      userId: link.userId,
      status: IdentityLinkStatus.LINKED,
    });
    if (occupied && occupied.mercurySubject !== link.mercurySubject)
      throw new ConflictException(
        "이미 다른 Mercury 계정에 연결된 회원입니다.",
      );
    const user = await this.users
      .createQueryBuilder("user")
      .addSelect("user.passwordHash")
      .where("user.id = :id", { id: link.userId })
      .getOne();
    if (
      !user?.passwordHash ||
      !(await bcrypt.compare(password, user.passwordHash))
    )
      throw new UnauthorizedException(
        "기존 계정 비밀번호가 올바르지 않습니다.",
      );

    let linkingStarted = false;
    try {
      await this.dataSource.transaction(async (manager) => {
        await requireActiveUser(manager, user.id, true);
        const current = await manager.findOneBy(UserIdentityLink, { id: link.id });
        if (
          !current ||
          current.userId !== user.id ||
          current.mercurySubject !== session.mercurySubject
        )
          throw new BadRequestException("연결할 기존 계정이 없습니다.");
        if (current.status === IdentityLinkStatus.LINKED) return;
        const other = await manager.findOneBy(UserIdentityLink, {
          userId: user.id,
          status: IdentityLinkStatus.LINKED,
        });
        if (other && other.id !== current.id)
          throw new ConflictException(
            "이미 다른 Mercury 계정에 연결된 회원입니다.",
          );
        linkingStarted = true;
        await this.identity.linkExistingAccount(session.mercurySubject, user.id, link.id);
        await manager.update(UserIdentityLink, link.id, {
          status: IdentityLinkStatus.LINKED,
          migrationStatus: IdentityMigrationStatus.COMPLETED,
          linkedAt: new Date(),
          migratedAt: new Date(),
          lastError: null,
        });
        await manager.update(OidcSession, session.id, { userId: user.id });
      });
      return { userId: user.id };
    } catch (error) {
      if (!linkingStarted) throw error;
      await this.links.update(link.id, {
        status: IdentityLinkStatus.FAILED,
        migrationStatus: IdentityMigrationStatus.FAILED,
        lastError:
          error instanceof Error
            ? error.message.slice(0, 500)
            : "계정 연결 실패",
      });
      throw error;
    }
  }

  async relinkExisting(
    currentUserId: string,
    oidcSessionId: string,
    email: string,
    password: string,
  ) {
    if (!isUUID(oidcSessionId))
      throw new UnauthorizedException("Mercury 로그인 세션이 필요합니다.");

    const session = await this.sessions.findOneBy({ id: oidcSessionId });
    if (!session || session.userId !== currentUserId)
      throw new UnauthorizedException("Mercury 로그인 세션이 일치하지 않습니다.");

    const link = await this.links.findOneBy({
      mercurySubject: session.mercurySubject,
    });
    if (
      !link ||
      link.status !== IdentityLinkStatus.LINKED ||
      link.userId !== currentUserId
    )
      throw new BadRequestException("현재 중앙 계정 연결 상태를 확인해주세요.");

    const currentUser = await this.users.findOneBy({ id: currentUserId });
    if (currentUser?.provider !== AuthProvider.MERCURY_OIDC)
      throw new BadRequestException("신규 통합 로그인 계정만 연결할 수 있습니다.");

    const membershipCount = await this.dataSource
      .getRepository(WorkspaceMember)
      .countBy({ userId: currentUserId });
    if (membershipCount > 0)
      throw new ConflictException(
        "새 계정에 가계 데이터가 생긴 후에는 자동 연결할 수 없습니다.",
      );

    const target = await this.users
      .createQueryBuilder("user")
      .addSelect("user.passwordHash")
      .where("LOWER(user.email) = :email", {
        email: email.trim().toLowerCase(),
      })
      .getOne();
    if (
      !target ||
      target.id === currentUserId ||
      !target.passwordHash ||
      !(await bcrypt.compare(password, target.passwordHash))
    )
      throw new UnauthorizedException(
        "기존 계정의 이메일 또는 비밀번호를 확인해주세요.",
      );

    const occupied = await this.links.findOneBy({ userId: target.id });
    if (occupied && occupied.mercurySubject !== link.mercurySubject)
      throw new ConflictException(
        "이미 다른 Mercury 계정에 연결된 회원입니다.",
      );

    await this.dataSource.transaction(async (manager) => {
      for (const id of [currentUserId, target.id].sort()) {
        await requireActiveUser(manager, id, true);
      }
      await this.identity.linkExistingAccount(session.mercurySubject, target.id, link.id);
      await manager.update(UserIdentityLink, link.id, {
        userId: target.id,
        observedEmail: link.observedEmail,
        status: IdentityLinkStatus.LINKED,
        migrationStatus: IdentityMigrationStatus.COMPLETED,
        linkedAt: new Date(),
        migratedAt: new Date(),
        lastError: null,
      });
      await manager.update(
        OidcSession,
        { mercurySubject: session.mercurySubject },
        { userId: target.id },
      );
      await manager.delete(RefreshSession, { userId: currentUserId });
      await manager.delete(User, { id: currentUserId });
    });

    return { userId: target.id };
  }

  async logoutUrl(oidcSessionId: string, postLogoutRedirectUri: string) {
    // Logout is idempotent: a missing, expired, or tampered session cookie must
    // not turn an otherwise successful local logout into a database error.
    if (!oidcSessionId || !isUUID(oidcSessionId)) {
      return postLogoutRedirectUri;
    }
    const session = await this.sessions.findOneBy({ id: oidcSessionId });
    if (!session) return postLogoutRedirectUri;
    const idToken = this.crypto.decrypt(session.idTokenEncrypted);
    await this.sessions.delete(session.id);
    const endpoint = (await this.discovery()).end_session_endpoint;
    if (!endpoint) return postLogoutRedirectUri;
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
      client_id: this.clientId,
      id_token_hint: idToken,
      post_logout_redirect_uri: postLogoutRedirectUri,
    }).toString();
    return url.toString();
  }

  /**
   * 씀씀이표 관리자 콘솔 접근에 쓸 Keycloak Access Token을 확인한다.
   * 로그인된 로컬 사용자의 최신 OIDC 세션에서 암호화된 Access Token을 꺼내
   * Keycloak JWKS(OIDC_ISSUER)로 서명·발급자·audience(mercury-api)·만료를
   * 검증한다. 만료가 임박했으면 Refresh Token으로 한 번 갱신한다.
   * 역할 판정은 호출한 쪽에서 realm_access.roles로 한다.
   */
  async adminAccess(userId: string): Promise<{
    mercurySubject: string;
    accessToken: string;
    claims: OidcClaims;
  } | null> {
    const session = await this.sessions.findOne({
      where: { userId },
      order: { createdAt: "DESC" },
    });
    if (!session) return null;
    return this.resolveAdminAccess(session);
  }

  /**
   * 로컬 사용자와 연결되지 않은 관리자 전용 OIDC 세션(userId = null)을 확인한다.
   * 로컬 계정에 연결된 세션은 앱 세션 경로로만 쓰도록 여기서는 받지 않는다.
   */
  async adminSessionAccess(
    oidcSessionId: string,
    expectedSubject: string,
  ): Promise<{
    mercurySubject: string;
    accessToken: string;
    claims: OidcClaims;
  } | null> {
    if (!isUUID(oidcSessionId)) return null;
    const session = await this.sessions.findOneBy({ id: oidcSessionId });
    if (
      !session ||
      session.userId !== null ||
      session.mercurySubject !== expectedSubject
    ) {
      return null;
    }
    return this.resolveAdminAccess(session);
  }

  private async resolveAdminAccess(session: OidcSession): Promise<{
    mercurySubject: string;
    accessToken: string;
    claims: OidcClaims;
  } | null> {
    let current = session;
    const verify = async (candidate: OidcSession) => {
      const accessToken = this.crypto.decrypt(candidate.accessTokenEncrypted);
      const claims = await this.verifyJwt(accessToken, "mercury-api");
      if (claims.sub !== candidate.mercurySubject) {
        throw new UnauthorizedException("OIDC 토큰 사용자 식별자가 일치하지 않습니다.");
      }
      return {
        mercurySubject: candidate.mercurySubject,
        accessToken,
        claims,
      };
    };
    if (current.expiresAt.getTime() <= Date.now() + 30_000) {
      try {
        current = await this.refreshSession(current);
      } catch {
        return null;
      }
    }
    try {
      return await verify(current);
    } catch {
      // 만료 직전이거나 방금 회전된 토큰이면 한 번만 다시 갱신해 본다.
      if (!current.refreshTokenEncrypted) return null;
      try {
        current = await this.refreshSession(current);
        return await verify(current);
      } catch {
        return null;
      }
    }
  }

  async presence(id: string, userId: string, timeZone: string) {
    if (!isUUID(id)) return;
    const session = await this.sessions.findOneBy({ id, userId });
    if (!session) return;
    const send = (current: OidcSession) =>
      this.identity.presence(this.crypto.decrypt(current.accessTokenEncrypted), timeZone);
    if (session.expiresAt.getTime() > Date.now() && (await send(session)) !== 401)
      return;
    await send(await this.refreshSession(session, true));
  }

  private readonly refreshing = new Map<string, Promise<OidcSession>>();

  private refreshSession(session: OidcSession, background = false) {
    const pending = this.refreshing.get(session.id);
    if (pending) return pending;
    const task = this.rotateSession(session, background).finally(() => {
      this.refreshing.delete(session.id);
    });
    this.refreshing.set(session.id, task);
    return task;
  }

  async ensureActive(oidcSessionId: string) {
    if (!oidcSessionId) return;
    if (!isUUID(oidcSessionId)) {
      throw new UnauthorizedException("Mercury 로그인 세션이 유효하지 않습니다.");
    }
    const session = await this.sessions.findOneBy({ id: oidcSessionId });
    if (!session)
      throw new UnauthorizedException(
        "Mercury 로그인 세션을 찾을 수 없습니다.",
      );
    if (session.userId) await requireActiveUser(this.dataSource.manager, session.userId);
    if (session.expiresAt.getTime() > Date.now() + 30_000) return;
    await this.refreshSession(session);
  }

  private async rotateSession(previous: OidcSession, background: boolean) {
    // Another request may have rotated the token while Identity returned a 401.
    const session = await this.sessions.findOneBy({ id: previous.id });
    if (!session || session.userId !== previous.userId)
      throw new UnauthorizedException("Mercury 로그인 세션을 찾을 수 없습니다.");
    if (session.accessTokenEncrypted !== previous.accessTokenEncrypted) return session;
    if (
      !session.refreshTokenEncrypted ||
      (session.refreshExpiresAt &&
        session.refreshExpiresAt.getTime() <= Date.now())
    ) {
      if (!background) await this.sessions.delete(session.id);
      throw new UnauthorizedException("Mercury 로그인 세션이 만료되었습니다.");
    }
    const response = await fetch((await this.discovery()).token_endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: this.clientId,
        refresh_token: this.crypto.decrypt(session.refreshTokenEncrypted),
      }),
    });
    if (!response.ok) {
      if (!background) await this.sessions.delete(session.id);
      throw new UnauthorizedException(
        "Mercury 계정이 만료되었거나 더 이상 사용할 수 없습니다.",
      );
    }
    const tokens = (await response.json()) as TokenResponse;
    const claims = await this.verifyJwt(tokens.access_token, "mercury-api");
    if (claims.sub !== session.mercurySubject)
      throw new UnauthorizedException(
        "Mercury 세션 사용자가 일치하지 않습니다.",
      );
    if (!background) await this.identity.sync(tokens.access_token);
    session.accessTokenEncrypted = this.crypto.encrypt(tokens.access_token);
    if (tokens.refresh_token)
      session.refreshTokenEncrypted = this.crypto.encrypt(tokens.refresh_token);
    if (tokens.id_token)
      session.idTokenEncrypted = this.crypto.encrypt(tokens.id_token);
    session.expiresAt = new Date(Date.now() + tokens.expires_in * 1000);
    if (tokens.refresh_expires_in)
      session.refreshExpiresAt = new Date(
        Date.now() + tokens.refresh_expires_in * 1000,
      );
    const updated = await this.sessions.update(session.id, {
      accessTokenEncrypted: session.accessTokenEncrypted,
      refreshTokenEncrypted: session.refreshTokenEncrypted,
      idTokenEncrypted: session.idTokenEncrypted,
      expiresAt: session.expiresAt,
      refreshExpiresAt: session.refreshExpiresAt,
    });
    if (!updated.affected)
      throw new UnauthorizedException("Mercury 로그인 세션을 찾을 수 없습니다.");
    return session;
  }

  private storeSession(manager: EntityManager, tokens: TokenResponse, subject: string, userId: string | null) {
    return manager.save(OidcSession, manager.create(OidcSession, {
        mercurySubject: subject,
        userId,
        accessTokenEncrypted: this.crypto.encrypt(tokens.access_token),
        refreshTokenEncrypted: tokens.refresh_token
          ? this.crypto.encrypt(tokens.refresh_token)
          : null,
        idTokenEncrypted: this.crypto.encrypt(tokens.id_token),
        expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
        refreshExpiresAt: tokens.refresh_expires_in
          ? new Date(Date.now() + tokens.refresh_expires_in * 1000)
          : null,
    }));
  }

  private async exchangeCode(code: string, verifier: string) {
    const response = await fetch((await this.discovery()).token_endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: this.clientId,
        redirect_uri: this.redirectUri,
        code,
        code_verifier: verifier,
      }),
    });
    if (!response.ok)
      throw new BadRequestException(
        "OIDC authorization code 교환에 실패했습니다.",
      );
    return (await response.json()) as TokenResponse;
  }

  private async verifyJwt(token: string, expectedAudience: string) {
    const parts = token.split(".");
    if (parts.length !== 3)
      throw new UnauthorizedException("잘못된 OIDC 토큰입니다.");
    const header = JSON.parse(
      Buffer.from(parts[0], "base64url").toString(),
    ) as { alg?: string; kid?: string };
    const claims = JSON.parse(
      Buffer.from(parts[1], "base64url").toString(),
    ) as OidcClaims;
    if (header.alg !== "RS256" || !header.kid)
      throw new UnauthorizedException("지원하지 않는 OIDC 서명 방식입니다.");
    const key = (await this.jwks()).find(
      (candidate) => candidate.kid === header.kid,
    );
    if (!key) {
      this.jwksCache = undefined;
      const refreshed = (await this.jwks()).find(
        (candidate) => candidate.kid === header.kid,
      );
      if (!refreshed)
        throw new UnauthorizedException("OIDC 서명 키를 찾을 수 없습니다.");
      return this.verifyJwtWithKey(parts, claims, expectedAudience, refreshed);
    }
    return this.verifyJwtWithKey(parts, claims, expectedAudience, key);
  }

  private verifyJwtWithKey(
    parts: string[],
    claims: OidcClaims,
    audience: string,
    jwk: OidcJwk,
  ) {
    const valid = verifySignature(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      createPublicKey({ key: jwk, format: "jwk" }),
      Buffer.from(parts[2], "base64url"),
    );
    if (
      !valid ||
      claims.iss !== this.issuer ||
      !hasAudience(claims.aud, audience) ||
      !Number.isFinite(claims.exp) ||
      (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf * 1000 > Date.now())) ||
      claims.exp * 1000 <= Date.now() ||
      !claims.sub
    )
      throw new UnauthorizedException("OIDC 토큰 검증에 실패했습니다.");
    return claims;
  }

  private async discovery() {
    this.assertConfigured();
    if (this.discoveryCache) return this.discoveryCache;
    const response = await fetch(
      `${this.issuer}/.well-known/openid-configuration`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!response.ok)
      throw new BadGatewayException("OIDC discovery를 불러오지 못했습니다.");
    const discovery = (await response.json()) as Discovery;
    if (discovery.issuer !== this.issuer)
      throw new BadGatewayException("OIDC issuer가 설정과 일치하지 않습니다.");
    this.discoveryCache = discovery;
    return discovery;
  }

  private async jwks() {
    if (this.jwksCache && this.jwksCache.expiresAt > Date.now())
      return this.jwksCache.keys;
    const response = await fetch((await this.discovery()).jwks_uri, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      throw new BadGatewayException("OIDC JWKS를 불러오지 못했습니다.");
    const { keys } = (await response.json()) as { keys: OidcJwk[] };
    this.jwksCache = { keys, expiresAt: Date.now() + 60 * 60_000 };
    return keys;
  }

  private randomValue(bytes = 32) {
    return randomBytes(bytes).toString("base64url");
  }
  private hash(value: string, encoding: "hex" | "base64url" = "hex") {
    return createHash("sha256").update(value).digest(encoding);
  }
  private timingSafeEqual(left: string, right: string) {
    const a = Buffer.from(left);
    const b = Buffer.from(right);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private assertConfigured() {
    if (!this.issuer || !this.clientId || !this.redirectUri)
      throw new BadGatewayException(
        "Mercury OIDC 환경변수가 설정되지 않았습니다.",
      );
  }
}
