import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ArchitecturalDesignRecord,
  AttendanceRecord,
  AuditLog,
  BtpAppState,
  BudgetSimulationRecord,
  ClientObservation,
  ClientPortalConfig,
  ConstructionPart,
  DailyReport,
  Depot,
  DocumentItem,
  Expense,
  MaintenanceEquipment,
  MaintenanceIntervention,
  MaterialCatalogItem,
  MediaCategoryItem,
  NotificationItem,
  OrgInvitation,
  OrgSubscription,
  Organization,
  PartMaterialRequirement,
  Phase,
  PpeAssignmentRecord,
  Project,
  ProjectChangeRequest,
  ProjectMediaItem,
  ProjectMember,
  PurchaseOrder,
  QualityCheckRecord,
  SaasPlan,
  SafetyIncidentRecord,
  StockMovement,
  Supplier,
  Task,
  UserAccount,
  Worker,
} from '../types/btp';
import {
  validateLocalSnapshotForMigration,
  type MigrationDryRunReport,
} from '../utils/rbacPolicy';
import { fileStorageService } from './fileStorage';
import { getSupabaseClient } from './supabaseClient';

export interface SupabaseMigrationResult {
  ok: boolean;
  dryRun: MigrationDryRunReport;
  migratedTables: number;
  migratedFiles: number;
  expectedFiles: number;
  failedFiles: string[];
  tableVerification: Record<string, { expected: number; actual: number; matched: boolean }>;
  verifiedCountsMatch: boolean;
  canSafelyClearLocal: boolean;
  error?: string;
}

/**
 * Charge l'état complet d'une organisation depuis PostgreSQL (Supabase RLS).
 * Retourne une erreur explicite en cas de session expirée ou de défaut réseau.
 */
export async function loadOrganizationStateFromSupabase(
  client: SupabaseClient,
  organizationId: string
): Promise<BtpAppState> {
  const q = <T>(table: string, orgScoped = true) => {
    const base = client.from(table).select('*');
    return (orgScoped ? base.eq('organization_id', organizationId) : base) as unknown as Promise<{
      data: T[] | null;
      error: { message: string; status?: number } | null;
    }>;
  };

  const [
    plansRes,
    orgsRes,
    profilesRes,
    subsRes,
    pmRes,
    invRes,
    projectsRes,
    partsRes,
    phasesRes,
    tasksRes,
    materialsRes,
    depotsRes,
    reqsRes,
    movementsRes,
    expensesRes,
    suppliersRes,
    ordersRes,
    workersRes,
    attendancesRes,
    reportsRes,
    mediaCatsRes,
    mediaRes,
    docsRes,
    notifsRes,
    auditRes,
    changesRes,
    archRes,
    simsRes,
    qualityRes,
    safetyRes,
    ppeRes,
    portalRes,
    obsRes,
    maintEqRes,
    maintIntRes,
  ] = await Promise.all([
    q<Record<string, unknown>>('saas_plans', false),
    client.from('organizations').select('*').eq('id', organizationId),
    q<Record<string, unknown>>('profiles'),
    q<Record<string, unknown>>('subscriptions'),
    q<Record<string, unknown>>('project_members'),
    q<Record<string, unknown>>('invitations'),
    q<Record<string, unknown>>('projects'),
    q<Record<string, unknown>>('construction_parts'),
    q<Record<string, unknown>>('phases'),
    q<Record<string, unknown>>('tasks'),
    q<Record<string, unknown>>('materials_catalog'),
    q<Record<string, unknown>>('depots'),
    q<Record<string, unknown>>('part_material_requirements'),
    q<Record<string, unknown>>('stock_movements'),
    q<Record<string, unknown>>('expenses'),
    q<Record<string, unknown>>('suppliers'),
    q<Record<string, unknown>>('purchase_orders'),
    q<Record<string, unknown>>('workers'),
    q<Record<string, unknown>>('attendances'),
    q<Record<string, unknown>>('daily_reports'),
    q<Record<string, unknown>>('media_categories'),
    q<Record<string, unknown>>('project_media'),
    q<Record<string, unknown>>('project_documents'),
    q<Record<string, unknown>>('notifications'),
    q<Record<string, unknown>>('audit_logs'),
    q<Record<string, unknown>>('project_change_requests'),
    q<Record<string, unknown>>('architectural_designs'),
    q<Record<string, unknown>>('budget_simulations'),
    q<Record<string, unknown>>('quality_checks'),
    q<Record<string, unknown>>('safety_incidents'),
    q<Record<string, unknown>>('ppe_assignments'),
    q<Record<string, unknown>>('client_portal_configs'),
    q<Record<string, unknown>>('client_observations'),
    q<Record<string, unknown>>('maintenance_equipments'),
    q<Record<string, unknown>>('maintenance_interventions'),
  ]);

  const queryResults: Array<[string, { message: string } | null]> = [
    ['saas_plans', plansRes.error],
    ['organizations', orgsRes.error],
    ['profiles', profilesRes.error],
    ['subscriptions', subsRes.error],
    ['project_members', pmRes.error],
    ['invitations', invRes.error],
    ['projects', projectsRes.error],
    ['construction_parts', partsRes.error],
    ['phases', phasesRes.error],
    ['tasks', tasksRes.error],
    ['materials_catalog', materialsRes.error],
    ['depots', depotsRes.error],
    ['part_material_requirements', reqsRes.error],
    ['stock_movements', movementsRes.error],
    ['expenses', expensesRes.error],
    ['suppliers', suppliersRes.error],
    ['purchase_orders', ordersRes.error],
    ['workers', workersRes.error],
    ['attendances', attendancesRes.error],
    ['daily_reports', reportsRes.error],
    ['media_categories', mediaCatsRes.error],
    ['project_media', mediaRes.error],
    ['project_documents', docsRes.error],
    ['notifications', notifsRes.error],
    ['audit_logs', auditRes.error],
    ['project_change_requests', changesRes.error],
    ['architectural_designs', archRes.error],
    ['budget_simulations', simsRes.error],
    ['quality_checks', qualityRes.error],
    ['safety_incidents', safetyRes.error],
    ['ppe_assignments', ppeRes.error],
    ['client_portal_configs', portalRes.error],
    ['client_observations', obsRes.error],
    ['maintenance_equipments', maintEqRes.error],
    ['maintenance_interventions', maintIntRes.error],
  ];

  const failedQuery = queryResults.find(([, err]) => Boolean(err));
  if (failedQuery && failedQuery[1]) {
    throw new Error(`Erreur Supabase PostgreSQL sur "${failedQuery[0]}" : ${failedQuery[1].message}`);
  }

  return {
    plans: (plansRes.data || []).map(mapPlanFromDb),
    organizations: (orgsRes.data || []).map(mapOrgFromDb),
    users: (profilesRes.data || []).map(mapProfileFromDb),
    subscriptions: (subsRes.data || []).map(mapSubscriptionFromDb),
    projectMembers: (pmRes.data || []).map(mapProjectMemberFromDb),
    invitations: (invRes.data || []).map(mapInvitationFromDb),
    projects: (projectsRes.data || []).map(mapProjectFromDb),
    parts: (partsRes.data || []).map(mapPartFromDb),
    phases: (phasesRes.data || []).map(mapPhaseFromDb),
    tasks: (tasksRes.data || []).map(mapTaskFromDb),
    materialsCatalog: (materialsRes.data || []).map(mapMaterialFromDb),
    depots: (depotsRes.data || []).map(mapDepotFromDb),
    requirements: (reqsRes.data || []).map(mapRequirementFromDb),
    stockMovements: (movementsRes.data || []).map(mapMovementFromDb),
    expenses: (expensesRes.data || []).map(mapExpenseFromDb),
    suppliers: (suppliersRes.data || []).map(mapSupplierFromDb),
    purchaseOrders: (ordersRes.data || []).map(mapOrderFromDb),
    workers: (workersRes.data || []).map(mapWorkerFromDb),
    attendances: (attendancesRes.data || []).map(mapAttendanceFromDb),
    dailyReports: (reportsRes.data || []).map(mapDailyReportFromDb),
    mediaCategories: (mediaCatsRes.data || []).map(mapMediaCategoryFromDb),
    projectMedia: (mediaRes.data || []).map(mapMediaFromDb),
    documents: (docsRes.data || []).map(mapDocFromDb),
    notifications: (notifsRes.data || []).map(mapNotificationFromDb),
    auditLogs: (auditRes.data || []).map(mapAuditFromDb),
    changeRequests: (changesRes.data || []).map(mapChangeReqFromDb),
    architecturalDesigns: (archRes.data || []).map(mapArchDesignFromDb),
    budgetSimulations: (simsRes.data || []).map(mapBudgetSimFromDb),
    qualityChecks: (qualityRes.data || []).map(mapQualityFromDb),
    safetyIncidents: (safetyRes.data || []).map(mapSafetyFromDb),
    ppeAssignments: (ppeRes.data || []).map(mapPpeFromDb),
    clientPortalConfigs: (portalRes.data || []).map(mapPortalConfigFromDb),
    clientObservations: (obsRes.data || []).map(mapClientObsFromDb),
    maintenanceEquipments: (maintEqRes.data || []).map(mapMaintEqFromDb),
    maintenanceInterventions: (maintIntRes.data || []).map(mapMaintIntFromDb),
  };
}

