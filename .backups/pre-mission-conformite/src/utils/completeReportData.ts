import type {
  BtpAppState,
  ConstructionPart,
  DailyReport,
  Expense,
  ExpenseCategory,
  ExpenseStage,
  ExpenseStatus,
  Project,
  ProjectStatus,
  Task,
  TaskStatus,
} from '../types/btp';
import {
  calculateBudgetMetrics,
  calculateMaterialSummary,
  calculateProjectPhysicalProgress,
  calculateTaskProgress,
  calculateWeightedTasksProgress,
  formatDateFR,
  formatXOF,
  type BudgetMetrics,
} from './calculations';
import { analyzeTasksSchedule } from './planningEngine';

export interface CompleteReportOptions {
  includeProjectsAndParts: boolean;
  includeBudget: boolean;
  includePlanning: boolean;
  includeStockAndReports: boolean;
}

export interface CompleteReportScopeInput {
  state: BtpAppState;
  organizationId: string;
  projectId: string;
  partId: string;
  dateFrom?: string;
  dateTo?: string;
  generatedBy: string;
  referenceDate?: string;
}

export interface CompiledProjectRow {
  id: string;
  name: string;
  type: string;
  location: string;
  managerName: string;
  status: ProjectStatus;
  statusLabel: string;
  startDate: string;
  expectedEndDate: string;
  plannedBudget: number;
  accountedSpent: number;
  budgetBalance: number;
  consumptionPercent: number;
  physicalProgress: number;
  landArea: number;
  builtArea: number;
}

export interface CompiledPartRow {
  id: string;
  projectId: string;
  projectName: string;
  name: string;
  category: string;
  weight: number;
  plannedBudget: number;
  accountedSpent: number;
  consumptionPercent: number;
  physicalProgress: number;
  startDate: string;
  endDate: string;
}

export interface CompiledCategoryRow {
  category: ExpenseCategory | string;
  amount: number;
  sharePercent: number;
}

export interface CompiledExpenseRow {
  id: string;
  date: string;
  projectName: string;
  partName: string;
  label: string;
  category: ExpenseCategory;
  stageLabel: string;
  amount: number;
  paidAmount: number;
  statusLabel: string;
}

export interface CompiledTaskRow {
  id: string;
  name: string;
  projectName: string;
  partName: string;
  phaseName: string;
  startDate: string;
  endDate: string;
  plannedDurationDays: number;
  progressPercent: number;
  plannedQtyLabel: string;
  assigneeName: string;
  status: TaskStatus;
  statusLabel: string;
  isDelayed: boolean;
  delayDays: number;
  isDueSoon: boolean;
  isBlockingCriticalChain: boolean;
}

export interface CompiledMaterialRow {
  id: string;
  name: string;
  category: string;
  unit: string;
  plannedQty: number;
  receivedQty: number;
  usedQty: number;
  availableStock: number;
  remainingToAcquire: number;
  estimatedTotalCost: number;
  isLowStock: boolean;
}

export interface CompiledDailyReportRow {
  id: string;
  date: string;
  projectName: string;
  partName: string;
  authorName: string;
  workersCount: number;
  workDone: string;
  issuesAndDelays: string;
}

export interface CompiledCompleteReport {
  organizationId: string;
  organizationName: string;
  generatedAt: string;
  generatedAtLabel: string;
  generatedBy: string;
  projectFilter: string;
  partFilter: string;
  scopeLabel: string;
  periodLabel: string;
  dateFrom: string;
  dateTo: string;
  globalPhysicalProgress: number;
  budgetSummary: BudgetMetrics;
  periodExpensesTotal: number;
  projects: CompiledProjectRow[];
  parts: CompiledPartRow[];
  categoryBreakdown: CompiledCategoryRow[];
  expenses: CompiledExpenseRow[];
  planningSummary: {
    totalTasks: number;
    completedTasks: number;
    inProgressTasks: number;
    delayedTasks: number;
    blockingTasks: number;
    dueSoonTasks: number;
    weightedProgressPercent: number;
  };
  tasks: CompiledTaskRow[];
  materials: CompiledMaterialRow[];
  lowStockCount: number;
  dailyReports: CompiledDailyReportRow[];
}

const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  en_cours: 'En cours',
  termine: 'Terminé',
  en_retard: 'En retard',
  planifie: 'Planifié',
};

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  en_attente: 'En attente',
  bloque: 'Bloqué',
  termine: 'Terminé',
};

const EXPENSE_STAGE_LABELS: Record<ExpenseStage, string> = {
  previsionnel: 'Prévisionnel',
  engagement: 'Engagé',
  facture_recue: 'Facturé',
  paiement_effectue: 'Payé',
};

