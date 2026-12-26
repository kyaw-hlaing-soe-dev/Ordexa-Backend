import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionAuthGuard, type SessionRequest } from '../auth/index.js';
import { parse } from '../../common/pipes/parse.js';
import { shopSettingsSchema } from '../../common/shop-settings.js';
import { BusinessProfileService } from './services/business-profile.service.js';
import { profileSchema } from './profile.dto.js';

@Controller('api/v1/businesses/:businessId/profile')
@UseGuards(SessionAuthGuard)
export class ProfileController {
  constructor(
    @Inject(BusinessProfileService)
    private readonly profiles: BusinessProfileService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  read(@Param('businessId') businessId: string, @Req() req: SessionRequest) {
    return this.profiles.read(req, businessId);
  }

  @Get('settings')
  @Header('Cache-Control', 'private, no-store')
  settings(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
  ) {
    return this.profiles.settings(req, businessId);
  }

  @Patch('settings')
  @Header('Cache-Control', 'private, no-store')
  saveSettings(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
  ) {
    return this.profiles.saveSettings(
      req,
      businessId,
      parse(shopSettingsSchema, body),
    );
  }

  @Patch()
  @Header('Cache-Control', 'private, no-store')
  save(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
  ) {
    return this.profiles.save(req, businessId, parse(profileSchema, body));
  }
}
