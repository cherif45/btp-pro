import type { TenantType, UserAccount, UserRole } from '../types/btp';
import type { VerifiedSessionContext } from '../utils/rbacPolicy';
import type { PublicInvitationRecord } from '../utils/serverAuthStore';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

// Jeton Bearer personnalisé conservé UNIQUEMENT en mémoire JavaScript (jamais dans localStorage)
// + cookie HttpOnly côté serveur pour survivre aux rechargements sans exposition XSS.
let inMemoryBearerToken: string | null = null;

export function getAuthHeaders(): Record<string, string> {
  if (!inMemoryBearerToken) return {};
  return { Authorization: `Bearer ${inMemoryBearerToken}` };
}

export function setInMemoryAuthToken(token: string | null) {
  inMemoryBearerToken = token;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  demoModeEnabled?: boolean;
  session: VerifiedSessionContext | null;
  token?: string;
}

export interface OrgMemberSummary {
  id: string;
  organizationId: string;
  organizationName: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  status: 'active' | 'suspended';
  isDemoAccount: boolean;
  projectIds: string[];
}

export async function fetchSessionState(): Promise<{
  session: VerifiedSessionContext | null;
  demoModeEnabled: boolean;
}> {
  if (isSupabaseConfigured()) {
    const client = getSupabaseClient();
    if (client) {
      const { data } = await client.auth.getSession();
      const accessToken = data.session?.access_token;
      if (accessToken) {
        setInMemoryAuthToken(accessToken);
        const res = await fetch('/api/auth/session', {
          headers: { Authorization: `Bearer ${accessToken}` },
          credentials: 'same-origin',
        });
        if (res.ok) {
          const payload = (await res.json()) as AuthSessionResponse;
          return {
            session: payload.session,
            demoModeEnabled: Boolean(payload.demoModeEnabled),
          };
        }
      }
    }
  }

  const res = await fetch('/api/auth/session', {
    headers: getAuthHeaders(),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    return { session: null, demoModeEnabled: false };
  }
  const payload = (await res.json()) as AuthSessionResponse;
  return {
    session: payload.session,
    demoModeEnabled: Boolean(payload.demoModeEnabled),
  };
}

export async function fetchCurrentAuthSession(): Promise<VerifiedSessionContext | null> {
  const { session } = await fetchSessionState();
  return session;
}

export async function loginWithEmailPassword(params: {
  email: string;
  password: string;
}): Promise<{ session: VerifiedSessionContext; user?: Partial<UserAccount> }> {
  if (isSupabaseConfigured()) {
    const client = getSupabaseClient();
    if (client) {
      const { data, error } = await client.auth.signInWithPassword({
        email: params.email.trim(),
        password: params.password,
      });
      if (error || !data.session) {
        throw new Error(error?.message || 'Identifiants Supabase invalides.');
      }
      setInMemoryAuthToken(data.session.access_token);
      const session = await fetchCurrentAuthSession();
      if (!session) {
        throw new Error('Profil utilisateur introuvable dans Supabase.');
      }
      return { session };
    }
  }

  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    token?: string;
    session?: VerifiedSessionContext;
    user?: UserAccount;
  };
  if (!res.ok || !data.session) {
    throw new Error(data.message || 'Connexion refusée par le serveur.');
  }
  if (data.token) setInMemoryAuthToken(data.token);
  return { session: data.session, user: data.user };
}

export async function registerNewAccount(params: {
  name: string;
  email: string;
  password: string;
  accountType: TenantType;
  organizationName?: string;
  phone?: string;
  inviteToken?: string;
}): Promise<{
  session: VerifiedSessionContext | null;
  requiresEmailConfirmation?: boolean;
  user?: UserAccount;
}> {
  if (isSupabaseConfigured()) {
    const client = getSupabaseClient();
    if (client) {
      const { data, error } = await client.auth.signUp({
        email: params.email.trim(),
        password: params.password,
        options: {
          data: {
            full_name: params.name.trim(),
            account_type: params.accountType,
            organization_name: params.organizationName?.trim() || '',
            phone: params.phone?.trim() || '',
            invite_token: params.inviteToken?.trim() || '',
          },
        },
      });
      if (error) {
        throw new Error(error.message);
      }
      if (!data.session) {
        return { session: null, requiresEmailConfirmation: true };
      }
      setInMemoryAuthToken(data.session.access_token);
      const session = await fetchCurrentAuthSession();
      return { session };
    }
  }

  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    token?: string;
    session?: VerifiedSessionContext;
    user?: UserAccount;
  };
  if (!res.ok || !data.session) {
    throw new Error(data.message || 'Création de compte impossible.');
  }
  if (data.token) setInMemoryAuthToken(data.token);
  return { session: data.session, user: data.user };
}