const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  en_attente: 'En attente',
  validee: 'Validée',
  payee: 'Payée',
  annulee: 'Annulée',
};

/**
 * Normalise les chaînes pour le rendu PDF Helvetica (WinAnsi / ISO-8859-1) :
 * - Remplace les espaces insécables fines (\u202f, \u00a0) issues d'Intl.NumberFormat('fr-FR') par des espaces ASCII.
 * - Remplace les ligatures (œ/Œ) et ponctuations typographiques (apostrophes/tirets/guillemets/flèches).
 */
export function sanitizePdfText(value: string): string {
  return String(value ?? '')
    .replace(/[\u202f\u00a0]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[«»“”]/g, '"')
    .replace(/[—–]/g, '-')
    .replace(/→/g, '->')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/…/g, '...')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE');
}

export function formatPdfXOF(amount: number): string {
  return sanitizePdfText(formatXOF(amount));
}

export function formatPdfDate(dateStr: string): string {
  return sanitizePdfText(formatDateFR(dateStr));
}

export function buildPdfFileName(report: Pick<CompiledCompleteReport, 'scopeLabel' | 'generatedAt'>): string {
  const slug = report.scopeLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return `BTP-PRO-Rapport-Complet-${slug || 'projet'}-${report.generatedAt}.pdf`;
}

