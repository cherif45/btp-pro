import type {
  ArchitecturalBrief,
  BtpAppState,
  ConstructionPart,
  DailyReport,
  Expense,
  MaterialCatalogItem,
  Organization,
  PartMaterialRequirement,
  Project,
  ProjectChangeRequest,
  StockMovement,
  Task,
  UserRole,
} from '../types/btp';
import { getMediaPermissions } from '../config/btpConstants';
import {
  calculateBudgetMetrics,
  calculateMaterialSummary,
  calculateProjectPhysicalProgress,
  calculateTaskProgress,
  calculateWeightedTasksProgress,
  formatXOF,
} from '../utils/calculations';
import { analyzeTasksSchedule } from '../utils/planningEngine';
import { computePlotEnvelope } from '../utils/architectEngine';
import type {
  NiaDynamicProposal,
  NiaExecutionStep,
  NiaGroundedSource,
  NiaScopedDataset,
} from '../utils/niaServerEngine';
import { canUserAccessItem } from './fileStorage';
import { getAuthHeaders } from './authService';
import { createId, filterByOrganization } from './repository';

export type {
  NiaDynamicProposal,
  NiaExecutionStep,
  NiaGroundedSource,
  NiaScopedDataset,
};

export interface NiaAttachmentInput {
  id: string;
  name: string;
  mimeType: string;
  sizeKB: number;
  kind: 'image' | 'pdf' | 'text' | 'project_doc';
  base64Data?: string;
  textContent?: string;
  projectSummary?: string;
}

export type NiaSearchStatus = 'none' | 'verified' | 'no_sources' | 'unavailable';

export interface NiaChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isError?: boolean;
  sources?: NiaGroundedSource[];
  webSearchQueries?: string[];
  searchStatus?: NiaSearchStatus;
  steps?: NiaExecutionStep[];
  proposedActions?: NiaDynamicProposal[];
  attachments?: Array<{
    id: string;
    name: string;
    kind: NiaAttachmentInput['kind'];
    sizeKB: number;
  }>;
}

export interface LocalSiteBrief {
  projectsCount: number;
  activeCount: number;
  delayedCount: number;
  totalBudget: number;
  totalSpent: number;
  remainingBudget: number;
  globalPhysicalProgress: number;
  lowStockNames: string[];
  blockedTasksCount: number;
  delayedTasksCount: number;
  unpaidInvoicesAmount: number;
  pendingChangesCount: number;
  openReservesCount: number;
  openIncidentsCount: number;
  maintenanceDueCount: number;
}

export interface NiaActionProposal {
  id: string;
  kind: 'draft_order' | 'draft_daily_report' | 'planning_alert';
  title: string;
  description: string;
  rationale: string;
  impactPreview: string;
  projectId?: string;
  materialId?: string;
  suggestedQty?: number;
}

const NIA_HISTORY_STORAGE_PREFIX = 'btp_pro_nia_history_v2';
const MAX_STORED_MESSAGES = 30;
const MAX_CHAT_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB par pièce jointe

export function loadNiaConversation(
  organizationId: string,
  userRole: UserRole
): NiaChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(
      `${NIA_HISTORY_STORAGE_PREFIX}:${organizationId}:${userRole}`
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-MAX_STORED_MESSAGES) : [];
  } catch {
    return [];
  }
}

export function saveNiaConversation(
  organizationId: string,
  userRole: UserRole,
  messages: NiaChatMessage[]
): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized = messages.slice(-MAX_STORED_MESSAGES).map((m) => ({
      ...m,
      // Ne jamais stocker de lourdes données binaires dans localStorage
      attachments: m.attachments?.map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        sizeKB: a.sizeKB,
      })),
    }));
    window.localStorage.setItem(
      `${NIA_HISTORY_STORAGE_PREFIX}:${organizationId}:${userRole}`,
      JSON.stringify(sanitized)
    );
  } catch {
    // Ignore quota overflow safely
  }
}

export function clearNiaConversation(
  organizationId: string,
  userRole: UserRole
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(
      `${NIA_HISTORY_STORAGE_PREFIX}:${organizationId}:${userRole}`
    );
  } catch {
    // Ignore
  }
}

