import React, { useMemo, useState } from 'react';
import {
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
  AlertTriangle,
  Building2,
  CalendarRange,
  CheckCircle2,
  Download,
  FileDown,
  FileText,
  Plus,
  Printer,
  Wallet,
} from 'lucide-react';
import type { BtpAppState, DailyReport } from '../types/btp';
import { createId, filterByOrganization } from '../services/repository';
import {
  calculateBudgetMetrics,
  calculateProjectPhysicalProgress,
  calculateWeightedTasksProgress,
  formatDateFR,
  formatXOF,
} from '../utils/calculations';
import {
  computeScopedStockReportRows,
  todayIsoDate,
} from '../utils/interconnections';
import {
  compileCompleteProjectReport,
  type CompleteReportOptions,
} from '../utils/completeReportData';
import { exportCompleteReportPdf } from '../services/pdfReportExporter';
import { Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { SafeImage } from '../components/ui/SafeImage';
import { ChartCard, SegmentedTabs } from '../components/ui/PremiumCard';
import { ChartTooltip } from '../components/ui/ChartTooltip';

interface ReportsPageProps {
  state: BtpAppState;
  organizationId: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  currentUserName: string;
}

type ReportKind =
  | 'global'
  | 'partie'
  | 'financier'
  | 'stock'
  | 'consommation'
  | 'fournisseurs'
  | 'personnel'
  | 'journalier'
  | 'mensuel'
  | 'progression';

const REPORT_TYPES: { id: ReportKind; label: string }[] = [
  { id: 'global', label: 'Rapport global de construction' },
  { id: 'partie', label: 'Rapport par partie' },
  { id: 'financier', label: 'Rapport financier' },
  { id: 'stock', label: 'Rapport de stock' },
  { id: 'consommation', label: 'Rapport de consommation' },
  { id: 'fournisseurs', label: 'Rapport des fournisseurs' },
  { id: 'personnel', label: 'Rapport du personnel' },
  { id: 'journalier', label: 'Rapport journalier' },
  { id: 'mensuel', label: 'Rapport mensuel' },
  { id: 'progression', label: 'Rapport de progression' },
];

const EXP_COLORS = ['#14243A', '#FF8A24', '#203B59', '#FFB15C', '#7892AA', '#C95A00'];
const formatDisplayXOF = (amount: number) => formatXOF(amount).replace(/\u202f/g, '\u00a0');

export const ReportsPage: React.FC<ReportsPageProps> = ({
  state,
  organizationId,
  onUpdateState,
  currentUserName,
}) => {
  const [subTab, setSubTab] = useState<'daily' | 'analytics'>('daily');
  const [reportType, setReportType] = useState<ReportKind>('global');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [partFilter, setPartFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [showNewReportModal, setShowNewReportModal] = useState(false);
  const [showPdfExportModal, setShowPdfExportModal] = useState(false);
  const [pdfOptions, setPdfOptions] = useState<CompleteReportOptions>({
    includeProjectsAndParts: true,
    includeBudget: true,
    includePlanning: true,
    includeStockAndReports: true,
  });
  const [pdfStatusMessage, setPdfStatusMessage] = useState<string | null>(null);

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
  const orgSuppliers = useMemo(
    () => filterByOrganization(state.suppliers, organizationId),
    [state.suppliers, organizationId]
  );
  const orgWorkers = useMemo(
    () => filterByOrganization(state.workers, organizationId),
    [state.workers, organizationId]
  );
  const orgReports = useMemo(
    () => filterByOrganization(state.dailyReports, organizationId),
    [state.dailyReports, organizationId]
  );

  const filteredReports = useMemo(() => {
    return orgReports
      .filter((r) => {
        if (projectFilter !== 'all' && r.projectId !== projectFilter) return false;
        if (partFilter !== 'all' && r.partId !== partFilter) return false;
        if (dateFrom && r.date < dateFrom) return false;
        if (dateTo && r.date > dateTo) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [orgReports, projectFilter, partFilter, dateFrom, dateTo]);

  const analyticsProjectsData = useMemo(() => {
    const scoped =
      projectFilter === 'all'
        ? orgProjects
        : orgProjects.filter((p) => p.id === projectFilter);
    return scoped.map((p) => {
      const bm = calculateBudgetMetrics(
        p.initialBudget,
        orgExpenses.filter((e) => e.projectId === p.id)
      );
      return {
        nom: p.name.length > 16 ? `${p.name.slice(0, 15)}…` : p.name,
        fullName: p.name,
        budgetM: Math.round((p.initialBudget / 1000000) * 10) / 10,
        depenseM: Math.round((bm.accountedSpent / 1000000) * 10) / 10,
        rawBudget: p.initialBudget,
        rawSpent: bm.accountedSpent,
      };
    });
  }, [orgProjects, orgExpenses, projectFilter]);

  const analyticsCategoryData = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of orgExpenses) {
      if (e.status === 'annulee' || e.stage === 'previsionnel') continue;
      if (projectFilter !== 'all' && e.projectId !== projectFilter) continue;
      if (partFilter !== 'all' && e.partId !== partFilter) continue;
      if (dateFrom && e.date < dateFrom) continue;
      if (dateTo && e.date > dateTo) continue;
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return Array.from(map.entries())
      .map(([name, value], idx) => ({
        name,
        value,
        color: EXP_COLORS[idx % EXP_COLORS.length],
      }))
      .sort((a, b) => b.value - a.value);
  }, [orgExpenses, projectFilter, partFilter, dateFrom, dateTo]);

  const analyticsCatTotal = useMemo(
    () => analyticsCategoryData.reduce((s, d) => s + d.value, 0),
    [analyticsCategoryData]
  );

  const [rForm, setRForm] = useState(() => ({
    projectId: '',
    partId: '',
    date: todayIsoDate(),
    workDone: '',
    quantitiesSummary: '',
    materialsUsedSummary: '',
    workersCount: '6',
    issues: 'RAS',
    delays: 'Aucun retard',
    observations: '',
  }));

  const openReportModal = () => {
    const pid = projectFilter !== 'all' ? projectFilter : orgProjects[0]?.id || '';
    const ptid = orgParts.find((pt) => pt.projectId === pid)?.id || '';
    setRForm({
      projectId: pid,
      partId: ptid,
      date: new Date().toISOString().slice(0, 10),
      workDone: '',
      quantitiesSummary: '',
      materialsUsedSummary: '',
      workersCount: '6',
      issues: 'RAS',
      delays: 'Aucun retard',
      observations: '',
    });
    setShowNewReportModal(true);
  };

  const handleCreateReport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rForm.projectId || !rForm.workDone.trim()) return;
    const rep: DailyReport = {
      id: createId('rep'),
      organizationId,
      projectId: rForm.projectId,
      partId: rForm.partId,
      date: rForm.date,
      authorName: currentUserName,
      workDone: rForm.workDone.trim(),
      quantitiesSummary: rForm.quantitiesSummary.trim() || '—',
      materialsUsedSummary: rForm.materialsUsedSummary.trim() || '—',
      workersCount: Math.max(0, Number(rForm.workersCount) || 0),
      issues: rForm.issues.trim() || 'RAS',
      delays: rForm.delays.trim() || 'Aucun',
      observations: rForm.observations.trim(),
    };
    onUpdateState((prev) => ({
      ...prev,
      dailyReports: [rep, ...prev.dailyReports],
    }));
    setShowNewReportModal(false);
  };

  const reportRows = useMemo(() => {
    const scopedProjs =
      projectFilter === 'all'
        ? orgProjects
        : orgProjects.filter((p) => p.id === projectFilter);

    if (reportType === 'financier' || reportType === 'mensuel') {
      return {
        headers: ['Date', 'Libellé', 'Catégorie', 'Stade', 'Montant (FCFA)', 'Payé (FCFA)', 'Statut'],
        rows: orgExpenses
          .filter((e) => {
            if (projectFilter !== 'all' && e.projectId !== projectFilter) return false;
            if (partFilter !== 'all' && e.partId !== partFilter) return false;
            if (dateFrom && e.date < dateFrom) return false;
            if (dateTo && e.date > dateTo) return false;
            return true;
          })
          .map((e) => [e.date, e.label, e.category, e.stage, String(e.amount), String(e.paidAmount), e.status]),
      };
    }

    if (reportType === 'stock' || reportType === 'consommation') {
      const scopedRows = computeScopedStockReportRows({
        materials: orgMaterials,
        requirements: orgReqs,
        movements: orgMovements,
        projectFilter,
        partFilter,
        dateFrom,
        dateTo,
      });
      return {
        headers: ['Matériau', 'Unité', 'Prévu', 'Reçu', 'Utilisé', 'Disponible', 'Coût estimé (FCFA)'],
        rows: scopedRows.map(({ material, summary }) => [
          material.name,
          material.unit,
          String(summary.plannedQty),
          String(summary.receivedQty),
          String(summary.usedQty),
          String(summary.availableStock),
          String(summary.estimatedTotalCost),
        ]),
      };
    }

    if (reportType === 'partie') {
      return {
        headers: ['Partie', 'Catégorie', 'Budget (FCFA)', 'Dépenses (FCFA)', 'Conso %', 'Physique %'],
        rows: orgParts
          .filter(
            (pt) =>
              !pt.archived &&
              (projectFilter === 'all' || pt.projectId === projectFilter) &&
              (partFilter === 'all' || pt.id === partFilter)
          )
          .map((pt) => {
            const bm = calculateBudgetMetrics(
              pt.plannedBudget,
              orgExpenses.filter((e) => e.partId === pt.id)
            );
            const phys = calculateWeightedTasksProgress(
              orgTasks.filter((t) => t.partId === pt.id)
            );
            return [
              pt.name,
              pt.category,
              String(pt.plannedBudget),
              String(bm.accountedSpent),
              `${bm.consumptionPercent}%`,
              `${phys}%`,
            ];
          }),
      };
    }

    if (reportType === 'fournisseurs') {
      return {
        headers: ['Fournisseur', 'Téléphone', 'Produits', 'Note', 'Facturé (FCFA)'],
        rows: orgSuppliers.map((s) => {
          const total = orgExpenses
            .filter((e) => e.supplierId === s.id && e.status !== 'annulee')
            .reduce((acc, e) => acc + e.amount, 0);
          return [s.name, s.phone, s.products.join(' / '), `${s.rating}/5`, String(total)];
        }),
      };
    }

    if (reportType === 'personnel') {
      return {
        headers: ['Nom', 'Fonction', 'Téléphone', 'Taux journalier', 'Avances', 'Payé'],
        rows: orgWorkers.map((w) => [
          w.name,
          w.role,
          w.phone,
          String(w.dailyRate),
          String(w.advancesTotal),
          String(w.paidTotal),
        ]),
      };
    }

    if (reportType === 'journalier') {
      return {
        headers: ['Date', 'Auteur', 'Ouvriers', 'Travaux effectués', 'Problèmes'],
        rows: filteredReports.map((r) => [
          r.date,
          r.authorName,
          String(r.workersCount),
          r.workDone,
          r.issues,
        ]),
      };
    }

    return {
      headers: ['Projet', 'Type', 'Statut', 'Budget (FCFA)', 'Dépensé (FCFA)', 'Conso %', 'Physique %'],
      rows: scopedProjs.map((p) => {
        const pParts = orgParts.filter((pt) => pt.projectId === p.id);
        const pTasks = orgTasks.filter((t) => t.projectId === p.id);
        const pExp = orgExpenses.filter((e) => e.projectId === p.id);
        const bm = calculateBudgetMetrics(p.initialBudget, pExp);
        const phys = calculateProjectPhysicalProgress(pParts, pTasks);
        return [
          p.name,
          p.type,
          p.status,
          String(p.initialBudget),
          String(bm.accountedSpent),
          `${bm.consumptionPercent}%`,
          `${phys}%`,
        ];
      }),
    };
  }, [
    reportType,
    projectFilter,
    partFilter,
    dateFrom,
    dateTo,
    orgProjects,
    orgParts,
    orgTasks,
    orgExpenses,
    orgMaterials,
    orgReqs,
    orgMovements,
    orgSuppliers,
    orgWorkers,
    filteredReports,
  ]);

  const handleExportCSV = () => {
    const escapeCell = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const csvContent =
      '\uFEFF' +
      [reportRows.headers, ...reportRows.rows]
        .map((row) => row.map(escapeCell).join(';'))
        .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `BTP-PRO-${reportType}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const compiledCompleteReport = useMemo(
    () =>
      compileCompleteProjectReport({
        state,
        organizationId,
        projectId: projectFilter,
        partId: partFilter,
        dateFrom,
        dateTo,
        generatedBy: currentUserName,
      }),
    [state, organizationId, projectFilter, partFilter, dateFrom, dateTo, currentUserName]
  );

  const hasSelectedPdfSection =
    pdfOptions.includeProjectsAndParts ||
    pdfOptions.includeBudget ||
    pdfOptions.includePlanning ||
    pdfOptions.includeStockAndReports;

  const handleExportCompletePdf = () => {
    if (!hasSelectedPdfSection) return;
    const result = exportCompleteReportPdf(compiledCompleteReport, pdfOptions);
    setPdfStatusMessage(
      `PDF complet généré (${result.pageCount} page${result.pageCount > 1 ? 's' : ''}) : ${result.fileName}`
    );
    setShowPdfExportModal(false);
  };

  const togglePdfOption = (key: keyof CompleteReportOptions) => {
    setPdfOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 no-print shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
        <SegmentedTabs
          layoutId="reports-subtab"
          value={subTab}
          onChange={setSubTab}
          className="shrink-0 max-w-full"
          options={[
            { id: 'daily', label: `Rapports journaliers (${orgReports.length})` },
            { id: 'analytics', label: 'Centre d’export & PDF' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrer par chantier"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value);
              setPartFilter('all');
            }}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white max-w-[155px] text-[#14243A]"
          >
            <option value="all">Tous les chantiers</option>
            {orgProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrer par partie"
            value={partFilter}
            onChange={(e) => setPartFilter(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white max-w-[145px] text-[#14243A]"
          >
            <option value="all">Toutes parties</option>
            {orgParts
              .filter((pt) => projectFilter === 'all' || pt.projectId === projectFilter)
              .map((pt) => (
                <option key={pt.id} value={pt.id}>
                  {pt.name}
                </option>
              ))}
          </select>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer
          </button>

          <button
            type="button"
            onClick={() => setShowPdfExportModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs btp-btn-navy rounded-xl whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5 text-[#FFB15C]" />
            Rapport Complet PDF
          </button>

          <button
            type="button"
            onClick={openReportModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs btp-btn-primary rounded-xl whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouveau rapport
          </button>
        </div>
      </div>

      {pdfStatusMessage && (
        <div
          role="status"
          className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-900 shadow-xs"
        >
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{pdfStatusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setPdfStatusMessage(null)}
            className="text-emerald-700 hover:text-emerald-950 font-semibold"
          >
            Fermer
          </button>
        </div>
      )}

      {subTab === 'daily' && (
        <div className="space-y-4">
          {filteredReports.length === 0 ? (
            <EmptyState
              title="Aucun rapport journalier"
              description="Saisissez l'avancement quotidien, les quantités posées, l'effectif et les incidents."
              actionLabel="+ Saisir un rapport"
              onAction={openReportModal}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {filteredReports.map((rep) => {
                const proj = orgProjects.find((p) => p.id === rep.projectId);
                const part = orgParts.find((pt) => pt.id === rep.partId);
                return (
                  <article
                    key={rep.id}
                    className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]"
                  >
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500">
                          {proj?.name} {part ? `· ${part.name}` : ''}
                        </p>
                        <h3 className="text-base font-display font-bold text-[#14243A]">
                          Rapport du {formatDateFR(rep.date)}
                        </h3>
                      </div>
                      <span className="text-xs font-semibold text-[#14243A] bg-[#F5F7FA] border border-slate-200 px-2.5 py-1 rounded-lg tabular-nums">
                        {rep.workersCount} ouvriers · {rep.authorName}
                      </span>
                    </div>

                    {rep.photoUrl && (
                      <div className="h-40 rounded-xl overflow-hidden bg-slate-100">
                        <SafeImage
                          src={rep.photoUrl}
                          alt={`Chantier ${proj?.name}`}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <div className="space-y-2 text-xs text-slate-700">
                      <p>
                        <strong className="text-[#14243A]">Travaux effectués :</strong>{' '}
                        {rep.workDone}
                      </p>
                      <p>
                        <strong className="text-[#14243A]">Quantités réalisées :</strong>{' '}
                        {rep.quantitiesSummary}
                      </p>
                      <p>
                        <strong className="text-[#14243A]">Matériaux consommés :</strong>{' '}
                        {rep.materialsUsedSummary}
                      </p>
                      <p>
                        <strong className="text-[#14243A]">Problèmes / Retards :</strong>{' '}
                        {rep.issues} · {rep.delays}
                      </p>
                      {rep.observations && (
                        <p className="text-slate-600 italic">« {rep.observations} »</p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'analytics' && (
        <div className="space-y-6">
          {/* Export Global PDF Complet : Projet, Budget & Planning */}
          <section className="no-print rounded-2xl bg-gradient-to-br from-[#14243A] via-[#1B314D] to-[#203B59] text-white p-5 sm:p-6 border border-[#2F5278] shadow-[0_14px_32px_-12px_rgba(20,36,58,0.42)]">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
              <div className="space-y-2 max-w-2xl">
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#FF8A24]/18 border border-[#FF8A24]/45 text-[11px] font-semibold text-[#FFB15C]">
                  <FileDown className="w-3.5 h-3.5" />
                  Export Global Multi-Pages · FCFA / XOF
                </div>
                <h2 className="text-lg sm:text-xl font-display font-extrabold tracking-tight text-white">
                  Rapport Complet de Projet en PDF
                </h2>
                <p className="text-xs sm:text-sm text-[#C2D1E0] leading-relaxed">
                  Compile automatiquement les données clés du chantier, la situation budgétaire
                  détaillée et le planning actuel avec ses tâches et retards sur le périmètre{' '}
                  <strong className="text-white">{compiledCompleteReport.scopeLabel}</strong>.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowPdfExportModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-[#203B59] hover:bg-[#2A4C72] border border-[#3B628F] rounded-xl transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-[#FFB15C]" />
                  Configurer les sections
                </button>
                <button
                  type="button"
                  onClick={handleExportCompletePdf}
                  disabled={!hasSelectedPdfSection}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs btp-btn-primary rounded-xl disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  Télécharger le PDF complet
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
              <div className="rounded-xl bg-white/8 border border-white/12 p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[#9BB2C7]">
                  <span>Données &amp; Parties</span>
                  <Building2 className="w-3.5 h-3.5 text-[#FFB15C]" />
                </div>
                <p className="text-base font-display font-extrabold text-white mt-1 tabular-nums">
                  {compiledCompleteReport.projects.length} chantier
                  {compiledCompleteReport.projects.length > 1 ? 's' : ''} ·{' '}
                  {compiledCompleteReport.globalPhysicalProgress}%
                </p>
                <p className="text-[11px] text-[#C2D1E0] mt-0.5">
                  {compiledCompleteReport.parts.length} partie(s) active(s)
                </p>
              </div>

              <div className="rounded-xl bg-white/8 border border-white/12 p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[#9BB2C7]">
                  <span>Budget prévu</span>
                  <Wallet className="w-3.5 h-3.5 text-[#FFB15C]" />
                </div>
                <p className="text-base font-display font-extrabold text-white mt-1 tabular-nums whitespace-nowrap">
                  {formatDisplayXOF(compiledCompleteReport.budgetSummary.plannedBudget)}
                </p>
                <p className="text-[11px] text-[#C2D1E0] mt-0.5 tabular-nums">
                  Conso : {compiledCompleteReport.budgetSummary.consumptionPercent}%
                </p>
              </div>

              <div className="rounded-xl bg-white/8 border border-white/12 p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[#9BB2C7]">
                  <span>Dépenses &amp; Solde</span>
                  <Wallet className="w-3.5 h-3.5 text-emerald-300" />
                </div>
                <p className="text-base font-display font-extrabold text-white mt-1 tabular-nums whitespace-nowrap">
                  {formatDisplayXOF(compiledCompleteReport.budgetSummary.accountedSpent)}
                </p>
                <p className="text-[11px] text-[#C2D1E0] mt-0.5 tabular-nums whitespace-nowrap">
                  Solde : {formatDisplayXOF(compiledCompleteReport.budgetSummary.budgetBalance)}
                </p>
              </div>

              <div className="rounded-xl bg-white/8 border border-white/12 p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[#9BB2C7]">
                  <span>Planning actuel</span>
                  <CalendarRange className="w-3.5 h-3.5 text-[#FFB15C]" />
                </div>
                <p className="text-base font-display font-extrabold text-white mt-1 tabular-nums">
                  {compiledCompleteReport.planningSummary.completedTasks}/
                  {compiledCompleteReport.planningSummary.totalTasks} tâches
                </p>
                <p className="text-[11px] text-[#C2D1E0] mt-0.5 flex items-center gap-1">
                  {compiledCompleteReport.planningSummary.delayedTasks > 0 && (
                    <AlertTriangle className="w-3 h-3 text-[#FFB15C] shrink-0" />
                  )}
                  <span>
                    {compiledCompleteReport.planningSummary.delayedTasks} en retard ·{' '}
                    {compiledCompleteReport.planningSummary.dueSoonTasks} échéance(s)
                  </span>
                </p>
              </div>
            </div>
          </section>

          {/* Graphiques analytiques consolidés (données réelles) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 no-print">
            <ChartCard
              className="lg:col-span-7"
              title="Synthèse budgétaire par chantier"
              subtitle="Comparaison Budget initial vs Dépenses comptabilisées (M FCFA)"
            >
              {analyticsProjectsData.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-sm text-slate-500">
                  Aucun chantier disponible pour ce filtre.
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analyticsProjectsData}
                      margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="nom"
                        tick={{ fontSize: 11, fill: '#203B59' }}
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
                            labelFormatter={(_l, p) =>
                              String(p?.[0]?.payload?.fullName || _l)
                            }
                            valueFormatter={(_v, _n, entry) => {
                              const raw =
                                entry.dataKey === 'budgetM'
                                  ? Number(entry.payload?.rawBudget ?? 0)
                                  : Number(entry.payload?.rawSpent ?? 0);
                              return formatXOF(raw);
                            }}
                          />
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="budgetM" name="Budget" fill="#14243A" radius={[5, 5, 0, 0]} />
                      <Bar dataKey="depenseM" name="Dépensé" fill="#FF8A24" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </ChartCard>

            <ChartCard
              className="lg:col-span-5"
              title="Ventilation des dépenses filtrées"
              subtitle="Période et chantier sélectionnés"
            >
              {analyticsCategoryData.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-sm text-slate-500">
                  Aucune dépense sur la sélection actuelle.
                </div>
              ) : (
                <div className="relative h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={analyticsCategoryData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={82}
                        paddingAngle={3}
                        stroke="#FFFFFF"
                        strokeWidth={2}
                        animationBegin={0}
                        animationDuration={360}
                      >
                        {analyticsCategoryData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<ChartTooltip valueFormatter={(v) => formatXOF(v)} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-10">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Total
                    </span>
                    <span className="text-xs font-display font-extrabold text-[#14243A] tabular-nums mt-0.5 whitespace-nowrap">
                      {formatDisplayXOF(analyticsCatTotal)}
                    </span>
                  </div>
                </div>
              )}
            </ChartCard>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-5 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200 no-print">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Type de rapport
                  </label>
                  <select
                    value={reportType}
                    onChange={(e) => setReportType(e.target.value as ReportKind)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                  >
                    {REPORT_TYPES.map((rt) => (
                      <option key={rt.id} value={rt.id}>
                        {rt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Du</label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Au</label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exporter Excel (CSV)
                </button>
                <button
                  type="button"
                  onClick={handleExportCompletePdf}
                  disabled={!hasSelectedPdfSection}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs btp-btn-navy rounded-xl disabled:opacity-50"
                >
                  <FileDown className="w-3.5 h-3.5 text-[#FFB15C]" />
                  Générer PDF complet
                </button>
              </div>
            </div>

            <div>
              <h3 className="text-base font-display font-bold text-[#14243A] mb-1">
                {REPORT_TYPES.find((r) => r.id === reportType)?.label}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Généré le {formatDateFR(new Date().toISOString().slice(0, 10))} · Devise FCFA / XOF
              </p>
              <div className="overflow-x-auto btp-scroll-light">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F5F7FA] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                      {reportRows.headers.map((h) => (
                        <th key={h} className="py-3 px-3">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {reportRows.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#F5F7FA]/65">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="py-2.5 px-3 text-[#14243A]">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Nouveau Rapport Journalier */}
      <Modal
        open={showNewReportModal}
        onClose={() => setShowNewReportModal(false)}
        title="Saisir un rapport journalier de chantier"
      >
        <form onSubmit={handleCreateReport} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chantier *</label>
              <select
                value={rForm.projectId}
                onChange={(e) => {
                  const pid = e.target.value;
                  const firstPart = orgParts.find((pt) => pt.projectId === pid)?.id || '';
                  setRForm({ ...rForm, projectId: pid, partId: firstPart });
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
                value={rForm.partId}
                onChange={(e) => setRForm({ ...rForm, partId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {orgParts
                  .filter((pt) => pt.projectId === rForm.projectId)
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={rForm.date}
                onChange={(e) => setRForm({ ...rForm, date: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Travaux effectués *
            </label>
            <textarea
              required
              rows={2}
              value={rForm.workDone}
              onChange={(e) => setRForm({ ...rForm, workDone: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Quantités réalisées
              </label>
              <input
                type="text"
                placeholder="Ex. 18 m² carrelage"
                value={rForm.quantitiesSummary}
                onChange={(e) => setRForm({ ...rForm, quantitiesSummary: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Matériaux utilisés
              </label>
              <input
                type="text"
                placeholder="Ex. 15 sacs ciment"
                value={rForm.materialsUsedSummary}
                onChange={(e) => setRForm({ ...rForm, materialsUsedSummary: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ouvriers présents
              </label>
              <input
                type="number"
                min={0}
                value={rForm.workersCount}
                onChange={(e) => setRForm({ ...rForm, workersCount: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Problèmes rencontrés
              </label>
              <input
                type="text"
                value={rForm.issues}
                onChange={(e) => setRForm({ ...rForm, issues: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Retards</label>
              <input
                type="text"
                value={rForm.delays}
                onChange={(e) => setRForm({ ...rForm, delays: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Observations</label>
            <input
              type="text"
              value={rForm.observations}
              onChange={(e) => setRForm({ ...rForm, observations: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowNewReportModal(false)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm btp-btn-primary rounded-xl"
            >
              Publier le rapport
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Export Global Rapport Complet PDF */}
      <Modal
        open={showPdfExportModal}
        onClose={() => setShowPdfExportModal(false)}
        title="Exporter le rapport complet du projet en PDF"
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-5">
          <div className="rounded-xl bg-[#F5F7FA] border border-slate-200 p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#203B59] uppercase tracking-wider text-[10px]">
                Périmètre compilé
              </span>
              <span className="font-semibold text-[#14243A] bg-white border border-slate-200 px-2.5 py-0.5 rounded-lg">
                {compiledCompleteReport.periodLabel}
              </span>
            </div>
            <p className="text-sm font-display font-bold text-[#14243A]">
              {compiledCompleteReport.organizationName} — {compiledCompleteReport.scopeLabel}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
              <div className="bg-white rounded-lg border border-slate-200/80 p-2.5">
                <p className="text-[10px] text-slate-500">Avancement</p>
                <p className="text-sm font-display font-extrabold text-[#14243A] tabular-nums">
                  {compiledCompleteReport.globalPhysicalProgress}%
                </p>
              </div>
              <div className="bg-white rounded-lg border border-slate-200/80 p-2.5">
                <p className="text-[10px] text-slate-500">Budget prévu</p>
                <p className="text-xs font-display font-bold text-[#14243A] tabular-nums whitespace-nowrap">
                  {formatDisplayXOF(compiledCompleteReport.budgetSummary.plannedBudget)}
                </p>
              </div>
              <div className="bg-white rounded-lg border border-slate-200/80 p-2.5">
                <p className="text-[10px] text-slate-500">Comptabilisé</p>
                <p className="text-xs font-display font-bold text-[#14243A] tabular-nums whitespace-nowrap">
                  {formatDisplayXOF(compiledCompleteReport.budgetSummary.accountedSpent)}
                </p>
              </div>
              <div className="bg-white rounded-lg border border-slate-200/80 p-2.5">
                <p className="text-[10px] text-slate-500">Planning</p>
                <p className="text-xs font-display font-bold text-[#14243A] tabular-nums">
                  {compiledCompleteReport.planningSummary.totalTasks} tâches (
                  {compiledCompleteReport.planningSummary.delayedTasks} retard)
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-[#14243A]">
              Sections à inclure dans le document PDF
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 hover:border-[#FF8A24]/60 bg-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={pdfOptions.includeProjectsAndParts}
                  onChange={() => togglePdfOption('includeProjectsAndParts')}
                  className="mt-0.5 rounded border-slate-300 text-[#FF8A24] focus:ring-[#FF8A24]"
                />
                <span className="text-xs">
                  <strong className="block text-[#14243A]">Données clés &amp; Parties</strong>
                  <span className="text-slate-500">
                    {compiledCompleteReport.projects.length} chantier(s),{' '}
                    {compiledCompleteReport.parts.length} partie(s) &amp; avancement
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 hover:border-[#FF8A24]/60 bg-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={pdfOptions.includeBudget}
                  onChange={() => togglePdfOption('includeBudget')}
                  className="mt-0.5 rounded border-slate-300 text-[#FF8A24] focus:ring-[#FF8A24]"
                />
                <span className="text-xs">
                  <strong className="block text-[#14243A]">Budget &amp; Situation financière</strong>
                  <span className="text-slate-500">
                    Engagements, factures, paiements &amp; {compiledCompleteReport.expenses.length} ligne(s)
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 hover:border-[#FF8A24]/60 bg-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={pdfOptions.includePlanning}
                  onChange={() => togglePdfOption('includePlanning')}
                  className="mt-0.5 rounded border-slate-300 text-[#FF8A24] focus:ring-[#FF8A24]"
                />
                <span className="text-xs">
                  <strong className="block text-[#14243A]">Planning actuel &amp; Tâches</strong>
                  <span className="text-slate-500">
                    {compiledCompleteReport.planningSummary.totalTasks} tâches, durées, jalons &amp; retards
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 hover:border-[#FF8A24]/60 bg-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={pdfOptions.includeStockAndReports}
                  onChange={() => togglePdfOption('includeStockAndReports')}
                  className="mt-0.5 rounded border-slate-300 text-[#FF8A24] focus:ring-[#FF8A24]"
                />
                <span className="text-xs">
                  <strong className="block text-[#14243A]">Stocks &amp; Rapports terrain</strong>
                  <span className="text-slate-500">
                    {compiledCompleteReport.lowStockCount} alerte(s) stock &amp;{' '}
                    {compiledCompleteReport.dailyReports.length} rapport(s)
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <p className="text-[11px] text-slate-500">
              Périmètre ajustable via les filtres Chantier, Partie et Dates.
            </p>
            <div className="flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowPdfExportModal(false)}
                className="px-4 py-2 text-xs font-semibold text-[#14243A] border border-slate-300 rounded-xl hover:bg-slate-50"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={handleExportCompletePdf}
                disabled={!hasSelectedPdfSection}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs btp-btn-primary rounded-xl disabled:opacity-50"
              >
                <FileDown className="w-4 h-4" />
                Télécharger le PDF complet
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
