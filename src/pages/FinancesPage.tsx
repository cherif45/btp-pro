import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Coins,
  Plus,
  Receipt,
  Search,
  Wallet,
  XCircle,
} from 'lucide-react';
import type {
  BtpAppState,
  Expense,
  ExpenseCategory,
  ExpenseStage,
  PaymentMethod,
} from '../types/btp';
import { EXPENSE_CATEGORIES } from '../config/btpConstants';
import { createId, filterByOrganization } from '../services/repository';
import {
  calculateBudgetMetrics,
  formatDateFR,
  formatXOF,
} from '../utils/calculations';
import { todayIsoDate } from '../utils/interconnections';
import { ConfirmDialog, Modal } from '../components/ui/Modal';
import { EmptyState, Pagination } from '../components/ui/EmptyState';
import { getExpenseStatusMeta, StatusLabel } from '../components/ui/StatusBadge';
import { ProgressBar } from '../components/ui/ProgressBar';
import { AnimatedNumber } from '../components/ui/AnimatedNumber';
import { ChartCard, KpiCard } from '../components/ui/PremiumCard';
import { ChartTooltip } from '../components/ui/ChartTooltip';

interface FinancesPageProps {
  state: BtpAppState;
  organizationId: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  currentUserName: string;
}

const STAGE_LABELS: Record<ExpenseStage, string> = {
  previsionnel: 'Prévisionnel',
  engagement: 'Engagement',
  facture_recue: 'Facture reçue',
  paiement_effectue: 'Paiement effectué',
};

const CATEGORY_COLORS = [
  '#14243A',
  '#FF8A24',
  '#203B59',
  '#FFB15C',
  '#7892AA',
  '#C95A00',
];