/**
 * Migration vérifiée LocalStorage/IndexedDB -> Supabase PostgreSQL + Storage.
 * Étapes :
 *   1. Dry-run de validation intégrité + FKs + anti-doublon (35 tables).
 *   2. Upload vérifié des binaires locaux (médias & documents) avec mise à jour des storage_path.
 *   3. Upserts ordonnés vers Supabase et contrôle exhaustif des comptages serveur.
 *   4. N'autorise JAMAIS la purge locale si un fichier échoue ou si un comptage diverge.
 */
export async function migrateOrganizationToSupabase(
  state: BtpAppState,
  organizationId: string,
  injectedClient?: SupabaseClient | null
): Promise<SupabaseMigrationResult> {
  const dryRun = validateLocalSnapshotForMigration(state, organizationId);
  if (!dryRun.ready) {
    return {
      ok: false,
      dryRun,
      migratedTables: 0,
      migratedFiles: 0,
      expectedFiles: 0,
      failedFiles: [],
      tableVerification: {},
      verifiedCountsMatch: false,
      canSafelyClearLocal: false,
      error: 'La pré-validation a détecté des erreurs d’intégrité. Corrigez-les avant migration.',
    };
  }

  const client = injectedClient !== undefined ? injectedClient : getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      dryRun,
      migratedTables: 0,
      migratedFiles: 0,
      expectedFiles: 0,
      failedFiles: [],
      tableVerification: {},
      verifiedCountsMatch: false,
      canSafelyClearLocal: false,
      error:
        'Supabase non configuré : renseignez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY puis reconnectez-vous pour exécuter l’import réel.',
    };
  }

  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) {
    return {
      ok: false,
      dryRun,
      migratedTables: 0,
      migratedFiles: 0,
      expectedFiles: 0,
      failedFiles: [],
      tableVerification: {},
      verifiedCountsMatch: false,
      canSafelyClearLocal: false,
      error: 'Session Supabase absente ou expirée. Connectez-vous avant de lancer la migration.',
    };
  }

  const scope = <T extends { organizationId: string }>(arr: T[]) =>
    arr.filter((item) => item.organizationId === organizationId);

  const upsertTable = async (table: string, rows: Record<string, unknown>[]) => {
    if (rows.length === 0) return;
    const { error } = await client.from(table).upsert(rows, { onConflict: 'id' });
    if (error) {
      throw new Error(`Échec migration table "${table}": ${error.message}`);
    }
  };

  try {
    let migratedFiles = 0;
    let expectedFiles = 0;
    const failedFiles: string[] = [];

    const orgMedia = scope(state.projectMedia).map((m) => ({ ...m }));
    for (const media of orgMedia) {
      if (!media.prototypeFileId) continue;
      expectedFiles++;
      const dataUrl = await fileStorageService.getPreviewUrl(media.prototypeFileId);
      if (!dataUrl || !dataUrl.startsWith('data:')) {
        failedFiles.push(`${media.fileName} (donnée locale IndexedDB absente)`);
        continue;
      }
      const blob = await (await fetch(dataUrl)).blob();
      const targetPath = `${organizationId}/${media.projectId}/${media.id}_${media.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const { error } = await client.storage
        .from('btp-site-photos')
        .upload(targetPath, blob, { upsert: true, contentType: media.mimeType });
      if (error) {
        failedFiles.push(`${media.fileName} (${error.message})`);
      } else {
        media.storageBucket = 'btp-site-photos';
        media.storagePath = targetPath;
        media.prototypeFileId = undefined;
        media.previewUrl = undefined;
        migratedFiles++;
      }
    }

    const orgDocs = scope(state.documents).map((d) => ({ ...d }));
    for (const doc of orgDocs) {
      if (!doc.prototypeFileId) continue;
      expectedFiles++;
      const dataUrl = await fileStorageService.getPreviewUrl(doc.prototypeFileId);
      if (!dataUrl || !dataUrl.startsWith('data:')) {
        failedFiles.push(`${doc.fileName} (donnée locale IndexedDB absente)`);
        continue;
      }
      const blob = await (await fetch(dataUrl)).blob();
      const bucket = doc.storageBucket || 'btp-documents';
      const targetPath = `${organizationId}/${doc.projectId || 'general'}/${doc.id}_${doc.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const { error } = await client.storage
        .from(bucket)
        .upload(targetPath, blob, { upsert: true, contentType: doc.mimeType });
      if (error) {
        failedFiles.push(`${doc.fileName} (${error.message})`);
      } else {
        doc.storageBucket = bucket;
        doc.storagePath = targetPath;
        doc.prototypeFileId = undefined;
        doc.previewUrl = undefined;
        migratedFiles++;
      }
    }

    if (failedFiles.length > 0) {
      return {
        ok: false,
        dryRun,
        migratedTables: 0,
        migratedFiles,
        expectedFiles,
        failedFiles,
        tableVerification: {},
        verifiedCountsMatch: false,
        canSafelyClearLocal: false,
        error: `Échec du téléversement de ${failedFiles.length} fichier(s) vers Supabase Storage : ${failedFiles.slice(0, 3).join(', ')}.`,
      };
    }

    const org = state.organizations.find((o) => o.id === organizationId);
    const orderedTables: Array<{ table: string; rows: Record<string, unknown>[]; verifyOrgScoped: boolean }> = [
      { table: 'organizations', rows: org ? [mapOrgToDb(org)] : [], verifyOrgScoped: false },
      { table: 'subscriptions', rows: scope(state.subscriptions || []).map(mapSubscriptionToDb), verifyOrgScoped: true },
      { table: 'projects', rows: scope(state.projects).map(mapProjectToDb), verifyOrgScoped: true },
      { table: 'construction_parts', rows: scope(state.parts).map(mapPartToDb), verifyOrgScoped: true },
      { table: 'phases', rows: scope(state.phases).map(mapPhaseToDb), verifyOrgScoped: true },
      { table: 'tasks', rows: scope(state.tasks).map(mapTaskToDb), verifyOrgScoped: true },
      { table: 'materials_catalog', rows: scope(state.materialsCatalog).map(mapMaterialToDb), verifyOrgScoped: true },
      { table: 'depots', rows: scope(state.depots).map(mapDepotToDb), verifyOrgScoped: true },
      { table: 'suppliers', rows: scope(state.suppliers).map(mapSupplierToDb), verifyOrgScoped: true },
      { table: 'part_material_requirements', rows: scope(state.requirements).map(mapRequirementToDb), verifyOrgScoped: true },
      { table: 'stock_movements', rows: scope(state.stockMovements).map(mapMovementToDb), verifyOrgScoped: true },
      { table: 'expenses', rows: scope(state.expenses).map(mapExpenseToDb), verifyOrgScoped: true },
      { table: 'purchase_orders', rows: scope(state.purchaseOrders).map(mapOrderToDb), verifyOrgScoped: true },
      { table: 'workers', rows: scope(state.workers).map(mapWorkerToDb), verifyOrgScoped: true },
      { table: 'attendances', rows: scope(state.attendances).map(mapAttendanceToDb), verifyOrgScoped: true },
      { table: 'daily_reports', rows: scope(state.dailyReports).map(mapDailyReportToDb), verifyOrgScoped: true },
      { table: 'media_categories', rows: scope(state.mediaCategories).map(mapMediaCategoryToDb), verifyOrgScoped: true },
      { table: 'project_media', rows: orgMedia.map(mapMediaToDb), verifyOrgScoped: true },
      { table: 'project_documents', rows: orgDocs.map(mapDocToDb), verifyOrgScoped: true },
      { table: 'notifications', rows: scope(state.notifications).map(mapNotificationToDb), verifyOrgScoped: true },
      { table: 'audit_logs', rows: scope(state.auditLogs).map(mapAuditToDb), verifyOrgScoped: true },
      { table: 'project_change_requests', rows: scope(state.changeRequests).map(mapChangeReqToDb), verifyOrgScoped: true },
      { table: 'architectural_designs', rows: scope(state.architecturalDesigns).map(mapArchDesignToDb), verifyOrgScoped: true },
      { table: 'budget_simulations', rows: scope(state.budgetSimulations).map(mapBudgetSimToDb), verifyOrgScoped: true },
      { table: 'quality_checks', rows: scope(state.qualityChecks).map(mapQualityToDb), verifyOrgScoped: true },
      { table: 'safety_incidents', rows: scope(state.safetyIncidents).map(mapSafetyToDb), verifyOrgScoped: true },
      { table: 'ppe_assignments', rows: scope(state.ppeAssignments).map(mapPpeToDb), verifyOrgScoped: true },
      { table: 'client_portal_configs', rows: scope(state.clientPortalConfigs).map(mapPortalConfigToDb), verifyOrgScoped: true },
      { table: 'client_observations', rows: scope(state.clientObservations).map(mapClientObsToDb), verifyOrgScoped: true },
      { table: 'maintenance_equipments', rows: scope(state.maintenanceEquipments).map(mapMaintEqToDb), verifyOrgScoped: true },
      { table: 'maintenance_interventions', rows: scope(state.maintenanceInterventions).map(mapMaintIntToDb), verifyOrgScoped: true },
    ];

    for (const entry of orderedTables) {
      await upsertTable(entry.table, entry.rows);
    }

    // Vérification exhaustive des comptages serveur après migration
    const tableVerification: Record<string, { expected: number; actual: number; matched: boolean }> = {};
    let verifiedCountsMatch = true;

    const countChecks = await Promise.all(
      orderedTables.map(async (entry) => {
        const expected = dryRun.tableCounts[entry.table] ?? entry.rows.length;
        const base = client.from(entry.table).select('id', { count: 'exact', head: true });
        const query = entry.verifyOrgScoped
          ? base.eq('organization_id', organizationId)
          : base.eq('id', organizationId);
        const { count, error } = await query;
        const actual = error || typeof count !== 'number' ? -1 : count;
        const matched = !error && actual >= expected;
        return { table: entry.table, expected, actual, matched };
      })
    );

    for (const chk of countChecks) {
      tableVerification[chk.table] = {
        expected: chk.expected,
        actual: chk.actual,
        matched: chk.matched,
      };
      if (!chk.matched) {
        verifiedCountsMatch = false;
      }
    }

    const canSafelyClearLocal = verifiedCountsMatch && failedFiles.length === 0;

    return {
      ok: true,
      dryRun,
      migratedTables: orderedTables.length,
      migratedFiles,
      expectedFiles,
      failedFiles,
      tableVerification,
      verifiedCountsMatch,
      canSafelyClearLocal,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      dryRun,
      migratedTables: 0,
      migratedFiles: 0,
      expectedFiles: 0,
      failedFiles: [],
      tableVerification: {},
      verifiedCountsMatch: false,
      canSafelyClearLocal: false,
      error: err instanceof Error ? err.message : 'Erreur inconnue pendant la migration.',
    };
  }
}

