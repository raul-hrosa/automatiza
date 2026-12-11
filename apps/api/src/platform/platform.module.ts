import { Module } from '@nestjs/common';
import { TenantContext } from '../common/context/tenant-context.service.js';
import { InvitesModule } from '../invites/invites.module.js';
import { PlatformMembersService } from './platform-members.service.js';
import { PlatformOverviewService } from './platform-overview.service.js';
import { PlatformTenantsService } from './platform-tenants.service.js';
import { PlatformController } from './platform.controller.js';

/**
 * Console de operação da RHROSA (spec 7.9 e 16): rotas, guard (`@PlatformOnly`) e client
 * de banco próprios (sem escopo de tenant, com o tenant sempre explícito).
 */
@Module({
  imports: [InvitesModule],
  controllers: [PlatformController],
  providers: [
    PlatformTenantsService,
    PlatformMembersService,
    PlatformOverviewService,
    TenantContext,
  ],
})
export class PlatformModule {}
