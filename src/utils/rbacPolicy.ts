import type {
  AppTab,
  BtpAppState,
  ClientPortalConfig,
  OrgSubscription,
  SaasPlan,
  UserRole,
} from '../types/btp';
import { ROLE_LABELS, WORKSPACE_SPACES, getMediaPermissions } from '../config/btpConstants';
import type { NiaScopedDataset } from './niaServerEngine';

export interface VerifiedSessionContext {
  userId: string;
  email: string;
  name: string;
  organizationId: string;
  organizationName: string;
  role: UserRole;
  isDemoSession: boolean;
  authMode: 'supabase' | 'server-session';
  expiresAt: number;
}

export function getAllowedTabsForRole(role: UserRole): AppTab[] {
  const match = WORKSPACE_SPACES.find((s) => s.defaultRole === role);
  if (match) return match.allowedTabs;
  if (role === 'gestionnaire') {
    return WORKSPACE_SPACES.find((s) => s.id === 'entreprise')?.allowedTabs ?? ['dashboard'];
  }
  if (role === 'ouvrier') {
    return ['dashboard', 'planning', 'quality_safety', 'reports', 'documents', 'notifications', 'profile'];
  }
  return ['dashboard', 'profile'];
}

export function isRoleAllowedForAdminApi(role: UserRole): boolean {
  return role === 'super_admin';
}

export function isRoleAllowedForStorageUpload(role: UserRole): boolean {
  return role !== 'client';
}

export function isRoleAllowedForStorageDelete(role: UserRole): boolean {
  return getMediaPermissions(role).canDelete;
}

export function isRoleAllowedForFinances(role: UserRole): boolean {
  return role !== 'ouvrier' && role !== 'magasinier';
}

export function isRoleAllowedForSalaries(role: UserRole): boolean {
  return role !== 'client' && role !== 'ouvrier' && role !== 'magasinier';
}

export interface ServerNiaScopeOptions {
  serverClientConfigs?: ClientPortalConfig[];
  serverAllowedProjectIds?: string[];
}

/**
 * Vérifie côté serveur l'isolation multi-organisation et applique les restrictions
 * RBAC réelles de la session authentifiée sur le dataset transmis à NIA.
 * Pour le rôle `client`, applique un principe strict "default-deny" : seuls les projets
 * explicitement assignés (via email du portail ou project_members serveur) sont visibles.
 */