// --- Mappers Bidirectionnels (CamelCase <-> SnakeCase PostgreSQL) ---

function mapPlanFromDb(r: Record<string, unknown>): SaasPlan {
  return {
    id: String(r.id),
    name: r.name as SaasPlan['name'],
    targetAudience: String(r.target_audience || ''),
    monthlyPriceXOF: Number(r.monthly_price_xof || 0),
    maxProjects: Number(r.max_projects || 1),
    maxSites: Number(r.max_sites || 1),
    maxUsers: Number(r.max_users || 2),
    maxStorageMB: Number(r.max_storage_mb || 250),
    maxNiaMessages: Number(r.max_nia_messages || 30),
    features: Array.isArray(r.features) ? (r.features as string[]) : [],
    isActive: Boolean(r.is_active),
  };
}

function mapOrgFromDb(r: Record<string, unknown>): Organization {
  return {
    id: String(r.id),
    name: String(r.name),
    type: r.type as Organization['type'],
    planId: String(r.plan_id),
    status: (r.status as Organization['status']) || 'active',
    country: String(r.country || 'Sénégal'),
    currency: 'XOF',
    timezone: 'Africa/Dakar',
    createdAt: String(r.created_at || ''),
  };
}

function mapOrgToDb(o: Organization) {
  return {
    id: o.id,
    name: o.name,
    type: o.type,
    plan_id: o.planId,
    status: o.status,
    country: o.country,
    currency: o.currency,
    timezone: o.timezone,
    created_at: o.createdAt,
  };
}

function mapProfileFromDb(r: Record<string, unknown>): UserAccount {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    name: String(r.name),
    email: String(r.email),
    phone: String(r.phone || ''),
    role: r.role as UserAccount['role'],
    avatarUrl: typeof r.avatar_url === 'string' ? r.avatar_url : undefined,
    status: (r.status as UserAccount['status']) || 'active',
  };
}

