import crypto from 'node:crypto';
import type { TenantType, UserRole } from '../types/btp';
import type { VerifiedSessionContext } from './rbacPolicy';

export interface ServerUserRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationType: TenantType;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  status: 'active' | 'suspended';
  passwordHash: string;
  isDemoAccount: boolean;
}

export interface ServerInvitationRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationType: TenantType;
  email: string;
  fullName: string;
  role: Exclude<UserRole, 'super_admin'>;
  projectIds: string[];
  tokenHash: string;
  invitedBy: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  acceptedAt?: string;
  revokedAt?: string;
  createdAt: string;
}

export interface PublicInvitationRecord extends Omit<ServerInvitationRecord, 'tokenHash'> {}

export interface ServerAuthAuditEntry {
  id: string;
  timestamp: string;
  event: string;
  actorEmail: string;
  organizationId: string;
  role: string;
  outcome: 'success' | 'denied';
  detail: string;
}

export interface ServerAuthStoreOptions {
  demoModeEnabled?: boolean;
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 heures
const DEFAULT_INVITE_TTL_DAYS = 7;
const INVITABLE_ROLES = new Set<Exclude<UserRole, 'super_admin'>>([
  'admin',
  'gestionnaire',
  'chef_chantier',
  'comptable',
  'magasinier',
  'ouvrier',
  'client',
]);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const expected = Buffer.from(hexDigest, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function hashInvitationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

export function signSessionToken(
  context: VerifiedSessionContext,
  secret: string
): string {
  const payloadB64 = Buffer.from(JSON.stringify(context), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
  revokedTokens?: Set<string>
): VerifiedSessionContext | null {
  if (!token || typeof token !== 'string') return null;
  if (revokedTokens?.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as VerifiedSessionContext;
    if (!parsed || !parsed.userId || !parsed.organizationId || !parsed.role) {
      return null;
    }
    if (typeof parsed.expiresAt !== 'number' || parsed.expiresAt < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export class ServerAuthStore {
  private readonly secret: string;
  private readonly demoModeEnabled: boolean;
  private usersByEmail = new Map<string, ServerUserRecord>();
  private invitationsById = new Map<string, ServerInvitationRecord>();
  private clientAssignmentsByUserId = new Map<string, Set<string>>();
  private revokedTokens = new Set<string>();
  private auditTrail: ServerAuthAuditEntry[] = [];

  constructor(secret?: string, options?: ServerAuthStoreOptions) {
    this.secret = secret || crypto.randomBytes(32).toString('hex');
    this.demoModeEnabled =
      options?.demoModeEnabled ??
      (process.env.NODE_ENV !== 'production' || process.env.ENABLE_LOCAL_DEMO_MODE === 'true');
    if (this.demoModeEnabled) {
      this.seedDemoIdentities();
    }
  }

  isDemoModeEnabled(): boolean {
    return this.demoModeEnabled;
  }

  private seedDemoIdentities() {
    // Comptes de démonstration pré-isolés (désactivés automatiquement en production)
    const demoPass = hashPassword(crypto.randomBytes(18).toString('hex'));
    const seeds: Omit<ServerUserRecord, 'passwordHash'>[] = [
      {
        id: 'usr-diop',
        organizationId: 'org-particulier-diop',
        organizationName: 'Famille Diop — Projet Almadies',
        organizationType: 'particulier',
        name: 'Cheikh Diop',
        email: 'cheikh.diop@exemple.sn',
        phone: '+221 77 412 88 90',
        role: 'particulier',
        status: 'active',
        isDemoAccount: true,
      },
      {
        id: 'usr-sall',
        organizationId: 'org-entreprise-teranga',
        organizationName: 'Teranga Construction SARL',
        organizationType: 'entreprise',
        name: 'Mamadou Sall',
        email: 'm.sall@terangabtp.sn',
        phone: '+221 77 520 14 33',
        role: 'admin',
        status: 'active',
        isDemoAccount: true,
      },
      {
        id: 'usr-ndoye',
        organizationId: 'org-entreprise-teranga',
        organizationName: 'Teranga Construction SARL',
        organizationType: 'entreprise',
        name: 'Awa Ndoye',
        email: 'awa.ndoye@terangabtp.sn',
        phone: '+221 78 310 45 12',
        role: 'comptable',
        status: 'active',
        isDemoAccount: true,
      },
      {
        id: 'usr-ba',
        organizationId: 'org-entreprise-teranga',
        organizationName: 'Teranga Construction SARL',
        organizationType: 'entreprise',
        name: 'Ibrahima Ba',
        email: 'i.ba@terangabtp.sn',
        phone: '+221 76 611 09 44',
        role: 'chef_chantier',
        status: 'active',
        isDemoAccount: true,
      },
      {
        id: 'usr-magasinier',
        organizationId: 'org-entreprise-teranga',
        organizationName: 'Teranga Construction SARL',
        organizationType: 'entreprise',
        name: 'Moussa Kane',
        email: 'magasin@terangabtp.sn',
        phone: '+221 77 800 11 22',
        role: 'magasinier',
        status: 'active',
        isDemoAccount: true,
      },
      {
        id: 'usr-client-teranga',
        organizationId: 'org-entreprise-teranga',
        organizationName: 'Teranga Construction SARL',
        organizationType: 'entreprise',
        name: 'SCI Horizon Invest',
        email: 'client.horizon@exemple.sn',
        phone: '+221 33 842 15 00',
        role: 'client',
        status: 'active',
        isDemoAccount: true,
      },
      {
        id: 'usr-super',
        organizationId: 'org-entreprise-teranga',
        organizationName: 'Teranga Construction SARL',
        organizationType: 'entreprise',
        name: 'Admin Plateforme',
        email: 'admin@btppro.sn',
        phone: '+221 33 820 00 10',
        role: 'super_admin',
        status: 'active',
        isDemoAccount: true,
      },
    ];

    for (const s of seeds) {
      this.usersByEmail.set(s.email, { ...s, passwordHash: demoPass });
    }
    this.clientAssignmentsByUserId.set('usr-client-teranga', new Set(['proj-immeuble-plateau']));
  }

  private recordAudit(entry: Omit<ServerAuthAuditEntry, 'id' | 'timestamp'>) {
    this.auditTrail.unshift({
      ...entry,
      id: `saud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    });
    if (this.auditTrail.length > 300) {
      this.auditTrail.length = 300;
    }
  }

  getAuditTrail(): ServerAuthAuditEntry[] {
    return this.auditTrail.slice(0, 100);
  }

  getClientAllowedProjectIds(userId: string): string[] {
    return Array.from(this.clientAssignmentsByUserId.get(userId) || []);
  }

  setClientAssignments(params: {
    actorSession: VerifiedSessionContext;
    targetUserId: string;
    projectIds: string[];
  }): { ok: true; projectIds: string[] } | { ok: false; status: number; code: string; message: string } {
    if (!['super_admin', 'admin', 'gestionnaire', 'particulier'].includes(params.actorSession.role)) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_CLIENT_ASSIGNMENT',
        message: 'Droits insuffisants pour modifier les affectations projets.',
      };
    }

    const target = Array.from(this.usersByEmail.values()).find((u) => u.id === params.targetUserId);
    if (!target) {
      return {
        ok: false,
        status: 404,
        code: 'USER_NOT_FOUND',
        message: 'Utilisateur cible introuvable.',
      };
    }
    if (
      params.actorSession.role !== 'super_admin' &&
      target.organizationId !== params.actorSession.organizationId
    ) {
      return {
        ok: false,
        status: 403,
        code: 'CROSS_TENANT_FORBIDDEN',
        message: 'Impossible de modifier les accès d’un utilisateur hors organisation.',
      };
    }

    const cleanIds = Array.from(
      new Set((params.projectIds || []).map((id) => String(id || '').trim()).filter(Boolean))
    );
    this.clientAssignmentsByUserId.set(target.id, new Set(cleanIds));

    this.recordAudit({
      event: 'CLIENT_ASSIGNMENTS_UPDATED',
      actorEmail: params.actorSession.email,
      organizationId: target.organizationId,
      role: params.actorSession.role,
      outcome: 'success',
      detail: `Affectation projets mise à jour pour ${target.email} (${cleanIds.length} projet(s))`,
    });

    return { ok: true, projectIds: cleanIds };
  }

  listOrgMembers(organizationId: string): Array<Omit<ServerUserRecord, 'passwordHash'> & { projectIds: string[] }> {
    return Array.from(this.usersByEmail.values())
      .filter((u) => u.organizationId === organizationId)
      .map(({ passwordHash: _, ...pub }) => ({
        ...pub,
        projectIds: this.getClientAllowedProjectIds(pub.id),
      }));
  }

  updateMemberAccess(params: {
    actorSession: VerifiedSessionContext;
    targetUserId: string;
    role?: UserRole;
    status?: 'active' | 'suspended';
    projectIds?: string[];
  }): { ok: true; member: Omit<ServerUserRecord, 'passwordHash'> & { projectIds: string[] } } | { ok: false; status: number; code: string; message: string } {
    if (!['super_admin', 'admin', 'particulier'].includes(params.actorSession.role)) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_MEMBER_MANAGEMENT',
        message: 'Seul un administrateur d’organisation peut modifier les accès collaborateurs.',
      };
    }

    const target = Array.from(this.usersByEmail.values()).find((u) => u.id === params.targetUserId);
    if (!target) {
      return { ok: false, status: 404, code: 'USER_NOT_FOUND', message: 'Membre introuvable.' };
    }
    if (
      params.actorSession.role !== 'super_admin' &&
      target.organizationId !== params.actorSession.organizationId
    ) {
      return {
        ok: false,
        status: 403,
        code: 'CROSS_TENANT_FORBIDDEN',
        message: 'Accès refusé : membre appartenant à une autre organisation.',
      };
    }
    if (target.role === 'super_admin' && params.actorSession.role !== 'super_admin') {
      return {
        ok: false,
        status: 403,
        code: 'PRIVILEGE_ESCALATION_DENIED',
        message: 'Impossible de modifier un Super Administrateur.',
      };
    }

    if (params.role) {
      if (params.role === 'super_admin' && params.actorSession.role !== 'super_admin') {
        return {
          ok: false,
          status: 403,
          code: 'PRIVILEGE_ESCALATION_DENIED',
          message: 'Attribution du rôle super_admin interdite.',
        };
      }
      target.role = params.role;
    }

    if (params.status === 'active' || params.status === 'suspended') {
      if (target.id === params.actorSession.userId && params.status === 'suspended') {
        return {
          ok: false,
          status: 400,
          code: 'CANNOT_SUSPEND_SELF',
          message: 'Vous ne pouvez pas suspendre votre propre compte.',
        };
      }
      target.status = params.status;
    }

    if (Array.isArray(params.projectIds)) {
      const cleanIds = Array.from(
        new Set(params.projectIds.map((id) => String(id || '').trim()).filter(Boolean))
      );
      this.clientAssignmentsByUserId.set(target.id, new Set(cleanIds));
    }

    this.recordAudit({
      event: 'ORG_MEMBER_UPDATED',
      actorEmail: params.actorSession.email,
      organizationId: target.organizationId,
      role: params.actorSession.role,
      outcome: 'success',
      detail: `Membre ${target.email} mis à jour (rôle=${target.role}, statut=${target.status})`,
    });

    const { passwordHash: _, ...pub } = target;
    return {
      ok: true,
      member: {
        ...pub,
        projectIds: this.getClientAllowedProjectIds(target.id),
      },
    };
  }

  createInvitation(params: {
    actorSession: VerifiedSessionContext;
    email: string;
    fullName?: string;
    role: Exclude<UserRole, 'super_admin'>;
    projectIds?: string[];
    ttlDays?: number;
    maxUsersQuota?: number;
  }): { ok: true; invitation: PublicInvitationRecord; inviteToken: string } | { ok: false; status: number; code: string; message: string } {
    if (!['super_admin', 'admin', 'particulier'].includes(params.actorSession.role)) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_INVITE',
        message: 'Seul le propriétaire ou administrateur de l’organisation peut inviter un collaborateur.',
      };
    }

    const cleanEmail = String(params.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, status: 400, code: 'INVALID_EMAIL', message: 'Adresse email invité invalide.' };
    }

    if (!INVITABLE_ROLES.has(params.role)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_ROLE',
        message: 'Rôle d’invitation invalide ou non autorisé.',
      };
    }

    if (this.usersByEmail.has(cleanEmail)) {
      return {
        ok: false,
        status: 409,
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'Un compte utilisateur existe déjà avec cet email.',
      };
    }

    const orgId = params.actorSession.organizationId;
    const activeCount = Array.from(this.usersByEmail.values()).filter(
      (u) => u.organizationId === orgId && u.status === 'active'
    ).length;
    const pendingCount = this.listOrgInvitations(orgId).filter((i) => i.status === 'pending').length;
    if (
      typeof params.maxUsersQuota === 'number' &&
      params.maxUsersQuota > 0 &&
      activeCount + pendingCount + 1 > params.maxUsersQuota
    ) {
      return {
        ok: false,
        status: 403,
        code: 'USER_QUOTA_EXCEEDED',
        message: `Quota utilisateurs du plan atteint (${activeCount + pendingCount}/${params.maxUsersQuota}).`,
      };
    }

    const actorUser = Array.from(this.usersByEmail.values()).find(
      (u) => u.id === params.actorSession.userId
    );
    const orgType: TenantType = actorUser?.organizationType || 'entreprise';
    const rawToken = `btp_inv_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = hashInvitationToken(rawToken);
    const ttlDays = Math.max(1, Math.min(30, params.ttlDays || DEFAULT_INVITE_TTL_DAYS));
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();

    const record: ServerInvitationRecord = {
      id: `inv-${crypto.randomUUID().slice(0, 8)}`,
      organizationId: orgId,
      organizationName: params.actorSession.organizationName,
      organizationType: orgType,
      email: cleanEmail,
      fullName: String(params.fullName || '').trim(),
      role: params.role,
      projectIds: Array.from(
        new Set((params.projectIds || []).map((id) => String(id || '').trim()).filter(Boolean))
      ),
      tokenHash,
      invitedBy: params.actorSession.name,
      status: 'pending',
      expiresAt,
      createdAt: new Date().toISOString(),
    };

    this.invitationsById.set(record.id, record);
    this.recordAudit({
      event: 'ORG_INVITATION_CREATED',
      actorEmail: params.actorSession.email,
      organizationId: orgId,
      role: params.actorSession.role,
      outcome: 'success',
      detail: `Invitation créée pour ${cleanEmail} (${params.role})`,
    });

    const { tokenHash: _, ...pub } = record;
    return { ok: true, invitation: pub, inviteToken: rawToken };
  }

  listOrgInvitations(organizationId: string): PublicInvitationRecord[] {
    const now = Date.now();
    const out: PublicInvitationRecord[] = [];
    for (const inv of this.invitationsById.values()) {
      if (inv.organizationId !== organizationId) continue;
      if (inv.status === 'pending' && Date.parse(inv.expiresAt) <= now) {
        inv.status = 'expired';
      }
      const { tokenHash: _, ...pub } = inv;
      out.push(pub);
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  revokeInvitation(params: {
    actorSession: VerifiedSessionContext;
    invitationId: string;
  }): { ok: true; invitation: PublicInvitationRecord } | { ok: false; status: number; code: string; message: string } {
    if (!['super_admin', 'admin', 'particulier'].includes(params.actorSession.role)) {
      return { ok: false, status: 403, code: 'FORBIDDEN_INVITE_REVOKE', message: 'Action non autorisée.' };
    }
    const inv = this.invitationsById.get(params.invitationId);
    if (!inv) {
      return { ok: false, status: 404, code: 'INVITATION_NOT_FOUND', message: 'Invitation introuvable.' };
    }
    if (
      params.actorSession.role !== 'super_admin' &&
      inv.organizationId !== params.actorSession.organizationId
    ) {
      return { ok: false, status: 403, code: 'CROSS_TENANT_FORBIDDEN', message: 'Invitation hors organisation.' };
    }
    if (inv.status === 'accepted') {
      return { ok: false, status: 400, code: 'INVITATION_ALREADY_USED', message: 'Invitation déjà acceptée.' };
    }

    inv.status = 'revoked';
    inv.revokedAt = new Date().toISOString();
    const { tokenHash: _, ...pub } = inv;
    return { ok: true, invitation: pub };
  }

  acceptInvitation(params: {
    token: string;
    name: string;
    password: string;
    phone?: string;
  }): { ok: true; token: string; session: VerifiedSessionContext; user: Omit<ServerUserRecord, 'passwordHash'>; projectIds: string[] } | { ok: false; status: number; code: string; message: string } {
    const rawToken = String(params.token || '').trim();
    const cleanName = String(params.name || '').trim();
    const pass = String(params.password || '');

    if (!rawToken) {
      return { ok: false, status: 400, code: 'INVALID_INVITE_TOKEN', message: 'Jeton d’invitation requis.' };
    }
    if (cleanName.length < 2) {
      return { ok: false, status: 400, code: 'INVALID_NAME', message: 'Nom complet requis (min. 2 caractères).' };
    }
    if (pass.length < 8) {
      return { ok: false, status: 400, code: 'WEAK_PASSWORD', message: 'Mot de passe trop court (min. 8 caractères).' };
    }

    const expectedHash = hashInvitationToken(rawToken);
    const inv = Array.from(this.invitationsById.values()).find((i) => i.tokenHash === expectedHash);
    if (!inv) {
      return {
        ok: false,
        status: 404,
        code: 'INVITATION_NOT_FOUND',
        message: 'Jeton d’invitation invalide ou introuvable.',
      };
    }

    if (inv.status !== 'pending') {
      return {
        ok: false,
        status: 409,
        code: 'INVITATION_NOT_ACTIVE',
        message: `Cette invitation n’est plus active (statut : ${inv.status}).`,
      };
    }
    if (Date.parse(inv.expiresAt) <= Date.now()) {
      inv.status = 'expired';
      return {
        ok: false,
        status: 410,
        code: 'INVITATION_EXPIRED',
        message: 'Ce lien d’invitation a expiré.',
      };
    }
    if (this.usersByEmail.has(inv.email)) {
      return {
        ok: false,
        status: 409,
        code: 'EMAIL_EXISTS',
        message: 'Un compte existe déjà pour cet email.',
      };
    }

    const record: ServerUserRecord = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      organizationId: inv.organizationId,
      organizationName: inv.organizationName,
      organizationType: inv.organizationType,
      name: cleanName,
      email: inv.email,
      phone: String(params.phone || '').trim(),
      role: inv.role,
      status: 'active',
      passwordHash: hashPassword(pass),
      isDemoAccount: false,
    };

    this.usersByEmail.set(record.email, record);
    if (inv.projectIds.length > 0) {
      this.clientAssignmentsByUserId.set(record.id, new Set(inv.projectIds));
    }

    inv.status = 'accepted';
    inv.acceptedAt = new Date().toISOString();

    const session = this.toSessionContext(record);
    const sessionToken = signSessionToken(session, this.secret);

    this.recordAudit({
      event: 'ORG_INVITATION_ACCEPTED',
      actorEmail: record.email,
      organizationId: record.organizationId,
      role: record.role,
      outcome: 'success',
      detail: `Collaborateur activé via invitation (${record.role})`,
    });

    const { passwordHash: _, ...publicUser } = record;
    return {
      ok: true,
      token: sessionToken,
      session,
      user: publicUser,
      projectIds: [...inv.projectIds],
    };
  }

  registerAccount(params: {
    name: string;
    email: string;
    password: string;
    accountType: TenantType;
    organizationName?: string;
    phone?: string;
    inviteToken?: string;
  }): { ok: true; token: string; session: VerifiedSessionContext; user: Omit<ServerUserRecord, 'passwordHash'> } | { ok: false; status: number; code: string; message: string } {
    if (params.inviteToken && String(params.inviteToken).trim()) {
      const accepted = this.acceptInvitation({
        token: String(params.inviteToken),
        name: params.name,
        password: params.password,
        phone: params.phone,
      });
      if (!accepted.ok) return accepted;
      return {
        ok: true,
        token: accepted.token,
        session: accepted.session,
        user: accepted.user,
      };
    }

    const cleanEmail = String(params.email || '').trim().toLowerCase();
    const cleanName = String(params.name || '').trim();
    const pass = String(params.password || '');

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, status: 400, code: 'INVALID_EMAIL', message: 'Adresse email invalide.' };
    }
    if (cleanName.length < 2) {
      return { ok: false, status: 400, code: 'INVALID_NAME', message: 'Nom complet requis (min. 2 caractères).' };
    }
    if (pass.length < 8) {
      return {
        ok: false,
        status: 400,
        code: 'WEAK_PASSWORD',
        message: 'Mot de passe trop court (8 caractères minimum requis).',
      };
    }
    if (this.usersByEmail.has(cleanEmail)) {
      return {
        ok: false,
        status: 409,
        code: 'EMAIL_EXISTS',
        message: 'Un compte existe déjà avec cette adresse email.',
      };
    }

    // Sécurité : l'auto-inscription crée un tenant isolé et ne peut JAMAIS attribuer super_admin
    const orgId = `org-${params.accountType}-${crypto.randomUUID().slice(0, 8)}`;
    const orgName =
      String(params.organizationName || '').trim() ||
      (params.accountType === 'particulier'
        ? `${cleanName} — Projet Construction`
        : `${cleanName} BTP`);
    const assignedRole: UserRole = params.accountType === 'particulier' ? 'particulier' : 'admin';

    const record: ServerUserRecord = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      organizationId: orgId,
      organizationName: orgName,
      organizationType: params.accountType,
      name: cleanName,
      email: cleanEmail,
      phone: String(params.phone || '').trim(),
      role: assignedRole,
      status: 'active',
      passwordHash: hashPassword(pass),
      isDemoAccount: false,
    };

    this.usersByEmail.set(cleanEmail, record);
    const session = this.toSessionContext(record);
    const token = signSessionToken(session, this.secret);
    this.recordAudit({
      event: 'AUTH_REGISTER',
      actorEmail: cleanEmail,
      organizationId: orgId,
      role: assignedRole,
      outcome: 'success',
      detail: `Nouveau tenant isolé créé (${params.accountType})`,
    });

    const { passwordHash: _, ...publicUser } = record;
    return { ok: true, token, session, user: publicUser };
  }

  loginWithPassword(params: {
    email: string;
    password: string;
  }): { ok: true; token: string; session: VerifiedSessionContext; user: Omit<ServerUserRecord, 'passwordHash'> } | { ok: false; status: number; code: string; message: string } {
    const cleanEmail = String(params.email || '').trim().toLowerCase();
    const pass = String(params.password || '');
    const record = this.usersByEmail.get(cleanEmail);

    if (!record || !verifyPassword(pass, record.passwordHash)) {
      this.recordAudit({
        event: 'AUTH_LOGIN_FAILED',
        actorEmail: cleanEmail || 'unknown',
        organizationId: record?.organizationId || 'none',
        role: record?.role || 'none',
        outcome: 'denied',
        detail: 'Identifiants invalides',
      });
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Email ou mot de passe incorrect.',
      };
    }

    if (record.status !== 'active') {
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_SUSPENDED',
        message: 'Ce compte est actuellement suspendu.',
      };
    }

    const session = this.toSessionContext(record);
    const token = signSessionToken(session, this.secret);
    this.recordAudit({
      event: 'AUTH_LOGIN',
      actorEmail: cleanEmail,
      organizationId: record.organizationId,
      role: record.role,
      outcome: 'success',
      detail: 'Connexion vérifiée côté serveur',
    });

    const { passwordHash: _, ...publicUser } = record;
    return { ok: true, token, session, user: publicUser };
  }

  /**
   * Émet une session de prévisualisation uniquement si le mode démo est activé
   * (jamais en production sans ENABLE_LOCAL_DEMO_MODE=true).
   */
  issueDemoSession(params: {
    organizationId: string;
    role: UserRole;
  }): { ok: true; token: string; session: VerifiedSessionContext } | { ok: false; status: number; code: string; message: string } {
    if (!this.demoModeEnabled) {
      return {
        ok: false,
        status: 403,
        code: 'DEMO_MODE_DISABLED',
        message: 'Le mode démonstration est désactivé en environnement de production.',
      };
    }

    const allowedDemoOrgs = new Set(['org-particulier-diop', 'org-entreprise-teranga']);
    if (!allowedDemoOrgs.has(params.organizationId)) {
      return {
        ok: false,
        status: 403,
        code: 'DEMO_ORG_FORBIDDEN',
        message: 'Cette organisation n’est pas éligible à une session démo.',
      };
    }

    const match =
      Array.from(this.usersByEmail.values()).find(
        (u) => u.isDemoAccount && u.organizationId === params.organizationId && u.role === params.role
      ) ??
      Array.from(this.usersByEmail.values()).find(
        (u) => u.isDemoAccount && u.organizationId === params.organizationId
      );

    if (!match) {
      return {
        ok: false,
        status: 404,
        code: 'DEMO_PERSONA_NOT_FOUND',
        message: 'Profil de démonstration introuvable.',
      };
    }

    const session: VerifiedSessionContext = {
      userId: match.id,
      email: match.email,
      name: match.name,
      organizationId: match.organizationId,
      organizationName: match.organizationName,
      role: params.role,
      isDemoSession: true,
      authMode: 'server-session',
      expiresAt: Date.now() + SESSION_TTL_MS,
    };

    const token = signSessionToken(session, this.secret);
    return { ok: true, token, session };
  }

  changePassword(params: {
    email: string;
    currentPassword: string;
    newPassword: string;
  }): { ok: true } | { ok: false; status: number; code: string; message: string } {
    const record = this.usersByEmail.get(params.email.toLowerCase());
    if (!record || record.isDemoAccount) {
      return {
        ok: false,
        status: 403,
        code: 'CANNOT_CHANGE_DEMO_PASSWORD',
        message: 'Créez un compte dédié pour définir et modifier un mot de passe personnel.',
      };
    }
    if (!verifyPassword(params.currentPassword, record.passwordHash)) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Mot de passe actuel incorrect.',
      };
    }
    if (params.newPassword.length < 8) {
      return {
        ok: false,
        status: 400,
        code: 'WEAK_PASSWORD',
        message: 'Le nouveau mot de passe doit contenir au moins 8 caractères.',
      };
    }
    record.passwordHash = hashPassword(params.newPassword);
    this.recordAudit({
      event: 'AUTH_PASSWORD_CHANGED',
      actorEmail: record.email,
      organizationId: record.organizationId,
      role: record.role,
      outcome: 'success',
      detail: 'Mot de passe mis à jour après vérification',
    });
    return { ok: true };
  }

  verifyToken(token: string): VerifiedSessionContext | null {
    return verifySessionToken(token, this.secret, this.revokedTokens);
  }

  revokeToken(token: string, session?: VerifiedSessionContext | null) {
    if (token) {
      this.revokedTokens.add(token);
      if (this.revokedTokens.size > 5000) {
        const first = this.revokedTokens.values().next().value;
        if (first) this.revokedTokens.delete(first);
      }
    }
    if (session) {
      this.recordAudit({
        event: 'AUTH_LOGOUT',
        actorEmail: session.email,
        organizationId: session.organizationId,
        role: session.role,
        outcome: 'success',
        detail: 'Session révoquée côté serveur',
      });
    }
  }

  private toSessionContext(record: ServerUserRecord): VerifiedSessionContext {
    return {
      userId: record.id,
      email: record.email,
      name: record.name,
      organizationId: record.organizationId,
      organizationName: record.organizationName,
      role: record.role,
      isDemoSession: record.isDemoAccount,
      authMode: 'server-session',
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
  }
}
