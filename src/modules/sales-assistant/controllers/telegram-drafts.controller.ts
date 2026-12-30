import {
  Controller,
  Get,
  Post,
  Delete,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionAuthGuard, type SessionRequest } from '../../auth/index.js';
import { TelegramDrafts } from '../services/telegram-drafts.js';
@Controller('api/v1/businesses/:businessId/telegram')
@UseGuards(SessionAuthGuard)
export class TelegramDraftController {
  constructor(@Inject(TelegramDrafts) private drafts: TelegramDrafts) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async inbox(
    @Req() req: SessionRequest,
    @Param('businessId', ParseUUIDPipe) shop: string,
  ) {
    return { data: await this.drafts.inbox(req, shop) };
  }
  @Get('drafts/:id/images/:imageId')
  @Header('Cache-Control', 'private, no-store')
  async image(
    @Req() req: SessionRequest,
    @Param('businessId', ParseUUIDPipe) shop: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return { data: await this.drafts.image(req, shop, id, imageId) };
  }
  @Post('pair')
  @Header('Cache-Control', 'private, no-store')
  async pair(
    @Req() req: SessionRequest,
    @Param('businessId', ParseUUIDPipe) shop: string,
  ) {
    return { data: await this.drafts.pair(req, shop) };
  }
  @Delete('pair')
  async disconnect(
    @Req() req: SessionRequest,
    @Param('businessId', ParseUUIDPipe) shop: string,
  ) {
    return { data: await this.drafts.pair(req, shop, true) };
  }
  @Delete('drafts/:id')
  async discard(
    @Req() req: SessionRequest,
    @Param('businessId', ParseUUIDPipe) shop: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return { data: await this.drafts.discard(req, shop, id) };
  }
}
