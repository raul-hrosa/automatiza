import { execSync } from 'node:child_process';
import path from 'node:path';
import { config } from 'dotenv';

/** Aplica as migrations no banco de teste antes da suíte. */
export default function setup() {
  config({ path: path.resolve(import.meta.dirname, '../../../.env'), quiet: true });
  const url = process.env['TEST_DATABASE_URL'];
  if (!url) {
    throw new Error('TEST_DATABASE_URL não definida (veja .env.example)');
  }
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
