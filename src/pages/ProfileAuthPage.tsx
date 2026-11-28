import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  LogOut,
  MailPlus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TicketCheck,
  User,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  BtpAppState,
  Organization,
  TenantType,
  UserAccount,
  UserRole,
  WorkspaceSpace,
} from '../types/btp';
import { ROLE_LABELS, WORKSPACE_SPACES } from '../config/btpConstants';
import {
  checkOrganizationQuota,
  getEffectiveOrgQuotas,
  type VerifiedSessionContext,
} from '../utils/rbacPolicy';
import type { PublicInvitationRecord } from '../utils/serverAuthStore';
import {
  acceptOrgInvitation,
  changeAccountPassword,
  createOrgInvitation,
  fetchOrgMembersAndInvitations,
  loginWithEmailPassword,
  logoutCurrentSession,
  registerNewAccount,
  requestPasswordResetEmail,
  revokeOrgInvitation,
  updateOrgMemberAccess,
  type OrgMemberSummary,
} from '../services/authService';
import { createId, filterByOrganization } from '../services/repository';
import { isSupabaseConfigured } from '../services/supabaseClient';
import { SafeImage } from '../components/ui/SafeImage';
import { ConfirmDialog } from '../components/ui/Modal';
import { SegmentedTabs } from '../components/ui/PremiumCard';
import { StatusLabel } from '../components/ui/StatusBadge';

interface ProfileAuthPageProps {
  currentUser: UserAccount;
  organization: Organization;
  activeSpace: WorkspaceSpace;
  authSession: VerifiedSessionContext | null;
  state?: BtpAppState;
  onUpdateState?: (updater: (prev: BtpAppState) => BtpAppState) => void;
  demoModeEnabled?: boolean;
  isAuthGateMode?: boolean;
  onAuthSuccess: (session: VerifiedSessionContext, userHint?: Partial<UserAccount>) => void;
  onLogout: () => Promise<void> | void;
  onChangeSpace: (space: WorkspaceSpace) => void;
  onResetDemo: () => void;
}

const INVITABLE_ROLES: Array<Exclude<UserRole, 'super_admin'>> = [
  'chef_chantier',
  'comptable',
  'magasinier',
  'ouvrier',
  'client',
  'gestionnaire',
  'admin',
];