export async function readChatAttachmentFile(file: File): Promise<NiaAttachmentInput> {
  if (file.size <= 0) {
    throw new Error(`Le fichier "${file.name}" est vide.`);
  }
  if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
    throw new Error(
      `Le fichier "${file.name}" dépasse la limite de 4 Mo pour l'analyse directe dans NIA.`
    );
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const mime = (file.type || '').toLowerCase();
  const sizeKB = Math.max(1, Math.ceil(file.size / 1024));

  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) {
    const base64Data = await fileToBase64(file);
    return {
      id: createId('att'),
      name: file.name,
      mimeType: mime || `image/${ext === 'jpg' ? 'jpeg' : ext}`,
      sizeKB,
      kind: 'image',
      base64Data,
    };
  }

  if (mime === 'application/pdf' || ext === 'pdf') {
    const base64Data = await fileToBase64(file);
    return {
      id: createId('att'),
      name: file.name,
      mimeType: 'application/pdf',
      sizeKB,
      kind: 'pdf',
      base64Data,
    };
  }

  if (
    mime.startsWith('text/') ||
    ['txt', 'csv', 'json', 'md'].includes(ext)
  ) {
    const textContent = (await file.text()).slice(0, 12000);
    return {
      id: createId('att'),
      name: file.name,
      mimeType: mime || 'text/plain',
      sizeKB,
      kind: 'text',
      textContent,
    };
  }

  // Word / Excel / DWG : fournir un résumé structuré des métadonnées sans corrompre le binaire
  return {
    id: createId('att'),
    name: file.name,
    mimeType: mime || 'application/octet-stream',
    sizeKB,
    kind: 'text',
    textContent: `Fichier technique joint : ${file.name} (${sizeKB} Ko, type ${mime || ext}). Note : ce format (${ext.toUpperCase()}) n'est pas lisible en binaire brut côté IA ; demandez à l'utilisateur d'exporter en PDF ou image s'il souhaite une lecture visuelle détaillée.`,
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Impossible de lire "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export function computeLocalSiteBrief(
  state: BtpAppState,
  organizationId: string
): LocalSiteBrief {
  const projects = filterByOrganization(state.projects, organizationId);
  const parts = filterByOrganization(state.parts, organizationId);
  const tasks = filterByOrganization(state.tasks, organizationId);
  const expenses = filterByOrganization(state.expenses, organizationId);
  const materials = filterByOrganization(state.materialsCatalog, organizationId);
  const reqs = filterByOrganization(state.requirements, organizationId);
  const movements = filterByOrganization(state.stockMovements, organizationId);
  const changes = filterByOrganization(state.changeRequests, organizationId);
  const qChecks = filterByOrganization(state.qualityChecks, organizationId);
  const incidents = filterByOrganization(state.safetyIncidents, organizationId);
  const equipments = filterByOrganization(state.maintenanceEquipments, organizationId);

  const today = new Date().toISOString().slice(0, 10);
  const schedule = analyzeTasksSchedule(tasks, today);

  const totalBudget = projects.reduce((sum, p) => sum + p.initialBudget, 0);
  const budgetMetrics = calculateBudgetMetrics(totalBudget, expenses);

  const projectProgressList = projects.map((proj) => {
    const projParts = parts.filter((pt) => pt.projectId === proj.id);
    const projTasks = tasks.filter((tk) => tk.projectId === proj.id);
    return calculateProjectPhysicalProgress(projParts, projTasks);
  });

  const globalPhysicalProgress =
    projects.length > 0
      ? Math.round(
          (projectProgressList.reduce((acc, p) => acc + p, 0) / projects.length) * 10
        ) / 10
      : 0;

  const lowStockNames: string[] = [];
  for (const mat of materials) {
    const summary = calculateMaterialSummary(mat, reqs, movements);
    if (summary.isLowStock) {
      lowStockNames.push(`${mat.name} (${summary.availableStock} ${mat.unit})`);
    }
  }

  return {
    projectsCount: projects.length,
    activeCount: projects.filter((p) => p.status === 'en_cours').length,
    delayedCount: projects.filter((p) => p.status === 'en_retard').length,
    totalBudget,
    totalSpent: budgetMetrics.accountedSpent,
    remainingBudget: budgetMetrics.budgetBalance,
    globalPhysicalProgress,
    lowStockNames,
    blockedTasksCount: tasks.filter((t) => t.status === 'bloque').length,
    delayedTasksCount: schedule.filter((s) => s.isDelayed).length,
    unpaidInvoicesAmount: budgetMetrics.remainingToPay,
    pendingChangesCount: changes.filter(
      (c) => c.status === 'proposee' || c.status === 'en_etude'
    ).length,
    openReservesCount: qChecks.filter((q) => q.overallStatus !== 'conforme').length,
    openIncidentsCount: incidents.filter((i) => i.status !== 'cloture').length,
    maintenanceDueCount: equipments.filter(
      (e) => e.status === 'a_reviser' || e.nextMaintenanceDate <= today
    ).length,
  };
}

