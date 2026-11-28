import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  Bot,
  Building2,
  CalendarRange,
  ChevronRight,
  ClipboardList,
  Coins,
  Compass,
  Download,
  FileText,
  FolderOpen,
  HardHat,
  LayoutDashboard,
  MapPin,
  Menu,
  Package,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Truck,
  UserCheck,
  Users,
  Wallet,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import type { AppTab, BtpAppState, Organization, UserAccount, UserRole, WorkspaceSpace } from './types/btp';
import { DEFAULT_MEDIA_CATEGORIES, ROLE_LABELS, WORKSPACE_SPACES } from './config/btpConstants';
import { btpRepository, createId, filterByOrganization } from './services/repository';
import { buildGlobalSearchResults } from './utils/interconnections';
import {
  fetchSessionState,
  switchDemoSession,
} from './services/authService';
import { getSupabaseClient, isSupabaseConfigured } from './services/supabaseClient';
import { loadOrganizationStateFromSupabase } from './services/supabaseRepository';
import { getAllowedTabsForRole, type VerifiedSessionContext } from './utils/rbacPolicy';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { SafeImage } from './components/ui/SafeImage';
import { Modal } from './components/ui/Modal';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const ProjectsPage = lazy(() =>
  import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage }))
);
const ArchitectPage = lazy(() =>
  import('./pages/ArchitectPage').then((m) => ({ default: m.ArchitectPage }))
);
const BudgetSimulatorPage = lazy(() =>
  import('./pages/BudgetSimulatorPage').then((m) => ({ default: m.BudgetSimulatorPage }))
);
const PlanningPage = lazy(() =>
  import('./pages/PlanningPage').then((m) => ({ default: m.PlanningPage }))
);
const MaterialsPage = lazy(() =>
  import('./pages/MaterialsPage').then((m) => ({ default: m.MaterialsPage }))
);
const FinancesPage = lazy(() =>
  import('./pages/FinancesPage').then((m) => ({ default: m.FinancesPage }))
);
const SuppliersPage = lazy(() =>
  import('./pages/SuppliersPage').then((m) => ({ default: m.SuppliersPage }))
);
const PersonnelPage = lazy(() =>
  import('./pages/PersonnelPage').then((m) => ({ default: m.PersonnelPage }))
);
const QualitySafetyPage = lazy(() =>
  import('./pages/QualitySafetyPage').then((m) => ({ default: m.QualitySafetyPage }))
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const DocumentsPage = lazy(() =>
  import('./pages/DocumentsPage').then((m) => ({ default: m.DocumentsPage }))
);
const GeolocationPage = lazy(() =>
  import('./pages/GeolocationPage').then((m) => ({ default: m.GeolocationPage }))
);
const MaintenancePage = lazy(() =>
  import('./pages/MaintenancePage').then((m) => ({ default: m.MaintenancePage }))
);
const ClientPortalPage = lazy(() =>
  import('./pages/ClientPortalPage').then((m) => ({ default: m.ClientPortalPage }))
);
const NiaPage = lazy(() =>
  import('./pages/NiaPage').then((m) => ({ default: m.NiaPage }))
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((m) => ({ default: m.AdminPage }))
);
const ProfileAuthPage = lazy(() =>
  import('./pages/ProfileAuthPage').then((m) => ({ default: m.ProfileAuthPage }))
);

type NavGroup =
  | 'Pilotage'
  | 'Conception & Chiffrage'
  | 'Terrain & Contrôle'
  | 'Suivi & Client'
  | 'Plateforme';

interface NavItem {
  id: AppTab;
  label: string;
  group: NavGroup;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: NavGroup[] = [
  'Pilotage',
  'Conception & Chiffrage',
  'Terrain & Contrôle',
  'Suivi & Client',
  'Plateforme',
];

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tableau de bord', group: 'Pilotage', icon: LayoutDashboard },
  { id: 'projects', label: 'Projets & Parties', group: 'Pilotage', icon: Building2 },
  { id: 'planning', label: 'Planning & Gantt', group: 'Pilotage', icon: CalendarRange },
  { id: 'architect', label: 'NIA Architecte', group: 'Conception & Chiffrage', icon: Compass },
  { id: 'simulator', label: 'Simulateur budget', group: 'Conception & Chiffrage', icon: Coins },
  { id: 'materials', label: 'Matériaux & Stocks', group: 'Conception & Chiffrage', icon: Package },
  { id: 'finances', label: 'Finances & Budgets', group: 'Conception & Chiffrage', icon: Wallet },
  { id: 'suppliers', label: 'Fournisseurs & Commandes', group: 'Terrain & Contrôle', icon: Truck },
  { id: 'personnel', label: 'Personnel & Présences', group: 'Terrain & Contrôle', icon: Users },
  { id: 'quality_safety', label: 'Qualité & Sécurité', group: 'Terrain & Contrôle', icon: ShieldCheck },
  { id: 'reports', label: 'Rapports & Exports', group: 'Terrain & Contrôle', icon: ClipboardList },
  { id: 'documents', label: 'Documents & Photos', group: 'Terrain & Contrôle', icon: FolderOpen },
  { id: 'geolocation', label: 'Carte & Géolocalisation', group: 'Suivi & Client', icon: MapPin },
  { id: 'maintenance', label: 'Maintenance & SAV', group: 'Suivi & Client', icon: Wrench },
  { id: 'client_portal', label: 'Espace Client', group: 'Suivi & Client', icon: UserCheck },
  { id: 'nia', label: 'NIA (Copilote BTP)', group: 'Plateforme', icon: Bot },
  { id: 'notifications', label: 'Notifications', group: 'Plateforme', icon: Bell },
  { id: 'admin', label: 'Administration SaaS', group: 'Plateforme', icon: Shield },
  { id: 'profile', label: 'Profil & Accès', group: 'Plateforme', icon: Settings },
];

export default function App() {
  const [state, setState] = useState<BtpAppState>(() => btpRepository.loadState());
  const [activeOrgId, setActiveOrgId] = useState<string>(
    () => state.organizations[0]?.id || 'org-particulier-diop'
  );
  const [activeSpace, setActiveSpace] = useState<WorkspaceSpace>('particulier');
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [newProjectSignal, setNewProjectSignal] = useState(false);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [storageWarning, setStorageWarning] = useState<string | null>(() =>
    btpRepository.getLastSaveError()
  );
  const [authSession, setAuthSession] = useState<VerifiedSessionContext | null>(null);
  const [demoModeEnabled, setDemoModeEnabled] = useState<boolean>(true);
  const [authInitialized, setAuthInitialized] = useState<boolean>(false);
  const [supabaseLoadError, setSupabaseLoadError] = useState<string | null>(null);

  const profileMenuRef = useRef<HTMLDivElement>(null);
  const authInitDoneRef = useRef(false);

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const spaceForRole = (role: UserRole): WorkspaceSpace => {
    const matched = WORKSPACE_SPACES.find((s) => s.defaultRole === role);
    if (matched) return matched.id;
    if (role === 'gestionnaire') return 'entreprise';
    return 'particulier';
  };

  const ensureTenantEntitiesExist = (
    session: VerifiedSessionContext,
    userHint?: Partial<UserAccount>
  ) => {
    setState((prev) => {
      const hasOrg = prev.organizations.some((o) => o.id === session.organizationId);
      const hasUser = prev.users.some((u) => u.id === session.userId);
      const hasMediaCats = prev.mediaCategories.some(
        (c) => c.organizationId === session.organizationId
      );
      if (hasOrg && hasUser && hasMediaCats) return prev;

      const nextOrgs: Organization[] = hasOrg
        ? prev.organizations
        : [
            ...prev.organizations,
            {
              id: session.organizationId,
              name: session.organizationName,
              type: session.role === 'particulier' ? 'particulier' : 'entreprise',
              planId: prev.plans[0]?.id || 'plan-particulier',
              status: 'active',
              country: 'Sénégal',
              currency: 'XOF',
              timezone: 'Africa/Dakar',
              createdAt: new Date().toISOString().slice(0, 10),
            },
          ];

      const nextUsers: UserAccount[] = hasUser
        ? prev.users
        : [
            ...prev.users,
            {
              id: session.userId,
              organizationId: session.organizationId,
              name: session.name,
              email: session.email,
              phone: userHint?.phone || '+221 77 000 00 00',
              role: session.role,
              status: 'active',
            },
          ];

      const nextCats = hasMediaCats
        ? prev.mediaCategories
        : [
            ...prev.mediaCategories,
            ...DEFAULT_MEDIA_CATEGORIES.map((c) => ({
              id: createId('mcat'),
              organizationId: session.organizationId,
              name: c.name,
              stageOrder: c.stageOrder,
              description: c.description,
              isSystem: true,
            })),
          ];

      return {
        ...prev,
        organizations: nextOrgs,
        users: nextUsers,
        mediaCategories: nextCats,
      };
    });
  };

  const applyAuthenticatedSession = async (
    session: VerifiedSessionContext,
    userHint?: Partial<UserAccount>
  ) => {
    setAuthSession(session);
    ensureTenantEntitiesExist(session, userHint);

    if (!session.isDemoSession) {
      setActiveOrgId(session.organizationId);
      const nextSpace = spaceForRole(session.role);
      setActiveSpace(nextSpace);
      const allowed = getAllowedTabsForRole(session.role);
      setActiveTab((prev) => (allowed.includes(prev) ? prev : allowed[0]));
      setSelectedProjectId(null);
    }

    if (isSupabaseConfigured()) {
      const sbClient = getSupabaseClient();
      if (sbClient) {
        try {
          setSupabaseLoadError(null);
          const remote = await loadOrganizationStateFromSupabase(
            sbClient,
            session.organizationId
          );
          setState(remote);
        } catch (err) {
          setSupabaseLoadError(
            err instanceof Error
              ? err.message
              : 'Impossible de charger les données depuis Supabase.'
          );
        }
      }
    }
  };

  useEffect(() => {
    if (authInitDoneRef.current) return;
    authInitDoneRef.current = true;
    let cancelled = false;

    fetchSessionState()
      .then(async ({ session, demoModeEnabled: serverDemoEnabled }) => {
        if (cancelled) return;
        setDemoModeEnabled(serverDemoEnabled);
        if (session) {
          await applyAuthenticatedSession(session);
          return;
        }
        if (serverDemoEnabled && !isSupabaseConfigured()) {
          const defaultRole =
            WORKSPACE_SPACES.find((s) => s.id === activeSpace)?.defaultRole || 'particulier';
          const demo = await switchDemoSession({
            organizationId: activeOrgId,
            role: defaultRole,
          });
          if (!cancelled && demo) {
            setAuthSession(demo);
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setAuthInitialized(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = btpRepository.subscribeSaveError((err) => {
      setStorageWarning(err);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    btpRepository.saveState(state);
  }, [state]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab]);

  useEffect(() => {
    if (!showProfileMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showProfileMenu]);

  const activeOrganization = useMemo(
    () =>
      state.organizations.find((o) => o.id === activeOrgId) ??
      state.organizations[0],
    [state.organizations, activeOrgId]
  );

  const currentSpaceDef = useMemo(
    () =>
      WORKSPACE_SPACES.find((s) => s.id === activeSpace) ?? WORKSPACE_SPACES[0],
    [activeSpace]
  );

  const isRealAuthenticatedUser = Boolean(authSession && !authSession.isDemoSession);
  const effectiveRole: UserRole =
    isRealAuthenticatedUser && authSession
      ? authSession.role
      : currentSpaceDef.defaultRole;

  const allowedTabsForSession = useMemo(
    () =>
      isRealAuthenticatedUser && authSession
        ? getAllowedTabsForRole(authSession.role)
        : currentSpaceDef.allowedTabs,
    [isRealAuthenticatedUser, authSession, currentSpaceDef.allowedTabs]
  );

  const currentUser = useMemo(() => {
    if (isRealAuthenticatedUser && authSession) {
      const matched = state.users.find((u) => u.id === authSession.userId);
      if (matched) return matched;
      return {
        id: authSession.userId,
        organizationId: authSession.organizationId,
        name: authSession.name,
        email: authSession.email,
        phone: '+221 77 000 00 00',
        role: authSession.role,
        status: 'active' as const,
      };
    }
    const matchByRoleAndOrg = state.users.find(
      (u) =>
        u.organizationId === activeOrganization.id &&
        u.role === currentSpaceDef.defaultRole
    );
    const matchByOrg = state.users.find(
      (u) => u.organizationId === activeOrganization.id
    );
    return matchByRoleAndOrg ?? matchByOrg ?? state.users[0];
  }, [
    isRealAuthenticatedUser,
    authSession,
    state.users,
    activeOrganization.id,
    currentSpaceDef.defaultRole,
  ]);

  const unreadCount = useMemo(
    () =>
      filterByOrganization(state.notifications, activeOrganization.id).filter(
        (n) => !n.read
      ).length,
    [state.notifications, activeOrganization.id]
  );

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => allowedTabsForSession.includes(item.id)),
    [allowedTabsForSession]
  );

  const handleSpaceChange = (nextSpace: WorkspaceSpace) => {
    if (isRealAuthenticatedUser && authSession?.role !== 'super_admin') {
      return;
    }
    setActiveSpace(nextSpace);
    const def = WORKSPACE_SPACES.find((s) => s.id === nextSpace);
    if (!def) return;

    let targetOrgId = activeOrganization.id;
    if (nextSpace === 'particulier') {
      const partOrg = state.organizations.find((o) => o.type === 'particulier');
      if (partOrg) {
        setActiveOrgId(partOrg.id);
        targetOrgId = partOrg.id;
      }
    } else if (
      nextSpace === 'entreprise' ||
      nextSpace === 'chantier' ||
      nextSpace === 'comptabilite' ||
      nextSpace === 'magasin'
    ) {
      const entOrg = state.organizations.find((o) => o.type === 'entreprise');
      if (entOrg && activeOrganization.type === 'particulier') {
        setActiveOrgId(entOrg.id);
        targetOrgId = entOrg.id;
      }
    }

    if (!isRealAuthenticatedUser && !isSupabaseConfigured()) {
      switchDemoSession({ organizationId: targetOrgId, role: def.defaultRole })
        .then((demo) => {
          if (demo) setAuthSession(demo);
        })
        .catch(() => undefined);
    }

    setSelectedProjectId(null);
    if (nextSpace === 'client') {
      setActiveTab('client_portal');
    } else if (!def.allowedTabs.includes(activeTab)) {
      setActiveTab(def.allowedTabs[0]);
    }
  };

  const handleOrgSwitch = (orgId: string) => {
    if (isRealAuthenticatedUser && authSession?.role !== 'super_admin') {
      return;
    }
    setActiveOrgId(orgId);
    setSelectedProjectId(null);
    const org = state.organizations.find((o) => o.id === orgId);
    let nextSpace = activeSpace;
    if (org?.type === 'particulier' && activeSpace === 'entreprise') {
      nextSpace = 'particulier';
      setActiveSpace('particulier');
    } else if (org?.type === 'entreprise' && activeSpace === 'particulier') {
      nextSpace = 'entreprise';
      setActiveSpace('entreprise');
    }
    const nextRole =
      WORKSPACE_SPACES.find((s) => s.id === nextSpace)?.defaultRole ||
      currentSpaceDef.defaultRole;
    if (!isRealAuthenticatedUser && !isSupabaseConfigured()) {
      switchDemoSession({ organizationId: orgId, role: nextRole })
        .then((demo) => {
          if (demo) setAuthSession(demo);
        })
        .catch(() => undefined);
    }
  };

  const handleNavigate = (tab: AppTab, projectId?: string) => {
    const targetTab = allowedTabsForSession.includes(tab)
      ? tab
      : allowedTabsForSession[0];
    setActiveTab(targetTab);
    setSelectedProjectId(projectId ?? null);
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
    setGlobalSearch('');
  };

  const searchResults = useMemo(
    () =>
      buildGlobalSearchResults({
        query: globalSearch,
        state,
        organizationId: activeOrganization.id,
        allowedTabs: allowedTabsForSession,
        userRole: effectiveRole,
        userEmail: currentUser?.email,
      }),
    [
      globalSearch,
      state,
      activeOrganization.id,
      allowedTabsForSession,
      effectiveRole,
      currentUser?.email,
    ]
  );

  const activeNavMeta =
    NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  const handleResetDemo = () => {
    if (!demoModeEnabled) return;
    const fresh = btpRepository.resetDemoState();
    setState(fresh);
    const defaultOrgId = fresh.organizations[0].id;
    setActiveOrgId(defaultOrgId);
    setActiveSpace('particulier');
    setActiveTab('dashboard');
    setSelectedProjectId(null);
    if (!isSupabaseConfigured()) {
      switchDemoSession({ organizationId: defaultOrgId, role: 'particulier' })
        .then((demo) => {
          if (demo) setAuthSession(demo);
        })
        .catch(() => undefined);
    }
  };

  const handleLogoutSession = async () => {
    const defaultOrgId = state.organizations[0]?.id || 'org-particulier-diop';
    setActiveOrgId(defaultOrgId);
    setActiveSpace('particulier');
    setSelectedProjectId(null);
    setSupabaseLoadError(null);
    if (demoModeEnabled && !isSupabaseConfigured()) {
      const demo = await switchDemoSession({
        organizationId: defaultOrgId,
        role: 'particulier',
      });
      setAuthSession(demo);
    } else {
      setAuthSession(null);
    }
  };

  const showAuthGate =
    authInitialized && !authSession && (!demoModeEnabled || isSupabaseConfigured());

  if (showAuthGate) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-[#F5F7FA] text-[#14243A] flex flex-col justify-center px-4 py-10">
          <div className="max-w-lg w-full mx-auto space-y-6">
            <div className="flex items-center justify-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#14243A] flex items-center justify-center text-[#FF8A24] shadow-lg">
                <HardHat className="w-6 h-6 stroke-[2.2]" />
              </div>
              <div>
                <h1 className="font-display font-extrabold text-xl tracking-tight text-[#14243A]">
                  BTP PRO
                </h1>
                <p className="text-xs text-slate-500">
                  Gestion de chantiers · Accès sécurisé multi-organisations
                </p>
              </div>
            </div>
            <Suspense
              fallback={
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                  Chargement de l’authentification...
                </div>
              }
            >
              <ProfileAuthPage
                currentUser={currentUser}
                organization={activeOrganization}
                activeSpace={activeSpace}
                authSession={authSession}
                state={state}
                onUpdateState={setState}
                demoModeEnabled={demoModeEnabled}
                isAuthGateMode={true}
                onAuthSuccess={(session, userHint) => {
                  void applyAuthenticatedSession(session, userHint);
                }}
                onLogout={handleLogoutSession}
                onChangeSpace={handleSpaceChange}
                onResetDemo={handleResetDemo}
              />
            </Suspense>
          </div>
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex bg-[#F5F7FA] text-[#14243A]">
        {/* Backdrop mobile */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-40 bg-[#14243A]/70 backdrop-blur-[2px] lg:hidden"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
          )}
        </AnimatePresence>

        {/* Sidebar latérale Dark Navy (#14243A) */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 w-68 bg-[#14243A] text-slate-100 flex flex-col border-r border-[#203B59] transition-transform duration-250 ease-out lg:static lg:translate-x-0 ${
            mobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
          }`}
        >
          {/* Logo Header */}
          <div className="h-16 px-5 flex items-center justify-between border-b border-[#203B59] shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#FF8A24] flex items-center justify-center text-[#14243A] shadow-[0_4px_14px_-2px_rgba(255,138,36,0.55)] shrink-0">
                <HardHat className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div className="leading-none">
                <span className="font-display font-extrabold text-base tracking-tight text-white block whitespace-nowrap">
                  BTP PRO
                </span>
                <span className="text-[10px] font-medium uppercase tracking-widest text-[#FFB15C]">
                  Suite Construction
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Fermer le menu"
              className="p-1.5 rounded-lg text-[#9BB2C7] hover:text-white hover:bg-[#203B59] lg:hidden transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Sélecteur Multi-Tenant & Espace */}
          <div className="p-4 border-b border-[#203B59] space-y-3 bg-[#101E31]/60">
            <div>
              <label
                htmlFor="tenant-select"
                className="block text-[10px] font-semibold uppercase tracking-wider text-[#9BB2C7] mb-1.5"
              >
                Organisation (Tenant)
              </label>
              <select
                id="tenant-select"
                value={activeOrganization.id}
                disabled={isRealAuthenticatedUser && authSession?.role !== 'super_admin'}
                onChange={(e) => handleOrgSwitch(e.target.value)}
                className="w-full px-3 py-2 text-xs font-medium bg-[#203B59] border border-[#2F5278] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-[#FF8A24] transition-colors disabled:opacity-70"
              >
                {(isRealAuthenticatedUser && authSession?.role !== 'super_admin'
                  ? state.organizations.filter((o) => o.id === authSession?.organizationId)
                  : state.organizations
                ).map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="space-select"
                className="block text-[10px] font-semibold uppercase tracking-wider text-[#9BB2C7] mb-1.5"
              >
                Espace métier
              </label>
              <select
                id="space-select"
                value={activeSpace}
                disabled={isRealAuthenticatedUser && authSession?.role !== 'super_admin'}
                onChange={(e) => handleSpaceChange(e.target.value as WorkspaceSpace)}
                className="w-full px-3 py-2 text-xs font-medium bg-[#203B59] border border-[#2F5278] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-[#FF8A24] transition-colors disabled:opacity-70"
              >
                {WORKSPACE_SPACES.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Navigation principale groupée */}
          <nav
            aria-label="Navigation principale"
            className="flex-1 overflow-y-auto btp-scroll-dark p-3 space-y-4"
          >
            {NAV_GROUPS.map((group) => {
              const groupItems = visibleNavItems.filter((item) => item.group === group);
              if (groupItems.length === 0) return null;
              return (
                <div key={group} className="space-y-1">
                  <p className="px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#7892AA]">
                    {group}
                  </p>
                  {groupItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavigate(item.id)}
                        className={`relative w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-xl transition-colors whitespace-nowrap ${
                          isActive
                            ? 'text-white font-semibold'
                            : 'text-[#C2D1E0] hover:bg-[#203B59]/75 hover:text-white'
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="sidebar-active-pill"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                            className="absolute inset-0 rounded-xl bg-[#FF8A24]/18 border border-[#FF8A24]/55 shadow-[0_0_16px_-4px_rgba(255,138,36,0.45)]"
                            style={{ zIndex: 0 }}
                          />
                        )}
                        <span className="relative z-10 flex items-center gap-2.5 truncate">
                          <Icon
                            className={`w-4 h-4 shrink-0 transition-colors ${
                              isActive ? 'text-[#FFB15C]' : 'text-[#7892AA]'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'notifications' && unreadCount > 0 && (
                          <span
                            className={`relative z-10 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-md tabular-nums ${
                              isActive
                                ? 'bg-[#FF8A24] text-[#14243A]'
                                : 'bg-[#FF8A24] text-[#14243A]'
                            }`}
                          >
                            {unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          {/* Bouton accès rapide NIA */}
          <div className="p-3 border-t border-[#203B59] bg-[#101E31]/50">
            <button
              type="button"
              onClick={() => handleNavigate('nia')}
              className="group w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-[#203B59] hover:bg-[#294B70] border border-[#2F5278] hover:border-[#FF8A24]/55 text-left transition-all"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#FF8A24]/20 border border-[#FF8A24]/50 flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4 text-[#FFB15C]" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-display font-bold text-white truncate">
                    Parler à NIA
                  </p>
                  <p className="text-[10px] text-[#9BB2C7] truncate">
                    Analyse chantiers & budgets
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#7892AA] group-hover:text-[#FFB15C] group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          </div>
        </aside>

        {/* Contenu principal */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Barre supérieure */}
          <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/90 sticky top-0 z-30">
            <div className="h-16 px-4 sm:px-6 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="Ouvrir le menu"
                  className="p-2 text-[#14243A] hover:bg-[#14243A]/5 rounded-xl lg:hidden transition-colors"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="text-base sm:text-lg font-display font-extrabold text-[#14243A] truncate">
                      {activeNavMeta.label}
                    </h1>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate hidden sm:block">
                    {activeOrganization.name} · {currentSpaceDef.shortLabel} · Devise XOF
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                {/* Recherche globale Desktop */}
                <div className="relative hidden md:block w-72">
                  <Search className="w-4 h-4 text-[#7892AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    aria-label="Recherche globale"
                    placeholder="Rechercher projet, partie..."
                    value={globalSearch}
                    onChange={(e) => setGlobalSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-xl bg-[#F5F7FA] text-[#14243A] placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FF8A24] focus:border-[#FF8A24] transition-all"
                  />
                  {searchResults.length > 0 && (
                    <div className="absolute left-0 right-0 mt-2 bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden z-50">
                      {searchResults.map((res) => (
                        <button
                          key={`${res.tab}-${res.id}`}
                          type="button"
                          onClick={() => handleNavigate(res.tab, res.projectId)}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-[#F5F7FA] border-b border-slate-100 last:border-0 transition-colors"
                        >
                          <p className="text-xs font-semibold text-[#14243A] truncate">
                            {res.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{res.subtitle}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Bouton Recherche Mobile */}
                <button
                  type="button"
                  onClick={() => setMobileSearchOpen((v) => !v)}
                  aria-label="Rechercher dans l'application"
                  className={`md:hidden p-2 rounded-xl transition-colors ${
                    mobileSearchOpen
                      ? 'bg-[#14243A] text-[#FFB15C]'
                      : 'text-[#14243A] hover:bg-slate-100'
                  }`}
                >
                  <Search className="w-5 h-5" />
                </button>

                {/* PWA Install */}
                {!isInstalled && isInstallable && (
                  <button
                    type="button"
                    onClick={install}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#14243A] bg-[#F5F7FA] border border-slate-200 rounded-xl hover:bg-slate-100 whitespace-nowrap transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-[#FF8A24]" />
                    <span className="hidden sm:inline">Installer</span>
                  </button>
                )}
                {!isInstalled && !isInstallable && isIOS && (
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#14243A] bg-[#F5F7FA] border border-slate-200 rounded-xl hover:bg-slate-100 whitespace-nowrap transition-colors"
                  >
                    Installer iOS
                  </button>
                )}

                {/* Notifications */}
                <button
                  type="button"
                  onClick={() => handleNavigate('notifications')}
                  aria-label={`Notifications (${unreadCount} non lues)`}
                  className="relative p-2 text-[#14243A] hover:bg-slate-100 rounded-xl transition-colors"
                >
                  <Bell className="w-5 h-5" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1 right-1 min-w-[17px] h-[17px] px-1 bg-[#FF8A24] text-[#14243A] text-[10px] font-mono font-bold rounded-full flex items-center justify-center shadow-xs">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {/* Menu Profil */}
                <div className="relative" ref={profileMenuRef}>
                  <button
                    type="button"
                    onClick={() => setShowProfileMenu((v) => !v)}
                    aria-label="Menu du profil"
                    className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl hover:bg-slate-100 transition-colors"
                  >
                    <div className="w-8 h-8 rounded-full overflow-hidden border-2 border-[#FF8A24]/60 shrink-0">
                      <SafeImage
                        src={currentUser?.avatarUrl}
                        alt={currentUser?.name || 'Utilisateur'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="hidden sm:block text-left">
                      <p className="text-xs font-bold text-[#14243A] leading-tight">
                        {currentUser?.name}
                      </p>
                      <p className="text-[10px] text-slate-500 leading-tight">
                        {ROLE_LABELS[effectiveRole]}
                      </p>
                    </div>
                  </button>

                  <AnimatePresence>
                    {showProfileMenu && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.98 }}
                        transition={{ duration: 0.15 }}
                        className="absolute right-0 mt-2 w-60 bg-white border border-slate-200 rounded-2xl shadow-xl py-1.5 z-50 text-xs overflow-hidden"
                      >
                        <div className="px-4 py-2.5 border-b border-slate-100 bg-[#F5F7FA]/70">
                          <p className="font-bold text-[#14243A]">{currentUser?.name}</p>
                          <p className="text-slate-500 truncate mt-0.5">{currentUser?.email}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setShowProfileMenu(false);
                            handleNavigate('profile');
                          }}
                          className="w-full text-left px-4 py-2.5 text-[#14243A] font-medium hover:bg-[#F5F7FA] transition-colors"
                        >
                          Profil, Rôles & Authentification
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowProfileMenu(false);
                            handleNavigate('reports');
                          }}
                          className="w-full text-left px-4 py-2.5 text-[#14243A] font-medium hover:bg-[#F5F7FA] flex items-center gap-2 transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#FF8A24]" />
                          Rapports & Exports
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>

            {/* Barre de recherche mobile dépliable */}
            <AnimatePresence>
              {mobileSearchOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="md:hidden border-t border-slate-200 px-4 py-2.5 bg-[#F5F7FA] overflow-visible"
                >
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#7892AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      aria-label="Recherche globale mobile"
                      placeholder="Rechercher projet, partie, dépense..."
                      value={globalSearch}
                      onChange={(e) => setGlobalSearch(e.target.value)}
                      autoFocus
                      className="w-full pl-9 pr-8 py-2 text-xs border border-slate-300 rounded-xl bg-white text-[#14243A] focus:outline-none focus:ring-2 focus:ring-[#FF8A24]"
                    />
                    {globalSearch && (
                      <button
                        type="button"
                        onClick={() => setGlobalSearch('')}
                        aria-label="Effacer la recherche"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#14243A]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {searchResults.length > 0 && (
                      <div className="mt-2 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
                        {searchResults.map((res) => (
                          <button
                            key={`mob-${res.tab}-${res.id}`}
                            type="button"
                            onClick={() => handleNavigate(res.tab, res.projectId)}
                            className="w-full text-left px-3.5 py-2.5 hover:bg-[#F5F7FA] border-b border-slate-100 last:border-0"
                          >
                            <p className="text-xs font-semibold text-[#14243A] truncate">
                              {res.title}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">{res.subtitle}</p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </header>

          {/* Zone principale */}
          <main data-active-tab={activeTab} className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
            {supabaseLoadError && (
              <div
                role="alert"
                className="mb-4 flex items-start justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-950 shadow-xs"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <span>{supabaseLoadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSupabaseLoadError(null)}
                  className="font-semibold text-red-900 hover:underline shrink-0"
                >
                  Fermer
                </button>
              </div>
            )}
            {storageWarning && (
              <div
                role="alert"
                className="mb-4 flex items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-xs"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>{storageWarning}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStorageWarning(null)}
                  className="font-semibold text-amber-900 hover:underline shrink-0"
                >
                  Fermer
                </button>
              </div>
            )}
            {activeOrganization.status === 'suspended' ? (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-center space-y-2">
                <h2 className="text-lg font-display font-bold text-red-900">
                  Organisation suspendue
                </h2>
                <p className="text-sm text-red-700">
                  Cette organisation a été suspendue depuis l’administration SaaS. Réactivez-la dans l’espace Super Admin pour reprendre les opérations.
                </p>
              </div>
            ) : (
              <motion.div
                key={`${activeOrganization.id}-${activeTab}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
              >
                <Suspense
                  fallback={
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-8 text-center text-sm text-slate-500">
                      Chargement du module...
                    </div>
                  }
                >
                  {activeTab === 'dashboard' && (
                    <DashboardPage
                      state={state}
                      organizationId={activeOrganization.id}
                      onNavigate={handleNavigate}
                      onOpenNewProject={() => {
                        setActiveTab('projects');
                        setSelectedProjectId(null);
                        setNewProjectSignal(true);
                      }}
                    />
                  )}
                  {activeTab === 'projects' && (
                    <ProjectsPage
                      state={state}
                      organizationId={activeOrganization.id}
                      selectedProjectId={selectedProjectId}
                      onSelectProject={setSelectedProjectId}
                      onUpdateState={setState}
                      currentUserName={currentUser?.name || 'Utilisateur'}
                      currentUserRole={effectiveRole}
                      openNewProjectSignal={newProjectSignal}
                      onConsumeNewProjectSignal={() => setNewProjectSignal(false)}
                    />
                  )}
                  {activeTab === 'architect' && (
                    <ArchitectPage
                      state={state}
                      organizationId={activeOrganization.id}
                      organizationName={activeOrganization.name}
                      currentUserName={currentUser?.name || 'Utilisateur'}
                      onUpdateState={setState}
                      onOpenCreatedProject={(id) => handleNavigate('projects', id)}
                    />
                  )}
                  {activeTab === 'simulator' && (
                    <BudgetSimulatorPage
                      state={state}
                      organizationId={activeOrganization.id}
                      currentUserName={currentUser?.name || 'Utilisateur'}
                      onUpdateState={setState}
                      onOpenCreatedProject={(id) => handleNavigate('projects', id)}
                    />
                  )}
                  {activeTab === 'planning' && (
                    <PlanningPage
                      state={state}
                      organizationId={activeOrganization.id}
                      currentUserName={currentUser?.name || 'Chef de chantier'}
                      onUpdateState={setState}
                    />
                  )}
                  {activeTab === 'materials' && (
                    <MaterialsPage
                      state={state}
                      organizationId={activeOrganization.id}
                      onUpdateState={setState}
                      currentUserName={currentUser?.name || 'Magasinier'}
                    />
                  )}
                  {activeTab === 'finances' && (
                    <FinancesPage
                      state={state}
                      organizationId={activeOrganization.id}
                      onUpdateState={setState}
                      currentUserName={currentUser?.name || 'Comptable'}
                    />
                  )}
                  {activeTab === 'suppliers' && (
                    <SuppliersPage
                      state={state}
                      organizationId={activeOrganization.id}
                      onUpdateState={setState}
                      currentUserName={currentUser?.name || 'Gestionnaire'}
                    />
                  )}
                  {activeTab === 'personnel' && (
                    <PersonnelPage
                      state={state}
                      organizationId={activeOrganization.id}
                      onUpdateState={setState}
                    />
                  )}
                  {activeTab === 'quality_safety' && (
                    <QualitySafetyPage
                      state={state}
                      organizationId={activeOrganization.id}
                      currentUserName={currentUser?.name || 'Chef de chantier'}
                      onUpdateState={setState}
                    />
                  )}
                  {activeTab === 'reports' && (
                    <ReportsPage
                      state={state}
                      organizationId={activeOrganization.id}
                      onUpdateState={setState}
                      currentUserName={currentUser?.name || 'Chef de chantier'}
                    />
                  )}
                  {activeTab === 'documents' && (
                    <DocumentsPage
                      state={state}
                      organizationId={activeOrganization.id}
                      onUpdateState={setState}
                      currentUserName={currentUser?.name || 'Utilisateur'}
                      currentUserRole={effectiveRole}
                    />
                  )}
                  {activeTab === 'geolocation' && (
                    <GeolocationPage
                      state={state}
                      organizationId={activeOrganization.id}
                      currentUserName={currentUser?.name || 'Utilisateur'}
                      onUpdateState={setState}
                    />
                  )}
                  {activeTab === 'maintenance' && (
                    <MaintenancePage
                      state={state}
                      organizationId={activeOrganization.id}
                      currentUserName={currentUser?.name || 'Gestionnaire'}
                      onUpdateState={setState}
                    />
                  )}
                  {activeTab === 'client_portal' && (
                    <ClientPortalPage
                      state={state}
                      organizationId={activeOrganization.id}
                      currentUserName={currentUser?.name || 'Client'}
                      currentUserEmail={currentUser?.email}
                      currentUserRole={effectiveRole}
                      onUpdateState={setState}
                    />
                  )}
                  {activeTab === 'nia' && (
                    <NiaPage
                      state={state}
                      organization={activeOrganization}
                      userRoleLabel={ROLE_LABELS[effectiveRole]}
                      currentUserRole={effectiveRole}
                      currentUserName={currentUser?.name || 'Utilisateur'}
                      currentUserEmail={currentUser?.email}
                      onUpdateState={setState}
                      onNavigate={handleNavigate}
                    />
                  )}
                  {activeTab === 'notifications' && (
                    <NotificationsPage
                      state={state}
                      organizationId={activeOrganization.id}
                      onUpdateState={setState}
                      onNavigate={handleNavigate}
                    />
                  )}
                  {activeTab === 'admin' && (
                    <AdminPage
                      state={state}
                      onUpdateState={setState}
                      currentUserName={currentUser?.name || 'Super Admin'}
                      authSession={authSession}
                    />
                  )}
                  {activeTab === 'profile' && currentUser && (
                    <ProfileAuthPage
                      currentUser={currentUser}
                      organization={activeOrganization}
                      activeSpace={activeSpace}
                      authSession={authSession}
                      state={state}
                      onUpdateState={setState}
                      demoModeEnabled={demoModeEnabled}
                      onAuthSuccess={(session, userHint) => {
                        void applyAuthenticatedSession(session, userHint);
                      }}
                      onLogout={handleLogoutSession}
                      onChangeSpace={handleSpaceChange}
                      onResetDemo={handleResetDemo}
                    />
                  )}
                </Suspense>
              </motion.div>
            )}
          </main>
        </div>

        {/* Indicateur Hors-ligne PWA */}
        {!isOnline && (
          <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#14243A] border border-[#FF8A24]/60 px-3.5 py-2 text-xs font-medium text-white shadow-xl">
            <WifiOff className="w-4 h-4 text-[#FFB15C]" />
            Mode hors-ligne — Données locales en cache actives
          </div>
        )}

        <Modal
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title="Installer BTP PRO sur iPhone / iPad"
          maxWidthClass="max-w-sm"
        >
          <div className="space-y-3 text-sm text-slate-700">
            <p>1. Touchez le bouton <strong>Partager</strong> dans Safari.</p>
            <p>2. Sélectionnez <strong>Sur l’écran d’accueil</strong>.</p>
          </div>
        </Modal>
      </div>
    </MotionConfig>
  );
}
