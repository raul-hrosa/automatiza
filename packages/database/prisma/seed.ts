/**
 * Seed de desenvolvimento (docs/spec.md, seção 10).
 *
 * Cria a equipe RHROSA e duas empresas de ramos diferentes, para a demo e para
 * os testes de isolamento. Empresas que já existem são mantidas como estão.
 * Histórico fictício de conversas e agendamentos entra na Fase 4.
 */
import path from 'node:path';
import { hash } from '@node-rs/argon2';
import { config } from 'dotenv';
import { BUSINESS_TEMPLATES, DEFAULT_BOT_MESSAGES, type BusinessType } from '@rhrosa/contracts';
import { createPrismaClient } from '../src/client.js';

config({ path: path.resolve(import.meta.dirname, '../../../.env'), quiet: true });

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no .env (veja .env.example)`);
  return value;
}

const prisma = createPrismaClient();

interface SeedTenant {
  name: string;
  slug: string;
  businessType: BusinessType;
  adminName: string;
  adminEmail: string;
}

const TENANTS: SeedTenant[] = [
  {
    name: 'Clínica Saúde',
    slug: 'clinica-saude',
    businessType: 'CLINIC',
    adminName: 'Administrador',
    adminEmail: 'admin@demo.local',
  },
  {
    name: 'Studio Bella',
    slug: 'studio-bella',
    businessType: 'SALON',
    adminName: 'Administradora Bella',
    adminEmail: 'admin@bella.local',
  },
];

async function upsertUser(email: string, name: string, password: string, platformAdmin = false) {
  const passwordHash = await hash(password);
  return prisma.user.upsert({
    where: { email },
    update: { name, passwordHash, platformRole: platformAdmin ? 'ADMIN' : null },
    create: { email, name, passwordHash, platformRole: platformAdmin ? 'ADMIN' : null },
  });
}

async function seedTenant(seed: SeedTenant, operatorId: string, adminPassword: string) {
  const template = BUSINESS_TEMPLATES[seed.businessType];
  const admin = await upsertUser(seed.adminEmail, seed.adminName, adminPassword);

  const existing = await prisma.tenant.findUnique({ where: { slug: seed.slug } });
  if (existing) {
    console.log(`• ${seed.name}: já existe, mantida`);
    return;
  }

  await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: { name: seed.name, slug: seed.slug, businessType: seed.businessType },
    });
    const tenantId = tenant.id;

    await tx.tenantSettings.create({
      data: {
        tenantId,
        businessHours: template.businessHours,
        vocabulary: template.vocabulary,
        messages: DEFAULT_BOT_MESSAGES,
      },
    });
    await tx.tenantPlan.create({
      data: {
        tenantId,
        plan: 'ESSENTIAL',
        monthlyPriceCents: 24900,
        setupFeeCents: 80000,
        includedMessages: 1000,
        overagePriceCents: 8,
        startedAt: new Date(),
      },
    });
    await tx.tenantModule.createMany({
      data: template.modules.map((moduleKey, sortOrder) => ({ tenantId, moduleKey, sortOrder })),
    });
    await tx.service.createMany({
      data: template.services.map((s, sortOrder) => ({ tenantId, ...s, sortOrder })),
    });
    await tx.faqEntry.createMany({
      data: template.faq.map((f, sortOrder) => ({ tenantId, ...f, sortOrder })),
    });
    await tx.channelAccount.create({
      data: { tenantId, channelType: 'SIMULATOR', externalId: seed.slug },
    });
    await tx.automationFlow.create({
      data: { tenantId, key: 'core_v1', name: 'Atendimento' },
    });
    await tx.tenantMembership.createMany({
      data: [
        { tenantId, userId: admin.id, role: 'ADMIN' },
        { tenantId, userId: operatorId, role: 'ADMIN' },
      ],
    });
  });

  console.log(`• ${seed.name}: criada (${seed.adminEmail})`);
}

async function main() {
  const adminPassword = requireEnv('SEED_ADMIN_PASSWORD');
  const platformPassword = requireEnv('SEED_PLATFORM_PASSWORD');

  const operator = await upsertUser(
    'operador@demo.local',
    'Operador RHROSA',
    platformPassword,
    true,
  );
  console.log('• Equipe RHROSA: operador@demo.local');

  for (const tenant of TENANTS) {
    await seedTenant(tenant, operator.id, adminPassword);
  }
  console.log('Seed concluído. Senhas em SEED_ADMIN_PASSWORD e SEED_PLATFORM_PASSWORD no .env.');
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