function mapProjectFromDb(r: Record<string, unknown>): Project {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    name: String(r.name),
    type: r.type as Project['type'],
    description: String(r.description || ''),
    address: String(r.address || ''),
    region: String(r.region || 'Dakar'),
    city: String(r.city || 'Dakar'),
    district: String(r.district || ''),
    landArea: Number(r.land_area || 0),
    builtArea: Number(r.built_area || 0),
    floors: Number(r.floors || 1),
    rooms: Number(r.rooms || 1),
    initialBudget: Number(r.initial_budget || 0),
    startDate: String(r.start_date || ''),
    expectedEndDate: String(r.expected_end_date || ''),
    managerName: String(r.manager_name || ''),
    photoUrl: String(r.photo_url || ''),
    status: r.status as Project['status'],
    geo: r.geo ? (r.geo as Project['geo']) : undefined,
  };
}

function mapProjectToDb(p: Project) {
  return {
    id: p.id,
    organization_id: p.organizationId,
    name: p.name,
    type: p.type,
    description: p.description,
    address: p.address,
    region: p.region,
    city: p.city,
    district: p.district,
    land_area: p.landArea,
    built_area: p.builtArea,
    floors: p.floors,
    rooms: p.rooms,
    initial_budget: p.initialBudget,
    start_date: p.startDate,
    expected_end_date: p.expectedEndDate,
    manager_name: p.managerName,
    photo_url: p.photoUrl,
    status: p.status,
    geo: p.geo ?? null,
  };
}

function mapPartFromDb(r: Record<string, unknown>): ConstructionPart {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    name: String(r.name),
    category: String(r.category),
    description: String(r.description || ''),
    dimensions: typeof r.dimensions === 'string' ? r.dimensions : undefined,
    plannedBudget: Number(r.planned_budget || 0),
    weight: Number(r.weight || 1),
    startDate: String(r.start_date || ''),
    endDate: String(r.end_date || ''),
    managerName: String(r.manager_name || ''),
    photoUrl: typeof r.photo_url === 'string' ? r.photo_url : undefined,
    archived: Boolean(r.archived),
  };
}

function mapPartToDb(pt: ConstructionPart) {
  return {
    id: pt.id,
    organization_id: pt.organizationId,
    project_id: pt.projectId,
    name: pt.name,
    category: pt.category,
    description: pt.description,
    dimensions: pt.dimensions ?? null,
    planned_budget: pt.plannedBudget,
    weight: pt.weight,
    start_date: pt.startDate,
    end_date: pt.endDate,
    manager_name: pt.managerName,
    photo_url: pt.photoUrl ?? null,
    archived: pt.archived,
  };
}

function mapPhaseFromDb(r: Record<string, unknown>): Phase {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: String(r.part_id),
    name: String(r.name),
    order: Number(r.phase_order || 1),
    plannedBudget: Number(r.planned_budget || 0),
    startDate: String(r.start_date || ''),
    endDate: String(r.end_date || ''),
    isTemplate: Boolean(r.is_template),
  };
}

function mapPhaseToDb(ph: Phase) {
  return {
    id: ph.id,
    organization_id: ph.organizationId,
    project_id: ph.projectId,
    part_id: ph.partId,
    name: ph.name,
    phase_order: ph.order,
    planned_budget: ph.plannedBudget,
    start_date: ph.startDate,
    end_date: ph.endDate,
    is_template: ph.isTemplate,
  };
}

function mapTaskFromDb(r: Record<string, unknown>): Task {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: String(r.part_id),
    phaseId: String(r.phase_id),
    name: String(r.name),
    description: String(r.description || ''),
    plannedQty: Number(r.planned_qty || 0),
    realizedQty: Number(r.realized_qty || 0),
    unit: String(r.unit || 'u'),
    plannedBudget: Number(r.planned_budget || 0),
    actualCost: Number(r.actual_cost || 0),
    startDate: String(r.start_date || ''),
    endDate: String(r.end_date || ''),
    actualStartDate: typeof r.actual_start_date === 'string' ? r.actual_start_date : undefined,
    actualEndDate: typeof r.actual_end_date === 'string' ? r.actual_end_date : undefined,
    dependsOnTaskIds: Array.isArray(r.depends_on_task_ids) ? (r.depends_on_task_ids as string[]) : [],
    assigneeName: String(r.assignee_name || ''),
    priority: r.priority as Task['priority'],
    status: r.status as Task['status'],
    photoUrl: typeof r.photo_url === 'string' ? r.photo_url : undefined,
  };
}

function mapTaskToDb(t: Task) {
  return {
    id: t.id,
    organization_id: t.organizationId,
    project_id: t.projectId,
    part_id: t.partId,
    phase_id: t.phaseId,
    name: t.name,
    description: t.description,
    planned_qty: t.plannedQty,
    realized_qty: t.realizedQty,
    unit: t.unit,
    planned_budget: t.plannedBudget,
    actual_cost: t.actualCost,
    start_date: t.startDate,
    end_date: t.endDate,
    actual_start_date: t.actualStartDate ?? null,
    actual_end_date: t.actualEndDate ?? null,
    depends_on_task_ids: t.dependsOnTaskIds ?? [],
    assignee_name: t.assigneeName,
    priority: t.priority,
    status: t.status,
    photo_url: t.photoUrl ?? null,
  };
}

function mapMaterialFromDb(r: Record<string, unknown>): MaterialCatalogItem {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    name: String(r.name),
    category: r.category as MaterialCatalogItem['category'],
    unit: String(r.unit),
    description: String(r.description || ''),
    estimatedUnitPrice: Number(r.estimated_unit_price || 0),
    minStockThreshold: Number(r.min_stock_threshold || 0),
    isCustom: Boolean(r.is_custom),
  };
}

function mapMaterialToDb(m: MaterialCatalogItem) {
  return {
    id: m.id,
    organization_id: m.organizationId,
    name: m.name,
    category: m.category,
    unit: m.unit,
    description: m.description,
    estimated_unit_price: m.estimatedUnitPrice,
    min_stock_threshold: m.minStockThreshold,
    is_custom: m.isCustom,
  };
}

function mapDepotFromDb(r: Record<string, unknown>): Depot {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    name: String(r.name),
    location: String(r.location || ''),
    managerName: String(r.manager_name || ''),
    geo: r.geo ? (r.geo as Depot['geo']) : undefined,
  };
}

function mapDepotToDb(d: Depot) {
  return {
    id: d.id,
    organization_id: d.organizationId,
    name: d.name,
    location: d.location,
    manager_name: d.managerName,
    geo: d.geo ?? null,
  };
}

function mapRequirementFromDb(r: Record<string, unknown>): PartMaterialRequirement {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: String(r.part_id),
    materialId: String(r.material_id),
    depotId: String(r.depot_id),
    plannedQty: Number(r.planned_qty || 0),
    orderedQty: Number(r.ordered_qty || 0),
    receivedQty: Number(r.received_qty || 0),
    usedQty: Number(r.used_qty || 0),
    lostQty: Number(r.lost_qty || 0),
    estimatedUnitPrice: Number(r.estimated_unit_price || 0),
    actualTotalCost: Number(r.actual_total_cost || 0),
  };
}

function mapRequirementToDb(req: PartMaterialRequirement) {
  return {
    id: req.id,
    organization_id: req.organizationId,
    project_id: req.projectId,
    part_id: req.partId,
    material_id: req.materialId,
    depot_id: req.depotId,
    planned_qty: req.plannedQty,
    ordered_qty: req.orderedQty,
    received_qty: req.receivedQty,
    used_qty: req.usedQty,
    lost_qty: req.lostQty,
    estimated_unit_price: req.estimatedUnitPrice,
    actual_total_cost: req.actualTotalCost,
  };
}

