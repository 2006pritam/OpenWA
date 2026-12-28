import { Module } from '@nestjs/common';
import { SessionModule } from '../session/session.module';
import { MessageModule } from '../message/message.module';
import { OtpStoreService } from './otp-store.service';
import { OtpService } from './otp.service';
import { OtpPublicController } from './otp-public.controller';
import { OtpAdminController } from './otp-admin.controller';

@Module({
  imports: [SessionModule, MessageModule],
  controllers: [OtpPublicController, OtpAdminController],
  providers: [OtpStoreService, OtpService],
  exports: [OtpStoreService, OtpService],
})
export class OtpModule {}
