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
import { memberUpdate } from './member.dto.js';
import { parse } from '../../common/pipes/parse.js';
import { SessionAuthGuard, type SessionRequest } from '../auth/index.js';
import { MembersService } from './services/members.service.js';
import { WorkspaceService } from './services/workspace.service.js';

@Controller('api/v1')
@UseGuards(SessionAuthGuard)
export class WorkspaceController {
  constructor(
    @Inject(WorkspaceService) private readonly workspaces: WorkspaceService,
    @Inject(MembersService) private readonly membersService: MembersService,
  ) {}

  @Post('auth/sync')
  async sync(@Req() req: SessionRequest) {
    return this.workspaces.sync(req.subject, req.organization);
  }

  @Get('auth/me')
  async me(@Req() req: SessionRequest) {
    return this.workspaces.me(req.subject, req.organization);
  }

  @Get('businesses')
  async list(@Req() req: SessionRequest) {
    return this.workspaces.list(req.subject, req.organization);
  }

  @Post('businesses')
  async register(@Req() req: SessionRequest) {
    return this.workspaces.register(req.subject, req.organization);
  }

  @Get('businesses/:businessId/members')
  @Header('Cache-Control', 'private, no-store')
  async members(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Req() req: SessionRequest,
  ) {
    return this.membersService.listMembers(req, businessId);
  }

  @Patch('businesses/:businessId/members/:memberId')
  @Header('Cache-Control', 'private, no-store')
  async updateMember(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
  ) {
    const change = parse(memberUpdate, body);
    return this.membersService.updateMember(req, businessId, memberId, change);
  }
}