export function buildNiaScopedDataset(
  state: BtpAppState,
  organizationId: string,
  userRole: UserRole = 'admin',
  userRoleLabel = 'Administrateur'
): NiaScopedDataset {
  const org = state.organizations.find((o) => o.id === organizationId);
  const allOrgProjects: Project[] = filterByOrganization(state.projects, organizationId);
  const portalConfigs = filterByOrganization(state.clientPortalConfigs, organizationId);

  const isClient = userRole === 'client';
  const restrictedSections: string[] = [];

  // Filtrage strict par permissions client (Portail Client)
  const allowedPortalMap = new Map(
    portalConfigs.filter((c) => c.enabled).map((c) => [c.projectId, c])
  );
  const projects: Project[] = isClient
    ? allOrgProjects.filter((p) => allowedPortalMap.has(p.id))
    : allOrgProjects;
  const projectIds = new Set(projects.map((p) => p.id));

  if (isClient) {
    restrictedSections.push('personnel');
    const anyExpensesAllowed = projects.some(
      (p) => allowedPortalMap.get(p.id)?.allowAuthorizedExpenses
    );
    if (!anyExpensesAllowed) restrictedSections.push('finances');
  } else if (userRole === 'ouvrier') {
    restrictedSections.push('personnel', 'finances');
  }

  const parts: ConstructionPart[] = filterByOrganization(state.parts, organizationId).filter(
    (pt) => projectIds.has(pt.projectId) && !pt.archived
  );
  const phases = filterByOrganization(state.phases, organizationId).filter((ph) =>
    projectIds.has(ph.projectId)
  );
  const tasks: Task[] = filterByOrganization(state.tasks, organizationId).filter((t) =>
    projectIds.has(t.projectId)
  );
  const expenses: Expense[] = filterByOrganization(state.expenses, organizationId).filter(
    (e) => {
      if (!projectIds.has(e.projectId)) return false;
      if (isClient) {
        const cfg = allowedPortalMap.get(e.projectId);
        return Boolean(cfg?.allowAuthorizedExpenses) && e.status !== 'annulee';
      }
      return true;
    }
  );
  const materials: MaterialCatalogItem[] = filterByOrganization(
    state.materialsCatalog,
    organizationId
  );
  const reqs: PartMaterialRequirement[] = filterByOrganization(
    state.requirements,
    organizationId
  ).filter((r) => projectIds.has(r.projectId));
  const movements: StockMovement[] = filterByOrganization(
    state.stockMovements,
    organizationId
  ).filter((mv) => projectIds.has(mv.projectId));
  const depots = filterByOrganization(state.depots, organizationId);
  const reports = filterByOrganization(state.dailyReports, organizationId).filter((r) => {
    if (!projectIds.has(r.projectId)) return false;
    if (isClient) return Boolean(allowedPortalMap.get(r.projectId)?.allowDailyReports);
    return true;
  });
  const orders = filterByOrganization(state.purchaseOrders, organizationId).filter(
    (o) => projectIds.has(o.projectId) && !isClient
  );
  const suppliers = isClient
    ? []
    : filterByOrganization(state.suppliers, organizationId);
  const workers = filterByOrganization(state.workers, organizationId);
  const changes = filterByOrganization(state.changeRequests, organizationId).filter((c) =>
    projectIds.has(c.projectId)
  );
  const qualityChecks = filterByOrganization(state.qualityChecks, organizationId).filter(
    (q) => projectIds.has(q.projectId)
  );
  const safetyIncidents = filterByOrganization(state.safetyIncidents, organizationId).filter(
    (i) => projectIds.has(i.projectId)
  );
  const equipments = filterByOrganization(
    state.maintenanceEquipments,
    organizationId
  ).filter((e) => projectIds.has(e.projectId));

  const accessibleDocs = filterByOrganization(state.documents, organizationId).filter((d) => {
    if (d.projectId && !projectIds.has(d.projectId)) return false;
    if (isClient && d.projectId && !allowedPortalMap.get(d.projectId)?.allowDocuments) {
      return false;
    }
    return canUserAccessItem(d, organizationId, userRole);
  });
  const accessibleMedia = filterByOrganization(state.projectMedia, organizationId).filter(
    (m) => {
      if (!projectIds.has(m.projectId)) return false;
      if (isClient && !allowedPortalMap.get(m.projectId)?.allowMedia) return false;
      return canUserAccessItem(m, organizationId, userRole);
    }
  );

  const today = new Date().toISOString().slice(0, 10);
  const analyzedTasks = analyzeTasksSchedule(tasks, today);
  const projectMap = new Map(projects.map((p) => [p.id, p.name]));
  const partMap = new Map(parts.map((pt) => [pt.id, pt.name]));
  const phaseMap = new Map(phases.map((ph) => [ph.id, ph.name]));

  const canSeeWorkers = userRole !== 'client' && userRole !== 'ouvrier' && userRole !== 'magasinier';

  return {
    dateCourante: today,
    devise: 'FCFA / XOF',
    permissionsContext: {
      organizationId,
      organizationName: org?.name || 'Organisation active',
      userRole,
      userRoleLabel,
      restrictedSections,
    },
    projets: projects.map((p) => {
      const pParts = parts.filter((pt) => pt.projectId === p.id);
      const pTasks = tasks.filter((tk) => tk.projectId === p.id);
      const pExpenses = expenses.filter((ex) => ex.projectId === p.id);
      const canSeeFinances = !isClient || Boolean(allowedPortalMap.get(p.id)?.allowAuthorizedExpenses);
      const bm = calculateBudgetMetrics(canSeeFinances ? p.initialBudget : 0, pExpenses);
      return {
        id: p.id,
        nom: p.name,
        type: p.type,
        statut: p.status,
        ville: `${p.district}, ${p.city}`,
        region: p.region,
        surfaceTerrainM2: p.landArea,
        surfaceBatieM2: p.builtArea,
        etages: p.floors,
        chambres: p.rooms,
        responsable: p.managerName,
        dateDebut: p.startDate,
        dateFinPrevue: p.expectedEndDate,
        progressionPhysiquePct: calculateProjectPhysicalProgress(pParts, pTasks),
        budgetInitialXOF: canSeeFinances ? p.initialBudget : 0,
        depensesComptabiliseesXOF: bm.accountedSpent,
        engagementsXOF: bm.engagements,
        facturesRecuesXOF: bm.invoicesReceived,
        paiementsEffectuesXOF: bm.paymentsMade,
        restantAPayerXOF: bm.remainingToPay,
        soldeRestantXOF: bm.budgetBalance,
        consommationBudgetPct: bm.consumptionPercent,
        enDepassementBudget: bm.isOverBudget,
        parties: pParts.map((pt) => {
          const ptTasks = pTasks.filter((t) => t.partId === pt.id);
          const ptExp = pExpenses.filter((e) => e.partId === pt.id);
          const ptBm = calculateBudgetMetrics(canSeeFinances ? pt.plannedBudget : 0, ptExp);
          const ptAnalyzed = analyzeTasksSchedule(ptTasks, today);
          return {
            id: pt.id,
            nom: pt.name,
            categorie: pt.category,
            poids: pt.weight,
            budgetPrevuXOF: canSeeFinances ? pt.plannedBudget : 0,
            depenseReelleXOF: ptBm.accountedSpent,
            soldePartieXOF: ptBm.budgetBalance,
            consommationPct: ptBm.consumptionPercent,
            progressionPhysiquePct: calculateWeightedTasksProgress(ptTasks),
            tachesBloquees: ptTasks.filter((t) => t.status === 'bloque').map((t) => t.name),
            tachesEnRetard: ptAnalyzed.filter((s) => s.isDelayed).map((s) => s.task.name),
          };
        }),
      };
    }),
    depensesDetaillees: expenses
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 40)
      .map((e) => ({
        date: e.date,
        projet: projectMap.get(e.projectId) || '—',
        partie: partMap.get(e.partId) || 'Général',
        libelle: e.label,
        categorie: e.category,
        stade: e.stage,
        montantXOF: e.amount,
        payeXOF: e.paidAmount,
        statut: e.status,
        reference: e.receiptRef,
      })),
    planningEtRetards: analyzedTasks
      .filter((s) => !isClient || Boolean(allowedPortalMap.get(s.task.projectId)?.allowSchedule))
      .slice(0, 35)
      .map((s) => ({
        tache: s.task.name,
        projet: projectMap.get(s.task.projectId) || '—',
        partie: partMap.get(s.task.partId) || '—',
        phase: phaseMap.get(s.task.phaseId) || 'Phase générale',
        statut: s.task.status,
        quantitePrevue: s.task.plannedQty,
        quantiteRealisee: s.task.realizedQty,
        unite: s.task.unit,
        progressionPct: calculateTaskProgress(s.task),
        dateDebut: s.task.startDate,
        dateFinPrevue: s.task.endDate,
        dateFinReelle: s.task.actualEndDate,
        enRetard: s.isDelayed,
        joursRetard: s.delayDays,
        echeanceSous7Jours: s.isDueSoon,
        dependancesNonTerminees: s.unmetDependencies.map((d) => d.name),
        bloqueChaineCritique: s.isBlockingCriticalChain,
        responsable: s.task.assigneeName,
      })),
    stocksEtBesoins: materials.map((m) => {
      const sum = calculateMaterialSummary(m, reqs, movements);
      return {
        id: m.id,
        materiau: m.name,
        categorie: m.category,
        unite: m.unit,
        prixEstimatifCatalogueXOF: m.estimatedUnitPrice,
        stockDisponible: sum.availableStock,
        recu: sum.receivedQty,
        utilise: sum.usedQty,
        perdu: sum.lostQty,
        seuilAlerte: m.minStockThreshold,
        alerteStockFaible: sum.isLowStock,
        quantiteRestanteAAcquerir: sum.remainingToAcquire,
        coutEstimeRestantXOF: Math.round(sum.remainingToAcquire * m.estimatedUnitPrice),
      };
    }),
    depots: depots.map((d) => ({
      nom: d.name,
      localisation: d.location,
      responsable: d.managerName,
    })),
    fournisseursEtCommandes: {
      fournisseurs: suppliers.map((s) => ({
        nom: s.name,
        telephone: s.phone,
        produits: s.products,
        note: s.rating,
        adresse: s.address,
      })),
      commandes: orders.slice(0, 15).map((o) => ({
        reference: o.reference,
        projet: projectMap.get(o.projectId) || '—',
        statut: o.status,
        date: o.date,
        livraisonPrevue: o.expectedDeliveryDate,
        montantXOF: o.totalAmount,
        articles: o.items.map(
          (it) => `${it.materialName}: ${it.quantity} ${it.unit} à ${formatXOF(it.unitPrice)}`
        ),
      })),
    },
    personnelEtMainDoeuvre: canSeeWorkers
      ? {
          accessible: true,
          effectifActif: workers.filter((w) => w.status === 'actif').length,
          totalAvancesXOF: workers.reduce((s, w) => s + w.advancesTotal, 0),
          totalPayeXOF: workers.reduce((s, w) => s + w.paidTotal, 0),
          ouvriers: workers.slice(0, 20).map((w) => ({
            nom: w.name,
            fonction: w.role,
            tauxJournalierXOF: w.dailyRate,
            avancesXOF: w.advancesTotal,
            payeXOF: w.paidTotal,
          })),
        }
      : {
          accessible: false,
          effectifActif: workers.filter((w) => w.status === 'actif').length,
        },
    modificationsEtVariantes: changes.map((c) => ({
      titre: c.title,
      projet: projectMap.get(c.projectId) || '—',
      statut: c.status,
      impactFinancierEstimatifXOF: c.estimatedCostDelta,
      impactDelaiJours: c.estimatedDaysDelta,
      appliqueeAuProjet: Boolean(c.appliedToProject),
    })),
    qualiteEtSecurite: {
      controlesTotal: qualityChecks.length,
      controlesNonConformesOuAVerifier: qualityChecks
        .filter((q) => q.overallStatus !== 'conforme')
        .map((q) => ({
          lot: q.lot,
          projet: projectMap.get(q.projectId) || '—',
          statut: q.overallStatus,
          reserves: q.reserves,
          visaIngenieurRequis: q.structuralRequiresEngineer && !q.engineerValidatedBy,
        })),
      incidentsOuverts: safetyIncidents
        .filter((i) => i.status !== 'cloture')
        .map((i) => ({
          type: i.type,
          projet: projectMap.get(i.projectId) || '—',
          gravite: i.severity,
          description: i.description,
          action: i.correctiveAction,
        })),
    },
    maintenanceApresLivraison: equipments.map((e) => ({
      equipement: e.name,
      projet: projectMap.get(e.projectId) || '—',
      statut: e.status,
      finGarantie: e.warrantyEndDate,
      prochaineRevision: e.nextMaintenanceDate,
    })),
    documentsEtMediasAutorises: [
      ...accessibleDocs.slice(0, 15).map((d) => ({
        type: 'document' as const,
        titre: d.title,
        categorie: d.category,
        projet: d.projectId ? projectMap.get(d.projectId) || '—' : 'Général',
        date: d.uploadedAt,
        fichier: d.fileName,
      })),
      ...accessibleMedia.slice(0, 15).map((m) => ({
        type: m.mediaType,
        titre: m.title,
        categorie: m.categoryId,
        projet: projectMap.get(m.projectId) || '—',
        date: m.capturedAt,
        fichier: m.fileName,
      })),
    ],
    derniersRapports: reports
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6)
      .map((r) => ({
        date: r.date,
        projet: projectMap.get(r.projectId) || '—',
        auteur: r.authorName,
        effectif: r.workersCount,
        travaux: r.workDone,
        problemes: r.issues,
        retards: r.delays,
      })),
  };
}

