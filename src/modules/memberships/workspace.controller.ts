import {
  Body,
  Controller,
  Delete,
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
import { memberInvitation, memberUpdate } from './member.dto.js';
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

  @Get('businesses/:businessId/invitations')
  @Header('Cache-Control', 'private, no-store')
  async invitations(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Req() req: SessionRequest,
  ) {
    return this.membersService.listInvitations(req, businessId);
  }

  @Post('businesses/:businessId/invitations')
  @Header('Cache-Control', 'private, no-store')
  async invite(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
  ) {
    return this.membersService.inviteMember(
      req,
      businessId,
      parse(memberInvitation, body),
    );
  }

  @Delete('businesses/:businessId/invitations/:invitationId')
  @Header('Cache-Control', 'private, no-store')
  async revokeInvitation(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('invitationId') invitationId: string,
    @Req() req: SessionRequest,
  ) {
    return this.membersService.revokeInvitation(req, businessId, invitationId);
  }
}
