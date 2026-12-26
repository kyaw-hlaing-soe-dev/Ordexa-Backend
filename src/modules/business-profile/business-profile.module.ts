import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/index.js';
import { MembershipsModule } from '../memberships/index.js';
import { ProfileController } from './profile.controller.js';
import { BusinessProfileService } from './services/business-profile.service.js';
@Module({
  imports: [AuthModule, MembershipsModule],
  controllers: [ProfileController],
  providers: [BusinessProfileService],
})
export class BusinessProfileModule {}