export function enforceServerNiaDatasetScope(
  rawDataset: NiaScopedDataset | null | undefined,
  session: VerifiedSessionContext,
  optionsOrConfigs?: ClientPortalConfig[] | ServerNiaScopeOptions
): { ok: true; dataset: NiaScopedDataset | null } | { ok: false; status: number; code: string; message: string } {
  if (!rawDataset) {
    return { ok: true, dataset: null };
  }

  const opts: ServerNiaScopeOptions = Array.isArray(optionsOrConfigs)
    ? { serverClientConfigs: optionsOrConfigs }
    : optionsOrConfigs || {};

  const reqOrgId = rawDataset.permissionsContext?.organizationId;
  if (reqOrgId && reqOrgId !== session.organizationId && session.role !== 'super_admin') {
    return {
      ok: false,
      status: 403,
      code: 'CROSS_TENANT_FORBIDDEN',
      message:
        'Accès refusé : les données transmises ne correspondent pas à votre organisation authentifiée.',
    };
  }

  const effectiveOrgId =
    session.role === 'super_admin' && reqOrgId ? reqOrgId : session.organizationId;
  const effectiveOrgName =
    session.role === 'super_admin' && rawDataset.permissionsContext?.organizationName
      ? rawDataset.permissionsContext.organizationName
      : session.organizationName;

  const isClient = session.role === 'client';
  const isWorker = session.role === 'ouvrier';
  const isStorekeeper = session.role === 'magasinier';

  const restrictedSections: string[] = [];
  if (!isRoleAllowedForSalaries(session.role)) {
    restrictedSections.push('personnel');
  }

  const sessionEmail = String(session.email || '').trim().toLowerCase();
  const explicitProjectIds = new Set(opts.serverAllowedProjectIds || []);

  const enabledClientConfigs = (opts.serverClientConfigs || []).filter((c) => {
    if (c.organizationId !== effectiveOrgId || !c.enabled) return false;
    if (explicitProjectIds.has(c.projectId)) return true;
    const cfgEmail = String(c.clientEmail || '').trim().toLowerCase();
    return Boolean(sessionEmail && cfgEmail && cfgEmail === sessionEmail);
  });

  const allowedProjectIds = new Set<string>([
    ...Array.from(explicitProjectIds),
    ...enabledClientConfigs.map((c) => c.projectId),
  ]);

  const anyClientExpensesAllowed = enabledClientConfigs.some((c) => c.allowAuthorizedExpenses);

  if (isWorker || isStorekeeper || (isClient && !anyClientExpensesAllowed)) {
    restrictedSections.push('finances');
  }
  if (isClient) {
    restrictedSections.push('fournisseurs');
  }

  const filteredProjects = (rawDataset.projets || [])
    .filter((p) => {
      if (!isClient) return true;
      // Default-deny strict : un client sans affectation explicite ne voit aucun projet
      return allowedProjectIds.has(p.id);
    })
    .map((p) => {
      const cfg = enabledClientConfigs.find((c) => c.projectId === p.id);
      const hideFinances =
        isWorker ||
        isStorekeeper ||
        (isClient && !cfg?.allowAuthorizedExpenses);

      if (!hideFinances) return p;
      return {
        ...p,
        budgetInitialXOF: 0,
        depensesComptabiliseesXOF: 0,
        engagementsXOF: 0,
        facturesRecuesXOF: 0,
        paiementsEffectuesXOF: 0,
        restantAPayerXOF: 0,
        soldeRestantXOF: 0,
        consommationBudgetPct: 0,
        enDepassementBudget: false,
        parties: p.parties.map((pt) => ({
          ...pt,
          budgetPrevuXOF: 0,
          depenseReelleXOF: 0,
          soldePartieXOF: 0,
          consommationPct: 0,
        })),
      };
    });

  const allowedProjectNames = new Set(filteredProjects.map((p) => p.nom));
  const scheduleAllowedNames = new Set(
    filteredProjects
      .filter((p) => {
        if (!isClient) return true;
        const cfg = enabledClientConfigs.find((c) => c.projectId === p.id);
        return cfg ? cfg.allowSchedule : true;
      })
      .map((p) => p.nom)
  );
  const expenseAllowedNames = new Set(
    filteredProjects
      .filter((p) => {
        if (!isClient) return true;
        const cfg = enabledClientConfigs.find((c) => c.projectId === p.id);
        return Boolean(cfg?.allowAuthorizedExpenses);
      })
      .map((p) => p.nom)
  );

  const filteredExpenses =
    isWorker || isStorekeeper
      ? []
      : (rawDataset.depensesDetaillees || []).filter((d) => {
          if (!isClient) return true;
          return expenseAllowedNames.has(d.projet) && d.statut !== 'annulee';
        });

  const filteredPlanning = (rawDataset.planningEtRetards || []).filter((t) => {
    if (!isClient) return true;
    return scheduleAllowedNames.has(t.projet);
  });

  const filteredChanges = (rawDataset.modificationsEtVariantes || []).filter((m) => {
    if (!isClient) return true;
    return allowedProjectNames.has(m.projet);
  });

  const scoped: NiaScopedDataset = {
    ...rawDataset,
    permissionsContext: {
      organizationId: effectiveOrgId,
      organizationName: effectiveOrgName,
      userRole: session.role,
      userRoleLabel: ROLE_LABELS[session.role] || session.role,
      restrictedSections,
    },
    projets: filteredProjects,
    depensesDetaillees: filteredExpenses,
    planningEtRetards: filteredPlanning,
    modificationsEtVariantes: filteredChanges,
    stocksEtBesoins: isClient ? [] : rawDataset.stocksEtBesoins,
    depots: isClient ? [] : rawDataset.depots,
    fournisseursEtCommandes: isClient
      ? { fournisseurs: [], commandes: [] }
      : rawDataset.fournisseursEtCommandes,
    qualiteEtSecurite: isClient
      ? {
          controlesTotal: 0,
          controlesNonConformesOuAVerifier: [],
          incidentsOuverts: [],
        }
      : rawDataset.qualiteEtSecurite,
    personnelEtMainDoeuvre: isRoleAllowedForSalaries(session.role)
      ? rawDataset.personnelEtMainDoeuvre
      : {
          accessible: false,
          effectifActif: isClient ? 0 : (rawDataset.personnelEtMainDoeuvre?.effectifActif ?? 0),
        },
  };

  return { ok: true, dataset: scoped };
}

