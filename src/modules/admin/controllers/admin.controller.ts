import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { reason, grant, revoke } from '../dto/access.dto.js';
import { parse } from '../../../common/pipes/parse.js';
import { SessionAuthGuard } from '../../auth/index.js';
import {
  adminAiLimitSchema,
  platformSettingsSchema,
} from '../dto/admin.dto.js';
import {
  PlatformAdminGuard,
  type PlatformAdminRequest,
} from '../guards/platform-admin.guard.js';
import { AdminService } from '../services/admin.service.js';

@Controller('api/v1/admin')
@UseGuards(SessionAuthGuard, PlatformAdminGuard)
export class AdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  async me(@Req() req: PlatformAdminRequest) {
    return { data: await this.admin.me(req.subject) };
  }

  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  async dashboard() {
    return { data: await this.admin.dashboard() };
  }

  @Get('users')
  @Header('Cache-Control', 'private, no-store')
  async users() {
    return { data: await this.admin.users() };
  }

  @Get('users/:id')
  @Header('Cache-Control', 'private, no-store')
  async user(@Param('id', ParseUUIDPipe) userId: string) {
    return { data: await this.admin.user(userId) };
  }

  @Get('businesses')
  @Header('Cache-Control', 'private, no-store')
  async businesses() {
    return { data: await this.admin.businesses() };
  }

  @Get('businesses/:id')
  @Header('Cache-Control', 'private, no-store')
  async business(@Param('id', ParseUUIDPipe) businessId: string) {
    return { data: await this.admin.business(businessId) };
  }

  @Get('memberships')
  @Header('Cache-Control', 'private, no-store')
  async memberships() {
    return { data: await this.admin.memberships() };
  }

  @Get('administrators')
  @Header('Cache-Control', 'private, no-store')
  async administrators() {
    return { data: await this.admin.administrators() };
  }

  @Get('audit-logs')
  @Header('Cache-Control', 'private, no-store')
  async auditLogs() {
    return { data: await this.admin.auditLogs() };
  }

  @Get('settings')
  @Header('Cache-Control', 'private, no-store')
  async settings() {
    return { data: await this.admin.settings() };
  }

  @Get('ai-usage')
  @Header('Cache-Control', 'private, no-store')
  async aiUsage() {
    return this.admin.aiUsage();
  }

  @Post('users/:id/suspend')
  @Header('Cache-Control', 'private, no-store')
  async suspendUser(
    @Req() req: PlatformAdminRequest,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() body: unknown,
  ) {
    return {
      data: await this.admin.suspendUser(
        req.platformAdminId,
        userId,
        parse(reason, body).reason,
      ),
    };
  }

  @Post('users/:id/activate')
  @Header('Cache-Control', 'private, no-store')
  async activateUser(
    @Req() req: PlatformAdminRequest,
    @Param('id', ParseUUIDPipe) userId: string,
  ) {
    return {
      data: await this.admin.activateUser(req.platformAdminId, userId),
    };
  }

  @Post('businesses/:id/suspend')
  @Header('Cache-Control', 'private, no-store')
  async suspendBusiness(
    @Req() req: PlatformAdminRequest,
    @Param('id', ParseUUIDPipe) businessId: string,
    @Body() body: unknown,
  ) {
    return {
      data: await this.admin.suspendBusiness(
        req.platformAdminId,
        businessId,
        parse(reason, body).reason,
      ),
    };
  }

  @Post('businesses/:id/activate')
  @Header('Cache-Control', 'private, no-store')
  async activateBusiness(
    @Req() req: PlatformAdminRequest,
    @Param('id', ParseUUIDPipe) businessId: string,
  ) {
    return {
      data: await this.admin.activateBusiness(req.platformAdminId, businessId),
    };
  }

  @Post('administrators')
  @Header('Cache-Control', 'private, no-store')
  async grantAdministrator(
    @Req() req: PlatformAdminRequest,
    @Body() body: unknown,
  ) {
    return {
      data: await this.admin.grantAdministrator(
        req.platformAdminId,
        parse(grant, body).userId,
      ),
    };
  }

  @Patch('administrators/:id')
  @Header('Cache-Control', 'private, no-store')
  async revokeAdministrator(
    @Req() req: PlatformAdminRequest,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() body: unknown,
  ) {
    parse(revoke, body);
    return {
      data: await this.admin.revokeAdministrator(req.platformAdminId, userId),
    };
  }

  @Patch('settings')
  @Header('Cache-Control', 'private, no-store')
  async updateSettings(
    @Req() req: PlatformAdminRequest,
    @Body() body: unknown,
  ) {
    return {
      data: await this.admin.updateSettings(
        req.platformAdminId,
        parse(platformSettingsSchema, body),
      ),
    };
  }

  @Patch('businesses/:id/ai-limits')
  @Header('Cache-Control', 'private, no-store')
  async updateBusinessAiLimit(
    @Req() req: PlatformAdminRequest,
    @Param('id', ParseUUIDPipe) businessId: string,
    @Body() body: unknown,
  ) {
    return {
      data: await this.admin.updateBusinessAiLimit(
        req.platformAdminId,
        businessId,
        parse(adminAiLimitSchema, body),
      ),
    };
  }
}
