/**
 * Só desenvolvimento: liga o número de teste da Meta (WHATSAPP_PHONE_NUMBER_ID do .env)
 * a uma empresa, criando ou atualizando o ChannelAccount WHATSAPP_CLOUD dela.
 *
 *   pnpm --filter @rhrosa/api whatsapp:link -- [tenantSlug]   (padrão: clinica-saude)
 *
 * Se CHANNEL_SECRETS_KEY existir, grava WHATSAPP_ACCESS_TOKEN criptografado no config.
 * Sem a chave, grava sem token e o adaptador usa o token do ambiente (só fora de produção).
 * Em produção, a conexão é pelo Embedded Signup (spec 4.5), não por este script.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPrismaClient } from '@rhrosa/database';
import { encryptSecret } from '../src/channels/channel-secrets.js';
import type { WhatsAppConfig } from '../src/channels/whatsapp/whatsapp.payload.js';
import { parseEnv } from '../src/config/env.js';

const rootEnv = resolve(import.meta.dirname, '../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const env = parseEnv();
if (env.NODE_ENV === 'production') throw new Error('whatsapp:link é só para desenvolvimento');

const slug = process.argv.slice(2).find((a) => a !== '--') ?? 'clinica-saude';
const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID;
if (!phoneNumberId) throw new Error('Defina WHATSAPP_PHONE_NUMBER_ID no .env');

/** IDs aparecem só pelo final no terminal. */
const tail = (v: string) => `…${v.slice(-4)}`;

const prisma = createPrismaClient(env.DATABASE_URL);
try {
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant) throw new Error(`Empresa "${slug}" não encontrada (rode pnpm db:seed?)`);

  const existing = await prisma.channelAccount.findUnique({
    where: { channelType_externalId: { channelType: 'WHATSAPP_CLOUD', externalId: phoneNumberId } },
  });
  if (existing && existing.tenantId !== tenant.id) {
    throw new Error(`O número ${tail(phoneNumberId)} já está ligado a outra empresa`);
  }

  const config: WhatsAppConfig = {
    phoneNumberId,
    ...(env.WHATSAPP_BUSINESS_ACCOUNT_ID && { wabaId: env.WHATSAPP_BUSINESS_ACCOUNT_ID }),
    ...(env.CHANNEL_SECRETS_KEY &&
      env.WHATSAPP_ACCESS_TOKEN && {
        accessTokenEnc: encryptSecret(env.WHATSAPP_ACCESS_TOKEN, env.CHANNEL_SECRETS_KEY),
      }),
  };

  const account = await prisma.channelAccount.upsert({
    where: { channelType_externalId: { channelType: 'WHATSAPP_CLOUD', externalId: phoneNumberId } },
    create: {
      tenantId: tenant.id,
      channelType: 'WHATSAPP_CLOUD',
      externalId: phoneNumberId,
      active: true,
      config,
    },
    update: { active: true, config },
  });

  console.log(`WhatsApp ligado a ${tenant.name} (${slug})`);
  console.log(`  ChannelAccount: ${account.id}`);
  console.log(`  phone_number_id: ${tail(phoneNumberId)}`);
  console.log(
    config.accessTokenEnc
      ? '  Token: criptografado no config (CHANNEL_SECRETS_KEY)'
      : '  Token: não gravado; o envio usa WHATSAPP_ACCESS_TOKEN do ambiente',
  );
} finally {
  await prisma.$disconnect();
}
