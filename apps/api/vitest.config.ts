import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

const rootEnv = resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  // O esbuild do Vitest não emite metadados de decorators; o Nest precisa deles para injeção.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    globalSetup: ['./test/global-setup.ts'],
    env: {
      DATABASE_URL: process.env['TEST_DATABASE_URL'] ?? '',
      LOG_LEVEL: 'silent',
      NODE_ENV: 'test',
      // Os testes de /demo/reset criam empresas com slug fixo conhecido.
      DEMO_TENANT_SLUGS: 'demo-reset-teste',
      // Valores fixos de teste: sobrepõem os do .env, para nenhum teste usar credenciais reais.
      CHANNEL_SECRETS_KEY: Buffer.alloc(32, 7).toString('base64'),
      WHATSAPP_API_VERSION: 'v23.0',
      WHATSAPP_APP_SECRET: 'test-app-secret',
      WHATSAPP_VERIFY_TOKEN: 'test-verify-token',
      WHATSAPP_ACCESS_TOKEN: 'test-env-token',
      WHATSAPP_PHONE_NUMBER_ID: '',
      WHATSAPP_BUSINESS_ACCOUNT_ID: '',
      WHATSAPP_TEST_NUMBER: '',
    },
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
