import {
  Controller,
  BadRequestException,
  Get,
  ParseIntPipe,
  Query,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { HolidayService } from "./holiday.service";
import { KoreanBusinessDayService } from "./korean-business-day.service";
import { isISO8601 } from "class-validator";

@UseGuards(AuthGuard("jwt"))
@Controller("holidays")
export class HolidayController {
  constructor(
    private readonly holidays: HolidayService,
    private readonly businessDays: KoreanBusinessDayService,
  ) {}

  @Get()
  list(@Query("year", ParseIntPipe) year: number) {
    return this.holidays.list(year);
  }

  @Get("next-business-day")
  async nextBusinessDay(@Query("date") date: string) {
    if (typeof date !== "string" || !/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(date) || !isISO8601(date, { strict: true })) {
      throw new BadRequestException("날짜를 확인해주세요.");
    }
    return { date: await this.businessDays.nextBusinessDay(date) };
  }
}
