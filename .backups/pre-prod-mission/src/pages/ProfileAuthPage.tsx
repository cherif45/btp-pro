import React, { useState } from 'react';
import { KeyRound, RefreshCw, ShieldAlert, User } from 'lucide-react';
import type { Organization, UserAccount, WorkspaceSpace } from '../types/btp';
import { ROLE_LABELS, WORKSPACE_SPACES } from '../config/btpConstants';
import { SafeImage } from '../components/ui/SafeImage';
import { ConfirmDialog } from '../components/ui/Modal';
import { SegmentedTabs } from '../components/ui/PremiumCard';

interface ProfileAuthPageProps {
  currentUser: UserAccount;
  organization: Organization;
  activeSpace: WorkspaceSpace;
  onChangeSpace: (space: WorkspaceSpace) => void;
  onResetDemo: () => void;
}

export const ProfileAuthPage: React.FC<ProfileAuthPageProps> = ({
  currentUser,
  organization,
  activeSpace,
  onChangeSpace,
  onResetDemo,
}) => {
  const [authView, setAuthView] = useState<'profile' | 'login' | 'register' | 'forgot' | 'reset'>('profile');
  const [authNotice, setAuthNotice] = useState('');
  const [authError, setAuthError] = useState('');
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const [loginEmail, setLoginEmail] = useState(currentUser.email);
  const [loginPass, setLoginPass] = useState('');
  const [regName, setRegName] = useState('');
  const [regProfile, setRegProfile] = useState<'particulier' | 'entreprise'>('entreprise');
  const [regEmail, setRegEmail] = useState('');
  const [regPass, setRegPass] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetPass, setResetPass] = useState('');
  const [resetConfirmPass, setResetConfirmPass] = useState('');

  const handlePrototypeAuthSubmit = (e: React.FormEvent, label: string) => {
    e.preventDefault();
    setAuthError('');
    if (authView === 'reset' && resetPass !== resetConfirmPass) {
      setAuthNotice('');
      setAuthError('Les deux mots de passe saisis ne correspondent pas.');
      return;
    }
    setAuthNotice(
      `Interface « ${label} » validée côté prototype frontend. L'authentification sécurisée et les vérifications RBAC serveur seront activées lors de la connexion à Supabase Auth.`
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#FF8A24]/[0.09] border border-[#FF8A24]/35 rounded-2xl p-4 flex items-start gap-3 text-xs text-[#14243A]">
        <ShieldAlert className="w-5 h-5 text-[#C25400] shrink-0 mt-0.5" />
        <div>
          <p className="font-display font-bold text-sm text-[#14243A]">
            Mode Prototype Frontend — Données de démonstration locales
          </p>
          <p className="mt-0.5 text-slate-700">
            Les écrans de connexion, inscription et rôles ci-dessous préparent l’intégration Supabase Auth & RLS. Aucune donnée sensible ni transaction de production n’est traitée localement.
          </p>
        </div>
      </div>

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
            { id: 'login', label: 'Écran Connexion' },
            { id: 'register', label: 'Écran Inscription' },
            { id: 'forgot', label: 'Mot de passe oublié' },
            { id: 'reset', label: 'Réinitialisation' },
          ]}
        />
      </div>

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
                  {currentUser.name}
                </h2>
                <p className="text-xs font-semibold text-[#FFB15C]">
                  {ROLE_LABELS[currentUser.role]}
                </p>
                <p className="text-xs text-[#B2C3D4] mt-0.5 truncate">{currentUser.email}</p>
              </div>
            </div>

            <div className="p-6 space-y-5">
              <dl className="space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Organisation active</dt>
                  <dd className="font-bold text-[#14243A] text-right">{organization.name}</dd>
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

              <div className="pt-4 border-t border-slate-100">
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
            <h3 className="text-base font-display font-bold text-[#14243A] flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#14243A] text-[#FFB15C] flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              Espaces & Permissions par rôle
            </h3>
            <p className="text-xs text-slate-600">
              Basculez entre les différents espaces métier pour vérifier l’adaptation des menus et des interfaces selon le rôle.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {WORKSPACE_SPACES.map((sp) => {
                const isActive = activeSpace === sp.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => onChangeSpace(sp.id)}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      isActive
                        ? 'border-[#FF8A24] bg-[#FF8A24]/[0.08] shadow-xs'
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
              {authView === 'reset' && 'Réinitialiser le mot de passe'}
            </h3>
          </div>

          {authError && (
            <div className="p-3 text-xs bg-red-50 border border-red-200 rounded-xl text-red-700 font-medium">
              {authError}
            </div>
          )}

          {authNotice && (
            <div className="p-3 text-xs bg-[#14243A]/[0.04] border border-[#7892AA]/40 rounded-xl text-[#14243A]">
              {authNotice}
            </div>
          )}

          {authView === 'login' && (
            <form
              onSubmit={(e) => handlePrototypeAuthSubmit(e, 'Connexion')}
              className="space-y-3"
            >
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
                className="btp-btn-primary w-full py-2.5 text-sm rounded-xl"
              >
                Se connecter
              </button>
            </form>
          )}

          {authView === 'register' && (
            <form
              onSubmit={(e) => handlePrototypeAuthSubmit(e, 'Inscription')}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom complet
                </label>
                <input
                  type="text"
                  required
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
                  onChange={(e) =>
                    setRegProfile(e.target.value as 'particulier' | 'entreprise')
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  <option value="particulier">Particulier (ma maison sans créer d’entreprise)</option>
                  <option value="entreprise">Entreprise BTP / Promoteur</option>
                </select>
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
                  Mot de passe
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
                className="btp-btn-primary w-full py-2.5 text-sm rounded-xl"
              >
                Créer mon espace
              </button>
            </form>
          )}

          {authView === 'forgot' && (
            <form
              onSubmit={(e) => handlePrototypeAuthSubmit(e, 'Demande de réinitialisation')}
              className="space-y-3"
            >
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
                className="btp-btn-navy w-full py-2.5 text-sm rounded-xl"
              >
                Envoyer le lien de réinitialisation
              </button>
            </form>
          )}

          {authView === 'reset' && (
            <form
              onSubmit={(e) => handlePrototypeAuthSubmit(e, 'Réinitialisation mot de passe')}
              className="space-y-3"
            >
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
                className="btp-btn-navy w-full py-2.5 text-sm rounded-xl"
              >
                Mettre à jour le mot de passe
              </button>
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