export function compileCompleteProjectReport(
  input: CompleteReportScopeInput
): CompiledCompleteReport {
  const {
    state,
    organizationId,
    projectId,
    partId,
    dateFrom = '',
    dateTo = '',
    generatedBy,
    referenceDate = new Date().toISOString().slice(0, 10),
  } = input;

  const org = state.organizations.find((o) => o.id === organizationId);
  const organizationName = org?.name || 'Organisation BTP PRO';

  const orgProjects = state.projects.filter((p) => p.organizationId === organizationId);
  const orgParts = state.parts.filter(
    (pt) => pt.organizationId === organizationId && !pt.archived
  );
  const orgPhases = state.phases.filter((ph) => ph.organizationId === organizationId);
  const orgTasks = state.tasks.filter((t) => t.organizationId === organizationId);
  const orgExpenses = state.expenses.filter((e) => e.organizationId === organizationId);
  const orgMaterials = state.materialsCatalog.filter(
    (m) => m.organizationId === organizationId
  );
  const orgReqs = state.requirements.filter((r) => r.organizationId === organizationId);
  const orgMovements = state.stockMovements.filter(
    (mv) => mv.organizationId === organizationId
  );
  const orgReports = state.dailyReports.filter(
    (dr) => dr.organizationId === organizationId
  );

  const scopedProjects: Project[] =
    projectId === 'all'
      ? orgProjects
      : orgProjects.filter((p) => p.id === projectId);

  const scopedProjectIds = new Set(scopedProjects.map((p) => p.id));

  const scopedParts: ConstructionPart[] = orgParts.filter((pt) => {
    if (!scopedProjectIds.has(pt.projectId)) return false;
    if (partId !== 'all' && pt.id !== partId) return false;
    return true;
  });

  const scopedPartIds = new Set(scopedParts.map((pt) => pt.id));

  const projectMap = new Map(orgProjects.map((p) => [p.id, p]));
  const partMap = new Map(orgParts.map((pt) => [pt.id, pt]));
  const phaseMap = new Map(orgPhases.map((ph) => [ph.id, ph]));

  const scopedTasks: Task[] = orgTasks.filter((t) => {
    if (!scopedProjectIds.has(t.projectId)) return false;
    if (partId !== 'all' && t.partId !== partId) return false;
    return true;
  });

  const scopedExpensesBaseline: Expense[] = orgExpenses.filter((e) => {
    if (!scopedProjectIds.has(e.projectId)) return false;
    if (partId !== 'all' && e.partId !== partId) return false;
    return true;
  });

  const periodExpenses: Expense[] = scopedExpensesBaseline
    .filter((e) => {
      if (dateFrom && e.date < dateFrom) return false;
      if (dateTo && e.date > dateTo) return false;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const plannedBudgetScope =
    partId !== 'all'
      ? scopedParts.reduce((s, pt) => s + pt.plannedBudget, 0)
      : scopedProjects.reduce((s, p) => s + p.initialBudget, 0);

  const budgetSummary = calculateBudgetMetrics(
    plannedBudgetScope,
    scopedExpensesBaseline
  );

  // Synthèse Projets
  const projects: CompiledProjectRow[] = scopedProjects.map((p) => {
    const pParts = orgParts.filter((pt) => pt.projectId === p.id);
    const pTasks = orgTasks.filter((t) => t.projectId === p.id);
    const pExp = orgExpenses.filter((e) => e.projectId === p.id);
    const bm = calculateBudgetMetrics(p.initialBudget, pExp);
    const physicalProgress = calculateProjectPhysicalProgress(pParts, pTasks);
    return {
      id: p.id,
      name: p.name,
      type: p.type,
      location: [p.district, p.city].filter(Boolean).join(', ') || p.region,
      managerName: p.managerName,
      status: p.status,
      statusLabel: PROJECT_STATUS_LABELS[p.status] ?? p.status,
      startDate: p.startDate,
      expectedEndDate: p.expectedEndDate,
      plannedBudget: p.initialBudget,
      accountedSpent: bm.accountedSpent,
      budgetBalance: bm.budgetBalance,
      consumptionPercent: bm.consumptionPercent,
      physicalProgress,
      landArea: p.landArea,
      builtArea: p.builtArea,
    };
  });

  // Synthèse Parties
  const parts: CompiledPartRow[] = scopedParts.map((pt) => {
    const ptTasks = orgTasks.filter((t) => t.partId === pt.id);
    const ptExp = orgExpenses.filter((e) => e.partId === pt.id);
    const bm = calculateBudgetMetrics(pt.plannedBudget, ptExp);
    const physicalProgress = calculateWeightedTasksProgress(ptTasks);
    return {
      id: pt.id,
      projectId: pt.projectId,
      projectName: projectMap.get(pt.projectId)?.name || '—',
      name: pt.name,
      category: pt.category,
      weight: pt.weight,
      plannedBudget: pt.plannedBudget,
      accountedSpent: bm.accountedSpent,
      consumptionPercent: bm.consumptionPercent,
      physicalProgress,
      startDate: pt.startDate,
      endDate: pt.endDate,
    };
  });

  // Progression physique consolidée sur le périmètre
  const globalPhysicalProgress =
    partId !== 'all'
      ? calculateWeightedTasksProgress(scopedTasks)
      : scopedProjects.length === 1
        ? calculateProjectPhysicalProgress(
            orgParts.filter((pt) => pt.projectId === scopedProjects[0].id),
            scopedTasks
          )
        : (() => {
            const totalBudget = scopedProjects.reduce(
              (s, p) => s + Math.max(1, p.initialBudget),
              0
            );
            if (totalBudget <= 0 || scopedProjects.length === 0) return 0;
            const weighted = projects.reduce(
              (s, pr) => s + pr.physicalProgress * Math.max(1, pr.plannedBudget),
              0
            );
            return Math.round((weighted / totalBudget) * 10) / 10;
          })();

  // Répartition budgétaire par catégorie (hors annulées & prévisionnel, sur la période filtrée)
  const categoryMap = new Map<string, number>();
  let periodExpensesTotal = 0;
  for (const exp of periodExpenses) {
    if (exp.status === 'annulee' || exp.stage === 'previsionnel') continue;
    categoryMap.set(exp.category, (categoryMap.get(exp.category) ?? 0) + exp.amount);
    periodExpensesTotal += exp.amount;
  }
  const categoryBreakdown: CompiledCategoryRow[] = Array.from(categoryMap.entries())
    .map(([category, amount]) => ({
      category,
      amount,
      sharePercent:
        periodExpensesTotal > 0
          ? Math.round((amount / periodExpensesTotal) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const expenses: CompiledExpenseRow[] = periodExpenses.map((e) => ({
    id: e.id,
    date: e.date,
    projectName: projectMap.get(e.projectId)?.name || '—',
    partName: partMap.get(e.partId)?.name || 'Général',
    label: e.label,
    category: e.category,
    stageLabel: EXPENSE_STAGE_LABELS[e.stage] ?? e.stage,
    amount: e.amount,
    paidAmount: e.paidAmount,
    statusLabel: EXPENSE_STATUS_LABELS[e.status] ?? e.status,
  }));

  // Planning actuel & analyse des tâches
  const analyzedTasks = analyzeTasksSchedule(scopedTasks, referenceDate).sort(
    (a, b) => a.task.startDate.localeCompare(b.task.startDate)
  );

  const tasks: CompiledTaskRow[] = analyzedTasks.map((item) => {
    const t = item.task;
    return {
      id: t.id,
      name: t.name,
      projectName: projectMap.get(t.projectId)?.name || '—',
      partName: partMap.get(t.partId)?.name || '—',
      phaseName: phaseMap.get(t.phaseId)?.name || 'Phase générale',
      startDate: t.startDate,
      endDate: t.endDate,
      plannedDurationDays: item.plannedDurationDays,
      progressPercent: calculateTaskProgress(t),
      plannedQtyLabel:
        t.plannedQty > 0
          ? `${t.realizedQty}/${t.plannedQty} ${t.unit}`
          : t.unit || 'Forfait',
      assigneeName: t.assigneeName,
      status: t.status,
      statusLabel: TASK_STATUS_LABELS[t.status] ?? t.status,
      isDelayed: item.isDelayed,
      delayDays: item.delayDays,
      isDueSoon: item.isDueSoon,
      isBlockingCriticalChain: item.isBlockingCriticalChain,
    };
  });

  const planningSummary = {
    totalTasks: tasks.length,
    completedTasks: tasks.filter((t) => t.status === 'termine').length,
    inProgressTasks: tasks.filter((t) => t.status === 'en_cours').length,
    delayedTasks: tasks.filter((t) => t.isDelayed).length,
    blockingTasks: tasks.filter((t) => t.isBlockingCriticalChain).length,
    dueSoonTasks: tasks.filter((t) => t.isDueSoon).length,
    weightedProgressPercent: calculateWeightedTasksProgress(scopedTasks),
  };

  // Matériaux & alertes stock sur le périmètre
  const scopedReqs = orgReqs.filter((r) => {
    if (!scopedProjectIds.has(r.projectId)) return false;
    if (partId !== 'all' && r.partId !== partId) return false;
    return true;
  });
  const scopedMovements = orgMovements.filter((mv) => {
    if (!scopedProjectIds.has(mv.projectId)) return false;
    if (partId !== 'all' && mv.partId && mv.partId !== partId) return false;
    return true;
  });

  const materials: CompiledMaterialRow[] = orgMaterials
    .map((m) => {
      const s = calculateMaterialSummary(m, scopedReqs, scopedMovements);
      return {
        id: m.id,
        name: m.name,
        category: m.category,
        unit: m.unit,
        plannedQty: s.plannedQty,
        receivedQty: s.receivedQty,
        usedQty: s.usedQty,
        availableStock: s.availableStock,
        remainingToAcquire: s.remainingToAcquire,
        estimatedTotalCost: s.estimatedTotalCost,
        isLowStock: s.isLowStock,
      };
    })
    .filter((m) => m.plannedQty > 0 || m.availableStock > 0 || m.isLowStock)
    .sort((a, b) => Number(b.isLowStock) - Number(a.isLowStock));

  const lowStockCount = materials.filter((m) => m.isLowStock).length;

  // Rapports journaliers
  const scopedReports: DailyReport[] = orgReports
    .filter((r) => {
      if (!scopedProjectIds.has(r.projectId)) return false;
      if (partId !== 'all' && r.partId !== partId) return false;
      if (dateFrom && r.date < dateFrom) return false;
      if (dateTo && r.date > dateTo) return false;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const dailyReports: CompiledDailyReportRow[] = scopedReports.map((r) => ({
    id: r.id,
    date: r.date,
    projectName: projectMap.get(r.projectId)?.name || '—',
    partName: scopedPartIds.has(r.partId)
      ? partMap.get(r.partId)?.name || '—'
      : partMap.get(r.partId)?.name || 'Général',
    authorName: r.authorName,
    workersCount: r.workersCount,
    workDone: r.workDone,
    issuesAndDelays: [r.issues, r.delays].filter(Boolean).join(' · ') || 'RAS',
  }));

  const selectedProject =
    projectId !== 'all' ? projectMap.get(projectId) : undefined;
  const selectedPart = partId !== 'all' ? partMap.get(partId) : undefined;

  const scopeLabel = selectedProject
    ? selectedPart
      ? `${selectedProject.name} - ${selectedPart.name}`
      : selectedProject.name
    : `Portefeuille consolidé (${scopedProjects.length} chantier${scopedProjects.length > 1 ? 's' : ''})`;

  const periodLabel =
    dateFrom || dateTo
      ? `Du ${dateFrom ? formatPdfDate(dateFrom) : 'début'} au ${dateTo ? formatPdfDate(dateTo) : "aujourd'hui"}`
      : 'Toute la durée des travaux';

  return {
    organizationId,
    organizationName,
    generatedAt: referenceDate,
    generatedAtLabel: formatPdfDate(referenceDate),
    generatedBy: generatedBy || 'Responsable projet',
    projectFilter: projectId,
    partFilter: partId,
    scopeLabel,
    periodLabel,
    dateFrom,
    dateTo,
    globalPhysicalProgress,
    budgetSummary,
    periodExpensesTotal,
    projects,
    parts,
    categoryBreakdown,
    expenses,
    planningSummary,
    tasks,
    materials,
    lowStockCount,
    dailyReports,
  };
}
