import type {
  ConstructionPart,
  Expense,
  MaterialCatalogItem,
  PartMaterialRequirement,
  StockMovement,
  Task,
  Worker,
  AttendanceRecord,
} from '../types/btp';

export function clampPercentage(value: number): number {
  if (!Number.isFinite(value) || Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

export function safeMoney(value: number): number {
  if (!Number.isFinite(value) || Number.isNaN(value)) return 0;
  return Math.max(0, Math.round(value));
}

export function formatXOF(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${new Intl.NumberFormat('fr-FR').format(safe)} FCFA`;
}

export function formatDateFR(dateStr: string): string {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Dakar',
  }).format(parsed);
}

/**
 * Progression physique d'une tâche quantifiable :
 * Progression = quantité réalisée / quantité prévue * 100
 * Protégée contre division par 0, valeurs négatives et dépassements.
 */
export function calculateTaskProgress(task: Pick<Task, 'plannedQty' | 'realizedQty' | 'status'>): number {
  if (task.status === 'termine' && task.plannedQty <= 0) return 100;
  if (task.plannedQty <= 0) return 0;
  const realized = Math.max(0, task.realizedQty);
  return clampPercentage((realized / task.plannedQty) * 100);
}

export function calculateRemainingTaskQuantity(task: Pick<Task, 'plannedQty' | 'realizedQty'>): number {
  const planned = Math.max(0, task.plannedQty);
  const realized = Math.max(0, task.realizedQty);
  return Math.max(0, Math.round((planned - realized) * 100) / 100);
}

/**
 * Progression physique pondérée d'une partie ou d'une phase.
 * Utilise le budget prévu de chaque tâche comme pondération explicite,
 * ou 1 si tous les budgets de tâches sont à 0.
 */
export function calculateWeightedTasksProgress(tasks: Task[]): number {
  if (tasks.length === 0) return 0;
  const hasExplicitWeights = tasks.some((t) => t.plannedBudget > 0);
  let totalWeight = 0;
  let weightedSum = 0;

  for (const task of tasks) {
    const weight = hasExplicitWeights ? Math.max(0, task.plannedBudget) : 1;
    if (weight <= 0) continue;
    totalWeight += weight;
    weightedSum += calculateTaskProgress(task) * weight;
  }

  if (totalWeight <= 0) return 0;
  return clampPercentage(weightedSum / totalWeight);
}

/**
 * Progression physique globale d'un projet :
 * Agrège les parties actives selon leurs pondérations explicites et configurables (part.weight),
 * ou leur budget prévisionnel si les poids sont tous à 0.
 * Jamais une simple moyenne non pondérée lorsque des poids existent.
 */
export function calculateProjectPhysicalProgress(
  parts: ConstructionPart[],
  tasks: Task[]
): number {
  const activeParts = parts.filter((p) => !p.archived);
  if (activeParts.length === 0) return 0;

  const hasConfiguredWeights = activeParts.some((p) => p.weight > 0);
  const hasBudgets = activeParts.some((p) => p.plannedBudget > 0);

  let totalWeight = 0;
  let weightedSum = 0;

  for (const part of activeParts) {
    const partTasks = tasks.filter((t) => t.partId === part.id);
    const partProgress = calculateWeightedTasksProgress(partTasks);
    const weight = hasConfiguredWeights
      ? Math.max(0, part.weight)
      : hasBudgets
        ? Math.max(0, part.plannedBudget)
        : 1;

    if (weight <= 0) continue;
    totalWeight += weight;
    weightedSum += partProgress * weight;
  }

  if (totalWeight <= 0) return 0;
  return clampPercentage(weightedSum / totalWeight);
}

export interface BudgetMetrics {
  plannedBudget: number;
  forecastExpenses: number;
  engagements: number;
  invoicesReceived: number;
  paymentsMade: number;
  accountedSpent: number;
  remainingToPay: number;
  budgetBalance: number;
  consumptionPercent: number;
  isOverBudget: boolean;
}

/**
 * Consommation budgétaire strictement distincte de la progression physique.
 * - Les dépenses annulées ne sont jamais comptabilisées dans les totaux.
 * - Les lignes purement "previsionnel" ne s'ajoutent pas aux dépenses comptabilisées.
 * - Chaque dépense valide (engagement / facture_recue / paiement_effectue) n'est comptée qu'une seule fois.
 */
export function calculateBudgetMetrics(
  plannedBudgetInput: number,
  expenses: Expense[]
): BudgetMetrics {
  const plannedBudget = safeMoney(plannedBudgetInput);
  let forecastExpenses = 0;
  let engagements = 0;
  let invoicesReceived = 0;
  let paymentsMade = 0;
  let accountedSpent = 0;

  const seenIds = new Set<string>();

  for (const exp of expenses) {
    if (seenIds.has(exp.id)) continue; // Protection stricte anti-doublon
    seenIds.add(exp.id);

    if (exp.status === 'annulee') continue;

    const amount = safeMoney(exp.amount);
    const paid = Math.min(amount, safeMoney(exp.paidAmount));

    if (exp.stage === 'previsionnel') {
      forecastExpenses += amount;
      continue;
    }

    if (exp.stage === 'engagement') {
      engagements += amount;
    } else if (exp.stage === 'facture_recue') {
      invoicesReceived += amount;
    } else if (exp.stage === 'paiement_effectue') {
      paymentsMade += paid > 0 ? paid : amount;
    }

    // Une dépense active n'est comptabilisée qu'une seule fois dans le total consolidé
    accountedSpent += amount;
    if (exp.stage !== 'paiement_effectue' && paid > 0) {
      paymentsMade += paid;
    }
  }

  const remainingToPay = Math.max(0, accountedSpent - paymentsMade);
  const budgetBalance = plannedBudget - accountedSpent;
  const consumptionPercent =
    plannedBudget > 0 ? Math.round((accountedSpent / plannedBudget) * 1000) / 10 : 0;

  return {
    plannedBudget,
    forecastExpenses,
    engagements,
    invoicesReceived,
    paymentsMade,
    accountedSpent,
    remainingToPay,
    budgetBalance,
    consumptionPercent,
    isOverBudget: accountedSpent > plannedBudget && plannedBudget > 0,
  };
}

export interface MaterialStockSummary {
  materialId: string;
  plannedQty: number;
  orderedQty: number;
  receivedQty: number;
  usedQty: number;
  lostQty: number;
  availableStock: number;
  remainingToAcquire: number;
  estimatedTotalCost: number;
  actualTotalCost: number;
  isLowStock: boolean;
}

/**
 * Calcule l'état du stock de manière strictement indépendante des dépenses.
 * Applique les mouvements (entrée, retour, sortie, utilisation, perte, transfert, correction).
 */
export function calculateMaterialSummary(
  material: MaterialCatalogItem,
  requirements: PartMaterialRequirement[],
  movements: StockMovement[],
  depotId?: string
): MaterialStockSummary {
  const matchingReqs = requirements.filter(
    (r) => r.materialId === material.id && (!depotId || r.depotId === depotId)
  );

  let plannedQty = 0;
  let orderedQty = 0;
  let reqReceivedQty = 0;
  let reqUsedQty = 0;
  let reqLostQty = 0;
  let estimatedTotalCost = 0;
  let actualTotalCost = 0;

  for (const r of matchingReqs) {
    plannedQty += Math.max(0, r.plannedQty);
    orderedQty += Math.max(0, r.orderedQty);
    reqReceivedQty += Math.max(0, r.receivedQty);
    reqUsedQty += Math.max(0, r.usedQty);
    reqLostQty += Math.max(0, r.lostQty);
    estimatedTotalCost += Math.max(0, r.plannedQty) * Math.max(0, r.estimatedUnitPrice);
    actualTotalCost += Math.max(0, r.actualTotalCost);
  }

  let movementDelta = 0;
  let moveReceived = 0;
  let moveUsed = 0;
  let moveLost = 0;

  for (const mv of movements) {
    if (mv.materialId !== material.id) continue;
    const qty = Math.max(0, mv.quantity);

    if (mv.type === 'transfert') {
      if (!depotId) {
        // Global organization transfer is net zero across depots
        continue;
      }
      if (mv.depotId === depotId) movementDelta -= qty;
      if (mv.targetDepotId === depotId) movementDelta += qty;
      continue;
    }

    if (depotId && mv.depotId !== depotId) continue;

    switch (mv.type) {
      case 'entree':
        movementDelta += qty;
        moveReceived += qty;
        break;
      case 'retour':
        movementDelta += qty;
        break;
      case 'sortie':
      case 'utilisation':
        movementDelta -= qty;
        moveUsed += qty;
        break;
      case 'perte':
        movementDelta -= qty;
        moveLost += qty;
        break;
      case 'correction':
        movementDelta += mv.quantity; // can be positive or negative adjustment
        break;
    }
  }

  const receivedQty = Math.max(reqReceivedQty, moveReceived);
  const usedQty = Math.max(reqUsedQty, moveUsed);
  const lostQty = Math.max(reqLostQty, moveLost);

  // If movements exist for the active scope (global or specific depot), use movement delta; otherwise fall back to requirement opening balance
  const baseStockFromReqs = Math.max(0, reqReceivedQty - reqUsedQty - reqLostQty);
  const hasMovements = movements.some(
    (m) =>
      m.materialId === material.id &&
      (!depotId ||
        m.depotId === depotId ||
        (m.type === 'transfert' && m.targetDepotId === depotId))
  );
  const availableStock = Math.max(
    0,
    Math.round((hasMovements ? movementDelta : baseStockFromReqs) * 100) / 100
  );

  const remainingToAcquire = Math.max(0, Math.round((plannedQty - receivedQty) * 100) / 100);
  const isLowStock = availableStock <= material.minStockThreshold && (plannedQty > 0 || availableStock > 0 || material.minStockThreshold > 0);

  return {
    materialId: material.id,
    plannedQty,
    orderedQty,
    receivedQty,
    usedQty,
    lostQty,
    availableStock,
    remainingToAcquire,
    estimatedTotalCost: Math.round(estimatedTotalCost),
    actualTotalCost: Math.round(actualTotalCost),
    isLowStock,
  };
}

export function calculateWorkerRemuneration(
  worker: Worker,
  attendances: AttendanceRecord[]
): { daysWorked: number; grossEarned: number; remainingDue: number } {
  const workerRecords = attendances.filter((a) => a.workerId === worker.id);
  let daysWorked = 0;
  for (const rec of workerRecords) {
    if (rec.status === 'present') daysWorked += 1;
    else if (rec.status === 'demi_journee') daysWorked += 0.5;
  }
  const grossEarned = Math.round(daysWorked * Math.max(0, worker.dailyRate));
  const remainingDue = Math.max(0, grossEarned - worker.advancesTotal - worker.paidTotal);
  return { daysWorked, grossEarned, remainingDue };
}