export function buildNiaGroundedContext(
  state: BtpAppState,
  organizationId: string,
  userRole: UserRole = 'admin',
  userRoleLabel = 'Administrateur'
): string {
  return JSON.stringify(
    buildNiaScopedDataset(state, organizationId, userRole, userRoleLabel),
    null,
    2
  );
}

/**
 * Génère des propositions d'actions concrètes soumises à validation explicite
 * (Accepter / Refuser) — jamais exécutées automatiquement.
 */
export function buildNiaActionProposals(
  state: BtpAppState,
  organizationId: string
): NiaActionProposal[] {
  const proposals: NiaActionProposal[] = [];
  const materials = filterByOrganization(state.materialsCatalog, organizationId);
  const reqs = filterByOrganization(state.requirements, organizationId);
  const movements = filterByOrganization(state.stockMovements, organizationId);
  const projects = filterByOrganization(state.projects, organizationId);
  const tasks = filterByOrganization(state.tasks, organizationId);
  const media = filterByOrganization(state.projectMedia, organizationId);

  for (const mat of materials) {
    const sum = calculateMaterialSummary(mat, reqs, movements);
    if (sum.isLowStock || sum.remainingToAcquire > 0) {
      const qty = Math.max(
        mat.minStockThreshold * 2,
        Math.ceil(sum.remainingToAcquire)
      );
      if (qty > 0) {
        const linkedReq = reqs.find((r) => r.materialId === mat.id);
        proposals.push({
          id: `prop-order-${mat.id}`,
          kind: 'draft_order',
          title: `Préparer un brouillon de commande : ${mat.name}`,
          description: `Stock actuel (${sum.availableStock} ${mat.unit}) sous le seuil (${mat.minStockThreshold}) ou besoin restant à acquérir (${sum.remainingToAcquire} ${mat.unit}).`,
          rationale: 'Éviter un arrêt de coulage ou de maçonnerie.',
          impactPreview: `Brouillon de ${qty} ${mat.unit} (~${formatXOF(qty * mat.estimatedUnitPrice)}) — aucune dépense comptabilisée avant votre validation.`,
          projectId: linkedReq?.projectId || projects[0]?.id,
          materialId: mat.id,
          suggestedQty: qty,
        });
      }
      if (proposals.length >= 2) break;
    }
  }

  const activeProject = projects.find((p) => p.status === 'en_cours') || projects[0];
  if (activeProject) {
    const pMediaCount = media.filter((m) => m.projectId === activeProject.id).length;
    const activeTasks = tasks.filter(
      (t) => t.projectId === activeProject.id && t.status === 'en_cours'
    );
    proposals.push({
      id: `prop-rep-${activeProject.id}`,
      kind: 'draft_daily_report',
      title: `Pré-remplir un rapport journalier pour « ${activeProject.name} »`,
      description: `Synthèse automatique à partir de ${activeTasks.length} tâche(s) en cours et ${pMediaCount} photo(s) archivée(s) sur ce chantier.`,
      rationale: 'Accélérer le compte-rendu terrain sans ressaisie manuelle.',
      impactPreview: 'Crée un brouillon de rapport que vous pourrez relire avant publication.',
      projectId: activeProject.id,
    });
  }

  return proposals;
}

