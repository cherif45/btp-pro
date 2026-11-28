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
} from '../types/btp';
import {
  calculateBudgetMetrics,
  calculateMaterialSummary,
  calculateProjectPhysicalProgress,
  calculateWeightedTasksProgress,
  formatXOF,
} from '../utils/calculations';
import { analyzeTasksSchedule } from '../utils/planningEngine';
import { computePlotEnvelope } from '../utils/architectEngine';
import { createId, filterByOrganization } from './repository';

export interface NiaChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isError?: boolean;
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

export function buildNiaGroundedContext(
  state: BtpAppState,
  organizationId: string
): string {
  const projects: Project[] = filterByOrganization(state.projects, organizationId);
  const parts: ConstructionPart[] = filterByOrganization(state.parts, organizationId);
  const tasks: Task[] = filterByOrganization(state.tasks, organizationId);
  const expenses: Expense[] = filterByOrganization(state.expenses, organizationId);
  const materials: MaterialCatalogItem[] = filterByOrganization(state.materialsCatalog, organizationId);
  const reqs: PartMaterialRequirement[] = filterByOrganization(state.requirements, organizationId);
  const movements: StockMovement[] = filterByOrganization(state.stockMovements, organizationId);
  const reports = filterByOrganization(state.dailyReports, organizationId);
  const orders = filterByOrganization(state.purchaseOrders, organizationId);
  const suppliers = filterByOrganization(state.suppliers, organizationId);
  const changes = filterByOrganization(state.changeRequests, organizationId);
  const qualityChecks = filterByOrganization(state.qualityChecks, organizationId);
  const safetyIncidents = filterByOrganization(state.safetyIncidents, organizationId);
  const media = filterByOrganization(state.projectMedia, organizationId);
  const equipments = filterByOrganization(state.maintenanceEquipments, organizationId);

  const today = new Date().toISOString().slice(0, 10);
  const analyzedTasks = analyzeTasksSchedule(tasks, today);

  const payload = {
    dateCourante: today,
    devise: 'FCFA / XOF',
    projets: projects.map((p) => {
      const pParts = parts.filter((pt) => pt.projectId === p.id && !pt.archived);
      const pTasks = tasks.filter((tk) => tk.projectId === p.id);
      const pExpenses = expenses.filter((ex) => ex.projectId === p.id);
      const bm = calculateBudgetMetrics(p.initialBudget, pExpenses);
      return {
        nom: p.name,
        type: p.type,
        statut: p.status,
        surfaceBatieM2: p.builtArea,
        etages: p.floors,
        ville: `${p.district}, ${p.city}`,
        geolocalise: Boolean(p.geo),
        dateFinPrevue: p.expectedEndDate,
        progressionPhysiquePct: calculateProjectPhysicalProgress(pParts, pTasks),
        budgetInitial: formatXOF(p.initialBudget),
        depensesComptabilisees: formatXOF(bm.accountedSpent),
        soldeRestant: formatXOF(bm.budgetBalance),
        consommationBudgetPct: bm.consumptionPercent,
        restantAPayerFournisseurs: formatXOF(bm.remainingToPay),
        photosChantier: media.filter((m) => m.projectId === p.id).length,
        parties: pParts.map((pt) => {
          const ptTasks = pTasks.filter((t) => t.partId === pt.id);
          const ptExp = pExpenses.filter((e) => e.partId === pt.id);
          const ptBm = calculateBudgetMetrics(pt.plannedBudget, ptExp);
          return {
            nom: pt.name,
            categorie: pt.category,
            budgetPrevu: formatXOF(pt.plannedBudget),
            depenseReelle: formatXOF(ptBm.accountedSpent),
            soldePartie: formatXOF(ptBm.budgetBalance),
            progressionPhysiquePct: calculateWeightedTasksProgress(ptTasks),
            tachesBloquees: ptTasks.filter((t) => t.status === 'bloque').map((t) => t.name),
          };
        }),
      };
    }),
    planningEtRetards: analyzedTasks
      .filter((s) => s.task.status !== 'termine')
      .slice(0, 12)
      .map((s) => ({
        tache: s.task.name,
        statut: s.task.status,
        echeance: s.task.endDate,
        enRetard: s.isDelayed,
        joursRetard: s.delayDays,
        echeanceSous7Jours: s.isDueSoon,
        dependancesNonTerminees: s.unmetDependencies.map((d) => d.name),
        bloqueChaineCritique: s.isBlockingCriticalChain,
      })),
    stocksEtBesoins: materials.map((m) => {
      const sum = calculateMaterialSummary(m, reqs, movements);
      return {
        materiau: m.name,
        categorie: m.category,
        unite: m.unit,
        prixEstimatifCatalogue: formatXOF(m.estimatedUnitPrice),
        stockDisponible: sum.availableStock,
        seuilAlerte: m.minStockThreshold,
        alerteStockFaible: sum.isLowStock,
        quantiteRestanteAAcquerir: sum.remainingToAcquire,
      };
    }),
    fournisseursEtCommandes: {
      fournisseurs: suppliers.map((s) => ({
        nom: s.name,
        produits: s.products,
        note: s.rating,
        adresse: s.address,
      })),
      commandes: orders.slice(0, 10).map((o) => ({
        reference: o.reference,
        statut: o.status,
        livraisonPrevue: o.expectedDeliveryDate,
        montant: formatXOF(o.totalAmount),
        articles: o.items.map((it) => `${it.materialName}: ${it.quantity} ${it.unit} à ${formatXOF(it.unitPrice)}`),
      })),
    },
    modificationsEtVariantes: changes.map((c) => ({
      titre: c.title,
      statut: c.status,
      impactFinancierEstimatif: formatXOF(c.estimatedCostDelta),
      impactDelaiJours: c.estimatedDaysDelta,
      appliqueeAuProjet: Boolean(c.appliedToProject),
    })),
    qualiteEtSecurite: {
      controlesNonConformesOuAVerifier: qualityChecks
        .filter((q) => q.overallStatus !== 'conforme')
        .map((q) => ({
          lot: q.lot,
          statut: q.overallStatus,
          reserves: q.reserves,
          visaIngenieurRequis: q.structuralRequiresEngineer && !q.engineerValidatedBy,
        })),
      incidentsOuverts: safetyIncidents
        .filter((i) => i.status !== 'cloture')
        .map((i) => ({
          type: i.type,
          gravite: i.severity,
          description: i.description,
          action: i.correctiveAction,
        })),
    },
    maintenanceApresLivraison: equipments.map((e) => ({
      equipement: e.name,
      statut: e.status,
      finGarantie: e.warrantyEndDate,
      prochaineRevision: e.nextMaintenanceDate,
    })),
    dernieresDepenses: expenses.slice(-8).map((e) => ({
      date: e.date,
      libelle: e.label,
      categorie: e.category,
      montant: formatXOF(e.amount),
      statut: e.status,
    })),
    derniersRapports: reports.slice(-4).map((r) => ({
      date: r.date,
      auteur: r.authorName,
      problemes: r.issues,
      retards: r.delays,
    })),
  };

  return JSON.stringify(payload, null, 2);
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

export async function askNiaAssistant(params: {
  message: string;
  history: NiaChatMessage[];
  state: BtpAppState;
  organization: Organization;
  userRoleLabel: string;
}): Promise<{ reply: string; model?: string }> {
  const contextSummary = buildNiaGroundedContext(params.state, params.organization.id);
  const response = await fetch('/api/nia/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: params.message,
      history: params.history.map((h) => ({ role: h.role, content: h.content })),
      contextSummary,
      organizationName: params.organization.name,
      userRoleLabel: params.userRoleLabel,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    reply?: string;
    model?: string;
    message?: string;
    error?: string;
  };

  if (!response.ok || !data.reply) {
    throw new Error(
      data.message || `Erreur serveur (${response.status}) lors de la consultation de NIA.`
    );
  }

  return { reply: data.reply, model: data.model };
}

export async function askNiaArchitectNote(params: {
  brief: ArchitecturalBrief;
  selectedConceptLabel: string;
  organizationName: string;
}): Promise<{ notes: string; model?: string }> {
  const envelope = computePlotEnvelope(params.brief);
  const response = await fetch('/api/nia/architect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