export type QuotaResource = 'projects' | 'users' | 'storageMB' | 'niaMessages';

export interface EffectiveOrgQuotas {
  planId: string;
  planName: string;
  status: OrgSubscription['status'];
  maxProjects: number;
  maxSites: number;
  maxUsers: number;
  maxStorageMB: number;
  maxNiaMessages: number;
  usedProjects: number;
  usedUsers: number;
  usedStorageMB: number;
  usedNiaMessages: number;
}

export function getEffectiveOrgQuotas(
  state: BtpAppState,
  organizationId: string
): EffectiveOrgQuotas {
  const org = state.organizations.find((o) => o.id === organizationId);
  const sub = (state.subscriptions || []).find((s) => s.organizationId === organizationId);
  const effectivePlanId = sub?.planId || org?.planId || 'plan-starter';
  const plan: SaasPlan =
    state.plans.find((p) => p.id === effectivePlanId) ||
    state.plans[0] || {
      id: 'plan-starter',
      name: 'Starter',
      targetAudience: '',
      monthlyPriceXOF: 19000,
      maxProjects: 3,
      maxSites: 3,
      maxUsers: 6,
      maxStorageMB: 2048,
      maxNiaMessages: 250,
      features: [],
      isActive: true,
    };

  const usedProjects = state.projects.filter((p) => p.organizationId === organizationId).length;
  const activeUsers = state.users.filter(
    (u) => u.organizationId === organizationId && u.status === 'active'
  ).length;
  const pendingInvites = (state.invitations || []).filter(
    (inv) =>
      inv.organizationId === organizationId &&
      inv.status === 'pending' &&
      Date.parse(inv.expiresAt) > Date.now()
  ).length;
  const mediaKB = state.projectMedia
    .filter((m) => m.organizationId === organizationId)
    .reduce((acc, m) => acc + Math.max(0, m.fileSizeKB || 0), 0);
  const docsKB = state.documents
    .filter((d) => d.organizationId === organizationId)
    .reduce((acc, d) => acc + Math.max(0, d.fileSizeKB || 0), 0);

  return {
    planId: plan.id,
    planName: plan.name,
    status: sub?.status || 'active',
    maxProjects: sub?.customMaxProjects ?? plan.maxProjects,
    maxSites: sub?.customMaxSites ?? plan.maxSites,
    maxUsers: sub?.customMaxUsers ?? plan.maxUsers,
    maxStorageMB: sub?.customMaxStorageMB ?? plan.maxStorageMB,
    maxNiaMessages: sub?.customMaxNiaMessages ?? plan.maxNiaMessages,
    usedProjects,
    usedUsers: activeUsers + pendingInvites,
    usedStorageMB: Math.round(((mediaKB + docsKB) / 1024) * 100) / 100,
    usedNiaMessages: sub?.niaMessagesUsed ?? 0,
  };
}

