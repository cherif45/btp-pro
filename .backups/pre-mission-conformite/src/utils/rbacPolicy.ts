import type {
  AppTab,
  BtpAppState,
  ClientPortalConfig,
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

/**
 * Vérifie côté serveur l'isolation multi-organisation et applique les restrictions
 * RBAC réelles de la session authentifiée sur le dataset transmis à NIA.
 * Empêche toute falsification du rôle ou de l'organisation depuis le navigateur.
 */
export function enforceServerNiaDatasetScope(
  rawDataset: NiaScopedDataset | null | undefined,
  session: VerifiedSessionContext,
  serverClientConfigs?: ClientPortalConfig[]
): { ok: true; dataset: NiaScopedDataset | null } | { ok: false; status: number; code: string; message: string } {
  if (!rawDataset) {
    return { ok: true, dataset: null };
  }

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

  const enabledClientConfigs = (serverClientConfigs || []).filter(
    (c) => c.organizationId === effectiveOrgId && c.enabled
  );
  const allowedProjectIds = new Set(enabledClientConfigs.map((c) => c.projectId));
  const anyClientExpensesAllowed = enabledClientConfigs.some((c) => c.allowAuthorizedExpenses);

  if (isWorker || isStorekeeper || (isClient && serverClientConfigs && !anyClientExpensesAllowed)) {
    restrictedSections.push('finances');
  }

  const filteredProjects = (rawDataset.projets || [])
    .filter((p) => {
      if (!isClient) return true;
      if (serverClientConfigs && serverClientConfigs.length > 0) {
        return allowedProjectIds.has(p.id);
      }
      return true;
    })
    .map((p) => {
      const hideFinances =
        isWorker ||
        isStorekeeper ||
        (isClient &&
          serverClientConfigs &&
          serverClientConfigs.length > 0 &&
          !enabledClientConfigs.find((c) => c.projectId === p.id)?.allowAuthorizedExpenses);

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

  const filteredExpenses =
    isWorker || isStorekeeper
      ? []
      : (rawDataset.depensesDetaillees || []).filter((d) => {
          if (!isClient) return true;
          return allowedProjectNames.has(d.projet) && d.statut !== 'annulee';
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
    fournisseursEtCommandes: isClient
      ? { fournisseurs: [], commandes: [] }
      : rawDataset.fournisseursEtCommandes,
    personnelEtMainDoeuvre: isRoleAllowedForSalaries(session.role)
      ? rawDataset.personnelEtMainDoeuvre
      : {
          accessible: false,
          effectifActif: rawDataset.personnelEtMainDoeuvre?.effectifActif ?? 0,
        },
  };

  return { ok: true, dataset: scoped };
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
 * Valide l'intégrité référentielle et anti-doublon d'un tenant local avant migration
 * vers PostgreSQL / Supabase (aucune écriture ni suppression locale effectuée ici).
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
  const depots = state.depots.filter((d) => d.organizationId === organizationId);
  const reqs = state.requirements.filter((r) => r.organizationId === organizationId);
  const movements = state.stockMovements.filter((mv) => mv.organizationId === organizationId);
  const expenses = state.expenses.filter((e) => e.organizationId === organizationId);
  const suppliers = state.suppliers.filter((s) => s.organizationId === organizationId);
  const orders = state.purchaseOrders.filter((o) => o.organizationId === organizationId);
  const workers = state.workers.filter((w) => w.organizationId === organizationId);
  const attendances = state.attendances.filter((a) => a.organizationId === organizationId);
  const dailyReports = state.dailyReports.filter((r) => r.organizationId === organizationId);
  const mediaCategories = state.mediaCategories.filter((c) => c.organizationId === organizationId);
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

  // Vérification FKs critiques
  for (const pt of parts) {
    if (!projectIds.has(pt.projectId)) {
      issues.push({
        severity: 'error',
        table: 'construction_parts',
        message: `Partie "${pt.name}" référence un projet inexistant (${pt.projectId}).`,
      });
    }
  }
  for (const tk of tasks) {
    if (!projectIds.has(tk.projectId) || !partIds.has(tk.partId) || !phaseIds.has(tk.phaseId)) {
      issues.push({
        severity: 'error',
        table: 'tasks',
        message: `Tâche "${tk.name}" possède une référence projet/partie/phase orpheline.`,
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

  // Dépenses négatives ou incohérentes
  for (const ex of expenses) {
    if (ex.amount < 0 || ex.paidAmount < 0) {
      issues.push({
        severity: 'error',
        table: 'expenses',
        message: `Montant négatif détecté sur dépense "${ex.label}".`,
      });
    }
  }

  const tableCounts: Record<string, number> = {
    saas_plans: state.plans.length,
    organizations: org ? 1 : 0,
    profiles: users.length,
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
