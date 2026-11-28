import type { Task } from '../types/btp';

export interface AnalyzedTaskSchedule {
  task: Task;
  plannedDurationDays: number;
  isDelayed: boolean;
  delayDays: number;
  isDueSoon: boolean;
  daysUntilDeadline: number;
  unmetDependencies: Task[];
  dependentTasks: Task[];
  isBlockingCriticalChain: boolean;
}

export function diffDaysInclusive(startStr: string, endStr: string): number {
  const s = new Date(startStr);
  const e = new Date(endStr);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 1;
  const diffMs = e.getTime() - s.getTime();
  return Math.max(1, Math.round(diffMs / 86400000) + 1);
}

export function diffDaysSigned(fromStr: string, toStr: string): number {
  const a = new Date(fromStr);
  const b = new Date(toStr);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/**
 * Vérifie si l'ajout d'une dépendance créerait un cycle A -> B -> A.
 */
export function wouldCreateDependencyCycle(
  tasks: Task[],
  taskId: string,
  candidateDependencyId: string
): boolean {
  if (taskId === candidateDependencyId) return true;
  const map = new Map(tasks.map((t) => [t.id, t]));
  const visited = new Set<string>();
  const stack = [candidateDependencyId];

  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === taskId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    const t = map.get(curr);
    if (t?.dependsOnTaskIds) {
      for (const dep of t.dependsOnTaskIds) {
        stack.push(dep);
      }
    }
  }
  return false;
}

/**
 * Analyse le planning : durées, dépendances non satisfaites, retards, échéances proches et tâches bloquantes.
 * Ne clôture JAMAIS une tâche automatiquement.
 */
export function analyzeTasksSchedule(
  tasks: Task[],
  referenceDate: string
): AnalyzedTaskSchedule[] {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));

  return tasks.map((task) => {
    const plannedDurationDays = diffDaysInclusive(task.startDate, task.endDate);
    const deps = (task.dependsOnTaskIds ?? [])
      .map((id) => taskMap.get(id))
      .filter((t): t is Task => Boolean(t));
    const unmetDependencies = deps.filter((d) => d.status !== 'termine');

    const dependentTasks = tasks.filter((t) =>
      (t.dependsOnTaskIds ?? []).includes(task.id)
    );

    const daysUntilDeadline = diffDaysSigned(referenceDate, task.endDate);
    const isDelayed =
      task.status !== 'termine' &&
      (daysUntilDeadline < 0 ||
        (Boolean(task.actualEndDate) && task.actualEndDate! > task.endDate));
    const delayDays = isDelayed ? Math.abs(Math.min(0, daysUntilDeadline)) : 0;
    const isDueSoon =
      task.status !== 'termine' && daysUntilDeadline >= 0 && daysUntilDeadline <= 7;

    const isBlockingCriticalChain =
      task.status !== 'termine' &&
      dependentTasks.some((dt) => dt.status !== 'termine') &&
      (isDelayed || task.status === 'bloque' || task.status === 'en_attente');

    return {
      task,
      plannedDurationDays,
      isDelayed,
      delayDays,
      isDueSoon,
      daysUntilDeadline,
      unmetDependencies,
      dependentTasks,
      isBlockingCriticalChain,
    };
  });
}