export const ProfileAuthPage: React.FC<ProfileAuthPageProps> = ({
  currentUser,
  organization,
  activeSpace,
  authSession,
  state,
  onUpdateState,
  demoModeEnabled = true,
  isAuthGateMode = false,
  onAuthSuccess,
  onLogout,
  onChangeSpace,
  onResetDemo,
}) => {
  const [authView, setAuthView] = useState<
    'profile' | 'team' | 'login' | 'register' | 'invite' | 'forgot' | 'reset'
  >(() => (isAuthGateMode ? 'login' : 'profile'));
  const [authNotice, setAuthNotice] = useState('');
  const [authError, setAuthError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const [loginEmail, setLoginEmail] = useState(isAuthGateMode ? '' : currentUser.email);
  const [loginPass, setLoginPass] = useState('');
  const [regName, setRegName] = useState('');
  const [regProfile, setRegProfile] = useState<TenantType>('entreprise');
  const [regOrgName, setRegOrgName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPass, setRegPass] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [currentPass, setCurrentPass] = useState('');
  const [resetPass, setResetPass] = useState('');
  const [resetConfirmPass, setResetConfirmPass] = useState('');

  // Accept Invitation form
  const [inviteTokenInput, setInviteTokenInput] = useState('');
  const [inviteFullNameInput, setInviteFullNameInput] = useState('');
  const [invitePhoneInput, setInvitePhoneInput] = useState('');
  const [invitePasswordInput, setInvitePasswordInput] = useState('');

  // Team & Collaborators management
  const [serverMembers, setServerMembers] = useState<OrgMemberSummary[] | null>(null);
  const [serverInvitations, setServerInvitations] = useState<PublicInvitationRecord[] | null>(null);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamError, setTeamError] = useState('');
  const [teamNotice, setTeamNotice] = useState('');
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const [newInviteEmail, setNewInviteEmail] = useState('');
  const [newInviteName, setNewInviteName] = useState('');
  const [newInviteRole, setNewInviteRole] = useState<Exclude<UserRole, 'super_admin'>>('chef_chantier');
  const [newInviteProjectIds, setNewInviteProjectIds] = useState<string[]>([]);

  const supabaseLive = isSupabaseConfigured();
  const isRealAuthenticatedUser = Boolean(authSession && !authSession.isDemoSession);
  const canSwitchSpaces =
    demoModeEnabled && (!isRealAuthenticatedUser || authSession?.role === 'super_admin');
  const effectiveRole: UserRole = authSession?.role || currentUser.role;
  const canManageTeam =
    !isAuthGateMode &&
    (effectiveRole === 'admin' ||
      effectiveRole === 'particulier' ||
      effectiveRole === 'super_admin');

  const orgProjects = useMemo(
    () => (state ? filterByOrganization(state.projects, organization.id) : []),
    [state, organization.id]
  );

  const localOrgUsers = useMemo(
    () => (state ? filterByOrganization(state.users, organization.id) : []),
    [state, organization.id]
  );

  const localOrgInvitations = useMemo(
    () => (state ? filterByOrganization(state.invitations || [], organization.id) : []),
    [state, organization.id]
  );

  const effectiveQuotas = useMemo(
    () => (state ? getEffectiveOrgQuotas(state, organization.id) : null),
    [state, organization.id]
  );

  const loadTeamDirectory = async () => {
    if (!canManageTeam || !authSession) return;
    setTeamLoading(true);
    setTeamError('');
    try {
      const res = await fetchOrgMembersAndInvitations(organization.id);
      setServerMembers(res.members);
      setServerInvitations(res.invitations);
    } catch {
      // Fallback transparently to local state when server session has not been established yet
      setServerMembers(null);
      setServerInvitations(null);
    } finally {
      setTeamLoading(false);
    }
  };

  useEffect(() => {
    if (authView === 'team' && canManageTeam) {
      void loadTeamDirectory();
    }
  }, [authView, organization.id, canManageTeam]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setAuthError('');
    setAuthNotice('');
    setIsSubmitting(true);
    try {
      const res = await loginWithEmailPassword({
        email: loginEmail.trim(),
        password: loginPass,
      });
      setLoginPass('');
      onAuthSuccess(res.session, res.user);
      setAuthNotice(`Connecté avec succès en tant que ${res.session.name} (${res.session.organizationName}).`);
      if (!isAuthGateMode) {
        setAuthView('profile');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Échec de connexion.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setAuthError('');
    setAuthNotice('');
    if (regPass.length < 8) {
      setAuthError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await registerNewAccount({
        name: regName.trim(),
        email: regEmail.trim(),
        password: regPass,
        accountType: regProfile,
        organizationName: regOrgName.trim() || undefined,
      });
      if (res.requiresEmailConfirmation || !res.session) {
        setAuthNotice(
          'Compte créé dans Supabase Auth. Confirmez votre adresse email via le lien reçu pour activer votre session.'
        );
        return;
      }
      setRegPass('');
      onAuthSuccess(res.session, res.user);
      setAuthNotice(`Compte créé et espace isolé activé : ${res.session.organizationName}.`);
      if (!isAuthGateMode) {
        setAuthView('profile');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Impossible de créer le compte.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAcceptInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setAuthError('');
    setAuthNotice('');
    if (invitePasswordInput.length < 8) {
      setAuthError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await acceptOrgInvitation({
        token: inviteTokenInput.trim(),
        name: inviteFullNameInput.trim(),
        password: invitePasswordInput,
        phone: invitePhoneInput.trim() || undefined,
      });
      if (onUpdateState) {
        onUpdateState((prev) => {
          const exists = prev.users.some((u) => u.id === res.session.userId);
          const nextUsers = exists
            ? prev.users
            : [
                ...prev.users,
                {
                  id: res.session.userId,
                  organizationId: res.session.organizationId,
                  name: res.session.name,
                  email: res.session.email,
                  phone: invitePhoneInput.trim() || '+221 77 000 00 00',
                  role: res.session.role,
                  status: 'active' as const,
                },
              ];
          const today = new Date().toISOString().slice(0, 10);
          const nextProjectMembers = [
            ...(prev.projectMembers || []),
            ...res.projectIds
              .filter(
                (pid) =>
                  !(prev.projectMembers || []).some(
                    (pm) => pm.projectId === pid && pm.userId === res.session.userId
                  )
              )
              .map((pid) => ({
                id: createId('pm'),
                organizationId: res.session.organizationId,
                projectId: pid,
                userId: res.session.userId,
                roleOverride: res.session.role,
                canViewFinances: ['admin', 'gestionnaire', 'comptable', 'particulier'].includes(
                  res.session.role
                ),
                canEdit: res.session.role !== 'client',
                createdAt: today,
              })),
          ];
          return {
            ...prev,
            users: nextUsers,
            projectMembers: nextProjectMembers,
          };
        });
      }
      setInviteTokenInput('');
      setInvitePasswordInput('');
      onAuthSuccess(res.session, res.user);
      setAuthNotice(
        `Invitation acceptée ! Bienvenue dans ${res.session.organizationName} (${ROLE_LABELS[res.session.role]}).`
      );
      if (!isAuthGateMode) {
        setAuthView('profile');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invitation invalide ou expirée.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setAuthError('');
    setAuthNotice('');
    setIsSubmitting(true);
    try {
      const res = await requestPasswordResetEmail(forgotEmail.trim());
      setAuthNotice(res.message);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Demande impossible.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setAuthError('');
    setAuthNotice('');
    if (resetPass !== resetConfirmPass) {
      setAuthError('Les deux mots de passe saisis ne correspondent pas.');
      return;
    }
    if (resetPass.length < 8) {
      setAuthError('Le nouveau mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    setIsSubmitting(true);
    try {
      await changeAccountPassword({
        currentPassword: currentPass,
        newPassword: resetPass,
      });
      setCurrentPass('');
      setResetPass('');
      setResetConfirmPass('');
      setAuthNotice('Mot de passe mis à jour avec succès sur votre session sécurisée.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Modification du mot de passe refusée.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignOutClick = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setAuthError('');
    setAuthNotice('');
    try {
      await logoutCurrentSession();
      await onLogout();
      setAuthNotice(
        demoModeEnabled
          ? 'Session fermée. Retour au bac à sable de démonstration isolé.'
          : 'Session fermée.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setTeamError('');
    setTeamNotice('');
    setGeneratedToken(null);

    if (state) {
      const quotaCheck = checkOrganizationQuota(state, organization.id, 'users', 1);
      if (!quotaCheck.allowed) {
        setTeamError(
          quotaCheck.message || 'Quota maximum de collaborateurs atteint pour votre abonnement.'
        );
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const maxUsersQuota = effectiveQuotas?.maxUsers;
      const result = await createOrgInvitation({
        email: newInviteEmail.trim(),
        fullName: newInviteName.trim() || undefined,
        role: newInviteRole,
        projectIds: newInviteProjectIds,
        maxUsersQuota,
      });
      setGeneratedToken(result.inviteToken);
      setTeamNotice(
        `Invitation créée pour ${result.invitation.email} (${ROLE_LABELS[result.invitation.role]}).`
      );
      setNewInviteEmail('');
      setNewInviteName('');
      setNewInviteProjectIds([]);

      if (onUpdateState) {
        onUpdateState((prev) => ({
          ...prev,
          invitations: [
            {
              id: result.invitation.id,
              organizationId: result.invitation.organizationId,
              email: result.invitation.email,
              fullName: result.invitation.fullName,
              role: result.invitation.role,
              projectIds: result.invitation.projectIds,
              status: result.invitation.status,
              invitedBy: result.invitation.invitedBy,
              expiresAt: result.invitation.expiresAt.slice(0, 10),
              createdAt: result.invitation.createdAt.slice(0, 10),
            },
            ...(prev.invitations || []),
          ],
          auditLogs: [
            {
              id: createId('aud'),
              organizationId: organization.id,
              actorName: currentUser.name,
              action: 'INVITATION_MEMBRE',
              entity: 'OrgInvitation',
              details: `Invitation envoyée à ${result.invitation.email} (${result.invitation.role})`,
              timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
            },
            ...prev.auditLogs,
          ],
        }));
      }
      await loadTeamDirectory();
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Impossible de créer l’invitation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevokeInvitation = async (invitationId: string) => {
    setTeamError('');
    setTeamNotice('');
    try {
      await revokeOrgInvitation(invitationId);
      if (onUpdateState) {
        onUpdateState((prev) => ({
          ...prev,
          invitations: (prev.invitations || []).map((inv) =>
            inv.id === invitationId ? { ...inv, status: 'revoked' as const } : inv
          ),
        }));
      }
      setTeamNotice('Invitation révoquée.');
      await loadTeamDirectory();
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Révocation impossible.');
    }
  };

  const handleMemberRoleOrStatusChange = async (
    memberId: string,
    patch: { role?: UserRole; status?: 'active' | 'suspended'; projectIds?: string[] }
  ) => {
    setTeamError('');
    setTeamNotice('');
    try {
      const updated = await updateOrgMemberAccess(memberId, patch);
      if (onUpdateState) {
        onUpdateState((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === memberId
              ? { ...u, role: updated.role, status: updated.status }
              : u
          ),
        }));
      }
      setTeamNotice(`Accès mis à jour pour ${updated.name}.`);
      await loadTeamDirectory();
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Mise à jour impossible.');
    }
  };

  const handleCopyToken = async () => {
    if (!generatedToken) return;
    try {
      await navigator.clipboard.writeText(generatedToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      setCopiedToken(false);
    }
  };

  const visibleMembers = serverMembers
    ? serverMembers
    : localOrgUsers.map((u) => ({
        id: u.id,
        organizationId: u.organizationId,
        organizationName: organization.name,
        name: u.name,
        email: u.email,
        phone: u.phone,
        role: u.role,
        status: u.status,
        isDemoAccount: Boolean(authSession?.isDemoSession),
        projectIds: (state?.projectMembers || [])
          .filter((pm) => pm.organizationId === organization.id && pm.userId === u.id)
          .map((pm) => pm.projectId),
      }));

  const visibleInvitations = serverInvitations
    ? serverInvitations
    : localOrgInvitations;

  const tabOptions = isAuthGateMode
    ? [
        { id: 'login' as const, label: 'Connexion' },
        { id: 'register' as const, label: 'Créer un compte' },
        { id: 'invite' as const, label: 'Accepter une invitation' },
        { id: 'forgot' as const, label: 'Mot de passe oublié' },
      ]
    : [
        { id: 'profile' as const, label: 'Profil & Paramètres' },
        ...(canManageTeam ? [{ id: 'team' as const, label: 'Équipe & Invitations' }] : []),
        { id: 'login' as const, label: 'Connexion' },
        { id: 'register' as const, label: 'Créer un compte' },
        { id: 'invite' as const, label: 'Rejoindre (Invitation)' },
        { id: 'forgot' as const, label: 'Mot de passe oublié' },
        { id: 'reset' as const, label: 'Changer mot de passe' },
      ];

  return (
    <div className="space-y-6">
      {!isAuthGateMode && (
        <>
          {supabaseLive ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-emerald-950">
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-display font-bold text-sm text-emerald-950">
                  Authentification Supabase Live active
                </p>
                <p className="mt-0.5 text-emerald-800">
                  Vos sessions sont vérifiées par JWT Supabase Auth et les données isolées par Row Level Security (RLS) PostgreSQL.
                </p>
              </div>
            </div>
          ) : isRealAuthenticatedUser ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-emerald-950">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-display font-bold text-sm text-emerald-950">
                  Session authentifiée active — Organisation isolée ({authSession?.organizationName})
                </p>
                <p className="mt-0.5 text-emerald-800">
                  Identité vérifiée côté serveur (mot de passe haché scrypt, cookie HttpOnly HMAC-SHA256). Le basculement libre vers d’autres organisations de démonstration est verrouillé.
                </p>
              </div>
            </div>
          ) : (
            <div className="bg-[#FF8A24]/[0.09] border border-[#FF8A24]/35 rounded-2xl p-4 flex items-start gap-3 text-xs text-[#14243A]">
              <ShieldAlert className="w-5 h-5 text-[#C25400] shrink-0 mt-0.5" />
              <div>
                <p className="font-display font-bold text-sm text-[#14243A]">
                  Mode Démonstration Locale — Session serveur scopée active (Supabase non configuré)
                </p>
                <p className="mt-0.5 text-slate-700">
                  Vous naviguez sur le jeu de démonstration avec jeton serveur HMAC scopé. Créez un compte, acceptez une invitation ou connectez-vous dans les onglets ci-dessous pour activer une session utilisateur réelle isolée.
                </p>
              </div>
            </div>
          )}
        </>
      )}

      <div className="bg-white border border-slate-200/90 rounded-2xl p-3 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)]">
        <SegmentedTabs
          layoutId={isAuthGateMode ? 'auth-gate-tabs' : 'profile-auth-tabs'}
          value={authView}
          onChange={(tab) => {
            setAuthView(tab);
            setAuthNotice('');
            setAuthError('');
          }}
          options={tabOptions}
        />
      </div>

      {authNotice && authView === 'profile' && (
        <div className="p-3.5 text-xs bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-medium">
          {authNotice}
        </div>
      )}

      {authView === 'profile' && !isAuthGateMode && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <div className="bg-[#14243A] text-white p-6 flex items-center gap-4 border-b border-[#203B59]">
              <div className="w-16 h-16 rounded-2xl overflow-hidden border-2 border-[#FF8A24] shrink-0 bg-[#203B59]">
                <SafeImage
                  src={currentUser.avatarUrl}
                  alt={currentUser.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-display font-bold text-white truncate">
                  {authSession?.name || currentUser.name}
                </h2>
                <p className="text-xs font-semibold text-[#FFB15C]">
                  {ROLE_LABELS[authSession?.role || currentUser.role]}
                </p>
                <p className="text-xs text-[#B2C3D4] mt-0.5 truncate">
                  {authSession?.email || currentUser.email}
                </p>
              </div>
            </div>

            <div className="p-6 space-y-5">
              <dl className="space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Organisation active</dt>
                  <dd className="font-bold text-[#14243A] text-right">
                    {authSession?.organizationName || organization.name}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Statut session</dt>
                  <dd className="font-semibold text-[#14243A]">
                    {isRealAuthenticatedUser ? 'Compte authentifié (isolé)' : 'Session démo'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Pays / Devise</dt>
                  <dd className="font-bold text-[#14243A]">Sénégal · FCFA / XOF</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Fuseau horaire</dt>
                  <dd className="font-mono text-[#14243A]">Africa/Dakar (UTC+0)</dd>
                </div>
              </dl>

              <div className="pt-4 border-t border-slate-100 flex flex-wrap gap-2.5">
                {isRealAuthenticatedUser && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleSignOutClick}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#14243A] bg-slate-100 border border-slate-300 rounded-xl hover:bg-slate-200 transition-colors disabled:opacity-60"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Se déconnecter
                  </button>
                )}

                {demoModeEnabled && !isRealAuthenticatedUser && (
                  <button
                    type="button"
                    onClick={() => setShowResetConfirm(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Réinitialiser les données de démonstration
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-base font-display font-bold text-[#14243A] flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#14243A] text-[#FFB15C] flex items-center justify-center shrink-0">
                  <User className="w-4 h-4" />
                </div>
                Espaces & Permissions par rôle
              </h3>
              {!canSwitchSpaces && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold">
                  <Lock className="w-3 h-3" />
                  Verrouillé par RBAC serveur
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              {canSwitchSpaces
                ? 'Basculez entre les différents espaces métier pour vérifier l’adaptation des menus et des permissions côté client et serveur.'
                : `Votre session est authentifiée avec le rôle ${ROLE_LABELS[authSession?.role || currentUser.role]}. Le changement de rôle libre est désactivé hors mode démonstration.`}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {WORKSPACE_SPACES.map((sp) => {
                const isActive = activeSpace === sp.id;
                const disabled = !canSwitchSpaces && !isActive;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => canSwitchSpaces && onChangeSpace(sp.id)}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      isActive
                        ? 'border-[#FF8A24] bg-[#FF8A24]/[0.08] shadow-xs'
                        : disabled
                          ? 'border-slate-200 bg-slate-50/70 opacity-60 cursor-not-allowed'
                          : 'border-slate-200 hover:border-[#7892AA]/60 hover:bg-[#F5F7FA]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-display font-bold text-[#14243A]">{sp.label}</p>
                      {isActive && (
                        <span className="px-2 py-0.5 rounded-md bg-[#14243A] text-[#FFB15C] text-[10px] font-bold">
                          Actif
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{sp.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {authView === 'team' && canManageTeam && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Formulaire invitation */}
          <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-6 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-display font-bold text-[#14243A] flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#14243A] text-[#FFB15C] flex items-center justify-center shrink-0">
                  <MailPlus className="w-4 h-4" />
                </div>
                Inviter un collaborateur ou client
              </h3>
              {effectiveQuotas && (
                <span className="text-[11px] font-mono font-semibold text-slate-600">
                  {visibleMembers.length}/{effectiveQuotas.maxUsers} util.
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              Générez un jeton d’invitation sécurisé à usage unique (valide 7 jours). Le collaborateur rejoindra uniquement <strong>{organization.name}</strong> avec le rôle assigné.
            </p>

            {teamError && (
              <div role="alert" className="p-3 text-xs bg-red-50 border border-red-200 rounded-xl text-red-700 font-medium">
                {teamError}
              </div>
            )}
            {teamNotice && (
              <div role="status" className="p-3 text-xs bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-medium">
                {teamNotice}
              </div>
            )}

            {generatedToken && (
              <div className="p-3.5 bg-[#14243A] text-white rounded-xl space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#FFB15C]">
                  Jeton d’invitation à transmettre (affichage unique)
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-xs font-mono bg-[#0B1726] px-2.5 py-1.5 rounded-lg truncate">
                    {generatedToken}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyToken}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#FF8A24] text-[#14243A] rounded-lg shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedToken ? 'Copié' : 'Copier'}
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleCreateInvitation} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email du collaborateur / client
                </label>
                <input
                  type="email"
                  required
                  placeholder="ex: chef.chantier@entreprise.sn"
                  value={newInviteEmail}
                  onChange={(e) => setNewInviteEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom complet (optionnel)
                </label>
                <input
                  type="text"
                  placeholder="Ex : Moussa Diagne"
                  value={newInviteName}
                  onChange={(e) => setNewInviteName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Rôle attribué
                </label>
                <select
                  value={newInviteRole}
                  onChange={(e) =>
                    setNewInviteRole(e.target.value as Exclude<UserRole, 'super_admin'>)
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {INVITABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>
              {orgProjects.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Chantiers autorisés {newInviteRole === 'client' ? '(recommandé pour portail client)' : '(optionnel)'}
                  </label>
                  <div className="max-h-32 overflow-y-auto space-y-1.5 p-2.5 border border-slate-200 rounded-xl bg-[#F5F7FA]">
                    {orgProjects.map((p) => {
                      const checked = newInviteProjectIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex items-center gap-2 text-xs text-[#14243A] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setNewInviteProjectIds((prev) =>
                                e.target.checked
                                  ? [...prev, p.id]
                                  : prev.filter((id) => id !== p.id)
                              );
                            }}
                          />
                          <span className="truncate">{p.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              <button
                type="submit"
                disabled={isSubmitting}
                className="btp-btn-primary w-full py-2.5 text-sm rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <UserPlus className="w-4 h-4" />
                {isSubmitting ? 'Génération...' : 'Créer l’invitation'}
              </button>
            </form>
          </div>

          {/* Membres + Invitations actives */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#FF8A24]" />
                  Membres de {organization.name} ({visibleMembers.length})
                </h3>
                {teamLoading && (
                  <span className="text-[11px] text-slate-500">Synchronisation...</span>
                )}
              </div>
              <div className="divide-y divide-slate-100">
                {visibleMembers.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#14243A] truncate">{m.name}</p>
                      <p className="text-slate-500 truncate">{m.email}</p>
                      {m.projectIds.length > 0 && (
                        <p className="text-[11px] text-[#203B59] mt-0.5">
                          {m.projectIds.length} chantier(s) assigné(s)
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Rôle de ${m.name}`}
                        value={m.role}
                        disabled={m.role === 'super_admin' || m.id === authSession?.userId}
                        onChange={(e) =>
                          void handleMemberRoleOrStatusChange(m.id, {
                            role: e.target.value as UserRole,
                          })
                        }
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-[#14243A] disabled:opacity-60"
                      >
                        {m.role === 'super_admin' && (
                          <option value="super_admin">{ROLE_LABELS.super_admin}</option>
                        )}
                        {m.role === 'particulier' && (
                          <option value="particulier">{ROLE_LABELS.particulier}</option>
                        )}
                        {INVITABLE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                      <StatusLabel
                        label={m.status === 'active' ? 'Actif' : 'Suspendu'}
                        tone={m.status === 'active' ? 'success' : 'danger'}
                      />
                      {m.id !== authSession?.userId && m.role !== 'super_admin' && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleMemberRoleOrStatusChange(m.id, {
                              status: m.status === 'active' ? 'suspended' : 'active',
                            })
                          }
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50"
                        >
                          {m.status === 'active' ? 'Suspendre' : 'Réactiver'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
              <div className="px-5 py-4 border-b border-slate-200">
                <h3 className="text-sm font-display font-bold text-[#14243A]">
                  Invitations récentes ({visibleInvitations.length})
                </h3>
              </div>
              {visibleInvitations.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">
                  Aucune invitation enregistrée pour cette organisation.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {visibleInvitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#14243A]">
                          {inv.fullName ? `${inv.fullName} · ` : ''}
                          {inv.email}
                        </p>
                        <p className="text-slate-500">
                          {ROLE_LABELS[inv.role]} · Expire le {inv.expiresAt.slice(0, 10)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusLabel
                          label={
                            inv.status === 'pending'
                              ? 'En attente'
                              : inv.status === 'accepted'
                                ? 'Acceptée'
                                : inv.status === 'revoked'
                                  ? 'Révoquée'
                                  : 'Expirée'
                          }
                          tone={
                            inv.status === 'pending'
                              ? 'warning'
                              : inv.status === 'accepted'
                                ? 'success'
                                : 'danger'
                          }
                        />
                        {inv.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeInvitation(inv.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Révoquer
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {authView !== 'profile' && authView !== 'team' && (
        <div className="max-w-md mx-auto bg-white border border-slate-200/90 rounded-2xl p-6 space-y-4 shadow-[0_4px_20px_-6px_rgba(20,36,58,0.1)]">
          <div className="flex items-center gap-3 text-[#14243A]">
            <div className="w-9 h-9 rounded-xl bg-[#14243A] text-[#FFB15C] flex items-center justify-center shrink-0">
              {authView === 'invite' ? (
                <TicketCheck className="w-4 h-4" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
            </div>
            <h3 className="text-base font-display font-bold">
              {authView === 'login' && 'Connexion à BTP PRO'}
              {authView === 'register' && 'Créer un compte BTP PRO'}
              {authView === 'invite' && 'Rejoindre une organisation'}
              {authView === 'forgot' && 'Mot de passe oublié'}
              {authView === 'reset' && 'Modifier le mot de passe'}
            </h3>
          </div>

          {authError && (
            <div role="alert" className="p-3 text-xs bg-red-50 border border-red-200 rounded-xl text-red-700 font-medium">
              {authError}
            </div>
          )}

          {authNotice && (
            <div role="status" className="p-3 text-xs bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900">
              {authNotice}
            </div>
          )}

          {authView === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mot de passe
                </label>
                <input
                  type="password"
                  required
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btp-btn-primary w-full py-2.5 text-sm rounded-xl disabled:opacity-60"
              >
                {isSubmitting ? 'Vérification...' : 'Se connecter'}
              </button>
            </form>
          )}

          {authView === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom complet
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Profil d’utilisation
                </label>
                <select
                  value={regProfile}
                  onChange={(e) => setRegProfile(e.target.value as TenantType)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  <option value="particulier">Particulier (ma maison sans créer d’entreprise)</option>
                  <option value="entreprise">Entreprise BTP / Promoteur</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {regProfile === 'entreprise' ? 'Nom de l’entreprise BTP' : 'Nom de votre espace (optionnel)'}
                </label>
                <input
                  type="text"
                  placeholder={regProfile === 'entreprise' ? 'Ex : Dakar Construction SARL' : 'Ex : Villa Famille Diallo'}
                  value={regOrgName}
                  onChange={(e) => setRegOrgName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mot de passe (min. 8 caractères)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={regPass}
                  onChange={(e) => setRegPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btp-btn-primary w-full py-2.5 text-sm rounded-xl disabled:opacity-60"
              >
                {isSubmitting ? 'Création sécurisée...' : 'Créer mon espace isolé'}
              </button>
            </form>
          )}

          {authView === 'invite' && (
            <form onSubmit={handleAcceptInviteSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jeton d’invitation reçu
                </label>
                <input
                  type="text"
                  required
                  placeholder="Collez le jeton fourni par votre administrateur"
                  value={inviteTokenInput}
                  onChange={(e) => setInviteTokenInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Votre nom complet
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={inviteFullNameInput}
                  onChange={(e) => setInviteFullNameInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Téléphone (optionnel)
                </label>
                <input
                  type="tel"
                  placeholder="+221 77 ..."
                  value={invitePhoneInput}
                  onChange={(e) => setInvitePhoneInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Choisir un mot de passe (min. 8 caractères)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={invitePasswordInput}
                  onChange={(e) => setInvitePasswordInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btp-btn-primary w-full py-2.5 text-sm rounded-xl disabled:opacity-60"
              >
                {isSubmitting ? 'Activation...' : 'Activer mon accès collaborateur'}
              </button>
            </form>
          )}

          {authView === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Adresse email du compte
                </label>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btp-btn-navy w-full py-2.5 text-sm rounded-xl disabled:opacity-60"
              >
                {isSubmitting ? 'Envoi...' : 'Envoyer la demande'}
              </button>
            </form>
          )}

          {authView === 'reset' && (
            <form onSubmit={handleChangePasswordSubmit} className="space-y-3">
              {!isRealAuthenticatedUser ? (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                  Connectez-vous ou créez un compte personnel pour modifier votre mot de passe.
                </p>
              ) : (
                <>
                  {!supabaseLive && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Mot de passe actuel
                      </label>
                      <input
                        type="password"
                        required
                        value={currentPass}
                        onChange={(e) => setCurrentPass(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nouveau mot de passe
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={resetPass}
                      onChange={(e) => setResetPass(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Confirmer le mot de passe
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={resetConfirmPass}
                      onChange={(e) => setResetConfirmPass(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="btp-btn-navy w-full py-2.5 text-sm rounded-xl disabled:opacity-60"
                  >
                    {isSubmitting ? 'Mise à jour...' : 'Mettre à jour le mot de passe'}
                  </button>
                </>
              )}
            </form>
          )}
        </div>
      )}

      <ConfirmDialog
        open={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        onConfirm={onResetDemo}
        title="Réinitialiser les données de démonstration ?"
        message="Toutes vos modifications locales de test seront remplacées par le jeu de données initial BTP PRO."
        confirmLabel="Réinitialiser"
      />
    </div>
  );
};