function mapMovementFromDb(r: Record<string, unknown>): StockMovement {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: typeof r.part_id === 'string' ? r.part_id : undefined,
    depotId: String(r.depot_id),
    targetDepotId: typeof r.target_depot_id === 'string' ? r.target_depot_id : undefined,
    materialId: String(r.material_id),
    type: r.type as StockMovement['type'],
    quantity: Number(r.quantity || 0),
    date: String(r.date || ''),
    userName: String(r.user_name || ''),
    reason: String(r.reason || ''),
    reference: String(r.reference || ''),
  };
}

function mapMovementToDb(mv: StockMovement) {
  return {
    id: mv.id,
    organization_id: mv.organizationId,
    project_id: mv.projectId,
    part_id: mv.partId ?? null,
    depot_id: mv.depotId,
    target_depot_id: mv.targetDepotId ?? null,
    material_id: mv.materialId,
    type: mv.type,
    quantity: mv.quantity,
    date: mv.date,
    user_name: mv.userName,
    reason: mv.reason,
    reference: mv.reference,
  };
}

function mapExpenseFromDb(r: Record<string, unknown>): Expense {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: String(r.part_id || ''),
    phaseId: typeof r.phase_id === 'string' ? r.phase_id : undefined,
    supplierId: typeof r.supplier_id === 'string' ? r.supplier_id : undefined,
    label: String(r.label),
    category: r.category as Expense['category'],
    stage: r.stage as Expense['stage'],
    amount: Number(r.amount || 0),
    paidAmount: Number(r.paid_amount || 0),
    date: String(r.date || ''),
    paymentMethod: r.payment_method as Expense['paymentMethod'],
    receiptRef: String(r.receipt_ref || ''),
    authorName: String(r.author_name || ''),
    status: r.status as Expense['status'],
    cancelledReason: typeof r.cancelled_reason === 'string' ? r.cancelled_reason : undefined,
  };
}

function mapExpenseToDb(e: Expense) {
  return {
    id: e.id,
    organization_id: e.organizationId,
    project_id: e.projectId,
    part_id: e.partId,
    phase_id: e.phaseId ?? null,
    supplier_id: e.supplierId ?? null,
    label: e.label,
    category: e.category,
    stage: e.stage,
    amount: e.amount,
    paid_amount: e.paidAmount,
    date: e.date,
    payment_method: e.paymentMethod,
    receipt_ref: e.receiptRef,
    author_name: e.authorName,
    status: e.status,
    cancelled_reason: e.cancelledReason ?? null,
  };
}

function mapSupplierFromDb(r: Record<string, unknown>): Supplier {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    name: String(r.name),
    phone: String(r.phone || ''),
    address: String(r.address || ''),
    email: String(r.email || ''),
    products: Array.isArray(r.products) ? (r.products as string[]) : [],
    rating: Number(r.rating || 5),
  };
}

function mapSupplierToDb(s: Supplier) {
  return {
    id: s.id,
    organization_id: s.organizationId,
    name: s.name,
    phone: s.phone,
    address: s.address,
    email: s.email,
    products: s.products,
    rating: s.rating,
  };
}

function mapOrderFromDb(r: Record<string, unknown>): PurchaseOrder {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: String(r.part_id || ''),
    supplierId: String(r.supplier_id),
    reference: String(r.reference),
    date: String(r.date || ''),
    expectedDeliveryDate: String(r.expected_delivery_date || ''),
    status: r.status as PurchaseOrder['status'],
    items: Array.isArray(r.items) ? (r.items as PurchaseOrder['items']) : [],
    totalAmount: Number(r.total_amount || 0),
  };
}

function mapOrderToDb(o: PurchaseOrder) {
  return {
    id: o.id,
    organization_id: o.organizationId,
    project_id: o.projectId,
    part_id: o.partId,
    supplier_id: o.supplierId,
    reference: o.reference,
    date: o.date,
    expected_delivery_date: o.expectedDeliveryDate,
    status: o.status,
    items: o.items,
    total_amount: o.totalAmount,
  };
}

function mapWorkerFromDb(r: Record<string, unknown>): Worker {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    name: String(r.name),
    role: r.role as Worker['role'],
    phone: String(r.phone || ''),
    dailyRate: Number(r.daily_rate || 0),
    assignedPartIds: Array.isArray(r.assigned_part_ids) ? (r.assigned_part_ids as string[]) : [],
    advancesTotal: Number(r.advances_total || 0),
    paidTotal: Number(r.paid_total || 0),
    status: r.status as Worker['status'],
  };
}

function mapWorkerToDb(w: Worker) {
  return {
    id: w.id,
    organization_id: w.organizationId,
    name: w.name,
    role: w.role,
    phone: w.phone,
    daily_rate: w.dailyRate,
    assigned_part_ids: w.assignedPartIds,
    advances_total: w.advancesTotal,
    paid_total: w.paidTotal,
    status: w.status,
  };
}

function mapAttendanceFromDb(r: Record<string, unknown>): AttendanceRecord {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    workerId: String(r.worker_id),
    projectId: String(r.project_id),
    partId: String(r.part_id || ''),
    date: String(r.date),
    status: r.status as AttendanceRecord['status'],
    note: typeof r.note === 'string' ? r.note : undefined,
  };
}

function mapAttendanceToDb(a: AttendanceRecord) {
  return {
    id: a.id,
    organization_id: a.organizationId,
    worker_id: a.workerId,
    project_id: a.projectId,
    part_id: a.partId,
    date: a.date,
    status: a.status,
    note: a.note ?? null,
  };
}

function mapDailyReportFromDb(r: Record<string, unknown>): DailyReport {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: String(r.part_id || ''),
    date: String(r.date),
    authorName: String(r.author_name || ''),
    workDone: String(r.work_done || ''),
    quantitiesSummary: String(r.quantities_summary || ''),
    materialsUsedSummary: String(r.materials_used_summary || ''),
    workersCount: Number(r.workers_count || 0),
    issues: String(r.issues || ''),
    delays: String(r.delays || ''),
    observations: String(r.observations || ''),
    photoUrl: typeof r.photo_url === 'string' ? r.photo_url : undefined,
  };
}

function mapDailyReportToDb(r: DailyReport) {
  return {
    id: r.id,
    organization_id: r.organizationId,
    project_id: r.projectId,
    part_id: r.partId,
    date: r.date,
    author_name: r.authorName,
    work_done: r.workDone,
    quantities_summary: r.quantitiesSummary,
    materials_used_summary: r.materialsUsedSummary,
    workers_count: r.workersCount,
    issues: r.issues,
    delays: r.delays,
    observations: r.observations,
    photo_url: r.photoUrl ?? null,
  };
}

function mapMediaCategoryFromDb(r: Record<string, unknown>): MediaCategoryItem {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    name: String(r.name),
    stageOrder: Number(r.stage_order || 1),
    description: String(r.description || ''),
    isSystem: Boolean(r.is_system),
  };
}

function mapMediaCategoryToDb(c: MediaCategoryItem) {
  return {
    id: c.id,
    organization_id: c.organizationId,
    name: c.name,
    stage_order: c.stageOrder,
    description: c.description,
    is_system: c.isSystem,
  };
}

