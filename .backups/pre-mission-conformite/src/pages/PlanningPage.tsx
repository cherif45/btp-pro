import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Link2,
} from 'lucide-react';
import type { BtpAppState, Task, TaskStatus } from '../types/btp';
import { createId, filterByOrganization } from '../services/repository';
import {
  analyzeTasksSchedule,
  diffDaysSigned,
  wouldCreateDependencyCycle,
} from '../utils/planningEngine';
import { calculateTaskProgress, formatDateFR } from '../utils/calculations';
import { todayIsoDate } from '../utils/interconnections';
import { Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { getTaskStatusMeta, StatusLabel } from '../components/ui/StatusBadge';
import { KpiCard, SegmentedTabs } from '../components/ui/PremiumCard';
import { AnimatedNumber } from '../components/ui/AnimatedNumber';

interface PlanningPageProps {
  state: BtpAppState;
  organizationId: string;
  currentUserName: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
}

type ViewMode = 'gantt' | 'calendar' | 'dependencies';
type CalendarGranularity = 'month' | 'week' | 'day';

function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return isoDate;
  base.setDate(base.getDate() + days);
  return base.toISOString().slice(0, 10);
}

export const PlanningPage: React.FC<PlanningPageProps> = ({
  state,
  organizationId,
  currentUserName,
  onUpdateState,
}) => {
  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const orgParts = useMemo(
    () => filterByOrganization(state.parts, organizationId),
    [state.parts, organizationId]
  );
  const orgTasks = useMemo(
    () => filterByOrganization(state.tasks, organizationId),
    [state.tasks, organizationId]
  );

  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    orgProjects[0]?.id || 'all'
  );
  const [viewMode, setViewMode] = useState<ViewMode>('gantt');
  const [granularity, setGranularity] = useState<CalendarGranularity>('month');
  const [referenceDate, setReferenceDate] = useState<string>(() => todayIsoDate());
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editForm, setEditForm] = useState({
    startDate: '',
    endDate: '',
    actualStartDate: '',
    actualEndDate: '',
    status: 'en_cours' as TaskStatus,
    dependsOnTaskIds: [] as string[],
  });
  const [editError, setEditError] = useState('');

  const scopedTasks = useMemo(
    () =>
      orgTasks.filter(
        (t) => selectedProjectId === 'all' || t.projectId === selectedProjectId
      ),
    [orgTasks, selectedProjectId]
  );

  const analyzed = useMemo(
    () =>
      analyzeTasksSchedule(scopedTasks, referenceDate).sort((a, b) =>
        a.task.startDate.localeCompare(b.task.startDate)
      ),
    [scopedTasks, referenceDate]
  );

  const delayedCount = analyzed.filter((a) => a.isDelayed).length;
  const dueSoonCount = analyzed.filter((a) => a.isDueSoon).length;
  const blockersCount = analyzed.filter((a) => a.isBlockingCriticalChain).length;
  const completedCount = analyzed.filter((a) => a.task.status === 'termine').length;
  const unmetDepsTasks = analyzed.filter(
    (a) => a.unmetDependencies.length > 0 && a.task.status !== 'termine'
  );

  const timelineBounds = useMemo(() => {
    if (analyzed.length === 0) {
      return { minDate: '2026-07-01', totalDays: 180 };
    }
    let min = analyzed[0].task.startDate;
    let max = analyzed[0].task.endDate;
    for (const item of analyzed) {
      if (item.task.startDate < min) min = item.task.startDate;
      if (item.task.endDate > max) max = item.task.endDate;
    }
    const totalDays = Math.max(14, diffDaysSigned(min, max) + 1);
    return { minDate: min, totalDays };
  }, [analyzed]);

  const timelineTicks = useMemo(() => {
    const fractions = [0, 0.25, 0.5, 0.75, 1];
    return fractions.map((f) => ({
      pct: f * 100,
      label: formatDateFR(
        addDaysIso(timelineBounds.minDate, Math.round(timelineBounds.totalDays * f))
      ),
    }));
  }, [timelineBounds]);

  const referenceMarkerPct = useMemo(() => {
    const offset = diffDaysSigned(timelineBounds.minDate, referenceDate);
    if (offset < 0 || offset > timelineBounds.totalDays) return null;
    return (offset / timelineBounds.totalDays) * 100;
  }, [timelineBounds, referenceDate]);

  const calendarGroups = useMemo(() => {
    const groups = new Map<string, typeof analyzed>();
    for (const item of analyzed) {
      let key = item.task.endDate.slice(0, 7);
      if (granularity === 'day') {
        key = item.task.endDate;
      } else if (granularity === 'week') {
        const d = new Date(item.task.endDate);
        const jan1 = new Date(d.getFullYear(), 0, 1);
        const weekNum = Math.ceil(
          ((d.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7
        );
        key = `${d.getFullYear()} · Semaine ${String(weekNum).padStart(2, '0')}`;
      }
      const list = groups.get(key) ?? [];
      list.push(item);
      groups.set(key, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [analyzed, granularity]);

  const openEditTask = (task: Task) => {
    setEditingTask(task);
    setEditForm({
      startDate: task.startDate,
      endDate: task.endDate,
      actualStartDate: task.actualStartDate || '',
      actualEndDate: task.actualEndDate || '',
      status: task.status,
      dependsOnTaskIds: task.dependsOnTaskIds ?? [],
    });
    setEditError('');
  };

  const toggleDependency = (depId: string) => {
    if (!editingTask) return;
    const isSelected = editForm.dependsOnTaskIds.includes(depId);
    if (!isSelected) {
      if (wouldCreateDependencyCycle(orgTasks, editingTask.id, depId)) {
        setEditError(
          'Impossible d’ajouter cette dépendance : cela créerait une boucle circulaire entre tâches.'
        );
        return;
      }
      setEditError('');
      setEditForm((prev) => ({
        ...prev,
        dependsOnTaskIds: [...prev.dependsOnTaskIds, depId],
      }));
    } else {
      setEditError('');
      setEditForm((prev) => ({
        ...prev,
        dependsOnTaskIds: prev.dependsOnTaskIds.filter((id) => id !== depId),
      }));
    }
  };

  const handleSaveTaskSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    if (editForm.endDate < editForm.startDate) {
      setEditError('La date de fin prévue doit être postérieure à la date de début.');
      return;
    }

    onUpdateState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === editingTask.id
          ? {
              ...t,
              startDate: editForm.startDate,
              endDate: editForm.endDate,
              actualStartDate: editForm.actualStartDate || undefined,
              actualEndDate: editForm.actualEndDate || undefined,
              status: editForm.status,
              dependsOnTaskIds: editForm.dependsOnTaskIds,
            }
          : t
      ),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'REPLANIFICATION_TACHE',
          entity: 'Task',
          details: `Mise à jour planning « ${editingTask.name} » (${editForm.startDate} → ${editForm.endDate}, statut ${editForm.status})`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));

    setEditingTask(null);
  };

  const inspectedItem =
    analyzed.find((a) => a.task.id === inspectedTaskId) ?? null;

  return (
    <div className="space-y-6">
      {/* KPI Planning */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Tâches planifiées"
          value={<AnimatedNumber value={analyzed.length} />}
          sublabel={`${completedCount} terminée(s) manuellement`}
          icon={<CalendarClock className="w-5 h-5" />}
          accent="navy"
        />
        <KpiCard
          label="En retard"
          value={<AnimatedNumber value={delayedCount} />}
          sublabel={`Au ${formatDateFR(referenceDate)}`}
          icon={<AlertTriangle className="w-5 h-5" />}
          accent={delayedCount > 0 ? 'danger' : 'success'}
        />
        <KpiCard
          label="Échéances sous 7 j"
          value={<AnimatedNumber value={dueSoonCount} />}
          sublabel="Vigilance terrain"
          icon={<Clock className="w-5 h-5" />}
          accent="orange"
        />
        <KpiCard
          label="Chaînes bloquantes"
          value={<AnimatedNumber value={blockersCount} />}
          sublabel="Impact tâches dépendantes"
          icon={<CheckCircle2 className="w-5 h-5" />}
          accent="steel"
        />
      </div>

      {/* Barre d'outils */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filtrer par projet"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl bg-slate-50 font-medium text-[#14243A]"
          >
            <option value="all">Tous les chantiers ({orgProjects.length})</option>
            {orgProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <SegmentedTabs
            layoutId="planning-view-tabs"
            options={[
              { id: 'gantt', label: 'Gantt chronologique' },
              { id: 'calendar', label: 'Calendrier J / S / M' },
              { id: 'dependencies', label: 'Dépendances & Retards' },
            ]}
            value={viewMode}
            onChange={(v) => setViewMode(v as ViewMode)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="plan-ref-date" className="text-slate-600 font-semibold">
              Date d’analyse :
            </label>
            <input
              id="plan-ref-date"
              type="date"
              value={referenceDate}
              onChange={(e) => setReferenceDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-xl bg-white font-mono text-[#14243A]"
            />
          </div>

          {viewMode === 'calendar' && (
            <SegmentedTabs
              layoutId="planning-granularity-tabs"
              options={[
                { id: 'day', label: 'Jour' },
                { id: 'week', label: 'Semaine' },
                { id: 'month', label: 'Mois' },
              ]}
              value={granularity}
              onChange={(g) => setGranularity(g as CalendarGranularity)}
            />
          )}
        </div>
      </div>

      {analyzed.length === 0 ? (
        <EmptyState
          title="Aucune tâche planifiée"
          description="Ajoutez des tâches dans l’onglet Projets & Parties pour les visualiser sur le Gantt et suivre leurs dépendances."
        />
      ) : viewMode === 'gantt' ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-bold text-[#14243A]">
                Chronologie Gantt ({analyzed.length} tâches sur {timelineBounds.totalDays} j)
              </h3>
              <p className="text-xs text-slate-500">
                Cliquez sur une barre pour inspecter les détails ou sur Replanifier pour ajuster dates et dépendances.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#14243A]" /> Active
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#FF8A24]" /> En cours / Proche
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-600" /> Retard / Bloquée
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" /> Terminée
              </span>
            </div>
          </div>

          {/* En-tête gradué du Gantt sur desktop */}
          <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 bg-[#14243A]/[0.03] border-b border-slate-200 text-[10px] font-mono text-slate-500 items-center">
            <div className="lg:col-span-4 font-sans font-bold uppercase tracking-wider text-slate-600">
              Tâche & Partie
            </div>
            <div className="lg:col-span-6 relative h-5">
              {timelineTicks.map((tick, idx) => (
                <span
                  key={idx}
                  style={{
                    left: `${tick.pct}%`,
                    transform:
                      idx === 0
                        ? 'translateX(0)'
                        : idx === timelineTicks.length - 1
                          ? 'translateX(-100%)'
                          : 'translateX(-50%)',
                  }}
                  className="absolute top-0.5 whitespace-nowrap font-semibold text-[#14243A]"
                >
                  {tick.label}
                </span>
              ))}
            </div>
            <div className="lg:col-span-2 text-right font-sans font-bold uppercase tracking-wider text-slate-600">
              Action
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {analyzed.map((item) => {
              const { task } = item;
              const part = orgParts.find((pt) => pt.id === task.partId);
              const leftPct = Math.max(
                0,
                Math.min(
                  92,
                  (diffDaysSigned(timelineBounds.minDate, task.startDate) /
                    timelineBounds.totalDays) *
                    100
                )
              );
              const widthPct = Math.max(
                6,
                Math.min(
                  100 - leftPct,
                  (item.plannedDurationDays / timelineBounds.totalDays) * 100
                )
              );
              const prog = calculateTaskProgress(task);
              const st = getTaskStatusMeta(task.status);
              const depsCount = task.dependsOnTaskIds?.length ?? 0;
              const isInspected = inspectedTaskId === task.id;

              const barColor =
                task.status === 'termine'
                  ? 'bg-emerald-600'
                  : item.isDelayed || task.status === 'bloque'
                    ? 'bg-red-600'
                    : item.isDueSoon || task.status === 'en_cours'
                      ? 'bg-[#FF8A24]'
                      : 'bg-[#14243A]';

              const barTextColor =
                barColor === 'bg-[#FF8A24]' ? 'text-[#14243A]' : 'text-white';

              return (
                <div
                  key={task.id}
                  className={`p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center transition-colors ${
                    isInspected ? 'bg-[#FF8A24]/[0.06]' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="lg:col-span-4 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-bold text-[#14243A] truncate">
                        {task.name}
                      </p>
                      <StatusLabel label={st.label} tone={st.tone} />
                      {depsCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-slate-100 text-[#203B59] rounded">
                          <Link2 className="w-2.5 h-2.5" />
                          {depsCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      {part?.name || 'Partie'} · {task.assigneeName} ·{' '}
                      {formatDateFR(task.startDate)} → {formatDateFR(task.endDate)} ({item.plannedDurationDays} j)
                    </p>
                    {item.unmetDependencies.length > 0 && task.status !== 'termine' && (
                      <p className="text-[11px] text-[#C25400] font-medium flex items-center gap-1">
                        <Link2 className="w-3 h-3 shrink-0" />
                        Attend : {item.unmetDependencies.map((d) => d.name).join(', ')}
                      </p>
                    )}
                  </div>

                  <div className="lg:col-span-6">
                    <button
                      type="button"
                      onClick={() =>
                        setInspectedTaskId((prev) => (prev === task.id ? null : task.id))
                      }
                      aria-label={`Inspecter ${task.name}`}
                      className="w-full relative h-7 bg-slate-100 rounded-lg overflow-hidden border border-slate-200 cursor-pointer block text-left"
                    >
                      {/* Repère date d'analyse */}
                      {referenceMarkerPct !== null && (
                        <span
                          aria-hidden="true"
                          style={{ left: `${referenceMarkerPct}%` }}
                          className="absolute inset-y-0 w-0.5 bg-[#FF8A24] z-20"
                        />
                      )}
                      <div
                        className={`absolute top-1 bottom-1 rounded-md flex items-center px-2 text-[10px] font-mono font-bold transition-all ${barColor} ${barTextColor}`}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        title={`${task.name}: ${prog}%`}
                      >
                        <span className="truncate relative z-10">{prog}%</span>
                      </div>
                    </button>
                  </div>

                  <div className="lg:col-span-2 flex items-center justify-end gap-2">
                    {item.isDelayed && (
                      <span className="text-[11px] font-mono font-bold text-red-700">
                        +{item.delayDays}j
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditTask(task)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors"
                    >
                      <Edit3 className="w-3 h-3" />
                      Replanifier
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {inspectedItem && (
            <div className="px-5 py-3.5 bg-[#14243A] text-white flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-bold text-sm text-white">{inspectedItem.task.name}</p>
                <p className="text-[#CBD5E1]">
                  Prévu : {formatDateFR(inspectedItem.task.startDate)} →{' '}
                  {formatDateFR(inspectedItem.task.endDate)} · Responsable :{' '}
                  {inspectedItem.task.assigneeName}
                  {inspectedItem.task.actualStartDate &&
                    ` · Début réel : ${formatDateFR(inspectedItem.task.actualStartDate)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openEditTask(inspectedItem.task)}
                className="btp-btn-primary px-3 py-1.5 text-xs rounded-xl"
              >
                Ajuster cette tâche
              </button>
            </div>
          )}
        </div>
      ) : viewMode === 'calendar' ? (
        <div className="space-y-4">
          {calendarGroups.map(([groupKey, items]) => (
            <div
              key={groupKey}
              className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]"
            >
              <div className="px-4 py-2.5 bg-[#14243A]/[0.04] border-b border-slate-200 text-xs font-display font-bold text-[#14243A]">
                {groupKey} ({items.length} tâche{items.length > 1 ? 's' : ''})
              </div>
              <div className="divide-y divide-slate-100">
                {items.map((item) => {
                  const st = getTaskStatusMeta(item.task.status);
                  return (
                    <div
                      key={item.task.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-50/70"
                    >
                      <div>
                        <p className="font-semibold text-[#14243A]">{item.task.name}</p>
                        <p className="text-slate-500">
                          Prévu : {formatDateFR(item.task.startDate)} →{' '}
                          {formatDateFR(item.task.endDate)}
                          {item.task.actualStartDate &&
                            ` · Réel début : ${formatDateFR(item.task.actualStartDate)}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusLabel label={st.label} tone={st.tone} />
                        <button
                          type="button"
                          onClick={() => openEditTask(item.task)}
                          className="px-2.5 py-1 border border-slate-300 text-[#14243A] font-medium rounded-xl hover:bg-slate-50"
                        >
                          Modifier
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <h3 className="text-sm font-display font-bold text-[#14243A]">
              Tâches avec prérequis non terminés ({unmetDepsTasks.length})
            </h3>
            {unmetDepsTasks.length === 0 ? (
              <p className="text-xs text-slate-500">
                Aucune dépendance bloquante en attente sur la sélection.
              </p>
            ) : (
              <div className="space-y-2.5">
                {unmetDepsTasks.map((a) => (
                  <div
                    key={a.task.id}
                    className="p-3 bg-[#FF8A24]/[0.1] border border-[#FF8A24]/35 rounded-xl text-xs space-y-1"
                  >
                    <p className="font-bold text-[#14243A]">{a.task.name}</p>
                    <p className="text-[#14243A]">
                      Prérequis requis avant exécution :{' '}
                      <strong>
                        {a.unmetDependencies.map((d) => d.name).join(' · ')}
                      </strong>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <h3 className="text-sm font-display font-bold text-[#14243A]">
              Retards & tâches critiques ({delayedCount})
            </h3>
            {delayedCount === 0 ? (
              <p className="text-xs text-slate-500">
                Aucune tâche en retard à la date du {formatDateFR(referenceDate)}.
              </p>
            ) : (
              <div className="space-y-2.5">
                {analyzed
                  .filter((a) => a.isDelayed)
                  .map((a) => (
                    <div
                      key={a.task.id}
                      className="p-3 bg-red-50/70 border border-red-200 rounded-xl text-xs flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-bold text-red-950">{a.task.name}</p>
                        <p className="text-red-800">
                          Échéance dépassée de {a.delayDays} jour(s) ({formatDateFR(a.task.endDate)})
                          {a.isBlockingCriticalChain && ' · Bloque les tâches suivantes'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditTask(a.task)}
                        className="px-2.5 py-1 bg-white border border-red-300 text-red-900 rounded-xl font-semibold shrink-0 hover:bg-red-50"
                      >
                        Replanifier
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Replanification & Dépendances */}
      <Modal
        open={Boolean(editingTask)}
        onClose={() => setEditingTask(null)}
        title={`Replanifier : ${editingTask?.name ?? ''}`}
        subtitle="Ajustez les dates prévues/réelles, le statut manuel et les tâches prérequises."
      >
        <form onSubmit={handleSaveTaskSchedule} className="space-y-4">
          {editError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {editError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Début prévu *
              </label>
              <input
                type="date"
                required
                value={editForm.startDate}
                onChange={(e) =>
                  setEditForm({ ...editForm, startDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Fin prévue *
              </label>
              <input
                type="date"
                required
                value={editForm.endDate}
                onChange={(e) =>
                  setEditForm({ ...editForm, endDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Début réel constaté
              </label>
              <input
                type="date"
                value={editForm.actualStartDate}
                onChange={(e) =>
                  setEditForm({ ...editForm, actualStartDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Fin réelle constatée
              </label>
              <input
                type="date"
                value={editForm.actualEndDate}
                onChange={(e) =>
                  setEditForm({ ...editForm, actualEndDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Statut manuel de la tâche
            </label>
            <select
              value={editForm.status}
              onChange={(e) =>
                setEditForm({ ...editForm, status: e.target.value as TaskStatus })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="a_faire">À faire</option>
              <option value="en_cours">En cours</option>
              <option value="en_attente">En attente</option>
              <option value="bloque">Bloquée</option>
              <option value="termine">Terminée (validation manuelle)</option>
            </select>
          </div>

          {editingTask && (
            <div>
              <p className="text-xs font-semibold text-slate-700 mb-1.5">
                Dépendances (tâches prérequises du même projet)
              </p>
              <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1 text-xs">
                {orgTasks
                  .filter(
                    (t) =>
                      t.projectId === editingTask.projectId &&
                      t.id !== editingTask.id
                  )
                  .map((cand) => (
                    <label
                      key={cand.id}
                      className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={editForm.dependsOnTaskIds.includes(cand.id)}
                        onChange={() => toggleDependency(cand.id)}
                        className="accent-[#FF8A24]"
                      />
                      <span className="truncate">{cand.name}</span>
                    </label>
                  ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setEditingTask(null)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl hover:bg-slate-50"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
            >
              Enregistrer planning
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
