import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  CalendarRange,
  FileDiff,
  FileText,
  Package,
  Plus,
  ShieldCheck,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { AppTab, BtpAppState } from '../types/btp';
import { filterByOrganization } from '../services/repository';
import {
  calculateBudgetMetrics,
  calculateMaterialSummary,
  calculateProjectPhysicalProgress,
  formatDateFR,
  formatXOF,
} from '../utils/calculations';
import { analyzeTasksSchedule } from '../utils/planningEngine';
import { ProgressBar } from '../components/ui/ProgressBar';
import { getProjectStatusMeta, StatusLabel } from '../components/ui/StatusBadge';
import { EmptyState } from '../components/ui/EmptyState';
import { AnimatedNumber } from '../components/ui/AnimatedNumber';
import { ChartCard, KpiCard, SegmentedTabs } from '../components/ui/PremiumCard';
import { ChartTooltip } from '../components/ui/ChartTooltip';

interface DashboardPageProps {
  state: BtpAppState;
  organizationId: string;
  onNavigate: (tab: AppTab, projectId?: string) => void;
  onOpenNewProject: () => void;
}

const CHART_PALETTE = [
  '#14243A',
  '#FF8A24',
  '#203B59',
  '#FFB15C',
  '#7892AA',
  '#C95A00',
];

