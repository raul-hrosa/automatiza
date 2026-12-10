import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';

// Em desenvolvimento, lê o .env da raiz do monorepo. Em produção, as variáveis vêm do ambiente.
const rootEnv = resolve(import.meta.dirname, '../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// rawBody: o webhook do WhatsApp valida a assinatura sobre o corpo exato recebido.
const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });
const env = configureApp(app);
await app.listen(env.API_PORT);