export async function acceptOrgInvitation(params: {
  token: string;
  name: string;
  password: string;
  phone?: string;
}): Promise<{
  session: VerifiedSessionContext;
  user?: UserAccount;
  projectIds: string[];
}> {
  const res = await fetch('/api/org/invitations/accept', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    token?: string;
    session?: VerifiedSessionContext;
    user?: UserAccount;
    projectIds?: string[];
  };
  if (!res.ok || !data.session) {
    throw new Error(data.message || 'Acceptation de l’invitation impossible.');
  }
  if (data.token) setInMemoryAuthToken(data.token);
  return {
    session: data.session,
    user: data.user,
    projectIds: Array.isArray(data.projectIds) ? data.projectIds : [],
  };
}

export async function fetchOrgMembersAndInvitations(organizationId?: string): Promise<{
  members: OrgMemberSummary[];
  invitations: PublicInvitationRecord[];
}> {
  const qs = organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : '';
  const res = await fetch(`/api/org/members${qs}`, {
    headers: getAuthHeaders(),
    credentials: 'same-origin',
  });
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    members?: OrgMemberSummary[];
    invitations?: PublicInvitationRecord[];
  };
  if (!res.ok) {
    throw new Error(data.message || 'Impossible de charger les membres et invitations.');
  }
  return {
    members: data.members || [],
    invitations: data.invitations || [],
  };
}

export async function createOrgInvitation(params: {
  email: string;
  fullName?: string;
  role: Exclude<UserRole, 'super_admin'>;
  projectIds?: string[];
  maxUsersQuota?: number;
}): Promise<{ invitation: PublicInvitationRecord; inviteToken: string }> {
  const res = await fetch('/api/org/invitations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    credentials: 'same-origin',
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    invitation?: PublicInvitationRecord;
    inviteToken?: string;
  };
  if (!res.ok || !data.invitation || !data.inviteToken) {
    throw new Error(data.message || 'Impossible de créer l’invitation.');
  }
  return { invitation: data.invitation, inviteToken: data.inviteToken };
}

export async function revokeOrgInvitation(invitationId: string): Promise<PublicInvitationRecord> {
  const res = await fetch(`/api/org/invitations/${encodeURIComponent(invitationId)}/revoke`, {
    method: 'POST',
    headers: getAuthHeaders(),
    credentials: 'same-origin',
  });
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    invitation?: PublicInvitationRecord;
  };
  if (!res.ok || !data.invitation) {
    throw new Error(data.message || 'Impossible de révoquer cette invitation.');
  }
  return data.invitation;
}

export async function updateOrgMemberAccess(
  memberId: string,
  patch: {
    role?: UserRole;
    status?: 'active' | 'suspended';
    projectIds?: string[];
  }
): Promise<OrgMemberSummary> {
  const res = await fetch(`/api/org/members/${encodeURIComponent(memberId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    credentials: 'same-origin',
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    member?: OrgMemberSummary;
  };
  if (!res.ok || !data.member) {
    throw new Error(data.message || 'Impossible de mettre à jour ce collaborateur.');
  }
  return data.member;
}

export async function requestPasswordResetEmail(email: string): Promise<{ message: string }> {
  if (isSupabaseConfigured()) {
    const client = getSupabaseClient();
    if (client) {
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/?auth=reset`,
      });
      if (error) throw new Error(error.message);
      return {
        message: 'Email de réinitialisation envoyé via Supabase Auth.',
      };
    }
  }

  const res = await fetch('/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ email }),
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) {
    throw new Error(data.message || 'Demande refusée.');
  }
  return {
    message:
      data.message ||
      'Demande enregistrée. Connectez Supabase Auth (SMTP) pour expédier les liens de récupération.',
  };
}

export async function changeAccountPassword(params: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  if (isSupabaseConfigured()) {
    const client = getSupabaseClient();
    if (client) {
      const { error } = await client.auth.updateUser({ password: params.newPassword });
      if (error) throw new Error(error.message);
      return;
    }
  }

  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    credentials: 'same-origin',
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) {
    throw new Error(data.message || 'Mise à jour du mot de passe refusée.');
  }
}

export async function switchDemoSession(params: {
  organizationId: string;
  role: UserRole;
}): Promise<VerifiedSessionContext | null> {
  if (isSupabaseConfigured()) return null;
  const res = await fetch('/api/auth/demo-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(params),
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    session?: VerifiedSessionContext;
  };
  if (data.token) setInMemoryAuthToken(data.token);
  return data.session ?? null;
}

export async function logoutCurrentSession(): Promise<void> {
  if (isSupabaseConfigured()) {
    const client = getSupabaseClient();
    await client?.auth.signOut();
  }
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: getAuthHeaders(),
    credentials: 'same-origin',
  }).catch(() => undefined);
  setInMemoryAuthToken(null);
}
