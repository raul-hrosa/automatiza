export { createPrismaClient, type BasePrismaClient } from './client.js';
export { ensureAutoFaq, provisionTenant, type ProvisionTenantInput } from './provision.js';
export { clearTenantActivity, resetDemoData } from './demo.js';
export {
  MissingTenantError,
  TENANT_SCOPED_MODELS,
  TenantMismatchError,
  scopeArgs,
  withTenantScope,
  type TenantScopedClient,
} from './tenant-scope.js';
export * from './generated/prisma/client.js';
