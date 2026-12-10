import { Body, Controller, Post, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Transform } from "class-transformer";
import { IsString, MaxLength, MinLength } from "class-validator";
import { AuthUser } from "../auth/auth-user.decorator";
import { FeedbackService } from "./feedback.service";

class CreateFeedbackDto {
  @Transform(({ value }) => typeof value === "string" ? value.trim() : value)
  @IsString()
  @MinLength(1)
  @MaxLength(1500)
  message!: string;
}

@UseGuards(AuthGuard("jwt"))
@Controller("feedback")
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Post()
  submit(@AuthUser() user: { id: string; email: string }, @Body() body: CreateFeedbackDto) {
    return this.feedback.submit(user, body.message);
  }
}
