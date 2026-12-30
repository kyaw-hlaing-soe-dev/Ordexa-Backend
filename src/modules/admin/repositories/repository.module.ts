import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../infrastructure/database/prisma.module.js';
import { AdminRepository } from './admin.repository.js';
import { AdminQueries } from './admin-queries.js';

@Module({
  imports: [PrismaModule],
  providers: [AdminRepository, AdminQueries],
  exports: [AdminRepository, AdminQueries],
})
export class AdminRepositoryModule {}
