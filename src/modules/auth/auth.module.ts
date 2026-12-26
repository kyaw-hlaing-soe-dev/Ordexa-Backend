import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma.module.js';
import { SessionAuthGuard } from './guards/session-auth.guard.js';
import { ClerkIdentity } from './clerk-identity.js';
@Module({
  imports: [PrismaModule],
  providers: [ClerkIdentity, SessionAuthGuard],
  exports: [ClerkIdentity, SessionAuthGuard, PrismaModule],
})
export class AuthModule {}
