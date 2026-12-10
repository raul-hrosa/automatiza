import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

/**
 * Client sem escopo de tenant. Use só onde não há empresa no contexto:
 * módulo de plataforma, resolução de canal no webhook, seed e testes.
 * Os módulos de empresa usam `withTenantScope` (tenant-scope.ts).
 */
export function createPrismaClient(connectionString = process.env['DATABASE_URL']) {
  if (!connectionString) {
    throw new Error('DATABASE_URL não definida');
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export type BasePrismaClient = ReturnType<typeof createPrismaClient>;
