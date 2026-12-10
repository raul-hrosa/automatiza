/**
 * Cria ou promove um administrador da plataforma (spec 16.1):
 *   pnpm platform:create-admin <email> "<nome>"
 * A senha vem da variável PLATFORM_ADMIN_PASSWORD (nunca pela linha de comando,
 * para não ficar no histórico do shell). Mínimo de 12 caracteres.
 */
import path from 'node:path';
import { hash } from '@node-rs/argon2';
import { config } from 'dotenv';
import { createPrismaClient } from '../src/client.js';

config({ path: path.resolve(import.meta.dirname, '../../../.env'), quiet: true });

const [email, name] = process.argv.slice(2).filter((a) => a !== '--');
const password = process.env['PLATFORM_ADMIN_PASSWORD'];

if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) {
  console.error('Uso: PLATFORM_ADMIN_PASSWORD=... pnpm platform:create-admin <email> "<nome>"');
  process.exit(1);
}
if (!password || password.length < 12) {
  console.error('Defina PLATFORM_ADMIN_PASSWORD com pelo menos 12 caracteres.');
  process.exit(1);
}

const prisma = createPrismaClient();
try {
  const passwordHash = await hash(password);
  const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  const user = await prisma.user.upsert({
    where: { email: email.toLowerCase() },
    update: { platformRole: 'ADMIN', passwordHash, name },
    create: { email: email.toLowerCase(), name, passwordHash, platformRole: 'ADMIN' },
  });
  await prisma.auditLog.create({
    data: {
      actorUserId: user.id,
      action: existing ? 'platform.admin_promoted' : 'platform.admin_created',
      metadata: { userId: user.id, via: 'cli' },
    },
  });
  console.log(`${existing ? 'Promovido' : 'Criado'}: ${user.email} (administrador da plataforma)`);
} finally {
  await prisma.$disconnect();
}