function mapMediaFromDb(r: Record<string, unknown>): ProjectMediaItem {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: typeof r.part_id === 'string' ? r.part_id : undefined,
    phaseId: typeof r.phase_id === 'string' ? r.phase_id : undefined,
    taskId: typeof r.task_id === 'string' ? r.task_id : undefined,
    categoryId: String(r.category_id),
    title: String(r.title),
    description: String(r.description || ''),
    workDoneSummary: typeof r.work_done_summary === 'string' ? r.work_done_summary : undefined,
    capturedAt: String(r.captured_at || ''),
    mediaType: (r.media_type as ProjectMediaItem['mediaType']) || 'photo',
    fileName: String(r.file_name || ''),
    mimeType: String(r.mime_type || 'image/jpeg'),
    fileSizeKB: Number(r.file_size_kb || 0),
    storageBucket: 'btp-site-photos',
    storagePath: String(r.storage_path || ''),
    prototypeFileId: typeof r.prototype_file_id === 'string' ? r.prototype_file_id : undefined,
    previewUrl: typeof r.preview_url === 'string' ? r.preview_url : undefined,
    isPrivate: Boolean(r.is_private),
    uploadedBy: String(r.uploaded_by || ''),
    uploadedByRole: r.uploaded_by_role as ProjectMediaItem['uploadedByRole'],
    createdAt: String(r.created_at || ''),
  };
}

function mapMediaToDb(m: ProjectMediaItem) {
  return {
    id: m.id,
    organization_id: m.organizationId,
    project_id: m.projectId,
    part_id: m.partId ?? null,
    phase_id: m.phaseId ?? null,
    task_id: m.taskId ?? null,
    category_id: m.categoryId,
    title: m.title,
    description: m.description,
    work_done_summary: m.workDoneSummary ?? null,
    captured_at: m.capturedAt,
    media_type: m.mediaType,
    file_name: m.fileName,
    mime_type: m.mimeType,
    file_size_kb: m.fileSizeKB,
    storage_bucket: m.storageBucket,
    storage_path: m.storagePath,
    prototype_file_id: m.prototypeFileId ?? null,
    preview_url: m.previewUrl ?? null,
    is_private: m.isPrivate,
    uploaded_by: m.uploadedBy,
    uploaded_by_role: m.uploadedByRole,
    created_at: m.createdAt,
  };
}

function mapDocFromDb(r: Record<string, unknown>): DocumentItem {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: typeof r.project_id === 'string' ? r.project_id : undefined,
    partId: typeof r.part_id === 'string' ? r.part_id : undefined,
    phaseId: typeof r.phase_id === 'string' ? r.phase_id : undefined,
    taskId: typeof r.task_id === 'string' ? r.task_id : undefined,
    expenseId: typeof r.expense_id === 'string' ? r.expense_id : undefined,
    supplierId: typeof r.supplier_id === 'string' ? r.supplier_id : undefined,
    title: String(r.title),
    description: typeof r.description === 'string' ? r.description : undefined,
    category: r.category as DocumentItem['category'],
    documentKind: (r.document_kind as DocumentItem['documentKind']) || undefined,
    fileName: String(r.file_name || ''),
    mimeType: typeof r.mime_type === 'string' ? r.mime_type : undefined,
    fileSizeKB: Number(r.file_size_kb || 0),
    uploadedAt: String(r.uploaded_at || ''),
    uploadedBy: String(r.uploaded_by || ''),
    uploadedByRole: (r.uploaded_by_role as DocumentItem['uploadedByRole']) || undefined,
    storageBucket: (r.storage_bucket as DocumentItem['storageBucket']) || 'btp-documents',
    storagePath: String(r.storage_path || ''),
    prototypeFileId: typeof r.prototype_file_id === 'string' ? r.prototype_file_id : undefined,
    previewUrl: typeof r.preview_url === 'string' ? r.preview_url : undefined,
    isPrivate: Boolean(r.is_private),
  };
}

function mapDocToDb(d: DocumentItem) {
  return {
    id: d.id,
    organization_id: d.organizationId,
    project_id: d.projectId ?? null,
    part_id: d.partId ?? null,
    phase_id: d.phaseId ?? null,
    task_id: d.taskId ?? null,
    expense_id: d.expenseId ?? null,
    supplier_id: d.supplierId ?? null,
    title: d.title,
    description: d.description ?? null,
    category: d.category,
    document_kind: d.documentKind ?? null,
    file_name: d.fileName,
    mime_type: d.mimeType ?? null,
    file_size_kb: d.fileSizeKB,
    uploaded_at: d.uploadedAt,
    uploaded_by: d.uploadedBy,
    uploaded_by_role: d.uploadedByRole ?? null,
    storage_bucket: d.storageBucket ?? 'btp-documents',
    storage_path: d.storagePath,
    prototype_file_id: d.prototypeFileId ?? null,
    preview_url: d.previewUrl ?? null,
    is_private: Boolean(d.isPrivate),
  };
}

function mapNotificationFromDb(r: Record<string, unknown>): NotificationItem {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    type: r.type as NotificationItem['type'],
    level: r.level as NotificationItem['level'],
    title: String(r.title),
    message: String(r.message),
    date: String(r.date),
    read: Boolean(r.read),
    linkTab: (r.link_tab as NotificationItem['linkTab']) || undefined,
    projectId: typeof r.project_id === 'string' ? r.project_id : undefined,
  };
}

function mapNotificationToDb(n: NotificationItem) {
  return {
    id: n.id,
    organization_id: n.organizationId,
    type: n.type,
    level: n.level,
    title: n.title,
    message: n.message,
    date: n.date,
    read: n.read,
    link_tab: n.linkTab ?? null,
    project_id: n.projectId ?? null,
  };
}

function mapAuditFromDb(r: Record<string, unknown>): AuditLog {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    actorName: String(r.actor_name),
    action: String(r.action),
    entity: String(r.entity),
    details: String(r.details),
    timestamp: String(r.timestamp),
  };
}

function mapAuditToDb(a: AuditLog) {
  return {
    id: a.id,
    organization_id: a.organizationId,
    actor_name: a.actorName,
    action: a.action,
    entity: a.entity,
    details: a.details,
    timestamp: a.timestamp,
  };
}

function mapChangeReqFromDb(r: Record<string, unknown>): ProjectChangeRequest {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: typeof r.part_id === 'string' ? r.part_id : undefined,
    title: String(r.title),
    description: String(r.description || ''),
    category: r.category as ProjectChangeRequest['category'],
    requestDate: String(r.request_date),
    authorName: String(r.author_name),
    justification: String(r.justification || ''),
    initialPartBudget: Number(r.initial_part_budget || 0),
    estimatedCostDelta: Number(r.estimated_cost_delta || 0),
    estimatedDaysDelta: Number(r.estimated_days_delta || 0),
    materialsImpactSummary: String(r.materials_impact_summary || ''),
    relatedDocumentIds: Array.isArray(r.related_document_ids)
      ? (r.related_document_ids as string[])
      : [],
    relatedMediaIds: Array.isArray(r.related_media_ids)
      ? (r.related_media_ids as string[])
      : [],
    status: r.status as ProjectChangeRequest['status'],
    versionNumber: Number(r.version_number || 1),
    versionHistory: Array.isArray(r.version_history)
      ? (r.version_history as ProjectChangeRequest['versionHistory'])
      : [],
    niaImpactNote: typeof r.nia_impact_note === 'string' ? r.nia_impact_note : undefined,
    appliedToProject: Boolean(r.applied_to_project),
  };
}

