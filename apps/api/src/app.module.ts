import { Module } from "@nestjs/common";
import { AddRecurringDeletionScopes1796688000003 } from "./database/migrations/1796688000003-AddRecurringDeletionScopes";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ScheduleModule } from "@nestjs/schedule";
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
import { MonitoringModule } from "./monitoring/monitoring.module";
import { CreateMercuryUsageActivity1796688000000 } from "./database/migrations/1796688000000-CreateMercuryUsageActivity";
import { IndexMercuryUsage1796688000001 } from "./database/migrations/1796688000001-IndexMercuryUsage";
import { CreateUserAccessLogs1796688000002 } from "./database/migrations/1796688000002-CreateUserAccessLogs";
import { DropNotificationImportTables1796438400000 } from "./database/migrations/1796438400000-DropNotificationImportTables";

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", ".env"],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (c: ConfigService) => ({
        type: "postgres",
        url: c.getOrThrow<string>("DATABASE_URL"),
        autoLoadEntities: true,
        migrations: [
          AddRecurringDeletionScopes1796688000003,
          DropNotificationImportTables1796438400000,
          CreateMercuryUsageActivity1796688000000,
          IndexMercuryUsage1796688000001,
          CreateUserAccessLogs1796688000002,
        ],
        synchronize:
          c.get<string>("DB_SYNCHRONIZE", "false") === "true" &&
          c.get("NODE_ENV") !== "production",
        migrationsRun: c.get<string>("DB_MIGRATIONS_RUN", "true") === "true",
        // synchronize: true,
        logging: c.get<string>("DB_LOGGING", "false") === "true",
      }),
    }),
    ScheduleModule.forRoot(),
    AuthModule,
    WorkspaceModule,
    TransactionModule,
    PaymentMethodModule,
    DashboardModule,
    UsersModule,
    ApiKeyModule,
    HolidayModule,
    DailyNoteModule,
    NotificationModule,
    MonitoringModule,
  ],
})
export class AppModule {}
