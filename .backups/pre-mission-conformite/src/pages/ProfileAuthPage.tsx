import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Lock, LogOut, RefreshCw, ShieldAlert, ShieldCheck, User } from 'lucide-react';
import type { Organization, TenantType, UserAccount, WorkspaceSpace } from '../types/btp';
import { ROLE_LABELS, WORKSPACE_SPACES } from '../config/btpConstants';
import type { VerifiedSessionContext } from '../utils/rbacPolicy';
import {
  changeAccountPassword,
  loginWithEmailPassword,
  logoutCurrentSession,
  registerNewAccount,
  requestPasswordResetEmail,
} from '../services/authService';
import { isSupabaseConfigured } from '../services/supabaseClient';
import { SafeImage } from '../components/ui/SafeImage';
import { ConfirmDialog } from '../components/ui/Modal';
import { SegmentedTabs } from '../components/ui/PremiumCard';

interface ProfileAuthPageProps {
  currentUser: UserAccount;
  organization: Organization;
  activeSpace: WorkspaceSpace;
  authSession: VerifiedSessionContext | null;
  onAuthSuccess: (session: VerifiedSessionContext, userHint?: Partial<UserAccount>) => void;
  onLogout: () => Promise<void> | void;
  onChangeSpace: (space: WorkspaceSpace) => void;
  onResetDemo: () => void;
}

export const ProfileAuthPage: React.FC<ProfileAuthPageProps> = ({
  currentUser,
  organization,
  activeSpace,
  authSession,
  onAuthSuccess,
  onLogout,
  onChangeSpace,
  onResetDemo,
}) => {
  const [authView, setAuthView] = useState<'profile' | 'login' | 'register' | 'forgot' | 'reset'>('profile');
  const [authNotice, setAuthNotice] = useState('');
  const [authError, setAuthError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const [loginEmail, setLoginEmail] = useState(currentUser.email);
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

  const supabaseLive = isSupabaseConfigured();
  const isRealAuthenticatedUser = Boolean(authSession && !authSession.isDemoSession);
  const canSwitchSpaces = !isRealAuthenticatedUser || authSession?.role === 'super_admin';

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
      setAuthView('profile');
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
      setAuthNotice(
        `Compte créé et espace isolé activé : ${res.session.organizationName}.`
      );
      setAuthView('profile');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Impossible de créer le compte.');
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
      setAuthNotice('Session fermée. Retour au bac à sable de démonstration isolé.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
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
              Vous naviguez sur le jeu de démonstration avec jeton serveur HMAC scopé. Créez un compte ou connectez-vous dans les onglets ci-dessous pour activer une session utilisateur réelle isolée.
            </p>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200/90 rounded-2xl p-3 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)]">
        <SegmentedTabs
          layoutId="profile-auth-tabs"
          value={authView}
          onChange={(tab) => {
            setAuthView(tab);
            setAuthNotice('');
            setAuthError('');
          }}
          options={[
            { id: 'profile', label: 'Profil & Paramètres' },
            { id: 'login', label: 'Connexion' },
            { id: 'register', label: 'Créer un compte' },
            { id: 'forgot', label: 'Mot de passe oublié' },
            { id: 'reset', label: 'Changer mot de passe' },
          ]}
        />
      </div>

      {authNotice && authView === 'profile' && (
        <div className="p-3.5 text-xs bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-medium">
          {authNotice}
        </div>
      )}

      {authView === 'profile' && (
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

                <button
                  type="button"
                  onClick={() => setShowResetConfirm(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Réinitialiser les données de démonstration
                </button>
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

      {authView !== 'profile' && (
        <div className="max-w-md mx-auto bg-white border border-slate-200/90 rounded-2xl p-6 space-y-4 shadow-[0_4px_20px_-6px_rgba(20,36,58,0.1)]">
          <div className="flex items-center gap-3 text-[#14243A]">
            <div className="w-9 h-9 rounded-xl bg-[#14243A] text-[#FFB15C] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <h3 className="text-base font-display font-bold">
              {authView === 'login' && 'Connexion à BTP PRO'}
              {authView === 'register' && 'Créer un compte BTP PRO'}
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