function mapChangeReqToDb(c: ProjectChangeRequest) {
  return {
    id: c.id,
    organization_id: c.organizationId,
    project_id: c.projectId,
    part_id: c.partId ?? null,
    title: c.title,
    description: c.description,
    category: c.category,
    request_date: c.requestDate,
    author_name: c.authorName,
    justification: c.justification,
    initial_part_budget: c.initialPartBudget,
    estimated_cost_delta: c.estimatedCostDelta,
    estimated_days_delta: c.estimatedDaysDelta,
    materials_impact_summary: c.materialsImpactSummary,
    related_document_ids: c.relatedDocumentIds ?? [],
    related_media_ids: c.relatedMediaIds ?? [],
    status: c.status,
    version_number: c.versionNumber,
    version_history: c.versionHistory,
    nia_impact_note: c.niaImpactNote ?? null,
    applied_to_project: Boolean(c.appliedToProject),
  };
}

function mapArchDesignFromDb(r: Record<string, unknown>): ArchitecturalDesignRecord {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    authorName: String(r.author_name),
    brief: r.brief as ArchitecturalDesignRecord['brief'],
    proposals: Array.isArray(r.proposals) ? (r.proposals as ArchitecturalDesignRecord['proposals']) : [],
    selectedConcept: r.selected_concept as ArchitecturalDesignRecord['selectedConcept'],
    aiArchitecturalNotes:
      typeof r.ai_architectural_notes === 'string' ? r.ai_architectural_notes : undefined,
    convertedProjectId:
      typeof r.converted_project_id === 'string' ? r.converted_project_id : undefined,
  };
}

function mapArchDesignToDb(d: ArchitecturalDesignRecord) {
  return {
    id: d.id,
    organization_id: d.organizationId,
    created_at: d.createdAt,
    updated_at: d.updatedAt,
    author_name: d.authorName,
    brief: d.brief,
    proposals: d.proposals,
    selected_concept: d.selectedConcept,
    ai_architectural_notes: d.aiArchitecturalNotes ?? null,
    converted_project_id: d.convertedProjectId ?? null,
  };
}

function mapBudgetSimFromDb(r: Record<string, unknown>): BudgetSimulationRecord {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    title: String(r.title),
    createdAt: String(r.created_at),
    landAreaSqm: Number(r.land_area_sqm || 0),
    builtAreaSqm: Number(r.built_area_sqm || 0),
    floors: Number(r.floors || 1),
    buildingType: r.building_type as BudgetSimulationRecord['buildingType'],
    roomsCount: Number(r.rooms_count || 1),
    region: String(r.region || 'Dakar'),
    maxBudgetXOF: Number(r.max_budget_xof || 0),
    selectedTier: r.selected_tier as BudgetSimulationRecord['selectedTier'],
    totalEstimatedXOF: Number(r.total_estimated_xof || 0),
    convertedProjectId:
      typeof r.converted_project_id === 'string' ? r.converted_project_id : undefined,
  };
}

function mapBudgetSimToDb(b: BudgetSimulationRecord) {
  return {
    id: b.id,
    organization_id: b.organizationId,
    title: b.title,
    created_at: b.createdAt,
    land_area_sqm: b.landAreaSqm,
    built_area_sqm: b.builtAreaSqm,
    floors: b.floors,
    building_type: b.buildingType,
    rooms_count: b.roomsCount,
    region: b.region,
    max_budget_xof: b.maxBudgetXOF,
    selected_tier: b.selectedTier,
    total_estimated_xof: b.totalEstimatedXOF,
    converted_project_id: b.convertedProjectId ?? null,
  };
}

function mapQualityFromDb(r: Record<string, unknown>): QualityCheckRecord {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: typeof r.part_id === 'string' ? r.part_id : undefined,
    phaseId: typeof r.phase_id === 'string' ? r.phase_id : undefined,
    taskId: typeof r.task_id === 'string' ? r.task_id : undefined,
    lot: r.lot as QualityCheckRecord['lot'],
    date: String(r.date),
    inspectorName: String(r.inspector_name),
    overallStatus: r.overall_status as QualityCheckRecord['overallStatus'],
    items: Array.isArray(r.items) ? (r.items as QualityCheckRecord['items']) : [],
    reserves: String(r.reserves || ''),
    correctiveAction: String(r.corrective_action || ''),
    structuralRequiresEngineer: Boolean(r.structural_requires_engineer),
    engineerValidatedBy:
      typeof r.engineer_validated_by === 'string' ? r.engineer_validated_by : undefined,
    photoUrls: Array.isArray(r.photo_urls) ? (r.photo_urls as string[]) : [],
    validationHistory: Array.isArray(r.validation_history)
      ? (r.validation_history as QualityCheckRecord['validationHistory'])
      : [],
  };
}

function mapQualityToDb(q: QualityCheckRecord) {
  return {
    id: q.id,
    organization_id: q.organizationId,
    project_id: q.projectId,
    part_id: q.partId ?? null,
    phase_id: q.phaseId ?? null,
    task_id: q.taskId ?? null,
    lot: q.lot,
    date: q.date,
    inspector_name: q.inspectorName,
    overall_status: q.overallStatus,
    items: q.items,
    reserves: q.reserves,
    corrective_action: q.correctiveAction,
    structural_requires_engineer: q.structuralRequiresEngineer,
    engineer_validated_by: q.engineerValidatedBy ?? null,
    photo_urls: q.photoUrls ?? [],
    validation_history: q.validationHistory,
  };
}

function mapSafetyFromDb(r: Record<string, unknown>): SafetyIncidentRecord {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: typeof r.part_id === 'string' ? r.part_id : undefined,
    date: String(r.date),
    location: String(r.location || ''),
    type: r.type as SafetyIncidentRecord['type'],
    severity: r.severity as SafetyIncidentRecord['severity'],
    status: r.status as SafetyIncidentRecord['status'],
    description: String(r.description),
    personsInvolved: String(r.persons_involved || ''),
    correctiveAction: String(r.corrective_action || ''),
    reportedBy: String(r.reported_by),
    photoUrls: Array.isArray(r.photo_urls) ? (r.photo_urls as string[]) : [],
  };
}

function mapSafetyToDb(s: SafetyIncidentRecord) {
  return {
    id: s.id,
    organization_id: s.organizationId,
    project_id: s.projectId,
    part_id: s.partId ?? null,
    date: s.date,
    location: s.location,
    type: s.type,
    severity: s.severity,
    status: s.status,
    description: s.description,
    persons_involved: s.personsInvolved,
    corrective_action: s.correctiveAction,
    reported_by: s.reportedBy,
    photo_urls: s.photoUrls ?? [],
  };
}

function mapPpeFromDb(r: Record<string, unknown>): PpeAssignmentRecord {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: typeof r.project_id === 'string' ? r.project_id : undefined,
    workerId: String(r.worker_id),
    workerName: String(r.worker_name),
    equipmentName: String(r.equipment_name),
    quantity: Number(r.quantity || 1),
    assignedDate: String(r.assigned_date),
    renewalDate: String(r.renewal_date),
    condition: r.condition as PpeAssignmentRecord['condition'],
  };
}

function mapPpeToDb(p: PpeAssignmentRecord) {
  return {
    id: p.id,
    organization_id: p.organizationId,
    project_id: p.projectId ?? null,
    worker_id: p.workerId,
    worker_name: p.workerName,
    equipment_name: p.equipmentName,
    quantity: p.quantity,
    assigned_date: p.assignedDate,
    renewal_date: p.renewalDate,
    condition: p.condition,
  };
}

