import { Inject, Injectable } from '@nestjs/common';
import { ERROR_CODES, type InviteLink, type TenantMembers } from '@rhrosa/contracts';
import type { BasePrismaClient, MembershipRole } from '@rhrosa/database';
import { AuditService } from '../audit/audit.service.js';
import { AppError } from '../common/errors/app-error.js';
import { notFound } from '../common/validation/id.pipe.js';
import { PRISMA } from '../database/database.module.js';
import { InvitesService } from '../invites/invites.service.js';
import { iso, isoOrNull } from '../panel/views.js';
import type { Actor } from './platform-tenants.service.js';

/** Usuários e convites de uma empresa no console (spec 16.3, aba Usuários). */
@Injectable()
export class PlatformMembersService {
  constructor(
    @Inject(PRISMA) private readonly prisma: BasePrismaClient,
    private readonly audit: AuditService,
    private readonly invites: InvitesService,
  ) {}

  async list(tenantId: string): Promise<TenantMembers> {
    await this.ensureTenant(tenantId);
    const [memberships, invites] = await Promise.all([
      this.prisma.tenantMembership.findMany({
        where: { tenantId },
        include: { user: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.invite.findMany({
        where: { tenantId },
        include: { createdBy: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);
    const now = new Date();
    const status = (i: { usedAt: Date | null; expiresAt: Date }) =>
      i.usedAt
        ? ('USED' as const)
        : i.expiresAt <= now
          ? ('EXPIRED' as const)
          : ('PENDING' as const);
    const order = { PENDING: 0, USED: 1, EXPIRED: 2 };
    return {
      members: memberships.map((m) => ({
        userId: m.userId,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        active: m.user.passwordHash !== null,
        lastLoginAt: isoOrNull(m.user.lastLoginAt),
        createdAt: iso(m.createdAt),
      })),
      invites: invites
        .map((i) => ({
          id: i.id,
          email: i.email,
          role: i.role,
          purpose: i.purpose,
          status: status(i),
          expiresAt: iso(i.expiresAt),
          usedAt: isoOrNull(i.usedAt),
          createdAt: iso(i.createdAt),
          createdBy: i.createdBy,
        }))
        .sort((a, b) => order[a.status] - order[b.status]),
    };
  }

  async invite(
    tenantId: string,
    email: string,
    role: MembershipRole,
    actor: Actor,
  ): Promise<InviteLink> {
    await this.ensureTenant(tenantId);
    const member = await this.prisma.tenantMembership.findFirst({
      where: { tenantId, user: { email } },
    });
    if (member) {
      throw new AppError(ERROR_CODES.CONFLICT, 'Este e-mail já tem acesso a esta empresa', 409, [
        { path: 'email', message: 'Já tem acesso' },
      ]);
    }
    const link = await this.invites.create({
      tenantId,
      email,
      role,
      purpose: 'INVITE',
      createdById: actor.userId,
    });
    await this.audit.record({
      action: 'user.invited',
      actorUserId: actor.userId,
      tenantId,
      metadata: { email, role, inviteId: link.id },
      ip: actor.ip,
    });
    return link;
  }

  /** Revoga um link pendente: ele vence na hora (Invite não tem estado de revogação). */
  async revokeInvite(tenantId: string, inviteId: string, actor: Actor): Promise<void> {
    const invite = await this.prisma.invite.findFirst({ where: { id: inviteId, tenantId } });
    if (!invite) throw notFound('Convite');
    if (invite.usedAt || invite.expiresAt <= new Date()) return;
    await this.prisma.invite.update({ where: { id: inviteId }, data: { expiresAt: new Date() } });
    await this.audit.record({
      action: 'invite.revoked',
      actorUserId: actor.userId,
      tenantId,
      metadata: { inviteId, email: invite.email, purpose: invite.purpose },
      ip: actor.ip,
    });
  }

  async remove(tenantId: string, userId: string, actor: Actor): Promise<void> {
    const membership = await this.prisma.tenantMembership.findUnique({
      where: { userId_tenantId: { userId, tenantId } },
      include: { user: { select: { email: true } } },
    });
    if (!membership) throw notFound('Vínculo');
    await this.prisma.tenantMembership.delete({
      where: { userId_tenantId: { userId, tenantId } },
    });
    await this.audit.record({
      action: 'membership.removed',
      actorUserId: actor.userId,
      tenantId,
      metadata: { userId, email: membership.user.email, role: membership.role },
      ip: actor.ip,
    });
  }

  /** Link de redefinição de senha (1 hora) para um usuário com vínculo nesta empresa. */
  async passwordReset(tenantId: string, userId: string, actor: Actor): Promise<InviteLink> {
    const membership = await this.prisma.tenantMembership.findUnique({
      where: { userId_tenantId: { userId, tenantId } },
      include: { user: { select: { email: true } } },
    });
    if (!membership) throw notFound('Vínculo');
    const link = await this.invites.create({
      tenantId,
      email: membership.user.email,
      role: membership.role,
      purpose: 'PASSWORD_RESET',
      createdById: actor.userId,
    });
    await this.audit.record({
      action: 'user.password_reset_requested',
      actorUserId: actor.userId,
      tenantId,
      metadata: { userId, email: membership.user.email, inviteId: link.id },
      ip: actor.ip,
    });
    return link;
  }

  private async ensureTenant(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true },
    });
    if (!tenant) throw notFound('Empresa');
  }
}
