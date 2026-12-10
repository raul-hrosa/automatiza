import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  createPrismaClient,
  provisionTenant,
  type BasePrismaClient,
  type BusinessType,
} from '@rhrosa/database';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { OutboundMessageService } from '../src/messaging/outbound.service.js';

export const db: BasePrismaClient = createPrismaClient(process.env['DATABASE_URL']);

export async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ bufferLogs: true, rawBody: true });
  configureApp(app);
  await app.init();
  app.get(OutboundMessageService).retryDelaysMs = [0, 0, 0];
  return app;
}

const created: string[] = [];

/** Empresa de teste isolada, com slug único. Removida em `dropTenants`. */
export async function createTenant(businessType: BusinessType = 'CLINIC') {
  const slug = `t-${randomUUID().slice(0, 8)}`;
  const tenant = await db.$transaction((tx) =>
    provisionTenant(tx, { name: 'Clínica Teste', slug, businessType }),
  );
  created.push(tenant.id);
  const channel = await db.channelAccount.findFirstOrThrow({
    where: { tenantId: tenant.id, channelType: 'SIMULATOR' },
  });
  return { tenant, channel };
}

export async function dropTenants() {
  if (created.length === 0) return;
  await db.$executeRawUnsafe(
    `DELETE FROM tenants WHERE id = ANY($1::uuid[])`,
    created.splice(0, created.length),
  );
}

/** Mensagens da conversa em ordem, como o polling veria. */
export async function transcript(conversationId: string) {
  const rows = await db.message.findMany({ where: { conversationId }, orderBy: { seq: 'asc' } });
  return rows.map((m) => ({
    from: m.senderType,
    text: (m.payload as { text?: string } | null)?.text ?? m.content,
    payload: m.payload as {
      buttons?: { id: string; title: string }[];
      items?: { id: string; title: string }[];
    } | null,
    status: m.deliveryStatus,
  }));
}

export async function lastBot(conversationId: string) {
  const all = await transcript(conversationId);
  return all.filter((m) => m.from === 'BOT').at(-1)!;
}

/** Opção da última mensagem do bot pelo título (ou a primeira, se `title` for omitido). */
export async function optionFrom(conversationId: string, title?: string) {
  const last = await lastBot(conversationId);
  const options = last.payload?.buttons ?? last.payload?.items ?? [];
  const found = title ? options.find((o) => o.title === title) : options[0];
  if (!found) throw new Error(`Sem opção "${title}" em: ${options.map((o) => o.title).join(', ')}`);
  return { kind: 'option' as const, optionId: found.id, title: found.title };
}