export const DashboardPage: React.FC<DashboardPageProps> = ({
  state,
  organizationId,
  onNavigate,
  onOpenNewProject,
}) => {
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | '30d' | '90d'>('all');
  const [activePieCategory, setActivePieCategory] = useState<string | null>(null);
  const [hiddenCategories, setHiddenCategories] = useState<Record<string, boolean>>({});
  const [hoveredBarProjectId, setHoveredBarProjectId] = useState<string | null>(null);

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
  const orgExpenses = useMemo(
    () => filterByOrganization(state.expenses, organizationId),
    [state.expenses, organizationId]
  );
  const orgMaterials = useMemo(
    () => filterByOrganization(state.materialsCatalog, organizationId),
    [state.materialsCatalog, organizationId]
  );
  const orgReqs = useMemo(
    () => filterByOrganization(state.requirements, organizationId),
    [state.requirements, organizationId]
  );
  const orgMovements = useMemo(
    () => filterByOrganization(state.stockMovements, organizationId),
    [state.stockMovements, organizationId]
  );
  const orgReports = useMemo(
    () => filterByOrganization(state.dailyReports, organizationId),
    [state.dailyReports, organizationId]
  );

  const filteredProjects = useMemo(
    () =>
      selectedProjectId === 'all'
        ? orgProjects
        : orgProjects.filter((p) => p.id === selectedProjectId),
    [orgProjects, selectedProjectId]
  );

  const periodCutoff = useMemo(() => {
    if (periodFilter === 'all') return null;
    const now = new Date('2026-11-26T12:00:00Z');
    const days = periodFilter === '30d' ? 30 : 90;
    now.setDate(now.getDate() - days);
    return now.toISOString().slice(0, 10);
  }, [periodFilter]);

  const filteredExpenses = useMemo(() => {
    return orgExpenses.filter((e) => {
      if (selectedProjectId !== 'all' && e.projectId !== selectedProjectId) return false;
      if (periodCutoff && e.date < periodCutoff) return false;
      return true;
    });
  }, [orgExpenses, selectedProjectId, periodCutoff]);

  const totalBudget = useMemo(
    () => filteredProjects.reduce((sum, p) => sum + p.initialBudget, 0),
    [filteredProjects]
  );

  const budgetMetrics = useMemo(
    () => calculateBudgetMetrics(totalBudget, filteredExpenses),
    [totalBudget, filteredExpenses]
  );

  const pendingExpensesTotal = useMemo(
    () =>
      filteredExpenses
        .filter((e) => e.status === 'en_attente' || e.status === 'validee')
        .reduce((sum, e) => sum + Math.max(0, e.amount - e.paidAmount), 0),
    [filteredExpenses]
  );

  const globalPhysicalProgress = useMemo(() => {
    if (filteredProjects.length === 0) return 0;
    let totalW = 0;
    let weighted = 0;
    for (const p of filteredProjects) {
      const pParts = orgParts.filter((pt) => pt.projectId === p.id);
      const pTasks = orgTasks.filter((t) => t.projectId === p.id);
      const prog = calculateProjectPhysicalProgress(pParts, pTasks);
      const w = p.initialBudget > 0 ? p.initialBudget : 1;
      totalW += w;
      weighted += prog * w;
    }
    return totalW > 0 ? Math.round((weighted / totalW) * 10) / 10 : 0;
  }, [filteredProjects, orgParts, orgTasks]);

  const materialStats = useMemo(() => {
    const reqs =
      selectedProjectId === 'all'
        ? orgReqs
        : orgReqs.filter((r) => r.projectId === selectedProjectId);
    const mvs =
      selectedProjectId === 'all'
        ? orgMovements
        : orgMovements.filter((m) => m.projectId === selectedProjectId);

    let lowStockCount = 0;
    let availableUnitsCount = 0;
    for (const mat of orgMaterials) {
      const sum = calculateMaterialSummary(mat, reqs, mvs);
      if (sum.availableStock > 0) availableUnitsCount += 1;
      if (sum.isLowStock) lowStockCount += 1;
    }
    return { lowStockCount, availableUnitsCount, totalMaterials: orgMaterials.length };
  }, [orgMaterials, orgReqs, orgMovements, selectedProjectId]);

  const monthlyExpensesChartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const exp of filteredExpenses) {
      if (exp.status === 'annulee' || exp.stage === 'previsionnel') continue;
      const monthKey = exp.date.slice(0, 7);
      map.set(monthKey, (map.get(monthKey) ?? 0) + exp.amount);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, total]) => ({
        mois: month,
        depenses: Math.round(total / 1000),
        rawTotal: total,
      }));
  }, [filteredExpenses]);

  const budgetComparisonData = useMemo(() => {
    return filteredProjects.map((proj) => {
      const pExp = orgExpenses.filter((e) => e.projectId === proj.id);
      const bm = calculateBudgetMetrics(proj.initialBudget, pExp);
      const pParts = orgParts.filter((pt) => pt.projectId === proj.id);
      const pTasks = orgTasks.filter((t) => t.projectId === proj.id);
      return {
        projectId: proj.id,
        fullName: proj.name,
        nom: proj.name.length > 18 ? `${proj.name.slice(0, 17)}…` : proj.name,
        previsionnel: Math.round((proj.initialBudget / 1000000) * 10) / 10,
        reel: Math.round((bm.accountedSpent / 1000000) * 10) / 10,
        rawBudget: proj.initialBudget,
        rawSpent: bm.accountedSpent,
        physique: calculateProjectPhysicalProgress(pParts, pTasks),
        budgetPct: bm.consumptionPercent,
      };
    });
  }, [filteredProjects, orgExpenses, orgParts, orgTasks]);

  const expensesByCategoryData = useMemo(() => {
    const map = new Map<string, number>();
    for (const exp of filteredExpenses) {
      if (exp.status === 'annulee' || exp.stage === 'previsionnel') continue;
      map.set(exp.category, (map.get(exp.category) ?? 0) + exp.amount);
    }
    return Array.from(map.entries())
      .map(([name, value], idx) => ({
        name,
        value,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
      }))
      .sort((a, b) => b.value - a.value);
  }, [filteredExpenses]);

  const visiblePieData = useMemo(
    () => expensesByCategoryData.filter((item) => !hiddenCategories[item.name]),
    [expensesByCategoryData, hiddenCategories]
  );

  const visiblePieTotal = useMemo(
    () => visiblePieData.reduce((s, item) => s + item.value, 0),
    [visiblePieData]
  );

  const focusedPieSlice = useMemo(() => {
    if (!activePieCategory) return null;
    return visiblePieData.find((d) => d.name === activePieCategory) ?? null;
  }, [visiblePieData, activePieCategory]);

  const upcomingDeadlines = useMemo(() => {
    return orgTasks
      .filter((t) => {
        if (selectedProjectId !== 'all' && t.projectId !== selectedProjectId) return false;
        return t.status !== 'termine';
      })
      .sort((a, b) => a.endDate.localeCompare(b.endDate))
      .slice(0, 5);
  }, [orgTasks, selectedProjectId]);

  const recentOperations = useMemo(() => {
    return [...filteredExpenses]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
  }, [filteredExpenses]);

  const recentReports = useMemo(() => {
    return orgReports
      .filter((r) => selectedProjectId === 'all' || r.projectId === selectedProjectId)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 4);
  }, [orgReports, selectedProjectId]);

  const crossModuleSignals = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const scopedTasks = orgTasks.filter(
      (t) => selectedProjectId === 'all' || t.projectId === selectedProjectId
    );
    const schedule = analyzeTasksSchedule(scopedTasks, today);
    const delayedOrBlocked = schedule.filter((s) => s.isDelayed || s.task.status === 'bloque').length;
    const pendingChanges = filterByOrganization(state.changeRequests, organizationId).filter(
      (c) =>
        (selectedProjectId === 'all' || c.projectId === selectedProjectId) &&
        (c.status === 'proposee' || c.status === 'en_etude')
    ).length;
    const qualityAndSafetyOpen =
      filterByOrganization(state.qualityChecks, organizationId).filter(
        (q) =>
          (selectedProjectId === 'all' || q.projectId === selectedProjectId) &&
          q.overallStatus !== 'conforme'
      ).length +
      filterByOrganization(state.safetyIncidents, organizationId).filter(
        (s) =>
          (selectedProjectId === 'all' || s.projectId === selectedProjectId) &&
          s.status !== 'cloture'
      ).length;
    const maintenanceDue = filterByOrganization(state.maintenanceEquipments, organizationId).filter(
      (e) =>
        (selectedProjectId === 'all' || e.projectId === selectedProjectId) &&
        (e.status === 'a_reviser' || e.nextMaintenanceDate <= today)
    ).length;
    return { delayedOrBlocked, pendingChanges, qualityAndSafetyOpen, maintenanceDue };
  }, [
    orgTasks,
    selectedProjectId,
    state.changeRequests,
    state.qualityChecks,
    state.safetyIncidents,
    state.maintenanceEquipments,
    organizationId,
  ]);

  if (orgProjects.length === 0) {
    return (
      <EmptyState
        title="Aucun projet de construction"
        description="Créez votre premier projet immobilier ou chantier BTP pour commencer le suivi budgétaire, matériel et technique."
        actionLabel="+ Créer un projet"
        onAction={onOpenNewProject}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Toolbar filtres & action principale */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)]">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="dash-proj-filter" className="sr-only">
              Filtrer par projet
            </label>
            <select
              id="dash-proj-filter"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="px-3.5 py-2 text-xs sm:text-sm bg-[#F5F7FA] border border-slate-300 rounded-xl text-[#14243A] font-semibold focus:outline-none focus:ring-2 focus:ring-[#FF8A24]"
            >
              <option value="all">Tous les projets ({orgProjects.length})</option>
              {orgProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <SegmentedTabs
            layoutId="dash-period-tab"
            value={periodFilter}
            onChange={setPeriodFilter}
            options={[
              { id: 'all', label: 'Toute période' },
              { id: '90d', label: '90 jours' },
              { id: '30d', label: '30 jours' },
            ]}
          />
        </div>

        <button
          type="button"
          onClick={onOpenNewProject}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm btp-btn-primary rounded-xl whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          Nouveau projet
        </button>
      </div>

      {/* KPIs principaux : Chantiers & Finances */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Portefeuille chantiers"
          accent="navy"
          icon={<Building2 className="w-5 h-5" />}
          value={
            <>
              <AnimatedNumber value={filteredProjects.length} /> projet
              {filteredProjects.length > 1 ? 's' : ''}
            </>
          }
          sublabel={
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{filteredProjects.filter((p) => p.status === 'en_cours').length} en cours</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-700 font-semibold">
                {filteredProjects.filter((p) => p.status === 'termine').length} terminé
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-red-700 font-semibold">
                {filteredProjects.filter((p) => p.status === 'en_retard').length} en retard
              </span>
            </div>
          }
        />

        <KpiCard
          label="Budget total prévisionnel"
          accent="steel"
          icon={<Wallet className="w-5 h-5" />}
          value={
            <AnimatedNumber
              value={budgetMetrics.plannedBudget}
              formatter={(v) => formatXOF(Math.round(v))}
            />
          }
          sublabel={
            <span>
              Comptabilisé : <strong className="text-[#14243A]">{formatXOF(budgetMetrics.accountedSpent)}</strong>
            </span>
          }
        />

        <KpiCard
          label="Solde disponible"
          accent={budgetMetrics.budgetBalance < 0 ? 'danger' : 'orange'}
          icon={<Activity className="w-5 h-5" />}
          value={
            <span className={budgetMetrics.budgetBalance < 0 ? 'text-red-600' : 'text-[#14243A]'}>
              <AnimatedNumber
                value={budgetMetrics.budgetBalance}
                formatter={(v) => formatXOF(Math.round(v))}
              />
            </span>
          }
          sublabel={
            <span>
              À décaisser : <strong className="text-[#14243A]">{formatXOF(pendingExpensesTotal)}</strong>
            </span>
          }
        />

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)] hover:shadow-[0_10px_24px_-8px_rgba(20,36,58,0.14)] hover:border-[#7892AA]/50 transition-colors"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Progression & Stocks
          </p>
          <div className="mt-3 space-y-3">
            <ProgressBar
              label="Avancement physique"
              percent={globalPhysicalProgress}
              tone="physical"
              size="sm"
            />
            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
              <span className="text-slate-600 tabular-nums">
                Matériaux : <strong className="text-[#14243A]">{materialStats.availableUnitsCount}/{materialStats.totalMaterials}</strong>
              </span>
              {materialStats.lowStockCount > 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate('materials')}
                  className="text-red-600 font-bold hover:underline tabular-nums"
                >
                  {materialStats.lowStockCount} alerte{materialStats.lowStockCount > 1 ? 's' : ''}
                </button>
              ) : (
                <span className="text-emerald-700 font-semibold">Stock nominal</span>
              )}
            </div>
          </div>
        </motion.div>
      </div>

      {/* Pilotage transversal Planning / Qualité / Variantes / Maintenance */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <motion.button
          type="button"
          whileHover={{ y: -2 }}
          transition={{ duration: 0.16 }}
          onClick={() => onNavigate('planning')}
          className="group bg-white border border-slate-200/90 rounded-2xl p-4 text-left hover:border-[#FF8A24]/70 hover:shadow-md transition-all flex items-center justify-between gap-3"
        >
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
              Planning & Retards
            </span>
            <span className="mt-1 block text-lg font-display font-extrabold text-[#14243A] tabular-nums">
              <AnimatedNumber value={crossModuleSignals.delayedOrBlocked} /> point
              {crossModuleSignals.delayedOrBlocked > 1 ? 's' : ''} critique
              {crossModuleSignals.delayedOrBlocked > 1 ? 's' : ''}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#FF8A24]/18 border border-[#FF8A24]/45 flex items-center justify-center text-[#C25400] group-hover:bg-[#FF8A24] group-hover:text-[#14243A] transition-colors shrink-0">
            <CalendarRange className="w-5 h-5" />
          </div>
        </motion.button>

        <motion.button
          type="button"
          whileHover={{ y: -2 }}
          transition={{ duration: 0.16 }}
          onClick={() => onNavigate('quality_safety')}
          className="group bg-white border border-slate-200/90 rounded-2xl p-4 text-left hover:border-[#FF8A24]/70 hover:shadow-md transition-all flex items-center justify-between gap-3"
        >
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
              Qualité & Sécurité
            </span>
            <span className="mt-1 block text-lg font-display font-extrabold text-[#14243A] tabular-nums">
              <AnimatedNumber value={crossModuleSignals.qualityAndSafetyOpen} /> suivi
              {crossModuleSignals.qualityAndSafetyOpen > 1 ? 's' : ''} ouvert
              {crossModuleSignals.qualityAndSafetyOpen > 1 ? 's' : ''}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#14243A]/8 border border-[#7892AA]/35 flex items-center justify-center text-[#14243A] group-hover:bg-[#14243A] group-hover:text-[#FFB15C] transition-colors shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </motion.button>

        <motion.button
          type="button"
          whileHover={{ y: -2 }}
          transition={{ duration: 0.16 }}
          onClick={() =>
            onNavigate(
              'projects',
              selectedProjectId !== 'all' ? selectedProjectId : filteredProjects[0]?.id
            )
          }
          className="group bg-white border border-slate-200/90 rounded-2xl p-4 text-left hover:border-[#FF8A24]/70 hover:shadow-md transition-all flex items-center justify-between gap-3"
        >
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
              Variantes & Avenants
            </span>
            <span className="mt-1 block text-lg font-display font-extrabold text-[#14243A] tabular-nums">
              <AnimatedNumber value={crossModuleSignals.pendingChanges} /> en attente
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#14243A]/8 border border-[#7892AA]/35 flex items-center justify-center text-[#14243A] group-hover:bg-[#14243A] group-hover:text-[#FFB15C] transition-colors shrink-0">
            <FileDiff className="w-5 h-5" />
          </div>
        </motion.button>

        <motion.button
          type="button"
          whileHover={{ y: -2 }}
          transition={{ duration: 0.16 }}
          onClick={() => onNavigate('maintenance')}
          className="group bg-white border border-slate-200/90 rounded-2xl p-4 text-left hover:border-[#FF8A24]/70 hover:shadow-md transition-all flex items-center justify-between gap-3"
        >
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
              Maintenance & SAV
            </span>
            <span className="mt-1 block text-lg font-display font-extrabold text-[#14243A] tabular-nums">
              <AnimatedNumber value={crossModuleSignals.maintenanceDue} /> révision
              {crossModuleSignals.maintenanceDue > 1 ? 's' : ''} due
              {crossModuleSignals.maintenanceDue > 1 ? 's' : ''}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#14243A]/8 border border-[#7892AA]/35 flex items-center justify-center text-[#14243A] group-hover:bg-[#14243A] group-hover:text-[#FFB15C] transition-colors shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
        </motion.button>
      </div>

      {/* Graphiques analytiques principaux */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard
          className="lg:col-span-2"
          title="Comparaison prévisionnel vs réel par projet"
          subtitle="Montants en millions FCFA · Cliquez sur une barre pour ouvrir le chantier"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={budgetComparisonData}
                margin={{ top: 10, right: 12, left: 0, bottom: 8 }}
                barGap={6}
              >
                <defs>
                  <linearGradient id="btpNavyBar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#14243A" stopOpacity={1} />
                    <stop offset="100%" stopColor="#203B59" stopOpacity={0.92} />
                  </linearGradient>
                  <linearGradient id="btpOrangeBar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FFB15C" stopOpacity={1} />
                    <stop offset="45%" stopColor="#FF8A24" stopOpacity={0.95} />
                    <stop offset="100%" stopColor="#FF8A24" stopOpacity={0.7} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="nom"
                  tick={{ fontSize: 12, fill: '#203B59', fontWeight: 500 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#7892AA' }}
                  axisLine={false}
                  tickLine={false}
                  unit=" M"
                />
                <Tooltip
                  cursor={{ fill: 'rgba(20, 36, 58, 0.04)' }}
                  content={
                    <ChartTooltip
                      labelFormatter={(_lbl, payload) =>
                        String(payload?.[0]?.payload?.fullName || _lbl)
                      }
                      valueFormatter={(val, _name, entry) => {
                        const raw =
                          entry.dataKey === 'previsionnel'
                            ? Number(entry.payload?.rawBudget ?? 0)
                            : Number(entry.payload?.rawSpent ?? 0);
                        return raw > 0 ? formatXOF(raw) : `${val} M FCFA`;
                      }}
                      footerText="Cliquer sur la barre pour ouvrir le chantier"
                    />
                  }
                />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                  iconType="circle"
                />
                <Bar
                  dataKey="previsionnel"
                  name="Budget initial"
                  fill="url(#btpNavyBar)"
                  radius={[6, 6, 0, 0]}
                  animationDuration={550}
                  onClick={(data) => {
                    const id = (data as unknown as { projectId?: string })?.projectId;
                    if (id) onNavigate('projects', id);
                  }}
                  onMouseEnter={(data) => {
                    const id = (data as unknown as { projectId?: string })?.projectId;
                    if (id) setHoveredBarProjectId(id);
                  }}
                  onMouseLeave={() => setHoveredBarProjectId(null)}
                >
                  {budgetComparisonData.map((entry) => (
                    <Cell
                      key={`navy-${entry.projectId}`}
                      cursor="pointer"
                      fillOpacity={
                        hoveredBarProjectId && hoveredBarProjectId !== entry.projectId ? 0.5 : 1
                      }
                    />
                  ))}
                </Bar>
                <Bar
                  dataKey="reel"
                  name="Dépenses réelles"
                  fill="url(#btpOrangeBar)"
                  radius={[6, 6, 0, 0]}
                  animationDuration={650}
                  onClick={(data) => {
                    const id = (data as unknown as { projectId?: string })?.projectId;
                    if (id) onNavigate('projects', id);
                  }}
                  onMouseEnter={(data) => {
                    const id = (data as unknown as { projectId?: string })?.projectId;
                    if (id) setHoveredBarProjectId(id);
                  }}
                  onMouseLeave={() => setHoveredBarProjectId(null)}
                >
                  {budgetComparisonData.map((entry) => (
                    <Cell
                      key={`orange-${entry.projectId}`}
                      cursor="pointer"
                      fillOpacity={
                        hoveredBarProjectId && hoveredBarProjectId !== entry.projectId ? 0.5 : 1
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title="Répartition des dépenses"
          subtitle="Cliquez sur une catégorie pour filtrer"
        >
          {expensesByCategoryData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500">
              Aucune dépense comptabilisée sur la période.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={visiblePieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={64}
                      outerRadius={90}
                      paddingAngle={3}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      animationDuration={550}
                      onMouseEnter={(_, idx) => {
                        const item = visiblePieData[idx];
                        if (item) setActivePieCategory(item.name);
                      }}
                      onMouseLeave={() => setActivePieCategory(null)}
                      onClick={(data) => {
                        const name = (data as { name?: string })?.name;
                        if (name) {
                          setActivePieCategory((prev) => (prev === name ? null : name));
                        }
                      }}
                    >
                      {visiblePieData.map((entry) => {
                        const isDimmed =
                          activePieCategory !== null && activePieCategory !== entry.name;
                        return (
                          <Cell
                            key={entry.name}
                            fill={entry.color}
                            fillOpacity={isDimmed ? 0.35 : 1}
                            cursor="pointer"
                          />
                        );
                      })}
                    </Pie>
                    <Tooltip
                      content={
                        <ChartTooltip
                          valueFormatter={(val) => formatXOF(val)}
                        />
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>

                {/* Total ou tranche active au centre du Donut */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-12">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 truncate max-w-[104px]">
                    {focusedPieSlice ? focusedPieSlice.name : 'Total affiché'}
                  </span>
                  <span className="text-[11px] sm:text-xs font-display font-extrabold text-[#14243A] tabular-nums leading-tight mt-0.5 max-w-[112px]">
                    {formatXOF(focusedPieSlice ? focusedPieSlice.value : visiblePieTotal).replace(/\u202f/g, '\u00a0')}
                  </span>
                </div>
              </div>

              {/* Légende interactive pour masquer/afficher une catégorie */}
              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                {expensesByCategoryData.map((item) => {
                  const hidden = Boolean(hiddenCategories[item.name]);
                  return (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() =>
                        setHiddenCategories((prev) => ({
                          ...prev,
                          [item.name]: !prev[item.name],
                        }))
                      }
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium border transition-all ${
                        hidden
                          ? 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                          : 'bg-[#F5F7FA] text-[#14243A] border-slate-200 hover:border-[#FF8A24]'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: hidden ? '#94A3B8' : item.color }}
                      />
                      <span className="truncate max-w-[115px]">{item.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Dépenses mensuelles (AreaChart lissé) + Progression chantiers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard
          title="Évolution mensuelle des dépenses"
          subtitle="Courbe d'engagement en milliers de FCFA (k FCFA)"
        >
          {monthlyExpensesChartData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-sm text-slate-500">
              Aucune donnée mensuelle disponible.
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={monthlyExpensesChartData}
                  margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                >
                  <defs>
                    <linearGradient id="btpAreaOrange" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#FF8A24" stopOpacity={0.55} />
                      <stop offset="75%" stopColor="#FFB15C" stopOpacity={0.18} />
                      <stop offset="100%" stopColor="#FF8A24" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="mois"
                    tick={{ fontSize: 12, fill: '#203B59' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#7892AA' }}
                    axisLine={false}
                    tickLine={false}
                    unit=" k"
                  />
                  <Tooltip
                    content={
                      <ChartTooltip
                        valueFormatter={(_val, _name, entry) =>
                          formatXOF(Number(entry.payload?.rawTotal ?? 0))
                        }
                      />
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="depenses"
                    name="Dépenses mensuelles"
                    stroke="#FF8A24"
                    strokeWidth={3}
                    fill="url(#btpAreaOrange)"
                    dot={{ r: 4, fill: '#14243A', stroke: '#FF8A24', strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: '#FFB15C', stroke: '#14243A', strokeWidth: 2 }}
                    animationDuration={650}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Progression physique vs budget par chantier"
          subtitle="Indicateurs strictement distincts et pondérés"
          action={
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="text-xs font-bold text-[#C25400] hover:text-[#14243A] inline-flex items-center gap-1 transition-colors"
            >
              Voir tout <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          <div className="space-y-3.5">
            {filteredProjects.map((proj) => {
              const pParts = orgParts.filter((pt) => pt.projectId === proj.id);
              const pTasks = orgTasks.filter((t) => t.projectId === proj.id);
              const pExp = orgExpenses.filter((e) => e.projectId === proj.id);
              const phys = calculateProjectPhysicalProgress(pParts, pTasks);
              const bm = calculateBudgetMetrics(proj.initialBudget, pExp);
              const statusMeta = getProjectStatusMeta(proj.status);
              return (
                <div
                  key={proj.id}
                  className="p-3.5 bg-[#F5F7FA]/75 border border-slate-200/90 rounded-xl hover:border-[#7892AA] hover:bg-white transition-all"
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('projects', proj.id)}
                      className="text-sm font-display font-bold text-[#14243A] hover:text-[#D96500] text-left truncate transition-colors"
                    >
                      {proj.name}
                    </button>
                    <StatusLabel label={statusMeta.label} tone={statusMeta.tone} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <ProgressBar label="Physique" percent={phys} tone="physical" size="sm" />
                    <ProgressBar
                      label="Budget consommé"
                      percent={bm.consumptionPercent}
                      tone={bm.isOverBudget ? 'danger' : 'budget'}
                      size="sm"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </ChartCard>
      </div>

      {/* Opérations, Échéances, Rapports */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
          <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-slate-100">
            <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#FF8A24]" />
              Prochaines échéances
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('planning')}
              className="text-xs font-semibold text-[#203B59] hover:text-[#FF8A24] transition-colors"
            >
              Planning
            </button>
          </div>
          {upcomingDeadlines.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Aucune tâche ouverte.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {upcomingDeadlines.map((t) => (
                <li key={t.id} className="py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#14243A] truncate">{t.name}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {t.assigneeName} · {t.status === 'bloque' ? 'Bloquée' : 'En cours'}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono font-medium text-[#203B59] bg-[#F5F7FA] px-2 py-0.5 rounded-md shrink-0 tabular-nums">
                    {formatDateFR(t.endDate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
          <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-slate-100">
            <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
              <Package className="w-4 h-4 text-[#203B59]" />
              Dernières opérations financières
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('finances')}
              className="text-xs font-semibold text-[#203B59] hover:text-[#FF8A24] transition-colors"
            >
              Finances
            </button>
          </div>
          {recentOperations.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Aucune opération récente.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentOperations.map((op) => (
                <li key={op.id} className="py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#14243A] truncate">{op.label}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {op.category} · {formatDateFR(op.date)}
                    </p>
                  </div>
                  <span className="text-xs font-mono font-bold text-[#14243A] shrink-0 tabular-nums">
                    {formatXOF(op.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
          <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-slate-100">
            <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#203B59]" />
              Derniers rapports chantier
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-semibold text-[#203B59] hover:text-[#FF8A24] transition-colors"
            >
              Rapports
            </button>
          </div>
          {recentReports.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Aucun rapport journalier saisi.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentReports.map((rep) => (
                <li key={rep.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#14243A]">
                      {rep.authorName}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {formatDateFR(rep.date)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">{rep.workDone}</p>
                  {rep.issues && rep.issues !== 'RAS' && (
                    <p className="mt-1 text-[11px] font-medium text-[#C25400] flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span className="truncate">{rep.issues}</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