export function checkOrganizationQuota(
  state: BtpAppState,
  organizationId: string,
  resource: QuotaResource,
  additional = 1
): {
  allowed: boolean;
  used: number;
  limit: number;
  planName: string;
  message?: string;
} {
  const q = getEffectiveOrgQuotas(state, organizationId);
  if (q.status === 'suspended') {
    return {
      allowed: false,
      used: 0,
      limit: 0,
      planName: q.planName,
      message: "L'abonnement de cette organisation est suspendu.",
    };
  }

  let used = 0;
  let limit = 0;
  let label = '';

  if (resource === 'projects') {
    used = q.usedProjects;
    limit = q.maxProjects;
    label = 'projets actifs';
  } else if (resource === 'users') {
    used = q.usedUsers;
    limit = q.maxUsers;
    label = 'utilisateurs / invitations';
  } else if (resource === 'storageMB') {
    used = q.usedStorageMB;
    limit = q.maxStorageMB;
    label = 'stockage (Mo)';
  } else {
    used = q.usedNiaMessages;
    limit = q.maxNiaMessages;
    label = 'messages NIA';
  }

  const allowed = used + Math.max(0, additional) <= limit;
  return {
    allowed,
    used,
    limit,
    planName: q.planName,
    message: allowed
      ? undefined
      : `Quota du plan ${q.planName} atteint pour "${label}" (${used} / ${limit}). Passez à un plan supérieur ou ajustez le quota.`,
  };
}

export interface MigrationDryRunIssue {
  severity: 'error' | 'warning';
  table: string;
  message: string;
}

export interface MigrationDryRunReport {
  organizationId: string;
  organizationName: string;
  ready: boolean;
  totalRows: number;
  tableCounts: Record<string, number>;
  mediaFilesCount: number;
  documentsFilesCount: number;
  issues: MigrationDryRunIssue[];
}

/**
 * Valide l'intégrité référentielle, l'isolation cross-tenant et anti-doublon d'un tenant local
 * avant migration vers PostgreSQL / Supabase (aucune écriture ni suppression locale effectuée ici).
 */