export const FinancesPage: React.FC<FinancesPageProps> = ({
  state,
  organizationId,
  onUpdateState,
  currentUserName,
}) => {
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<Expense | null>(null);
  const [paymentAmountInput, setPaymentAmountInput] = useState('');
  const [cancelTarget, setCancelTarget] = useState<Expense | null>(null);

  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const orgParts = useMemo(
    () => filterByOrganization(state.parts, organizationId),
    [state.parts, organizationId]
  );
  const orgSuppliers = useMemo(
    () => filterByOrganization(state.suppliers, organizationId),
    [state.suppliers, organizationId]
  );
  const orgExpenses = useMemo(
    () => filterByOrganization(state.expenses, organizationId),
    [state.expenses, organizationId]
  );

  const scopedProjects = useMemo(
    () =>
      projectFilter === 'all'
        ? orgProjects
        : orgProjects.filter((p) => p.id === projectFilter),
    [orgProjects, projectFilter]
  );

  const projectScopedExpenses = useMemo(
    () =>
      orgExpenses.filter(
        (e) => projectFilter === 'all' || e.projectId === projectFilter
      ),
    [orgExpenses, projectFilter]
  );

  const scopedExpenses = useMemo(() => {
    return orgExpenses
      .filter((e) => {
        if (projectFilter !== 'all' && e.projectId !== projectFilter) return false;
        if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
        if (stageFilter !== 'all' && e.stage !== stageFilter) return false;
        if (
          search.trim() &&
          !`${e.label} ${e.receiptRef} ${e.category}`
            .toLowerCase()
            .includes(search.toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [orgExpenses, projectFilter, categoryFilter, stageFilter, search]);

  const totalPlannedBudget = useMemo(
    () => scopedProjects.reduce((sum, p) => sum + p.initialBudget, 0),
    [scopedProjects]
  );

  const metrics = useMemo(
    () => calculateBudgetMetrics(totalPlannedBudget, projectScopedExpenses),
    [totalPlannedBudget, projectScopedExpenses]
  );

  const fluxChartData = useMemo(
    () => [
      {
        poste: 'Budget initial',
        montantM: Math.round((metrics.plannedBudget / 1000000) * 10) / 10,
        raw: metrics.plannedBudget,
        color: '#14243A',
      },
      {
        poste: 'Comptabilisé',
        montantM: Math.round((metrics.accountedSpent / 1000000) * 10) / 10,
        raw: metrics.accountedSpent,
        color: '#FF8A24',
      },
      {
        poste: 'Payé',
        montantM: Math.round((metrics.paymentsMade / 1000000) * 10) / 10,
        raw: metrics.paymentsMade,
        color: '#203B59',
      },
      {
        poste: 'Reste à payer',
        montantM: Math.round((metrics.remainingToPay / 1000000) * 10) / 10,
        raw: metrics.remainingToPay,
        color: '#FFB15C',
      },
      {
        poste: 'Prévisionnel',
        montantM: Math.round((metrics.forecastExpenses / 1000000) * 10) / 10,
        raw: metrics.forecastExpenses,
        color: '#7892AA',
      },
    ],
    [metrics]
  );

  const categoryBreakdownData = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of scopedExpenses) {
      if (e.status === 'annulee' || e.stage === 'previsionnel') continue;
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return Array.from(map.entries())
      .map(([name, value], idx) => ({
        name,
        value,
        color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
      }))
      .sort((a, b) => b.value - a.value);
  }, [scopedExpenses]);

  const categoryTotal = useMemo(
    () => categoryBreakdownData.reduce((s, c) => s + c.value, 0),
    [categoryBreakdownData]
  );

  const overBudgetParts = useMemo(() => {
    return orgParts
      .filter((pt) => !pt.archived && (projectFilter === 'all' || pt.projectId === projectFilter))
      .map((pt) => {
        const ptExp = orgExpenses.filter((e) => e.partId === pt.id);
        const bm = calculateBudgetMetrics(pt.plannedBudget, ptExp);
        return { part: pt, metrics: bm };
      })
      .filter((x) => x.metrics.isOverBudget);
  }, [orgParts, orgExpenses, projectFilter]);

  const [expForm, setExpForm] = useState(() => ({
    label: '',
    category: 'Matériaux' as ExpenseCategory,
    stage: 'facture_recue' as ExpenseStage,
    amount: '',
    paidAmount: '0',
    date: todayIsoDate(),
    projectId: '',
    partId: '',
    supplierId: '',
    paymentMethod: 'Wave' as PaymentMethod,
    receiptRef: '',
  }));
  const [formError, setFormError] = useState('');

  const openNewExpense = () => {
    const defaultProj =
      projectFilter !== 'all' ? projectFilter : orgProjects[0]?.id || '';
    const defaultPart = orgParts.find((pt) => pt.projectId === defaultProj)?.id || '';
    setFormError('');
    setExpForm({
      label: '',
      category: 'Matériaux',
      stage: 'paiement_effectue',
      amount: '',
      paidAmount: '',
      date: new Date().toISOString().slice(0, 10),
      projectId: defaultProj,
      partId: defaultPart,
      supplierId: '',
      paymentMethod: 'Wave',
      receiptRef: `OP-${Math.floor(1000 + Math.random() * 8999)}`,
    });
    setShowExpenseModal(true);
  };

  const handleCreateExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(expForm.amount);
    if (!expForm.label.trim() || !Number.isFinite(amount) || amount <= 0 || !expForm.projectId) {
      setFormError('Veuillez renseigner un libellé, un chantier et un montant strictement positif.');
      return;
    }

    const paid =
      expForm.stage === 'paiement_effectue'
        ? amount
        : Math.min(amount, Math.max(0, Number(expForm.paidAmount) || 0));

    const newExpense: Expense = {
      id: createId('exp'),
      organizationId,
      projectId: expForm.projectId,
      partId: expForm.partId,
      supplierId: expForm.supplierId || undefined,
      label: expForm.label.trim(),
      category: expForm.category,
      stage: expForm.stage,
      amount: Math.round(amount),
      paidAmount: Math.round(paid),
      date: expForm.date,
      paymentMethod: expForm.paymentMethod,
      receiptRef: expForm.receiptRef.trim() || 'SANS-REF',
      authorName: currentUserName,
      status:
        paid >= amount && expForm.stage !== 'previsionnel'
          ? 'payee'
          : expForm.stage === 'facture_recue'
            ? 'validee'
            : 'en_attente',
    };

    onUpdateState((prev) => ({
      ...prev,
      expenses: [newExpense, ...prev.expenses],
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'ENREGISTREMENT_DEPENSE',
          entity: 'Expense',
          details: `${newExpense.label} (${formatXOF(newExpense.amount)})`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setShowExpenseModal(false);
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const addAmt = Math.max(0, Math.round(Number(paymentAmountInput) || 0));
    if (addAmt <= 0) return;

    onUpdateState((prev) => ({
      ...prev,
      expenses: prev.expenses.map((ex) => {
        if (ex.id !== paymentTarget.id) return ex;
        const newPaid = Math.min(ex.amount, ex.paidAmount + addAmt);
        const fullyPaid = newPaid >= ex.amount;
        return {
          ...ex,
          paidAmount: newPaid,
          stage: fullyPaid ? 'paiement_effectue' : ex.stage,
          status: fullyPaid ? 'payee' : 'validee',
        };
      }),
    }));
    setPaymentTarget(null);
  };

  const handleCancelExpenseConfirmed = () => {
    if (!cancelTarget) return;
    onUpdateState((prev) => ({
      ...prev,
      expenses: prev.expenses.map((ex) =>
        ex.id === cancelTarget.id
          ? {
              ...ex,
              status: 'annulee',
              cancelledReason: `Annulée par ${currentUserName} le ${new Date().toISOString().slice(0, 10)}`,
            }
          : ex
      ),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'ANNULATION_DEPENSE',
          entity: 'Expense',
          details: `Annulation traçable de "${cancelTarget.label}" (${formatXOF(cancelTarget.amount)})`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setCancelTarget(null);
  };

  const pageSize = 8;
  const pagedExpenses = scopedExpenses.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6">
      {/* Alertes dépassement */}
      {(metrics.isOverBudget || overBudgetParts.length > 0) && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs text-red-900">
            <p className="font-display font-bold text-sm">Alerte dépassement budgétaire</p>
            {metrics.isOverBudget && (
              <p className="mt-0.5">
                Le total consolidé dépasse le budget initial de {formatXOF(Math.abs(metrics.budgetBalance))}.
              </p>
            )}
            {overBudgetParts.map((item) => (
              <p key={item.part.id} className="mt-0.5">
                Partie « {item.part.name} » : dépassement de {formatXOF(Math.abs(item.metrics.budgetBalance))}.
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Synthèse financière sans doublons — grille responsive 1/2/3/5 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <KpiCard
          label="Budget initial"
          accent="navy"
          icon={<Wallet className="w-4 h-4" />}
          value={
            <AnimatedNumber
              value={metrics.plannedBudget}
              formatter={(v) => formatXOF(Math.round(v))}
            />
          }
        />
        <KpiCard
          label="Comptabilisé"
          accent="orange"
          icon={<Receipt className="w-4 h-4" />}
          value={
            <AnimatedNumber
              value={metrics.accountedSpent}
              formatter={(v) => formatXOF(Math.round(v))}
            />
          }
          sublabel={`${metrics.consumptionPercent}% du budget`}
        />
        <KpiCard
          label="Paiements effectués"
          accent="success"
          icon={<CheckCircle2 className="w-4 h-4" />}
          value={
            <span className="text-emerald-700">
              <AnimatedNumber
                value={metrics.paymentsMade}
                formatter={(v) => formatXOF(Math.round(v))}
              />
            </span>
          }
        />
        <KpiCard
          label="Reste à payer"
          accent="orange"
          icon={<Coins className="w-4 h-4" />}
          value={
            <span className="text-[#C25400]">
              <AnimatedNumber
                value={metrics.remainingToPay}
                formatter={(v) => formatXOF(Math.round(v))}
              />
            </span>
          }
        />
        <KpiCard
          label="Solde budgétaire"
          accent={metrics.budgetBalance < 0 ? 'danger' : 'steel'}
          icon={<Banknote className="w-4 h-4" />}
          value={
            <span className={metrics.budgetBalance < 0 ? 'text-red-600' : 'text-[#14243A]'}>
              <AnimatedNumber
                value={metrics.budgetBalance}
                formatter={(v) => formatXOF(Math.round(v))}
              />
            </span>
          }
        />
      </div>

      {/* Barre de progression budgétaire */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
        <ProgressBar
          label="Consommation budgétaire consolidée (hors lignes annulées et prévisionnelles)"
          percent={metrics.consumptionPercent}
          sublabel={`Engagements : ${formatXOF(metrics.engagements)} · Factures reçues : ${formatXOF(metrics.invoicesReceived)} · Prévisionnel non engagé : ${formatXOF(metrics.forecastExpenses)}`}
          tone={metrics.isOverBudget ? 'danger' : 'budget'}
        />
      </div>

      {/* Graphiques financiers basés sur données réelles */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <ChartCard
          className="lg:col-span-7"
          title="Cycle budgétaire & trésorerie"
          subtitle="Comparaison Budget, Comptabilisé, Payé et Reste à payer (M FCFA)"
        >
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={fluxChartData}
                margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="poste"
                  tick={{ fontSize: 11, fill: '#203B59', fontWeight: 500 }}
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
                      valueFormatter={(_v, _n, entry) =>
                        formatXOF(Number(entry.payload?.raw ?? 0))
                      }
                    />
                  }
                />
                <Bar dataKey="montantM" name="Montant" radius={[6, 6, 0, 0]} animationDuration={550}>
                  {fluxChartData.map((entry) => (
                    <Cell key={entry.poste} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          className="lg:col-span-5"
          title="Répartition par catégorie"
          subtitle="Dépenses filtrées hors lignes annulées/prévisionnelles"
        >
          {categoryBreakdownData.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-sm text-slate-500">
              Aucune dépense comptabilisée pour ce filtre.
            </div>
          ) : (
            <div className="relative h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categoryBreakdownData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={62}
                    outerRadius={88}
                    paddingAngle={3}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                    animationBegin={0}
                    animationDuration={360}
                  >
                    {categoryBreakdownData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={
                      <ChartTooltip valueFormatter={(val) => formatXOF(val)} />
                    }
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-12">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Total filtré
                </span>
                <span className="text-[11px] sm:text-xs font-display font-extrabold text-[#14243A] tabular-nums mt-0.5 max-w-[112px]">
                  {formatXOF(categoryTotal).replace(/\u202f/g, '\u00a0')}
                </span>
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Filtres & Action */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="w-4 h-4 text-[#7892AA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Libellé, référence..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl bg-[#F5F7FA] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FF8A24]"
            />
          </div>
          <select
            aria-label="Filtrer par projet"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-[#14243A]"
          >
            <option value="all">Tous les chantiers</option>
            {orgProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrer par catégorie"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-[#14243A]"
          >
            <option value="all">Toutes catégories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrer par stade"
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-[#14243A]"
          >
            <option value="all">Tous stades</option>
            {Object.entries(STAGE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openNewExpense}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm btp-btn-primary rounded-xl whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          Nouvelle dépense
        </button>
      </div>

      {/* Tableau des dépenses */}
      <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
        {pagedExpenses.length === 0 ? (
          <EmptyState
            title="Aucune dépense enregistrée"
            description="Ajoutez vos achats, factures, avances et paiements de main-d’œuvre."
            actionLabel="+ Nouvelle dépense"
            onAction={openNewExpense}
          />
        ) : (
          <>
            <div className="overflow-x-auto btp-scroll-light">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F5F7FA] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                    <th className="py-3.5 px-4">Date & Réf</th>
                    <th className="py-3.5 px-3">Libellé & Chantier / Partie</th>
                    <th className="py-3.5 px-3">Stade</th>
                    <th className="py-3.5 px-3 text-right">Montant</th>
                    <th className="py-3.5 px-3 text-right">Payé</th>
                    <th className="py-3.5 px-3">Statut</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedExpenses.map((exp) => {
                    const proj = orgProjects.find((p) => p.id === exp.projectId);
                    const part = orgParts.find((pt) => pt.id === exp.partId);
                    const st = getExpenseStatusMeta(exp.status);
                    const remaining = Math.max(0, exp.amount - exp.paidAmount);
                    return (
                      <tr
                        key={exp.id}
                        className={`hover:bg-[#F5F7FA]/75 transition-colors ${
                          exp.status === 'annulee' ? 'opacity-60' : ''
                        }`}
                      >
                        <td className="py-3.5 px-4 tabular-nums">
                          <p className="font-mono font-bold text-[#14243A]">{exp.receiptRef}</p>
                          <p className="text-[11px] text-slate-500">{formatDateFR(exp.date)}</p>
                        </td>
                        <td className="py-3.5 px-3">
                          <p className="font-semibold text-[#14243A]">{exp.label}</p>
                          <p className="text-[11px] text-slate-500">
                            {exp.category} · {proj?.name}
                            {part ? ` / ${part.name}` : ''} · {exp.paymentMethod}
                          </p>
                          {exp.cancelledReason && (
                            <p className="text-[11px] text-red-600">{exp.cancelledReason}</p>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-slate-700 font-medium">
                          {STAGE_LABELS[exp.stage]}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono font-bold text-[#14243A] tabular-nums">
                          {formatXOF(exp.amount)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums">
                          <span className="text-emerald-700 font-semibold">
                            {formatXOF(exp.paidAmount)}
                          </span>
                          {remaining > 0 && exp.status !== 'annulee' && (
                            <span className="block text-[10px] text-[#C25400] font-medium">
                              Reste {formatXOF(remaining)}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          <StatusLabel label={st.label} tone={st.tone} />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {exp.status !== 'annulee' && remaining > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentTarget(exp);
                                  setPaymentAmountInput(String(remaining));
                                }}
                                aria-label={`Payer ${exp.label}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors"
                              >
                                <Banknote className="w-3 h-3" />
                                Payer
                              </button>
                            )}
                            {exp.status !== 'annulee' && (
                              <button
                                type="button"
                                onClick={() => setCancelTarget(exp)}
                                aria-label={`Annuler ${exp.label}`}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Annuler
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              pageSize={pageSize}
              totalItems={scopedExpenses.length}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {/* Modal Nouvelle Dépense */}
      <Modal
        open={showExpenseModal}
        onClose={() => setShowExpenseModal(false)}
        title="Enregistrer une dépense ou un engagement"
        subtitle="Une dépense est comptabilisée une seule fois et rattachée à une partie précise."
      >
        <form onSubmit={handleCreateExpense} className="space-y-4">
          {formError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {formError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Libellé *</label>
              <input
                type="text"
                required
                placeholder="Ex. Achat 50 sacs ciment SOCOCIM"
                value={expForm.label}
                onChange={(e) => setExpForm({ ...expForm, label: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
              <select
                value={expForm.category}
                onChange={(e) =>
                  setExpForm({ ...expForm, category: e.target.value as ExpenseCategory })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chantier *</label>
              <select
                value={expForm.projectId}
                onChange={(e) => {
                  const pid = e.target.value;
                  const firstPart = orgParts.find((pt) => pt.projectId === pid)?.id || '';
                  setExpForm({ ...expForm, projectId: pid, partId: firstPart });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Partie</label>
              <select
                value={expForm.partId}
                onChange={(e) => setExpForm({ ...expForm, partId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {orgParts
                  .filter((pt) => pt.projectId === expForm.projectId)
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Fournisseur (facultatif)
              </label>
              <select
                value={expForm.supplierId}
                onChange={(e) => setExpForm({ ...expForm, supplierId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                <option value="">Aucun fournisseur</option>
                {orgSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Montant (FCFA) *
              </label>
              <input
                type="number"
                min={1}
                required
                value={expForm.amount}
                onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Stade</label>
              <select
                value={expForm.stage}
                onChange={(e) =>
                  setExpForm({ ...expForm, stage: e.target.value as ExpenseStage })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {Object.entries(STAGE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Montant déjà payé
              </label>
              <input
                type="number"
                min={0}
                disabled={expForm.stage === 'paiement_effectue'}
                value={
                  expForm.stage === 'paiement_effectue'
                    ? expForm.amount
                    : expForm.paidAmount
                }
                onChange={(e) => setExpForm({ ...expForm, paidAmount: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono disabled:bg-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={expForm.date}
                onChange={(e) => setExpForm({ ...expForm, date: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mode de paiement
              </label>
              <select
                value={expForm.paymentMethod}
                onChange={(e) =>
                  setExpForm({ ...expForm, paymentMethod: e.target.value as PaymentMethod })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                <option value="Wave">Wave</option>
                <option value="Orange Money">Orange Money</option>
                <option value="Virement bancaire">Virement bancaire</option>
                <option value="Espèces">Espèces</option>
                <option value="Chèque">Chèque</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Justificatif / Réf
              </label>
              <input
                type="text"
                value={expForm.receiptRef}
                onChange={(e) => setExpForm({ ...expForm, receiptRef: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowExpenseModal(false)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl hover:bg-slate-50"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm btp-btn-primary rounded-xl"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Règlement partiel ou total */}
      <Modal
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        title="Enregistrer un paiement"
        subtitle={paymentTarget?.label}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div className="text-xs text-slate-600 bg-[#F5F7FA] border border-slate-200 p-3.5 rounded-xl space-y-1 tabular-nums">
            <p>Montant total : {formatXOF(paymentTarget?.amount || 0)}</p>
            <p>Déjà réglé : {formatXOF(paymentTarget?.paidAmount || 0)}</p>
            <p className="font-bold text-[#14243A]">
              Reste à payer :{' '}
              {formatXOF(
                Math.max(0, (paymentTarget?.amount || 0) - (paymentTarget?.paidAmount || 0))
              )}
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Montant versé (FCFA)
            </label>
            <input
              type="number"
              min={1}
              max={Math.max(1, (paymentTarget?.amount || 0) - (paymentTarget?.paidAmount || 0))}
              required
              value={paymentAmountInput}
              onChange={(e) => setPaymentAmountInput(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setPaymentTarget(null)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700"
            >
              Confirmer le paiement
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancelExpenseConfirmed}
        title="Annuler cette écriture financière ?"
        message={`L'écriture "${cancelTarget?.label}" (${formatXOF(cancelTarget?.amount || 0)}) sera conservée dans l'historique avec le statut Annulée et exclue des totaux consolidés.`}
        confirmLabel="Confirmer l'annulation"
      />
    </div>
  );
};
