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
    },
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