function mapPortalConfigFromDb(r: Record<string, unknown>): ClientPortalConfig {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    clientName: String(r.client_name),
    clientEmail: String(r.client_email),
    enabled: Boolean(r.enabled),
    allowProgress: Boolean(r.allow_progress),
    allowMedia: Boolean(r.allow_media),
    allowDailyReports: Boolean(r.allow_daily_reports),
    allowSchedule: Boolean(r.allow_schedule),
    allowAuthorizedExpenses: Boolean(r.allow_authorized_expenses),
    allowDocuments: Boolean(r.allow_documents),
    allowObservations: Boolean(r.allow_observations),
    updatedAt: String(r.updated_at || ''),
  };
}

function mapPortalConfigToDb(c: ClientPortalConfig) {
  return {
    id: c.id,
    organization_id: c.organizationId,
    project_id: c.projectId,
    client_name: c.clientName,
    client_email: c.clientEmail,
    enabled: c.enabled,
    allow_progress: c.allowProgress,
    allow_media: c.allowMedia,
    allow_daily_reports: c.allowDailyReports,
    allow_schedule: c.allowSchedule,
    allow_authorized_expenses: c.allowAuthorizedExpenses,
    allow_documents: c.allowDocuments,
    allow_observations: c.allowObservations,
    updated_at: c.updatedAt,
  };
}

function mapClientObsFromDb(r: Record<string, unknown>): ClientObservation {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    authorName: String(r.author_name),
    authorRole: r.author_role as ClientObservation['authorRole'],
    category: r.category as ClientObservation['category'],
    message: String(r.message),
    createdAt: String(r.created_at),
  };
}

function mapClientObsToDb(o: ClientObservation) {
  return {
    id: o.id,
    organization_id: o.organizationId,
    project_id: o.projectId,
    author_name: o.authorName,
    author_role: o.authorRole,
    category: o.category,
    message: o.message,
    created_at: o.createdAt,
  };
}

function mapMaintEqFromDb(r: Record<string, unknown>): MaintenanceEquipment {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    partId: typeof r.part_id === 'string' ? r.part_id : undefined,
    name: String(r.name),
    category: String(r.category),
    brandModel: String(r.brand_model || ''),
    installedAt: String(r.installed_at),
    warrantyEndDate: String(r.warranty_end_date),
    nextMaintenanceDate: String(r.next_maintenance_date),
    maintenanceFrequencyMonths: Number(r.maintenance_frequency_months || 6),
    providerName: String(r.provider_name || ''),
    providerPhone: String(r.provider_phone || ''),
    status: r.status as MaintenanceEquipment['status'],
    notes: String(r.notes || ''),
    photoUrls: Array.isArray(r.photo_urls) ? (r.photo_urls as string[]) : [],
  };
}

function mapMaintEqToDb(e: MaintenanceEquipment) {
  return {
    id: e.id,
    organization_id: e.organizationId,
    project_id: e.projectId,
    part_id: e.partId ?? null,
    name: e.name,
    category: e.category,
    brand_model: e.brandModel,
    installed_at: e.installedAt,
    warranty_end_date: e.warrantyEndDate,
    next_maintenance_date: e.nextMaintenanceDate,
    maintenance_frequency_months: e.maintenanceFrequencyMonths,
    provider_name: e.providerName,
    provider_phone: e.providerPhone,
    status: e.status,
    notes: e.notes,
    photo_urls: e.photoUrls ?? [],
  };
}

function mapMaintIntFromDb(r: Record<string, unknown>): MaintenanceIntervention {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    equipmentId: typeof r.equipment_id === 'string' ? r.equipment_id : undefined,
    title: String(r.title),
    type: r.type as MaintenanceIntervention['type'],
    date: String(r.date),
    providerName: String(r.provider_name || ''),
    costXOF: Number(r.cost_xof || 0),
    status: r.status as MaintenanceIntervention['status'],
    notes: String(r.notes || ''),
  };
}

function mapMaintIntToDb(i: MaintenanceIntervention) {
  return {
    id: i.id,
    organization_id: i.organizationId,
    project_id: i.projectId,
    equipment_id: i.equipmentId ?? null,
    title: i.title,
    type: i.type,
    date: i.date,
    provider_name: i.providerName,
    cost_xof: i.costXOF,
    status: i.status,
    notes: i.notes,
  };
}

function mapSubscriptionFromDb(r: Record<string, unknown>): OrgSubscription {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    planId: String(r.plan_id),
    status: (r.status as OrgSubscription['status']) || 'active',
    billingCycle: (r.billing_cycle as OrgSubscription['billingCycle']) || 'monthly',
    customMaxProjects: typeof r.custom_max_projects === 'number' ? r.custom_max_projects : undefined,
    customMaxSites: typeof r.custom_max_sites === 'number' ? r.custom_max_sites : undefined,
    customMaxUsers: typeof r.custom_max_users === 'number' ? r.custom_max_users : undefined,
    customMaxStorageMB: typeof r.custom_max_storage_mb === 'number' ? r.custom_max_storage_mb : undefined,
    customMaxNiaMessages: typeof r.custom_max_nia_messages === 'number' ? r.custom_max_nia_messages : undefined,
    niaMessagesUsed: Number(r.nia_messages_used || 0),
    storageUsedMB: Number(r.storage_used_mb || 0),
    periodStart: String(r.period_start || ''),
    periodEnd: String(r.period_end || ''),
    updatedAt: String(r.updated_at || ''),
  };
}

function mapSubscriptionToDb(s: OrgSubscription) {
  return {
    id: s.id,
    organization_id: s.organizationId,
    plan_id: s.planId,
    status: s.status,
    billing_cycle: s.billingCycle,
    custom_max_projects: s.customMaxProjects ?? null,
    custom_max_sites: s.customMaxSites ?? null,
    custom_max_users: s.customMaxUsers ?? null,
    custom_max_storage_mb: s.customMaxStorageMB ?? null,
    custom_max_nia_messages: s.customMaxNiaMessages ?? null,
    nia_messages_used: s.niaMessagesUsed,
    storage_used_mb: s.storageUsedMB,
    period_start: s.periodStart,
    period_end: s.periodEnd,
  };
}

function mapProjectMemberFromDb(r: Record<string, unknown>): ProjectMember {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    projectId: String(r.project_id),
    userId: String(r.user_id),
    roleOverride: (r.role_override as ProjectMember['roleOverride']) || undefined,
    canViewFinances: Boolean(r.can_view_finances),
    canEdit: Boolean(r.can_edit),
    createdAt: String(r.created_at || ''),
  };
}

function mapInvitationFromDb(r: Record<string, unknown>): OrgInvitation {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    email: String(r.email || ''),
    fullName: typeof r.full_name === 'string' ? r.full_name : undefined,
    role: r.role as OrgInvitation['role'],
    projectIds: Array.isArray(r.project_ids) ? (r.project_ids as string[]) : [],
    invitedBy: String(r.invited_by || ''),
    status: (r.status as OrgInvitation['status']) || 'pending',
    expiresAt: String(r.expires_at || ''),
    acceptedAt: typeof r.accepted_at === 'string' ? r.accepted_at : undefined,
    revokedAt: typeof r.revoked_at === 'string' ? r.revoked_at : undefined,
    createdAt: String(r.created_at || ''),
  };
}
