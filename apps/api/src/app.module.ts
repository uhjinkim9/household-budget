import { OptionalLoanSchedule1796688000009 } from "./database/migrations/1796688000009-OptionalLoanSchedule";
import { LoansModule } from "./loans/loans.module";
import { AddLoans1796688000008 } from "./database/migrations/1796688000008-AddLoans";
import { Module } from "@nestjs/common";
import { AddAccountDormancy1796688000006 } from "./database/migrations/1796688000006-AddAccountDormancy";
import { AddDormancyReauthentication1796688000007 } from "./database/migrations/1796688000007-AddDormancyReauthentication";
import { AddBusinessDayRollover1796688000005 } from "./database/migrations/1796688000005-AddBusinessDayRollover";
import { SavingsModule } from "./savings/savings.module";
import { AddSavingsPlans1796688000004 } from "./database/migrations/1796688000004-AddSavingsPlans";
import { AddRecurringDeletionScopes1796688000003 } from "./database/migrations/1796688000003-AddRecurringDeletionScopes";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ScheduleModule } from "@nestjs/schedule";
import { DataSource } from "typeorm";
import { AuthModule } from "./auth/auth.module";
import { WorkspaceModule } from "./workspaces/workspace.module";
import { TransactionModule } from "./transactions/transaction.module";
import { PaymentMethodModule } from "./payment-methods/payment-method.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { UsersModule } from "./users/users.module";
import { ApiKeyModule } from "./api-keys/api-key.module";
import { HolidayModule } from "./holidays/holiday.module";
import { HealthController } from "./health.controller";
import { DailyNoteModule } from "./daily-notes/daily-note.module";
import { NotificationModule } from "./notifications/notification.module";
import { AdminModule } from "./admin/admin.module";
import { MetricsModule } from "./metrics/metrics.module";
import { FeedbackModule } from "./feedback/feedback.module";
import { CreateMercuryUsageActivity1796688000000 } from "./database/migrations/1796688000000-CreateMercuryUsageActivity";
import { IndexMercuryUsage1796688000001 } from "./database/migrations/1796688000001-IndexMercuryUsage";
import { CreateUserAccessLogs1796688000002 } from "./database/migrations/1796688000002-CreateUserAccessLogs";
import { DropNotificationImportTables1796438400000 } from "./database/migrations/1796438400000-DropNotificationImportTables";
import { AddPopupNotices1796688000010 } from "./database/migrations/1796688000010-AddPopupNotices";
import { AddIncomeTransactionType1796688000011 } from "./database/migrations/1796688000011-AddIncomeTransactionType";
import { NoticesModule } from "./notices/notices.module";

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", ".env"],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      dataSourceFactory: async (options) => {
        if (!options) throw new Error("Database options are required");
        if (!options.synchronize || !options.migrationsRun) {
          return new DataSource(options).initialize();
        }

        // Development schema bootstrap must precede migrations that reference entities.
        const source = new DataSource({ ...options, synchronize: false, migrationsRun: false });
        await source.initialize();
        try {
          const [schema] = await source.query(
            `SELECT to_regclass('users') IS NOT NULL
                AND to_regclass('user_identity_links') IS NOT NULL
                AND to_regclass('transactions') IS NOT NULL
                AND to_regclass('workspaces') IS NOT NULL AS ready`,
          );
          if (!schema.ready) await source.synchronize();
          await source.runMigrations();
          return source;
        } catch (error) {
          await source.destroy();
          throw error;
        }
      },
      useFactory: (c: ConfigService) => ({
        type: "postgres",
        url: c.getOrThrow<string>("DATABASE_URL"),
        autoLoadEntities: true,
        migrations: [
          AddBusinessDayRollover1796688000005,
          AddAccountDormancy1796688000006,
          AddDormancyReauthentication1796688000007,
          AddLoans1796688000008,
          OptionalLoanSchedule1796688000009,
          AddSavingsPlans1796688000004,
          AddRecurringDeletionScopes1796688000003,
          DropNotificationImportTables1796438400000,
          CreateMercuryUsageActivity1796688000000,
          IndexMercuryUsage1796688000001,
          CreateUserAccessLogs1796688000002,
          AddPopupNotices1796688000010,
          AddIncomeTransactionType1796688000011,
        ],
        // PostgreSQL enum에 값을 추가하는 마이그레이션(AddIncomeTransactionType)이 트랜잭션 밖에서 실행될 수 있도록 per-migration 트랜잭션 모드를 사용합니다.
        // ("all"이면 transaction = false를 선언한 마이그레이션이 ForbiddenTransactionModeOverrideError로 기동을 막습니다.)
        migrationsTransactionMode: "each",
        synchronize:
          c.get<string>("DB_SYNCHRONIZE", "false") === "true" &&
          c.get("NODE_ENV") !== "production",
        // synchronize: true,
        migrationsRun: c.get<string>("DB_MIGRATIONS_RUN", "true") === "true",
        logging: c.get<string>("DB_LOGGING", "false") === "true",
      }),
    }),
    ScheduleModule.forRoot(),
    AuthModule,
    WorkspaceModule,
    SavingsModule,
    LoansModule,
    TransactionModule,
    PaymentMethodModule,
    DashboardModule,
    UsersModule,
    ApiKeyModule,
    HolidayModule,
    DailyNoteModule,
    NotificationModule,
    AdminModule,
    MetricsModule,
    FeedbackModule,
    NoticesModule,
  ],
})
export class AppModule {}
