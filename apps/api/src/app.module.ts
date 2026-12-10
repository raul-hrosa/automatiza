import { Module } from '@nestjs/common';
import { ClsModule } from 'nestjs-cls';
import { LoggerModule } from 'nestjs-pino';
import { resolveRequestId } from './common/context/request-context.js';
import { ConfigModule } from './config/config.module.js';
import { ENV, type Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { WhatsAppModule } from './channels/whatsapp/whatsapp.module.js';
import { HealthController } from './health/health.controller.js';
import { SimulatorModule } from './simulator/simulator.module.js';

@Module({
  imports: [
    ConfigModule,
    ClsModule.forRoot({
      global: true,
      middleware: { mount: true, generateId: true, idGenerator: (req) => resolveRequestId(req) },
    }),
    LoggerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({
        pinoHttp: {
          level: env.LOG_LEVEL,
          genReqId: (req, res) => resolveRequestId(req, res),
          customAttributeKeys: { reqId: 'request_id' },
          redact: ['req.headers.authorization', 'req.headers.cookie'],
          autoLogging: { ignore: (req) => req.url?.endsWith('/health') ?? false },
          transport:
            env.NODE_ENV === 'development'
              ? { target: 'pino-pretty', options: { singleLine: true } }
              : undefined,
        },
      }),
    }),
    DatabaseModule,
    MessagingModule,
    WhatsAppModule,
    SimulatorModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