export function validateLocalSnapshotForMigration(
  state: BtpAppState,
  organizationId: string
): MigrationDryRunReport {
  const org = state.organizations.find((o) => o.id === organizationId);
  const issues: MigrationDryRunIssue[] = [];

  if (!org) {
    issues.push({
      severity: 'error',
      table: 'organizations',
      message: `Organisation introuvable : ${organizationId}`,
    });
  }

  const projects = state.projects.filter((p) => p.organizationId === organizationId);
  const projectIds = new Set(projects.map((p) => p.id));
  const parts = state.parts.filter((pt) => pt.organizationId === organizationId);
  const partIds = new Set(parts.map((pt) => pt.id));
  const phases = state.phases.filter((ph) => ph.organizationId === organizationId);
  const phaseIds = new Set(phases.map((ph) => ph.id));
  const tasks = state.tasks.filter((t) => t.organizationId === organizationId);
  const materials = state.materialsCatalog.filter((m) => m.organizationId === organizationId);
  const materialIds = new Set(materials.map((m) => m.id));
  const depots = state.depots.filter((d) => d.organizationId === organizationId);
  const depotIds = new Set(depots.map((d) => d.id));
  const reqs = state.requirements.filter((r) => r.organizationId === organizationId);
  const movements = state.stockMovements.filter((mv) => mv.organizationId === organizationId);
  const expenses = state.expenses.filter((e) => e.organizationId === organizationId);
  const suppliers = state.suppliers.filter((s) => s.organizationId === organizationId);
  const supplierIds = new Set(suppliers.map((s) => s.id));
  const orders = state.purchaseOrders.filter((o) => o.organizationId === organizationId);
  const workers = state.workers.filter((w) => w.organizationId === organizationId);
  const attendances = state.attendances.filter((a) => a.organizationId === organizationId);
  const dailyReports = state.dailyReports.filter((r) => r.organizationId === organizationId);
  const mediaCategories = state.mediaCategories.filter((c) => c.organizationId === organizationId);
  const mediaCategoryIds = new Set(mediaCategories.map((c) => c.id));
  const projectMedia = state.projectMedia.filter((m) => m.organizationId === organizationId);
  const documents = state.documents.filter((d) => d.organizationId === organizationId);
  const notifications = state.notifications.filter((n) => n.organizationId === organizationId);
  const auditLogs = state.auditLogs.filter((l) => l.organizationId === organizationId);
  const changeRequests = state.changeRequests.filter((c) => c.organizationId === organizationId);
  const architecturalDesigns = state.architecturalDesigns.filter((d) => d.organizationId === organizationId);
  const budgetSimulations = state.budgetSimulations.filter((b) => b.organizationId === organizationId);
  const qualityChecks = state.qualityChecks.filter((q) => q.organizationId === organizationId);
  const safetyIncidents = state.safetyIncidents.filter((i) => i.organizationId === organizationId);
  const ppeAssignments = state.ppeAssignments.filter((p) => p.organizationId === organizationId);
  const clientPortalConfigs = state.clientPortalConfigs.filter((c) => c.organizationId === organizationId);
  const clientObservations = state.clientObservations.filter((o) => o.organizationId === organizationId);
  const maintenanceEquipments = state.maintenanceEquipments.filter((e) => e.organizationId === organizationId);
  const maintenanceInterventions = state.maintenanceInterventions.filter((i) => i.organizationId === organizationId);
  const users = state.users.filter((u) => u.organizationId === organizationId);
  const userIds = new Set(users.map((u) => u.id));
  const subscriptions = (state.subscriptions || []).filter((s) => s.organizationId === organizationId);
  const projectMembers = (state.projectMembers || []).filter((pm) => pm.organizationId === organizationId);
  const invitations = (state.invitations || []).filter((inv) => inv.organizationId === organizationId);

  // Vérification FKs critiques & cohérence cross-tenant
  for (const pt of parts) {
    if (!projectIds.has(pt.projectId)) {
      issues.push({
        severity: 'error',
        table: 'construction_parts',
        message: `Partie "${pt.name}" référence un projet inexistant ou hors organisation (${pt.projectId}).`,
      });
    }
  }
  for (const tk of tasks) {
    if (!projectIds.has(tk.projectId) || !partIds.has(tk.partId) || !phaseIds.has(tk.phaseId)) {
      issues.push({
        severity: 'error',
        table: 'tasks',
        message: `Tâche "${tk.name}" possède une référence projet/partie/phase orpheline ou cross-tenant.`,
      });
    }
  }
  for (const ex of expenses) {
    if (!projectIds.has(ex.projectId)) {
      issues.push({
        severity: 'error',
        table: 'expenses',
        message: `Dépense "${ex.label}" référence un projet hors organisation (${ex.projectId}).`,
      });
    }
    if (ex.supplierId && !supplierIds.has(ex.supplierId)) {
      issues.push({
        severity: 'error',
        table: 'expenses',
        message: `Dépense "${ex.label}" référence un fournisseur hors organisation (${ex.supplierId}).`,
      });
    }
    if (ex.amount < 0 || ex.paidAmount < 0) {
      issues.push({
        severity: 'error',
        table: 'expenses',
        message: `Montant négatif détecté sur dépense "${ex.label}".`,
      });
    }
  }
  for (const mv of movements) {
    if (!projectIds.has(mv.projectId) || !depotIds.has(mv.depotId) || !materialIds.has(mv.materialId)) {
      issues.push({
        severity: 'error',
        table: 'stock_movements',
        message: `Mouvement stock "${mv.id}" référence un projet/dépôt/matériau hors organisation.`,
      });
    }
  }
  for (const pm of projectMedia) {
    if (!projectIds.has(pm.projectId) || !mediaCategoryIds.has(pm.categoryId)) {
      issues.push({
        severity: 'error',
        table: 'project_media',
        message: `Média "${pm.title}" référence un projet ou une catégorie hors organisation.`,
      });
    }
  }
  for (const mbr of projectMembers) {
    if (!projectIds.has(mbr.projectId) || !userIds.has(mbr.userId)) {
      issues.push({
        severity: 'error',
        table: 'project_members',
        message: `Affectation membre "${mbr.id}" référence un projet ou utilisateur hors organisation.`,
      });
    }
  }

  // Unicité des besoins matériaux (organization, project, part, material, depot)
  const reqKeys = new Set<string>();
  for (const r of reqs) {
    const k = `${r.projectId}|${r.partId}|${r.materialId}|${r.depotId}`;
    if (reqKeys.has(k)) {
      issues.push({
        severity: 'error',
        table: 'part_material_requirements',
        message: `Doublon de besoin matériau détecté (${k}). Fusionnez avant import SQL.`,
      });
    }
    reqKeys.add(k);
  }

  // Unicité des références commandes
  const orderRefs = new Set<string>();
  for (const o of orders) {
    if (orderRefs.has(o.reference)) {
      issues.push({
        severity: 'error',
        table: 'purchase_orders',
        message: `Référence commande en doublon : ${o.reference}.`,
      });
    }
    orderRefs.add(o.reference);
  }

  const tableCounts: Record<string, number> = {
    saas_plans: state.plans.length,
    organizations: org ? 1 : 0,
    profiles: users.length,
    subscriptions: subscriptions.length,
    project_members: projectMembers.length,
    invitations: invitations.length,
    projects: projects.length,
    construction_parts: parts.length,
    phases: phases.length,
    tasks: tasks.length,
    materials_catalog: materials.length,
    depots: depots.length,
    part_material_requirements: reqs.length,
    stock_movements: movements.length,
    expenses: expenses.length,
    suppliers: suppliers.length,
    purchase_orders: orders.length,
    workers: workers.length,
    attendances: attendances.length,
    daily_reports: dailyReports.length,
    media_categories: mediaCategories.length,
    project_media: projectMedia.length,
    project_documents: documents.length,
    notifications: notifications.length,
    audit_logs: auditLogs.length,
    project_change_requests: changeRequests.length,
    architectural_designs: architecturalDesigns.length,
    budget_simulations: budgetSimulations.length,
    quality_checks: qualityChecks.length,
    safety_incidents: safetyIncidents.length,
    ppe_assignments: ppeAssignments.length,
    client_portal_configs: clientPortalConfigs.length,
    client_observations: clientObservations.length,
    maintenance_equipments: maintenanceEquipments.length,
    maintenance_interventions: maintenanceInterventions.length,
  };

  const totalRows = Object.values(tableCounts).reduce((a, b) => a + b, 0);

  return {
    organizationId,
    organizationName: org?.name || organizationId,
    ready: !issues.some((i) => i.severity === 'error'),
    totalRows,
    tableCounts,
    mediaFilesCount: projectMedia.length,
    documentsFilesCount: documents.length,
    issues,
  };
}

export function normalizeStorageObjectPath(
  rawPath: string
): { ok: true; path: string; orgId: string; scope: string } | { ok: false; message: string } {
  const raw = String(rawPath || '').trim();
  if (!raw || raw.length > 512) {
    return { ok: false, message: 'Chemin objet vide ou trop long.' };
  }
  if (/[\0-\x1f\x7f\\]/.test(raw) || /%2e|%2f|%5c/i.test(raw)) {
    return { ok: false, message: 'Caractères ou encodages interdits dans le chemin objet.' };
  }
  const cleaned = raw.replace(/^\/+/, '');
  if (cleaned.includes('..') || cleaned.includes('//')) {
    return { ok: false, message: 'Séquence de traversée de chemin interdite.' };
  }
  const segments = cleaned.split('/');
  if (segments.length < 3 || segments.some((s) => !s || s === '.' || s === '..' || s.startsWith('.'))) {
    return { ok: false, message: 'Format attendu : <organizationId>/<projectId|general>/<fichier>.' };
  }
  return {
    ok: true,
    path: segments.join('/'),
    orgId: segments[0],
    scope: segments[1],
  };
}

