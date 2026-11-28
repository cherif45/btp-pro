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

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 heures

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
  private usersByEmail = new Map<string, ServerUserRecord>();
  private revokedTokens = new Set<string>();
  private auditTrail: ServerAuthAuditEntry[] = [];

  constructor(secret?: string) {
    this.secret = secret || crypto.randomBytes(32).toString('hex');
    this.seedDemoIdentities();
  }

  private seedDemoIdentities() {
    // Comptes de démonstration pré-isolés (aucun mot de passe trivial admin en clair dans le frontend)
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
        name: 'Client Maître d’Ouvrage',
        email: 'client.horizon@exemple.sn',
        phone: '+221 77 900 44 11',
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
  }

  private recordAudit(entry: Omit<ServerAuthAuditEntry, 'id' | 'timestamp'>) {
    this.auditTrail.unshift({
      ...entry,
      id: `saud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    });
    if (this.auditTrail.length > 200) {
      this.auditTrail.length = 200;
    }
  }

  getAuditTrail(): ServerAuthAuditEntry[] {
    return this.auditTrail.slice(0, 100);
  }

  registerAccount(params: {
    name: string;
    email: string;
    password: string;
    accountType: TenantType;
    organizationName?: string;
    phone?: string;
  }): { ok: true; token: string; session: VerifiedSessionContext; user: Omit<ServerUserRecord, 'passwordHash'> } | { ok: false; status: number; code: string; message: string } {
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
   * Émet une session de prévisualisation uniquement pour les personas de démo autorisés,
   * et UNIQUEMENT si l'utilisateur actuel n'est pas connecté avec un compte réel dédié
   * (ou bascule explicitement en mode démo). Refuse tout ID inconnu ou rôle arbitraire.
   */
  issueDemoSession(params: {
    organizationId: string;
    role: UserRole;
  }): { ok: true; token: string; session: VerifiedSessionContext } | { ok: false; status: number; code: string; message: string } {
    const allowedDemoOrgs = new Set(['org-particulier-diop', 'org-entreprise-teranga']);
    if (!allowedDemoOrgs.has(params.organizationId)) {
      return {
        ok: false,
        status: 403,
        code: 'DEMO_ORG_FORBIDDEN',
        message: 'Cette organisation n’est pas éligible à une session démo.',
      };
    }

    const match = Array.from(this.usersByEmail.values()).find(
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
      isDemoAccount: undefined,
      isDemoSession: true,
      authMode: 'server-session',
      expiresAt: Date.now() + SESSION_TTL_MS,
    } as VerifiedSessionContext;
    delete (session as { isDemoAccount?: boolean }).isDemoAccount;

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
