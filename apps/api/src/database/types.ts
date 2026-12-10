import type { TenantScopedClient } from '@rhrosa/database';

type TxCallback = Extract<
  Parameters<TenantScopedClient['$transaction']>[0],
  (...args: never[]) => unknown
>;

/** Client dentro de `$transaction` do client com escopo de tenant. */
export type TenantTx = Parameters<TxCallback>[0];
