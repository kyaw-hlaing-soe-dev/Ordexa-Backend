import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';
import { runtimeUrl } from '../../config/database.config.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    // Prisma binds UTC date values. Keep their interpretation independent of the server's local zone.
    super({
      adapter: new PrismaPg({
        connectionString: runtimeUrl(),
        options: '-c timezone=UTC',
      }),
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