export function generateDailyReportDraftFromContext(
  state: BtpAppState,
  organizationId: string,
  projectId: string,
  authorName: string,
  dateStr: string = new Date().toISOString().slice(0, 10)
): DailyReport {
  const parts = filterByOrganization(state.parts, organizationId).filter(
    (pt) => pt.projectId === projectId && !pt.archived
  );
  const tasks = filterByOrganization(state.tasks, organizationId).filter(
    (t) => t.projectId === projectId
  );
  const media = filterByOrganization(state.projectMedia, organizationId)
    .filter((m) => m.projectId === projectId)
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  const attendances = filterByOrganization(state.attendances, organizationId).filter(
    (a) => a.projectId === projectId
  );

  const activeTasks = tasks.filter((t) => t.status === 'en_cours');
  const blockedTasks = tasks.filter((t) => t.status === 'bloque');
  const latestMedia = media[0];

  const workDone = [
    activeTasks.length > 0
      ? `Avancement sur : ${activeTasks.slice(0, 3).map((t) => t.name).join(', ')}.`
      : 'Suivi général et vérifications terrain.',
    latestMedia?.workDoneSummary
      ? `Constat photo (${latestMedia.capturedAt}) : ${latestMedia.workDoneSummary}`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const quantitiesSummary =
    activeTasks.length > 0
      ? activeTasks
          .slice(0, 3)
          .map((t) => `${t.name} : ${t.realizedQty}/${t.plannedQty} ${t.unit}`)
          .join(' | ')
      : 'Aucune quantité en cours relevée.';

  const latestAttendanceDate = attendances[0]?.date;
  const workersCount = latestAttendanceDate
    ? attendances.filter(
        (a) => a.date === latestAttendanceDate && a.status !== 'absent'
      ).length
    : 0;

  return {
    id: createId('rep'),
    organizationId,
    projectId,
    partId: parts[0]?.id || '',
    date: dateStr,
    authorName,
    workDone,
    quantitiesSummary,
    materialsUsedSummary: 'À confirmer selon bons de sortie magasin du jour.',
    workersCount,
    issues:
      blockedTasks.length > 0
        ? `Tâches bloquées : ${blockedTasks.map((t) => t.name).join(', ')}`
        : 'RAS',
    delays: blockedTasks.length > 0 ? 'Vérifier reprise des points bloquants.' : 'Conforme au planning.',
    observations: 'Brouillon préparé par NIA à partir des tâches et médias du chantier — à valider avant diffusion.',
    photoUrl: latestMedia?.previewUrl,
  };
}

export function analyzeChangeRequestImpact(
  req: Pick<
    ProjectChangeRequest,
    'title' | 'category' | 'initialPartBudget' | 'estimatedCostDelta' | 'estimatedDaysDelta'
  >,
  project: Project
): string {
  const pctProject =
    project.initialBudget > 0
      ? Math.round((req.estimatedCostDelta / project.initialBudget) * 1000) / 10
      : 0;
  const pctPart =
    req.initialPartBudget > 0
      ? Math.round((req.estimatedCostDelta / req.initialPartBudget) * 1000) / 10
      : 0;
  const sign = req.estimatedCostDelta >= 0 ? '+' : '';
  const structuralFlag =
    req.category === 'Ajout d’étage' || req.category === 'Agrandissement'
      ? ' Attention : modification structurelle nécessitant impérativement une note de calcul béton armé et un visa ingénieur.'
      : '';

  return `Analyse indicative NIA : Impact financier ${sign}${formatXOF(req.estimatedCostDelta)} (${sign}${pctPart}% de la partie, ${sign}${pctProject}% du budget projet initial) et décalage estimé de ${req.estimatedDaysDelta >= 0 ? '+' : ''}${req.estimatedDaysDelta} jour(s).${structuralFlag} Aucune modification budgétaire n’est appliquée avant approbation explicite.`;
}

export interface NiaStreamCallbacks {
  onStep?: (step: NiaExecutionStep) => void;
  onDelta?: (deltaText: string) => void;
  onSources?: (payload: {
    sources: NiaGroundedSource[];
    webSearchQueries: string[];
    searchStatus: NiaSearchStatus;
  }) => void;
  onProposals?: (proposals: NiaDynamicProposal[]) => void;
}

export async function streamNiaAssistant(
  params: {
    message: string;
    history: NiaChatMessage[];
    state: BtpAppState;
    organization: Organization;
    userRole: UserRole;
    userRoleLabel: string;
    attachments?: NiaAttachmentInput[];
    signal?: AbortSignal;
  },
  callbacks: NiaStreamCallbacks = {}
): Promise<{
  reply: string;
  model?: string;
  sources: NiaGroundedSource[];
  webSearchQueries: string[];
  searchStatus: NiaSearchStatus;
  steps: NiaExecutionStep[];
  proposedActions: NiaDynamicProposal[];
}> {
  const dataset = buildNiaScopedDataset(
    params.state,
    params.organization.id,
    params.userRole,
    params.userRoleLabel
  );

  const response = await fetch('/api/nia/chat-stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    credentials: 'same-origin',
    signal: params.signal,
    body: JSON.stringify({
      message: params.message,
      history: params.history
        .filter((h) => !h.isError)
        .slice(-12)
        .map((h) => ({ role: h.role, content: h.content })),
      dataset,
      clientPortalConfigs: filterByOrganization(
        params.state.clientPortalConfigs,
        params.organization.id
      ),
      organizationName: params.organization.name,
      userRoleLabel: params.userRoleLabel,
      attachments: params.attachments ?? [],
    }),
  });

  if (!response.ok || !response.body) {
    const errPayload = (await response.json().catch(() => ({}))) as {
      message?: string;
    };
    throw new Error(
      errPayload.message ||
        `Erreur serveur (${response.status}) lors de la consultation de NIA.`
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  let reply = '';
  let model = 'gemini-4-hydrogen';
  let sources: NiaGroundedSource[] = [];
  let webSearchQueries: string[] = [];
  let searchStatus: NiaSearchStatus = 'none';
  let steps: NiaExecutionStep[] = [];
  let proposedActions: NiaDynamicProposal[] = [];

  const handleSseBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    const rawJson = dataLines.join('\n');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'step') {
      const step = parsed as unknown as NiaExecutionStep;
      const idx = steps.findIndex((s) => s.id === step.id);
      if (idx >= 0) steps = [...steps.slice(0, idx), step, ...steps.slice(idx + 1)];
      else steps = [...steps, step];
      callbacks.onStep?.(step);
    } else if (eventName === 'delta') {
      const text = typeof parsed.text === 'string' ? parsed.text : '';
      if (text) {
        reply += text;
        callbacks.onDelta?.(text);
      }
    } else if (eventName === 'sources') {
      sources = Array.isArray(parsed.sources)
        ? (parsed.sources as NiaGroundedSource[])
        : [];
      webSearchQueries = Array.isArray(parsed.webSearchQueries)
        ? (parsed.webSearchQueries as string[])
        : [];
      searchStatus = (parsed.searchStatus as NiaSearchStatus) || 'none';
      callbacks.onSources?.({ sources, webSearchQueries, searchStatus });
    } else if (eventName === 'proposals') {
      proposedActions = Array.isArray(parsed.proposals)
        ? (parsed.proposals as NiaDynamicProposal[])
        : [];
      callbacks.onProposals?.(proposedActions);
    } else if (eventName === 'done') {
      if (typeof parsed.reply === 'string' && parsed.reply.trim()) {
        reply = parsed.reply;
      }
      if (typeof parsed.model === 'string') model = parsed.model;
      if (Array.isArray(parsed.sources)) sources = parsed.sources as NiaGroundedSource[];
      if (Array.isArray(parsed.webSearchQueries)) {
        webSearchQueries = parsed.webSearchQueries as string[];
      }
      if (typeof parsed.searchStatus === 'string') {
        searchStatus = parsed.searchStatus as NiaSearchStatus;
      }
      if (Array.isArray(parsed.steps)) steps = parsed.steps as NiaExecutionStep[];
      if (Array.isArray(parsed.proposedActions)) {
        proposedActions = parsed.proposedActions as NiaDynamicProposal[];
      }
    } else if (eventName === 'error') {
      throw new Error(
        typeof parsed.message === 'string'
          ? parsed.message
          : 'Erreur lors de la génération de la réponse NIA.'
      );
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let separatorIdx: number;
    while ((separatorIdx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, separatorIdx);
      buffer = buffer.slice(separatorIdx + 2);
      if (block.trim()) handleSseBlock(block);
    }
  }
  if (buffer.trim()) {
    handleSseBlock(buffer);
  }

  if (!reply.trim()) {
    throw new Error("NIA n'a retourné aucune réponse exploitable. Veuillez reformuler.");
  }

  return {
    reply,
    model,
    sources,
    webSearchQueries,
    searchStatus,
    steps,
    proposedActions,
  };
}

export async function askNiaAssistant(params: {
  message: string;
  history: NiaChatMessage[];
  state: BtpAppState;
  organization: Organization;
  userRole?: UserRole;
  userRoleLabel: string;
  attachments?: NiaAttachmentInput[];
}): Promise<{
  reply: string;
  model?: string;
  sources?: NiaGroundedSource[];
  webSearchQueries?: string[];
  searchStatus?: NiaSearchStatus;
  steps?: NiaExecutionStep[];
  proposedActions?: NiaDynamicProposal[];
}> {
  const dataset = buildNiaScopedDataset(
    params.state,
    params.organization.id,
    params.userRole ?? 'admin',
    params.userRoleLabel
  );
  const response = await fetch('/api/nia/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    credentials: 'same-origin',
    body: JSON.stringify({
      message: params.message,
      history: params.history
        .filter((h) => !h.isError)
        .slice(-12)
        .map((h) => ({ role: h.role, content: h.content })),
      dataset,
      organizationName: params.organization.name,
      userRoleLabel: params.userRoleLabel,
      attachments: params.attachments ?? [],
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    reply?: string;
    model?: string;
    message?: string;
    sources?: NiaGroundedSource[];
    webSearchQueries?: string[];
    searchStatus?: NiaSearchStatus;
    steps?: NiaExecutionStep[];
    proposedActions?: NiaDynamicProposal[];
  };

  if (!response.ok || !data.reply) {
    throw new Error(
      data.message || `Erreur serveur (${response.status}) lors de la consultation de NIA.`
    );
  }

  return {
    reply: data.reply,
    model: data.model,
    sources: data.sources,
    webSearchQueries: data.webSearchQueries,
    searchStatus: data.searchStatus,
    steps: data.steps,
    proposedActions: data.proposedActions,
  };
}

export async function askNiaArchitectNote(params: {
  brief: ArchitecturalBrief;
  selectedConceptLabel: string;
  organizationName: string;
}): Promise<{ notes: string; model?: string }> {
  const envelope = computePlotEnvelope(params.brief);
  const response = await fetch('/api/nia/architect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    credentials: 'same-origin',
    body: JSON.stringify({
      organizationName: params.organizationName,
      selectedConceptLabel: params.selectedConceptLabel,
      briefSummary: JSON.stringify(params.brief, null, 2),
      envelopeSummary: JSON.stringify(envelope, null, 2),
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    notes?: string;
    model?: string;
    message?: string;
  };

  if (!response.ok || !data.notes) {
    throw new Error(
      data.message || `Service NIA Architecte indisponible (${response.status}).`
    );
  }

  return { notes: data.notes, model: data.model };
}
