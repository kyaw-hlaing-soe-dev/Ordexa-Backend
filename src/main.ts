import { pilotPolicy } from './config/pilot.js';
import { authorizedParties, validateRuntime } from './config/env.validation.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  validateRuntime();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  const allowed = pilotPolicy(
    process.env.PILOT_BUSINESS_ID,
    process.env.APP_ENV === 'staging' && process.env.MANUAL_ORDERS === 'true',
  );
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!allowed(req.method, req.path)) {
      res.sendStatus(403);
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.path.startsWith('/api/'))
      res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.enableCors({
    origin: authorizedParties(),
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'Idempotency-Key',
      'X-Request-Id',
      'X-CSRF-Token',
    ],
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
