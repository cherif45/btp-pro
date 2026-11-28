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
  CheckCircle2,
  ClipboardCheck,
  HardHat,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import type {
  BtpAppState,
  PpeAssignmentRecord,
  QualityCheckRecord,
  QualityCheckStatus,
  QualityLotType,
  SafetyIncidentRecord,
} from '../types/btp';
import { QUALITY_LOT_TEMPLATES } from '../config/btpConstants';
import { createId, filterByOrganization } from '../services/repository';
import { formatDateFR } from '../utils/calculations';
import { Modal } from '../components/ui/Modal';
import { StatusLabel } from '../components/ui/StatusBadge';
import { EmptyState } from '../components/ui/EmptyState';
import { ChartCard, KpiCard, SegmentedTabs } from '../components/ui/PremiumCard';
import { ChartTooltip } from '../components/ui/ChartTooltip';
import { AnimatedNumber } from '../components/ui/AnimatedNumber';

interface QualitySafetyPageProps {
  state: BtpAppState;
  organizationId: string;
  currentUserName: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
}

const QUALITY_LOTS = Object.keys(QUALITY_LOT_TEMPLATES) as QualityLotType[];

const STATUS_BADGE: Record<
  QualityCheckStatus,
  { label: string; tone: 'success' | 'danger' | 'warning' }
> = {
  conforme: { label: 'Conforme', tone: 'success' },
  non_conforme: { label: 'Non conforme', tone: 'danger' },
  a_verifier: { label: 'À vérifier', tone: 'warning' },
};

export const QualitySafetyPage: React.FC<QualitySafetyPageProps> = ({
  state,
  organizationId,
  currentUserName,
  onUpdateState,
}) => {
  const [subTab, setSubTab] = useState<'quality' | 'safety'>('quality');
  const [projectFilter, setProjectFilter] = useState<string>('all');

  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const orgParts = useMemo(
    () => filterByOrganization(state.parts, organizationId),
    [state.parts, organizationId]
  );
  const orgWorkers = useMemo(
    () => filterByOrganization(state.workers, organizationId),
    [state.workers, organizationId]
  );
  const orgQuality = useMemo(
    () =>
      filterByOrganization(state.qualityChecks, organizationId).filter(
        (q) => projectFilter === 'all' || q.projectId === projectFilter
      ),
    [state.qualityChecks, organizationId, projectFilter]
  );
  const orgIncidents = useMemo(
    () =>
      filterByOrganization(state.safetyIncidents, organizationId).filter(
        (i) => projectFilter === 'all' || i.projectId === projectFilter
      ),
    [state.safetyIncidents, organizationId, projectFilter]
  );
  const orgPpe = useMemo(
    () =>
      filterByOrganization(state.ppeAssignments, organizationId).filter(
        (p) => projectFilter === 'all' || !p.projectId || p.projectId === projectFilter
      ),
    [state.ppeAssignments, organizationId, projectFilter]
  );

  const qhseMetrics = useMemo(() => {
    const conformeCount = orgQuality.filter((q) => q.overallStatus === 'conforme').length;
    const nonConformeCount = orgQuality.filter((q) => q.overallStatus === 'non_conforme').length;
    const toVerifyCount = orgQuality.filter((q) => q.overallStatus === 'a_verifier').length;
    const conformityRate =
      orgQuality.length > 0 ? Math.round((conformeCount / orgQuality.length) * 100) : 0;
    const openIncidents = orgIncidents.filter((i) => i.status !== 'cloture').length;
    const ppeGood = orgPpe.filter((p) => p.condition === 'bon').length;

    return {
      conformeCount,
      nonConformeCount,
      toVerifyCount,
      conformityRate,
      openIncidents,
      ppeGood,
    };
  }, [orgQuality, orgIncidents, orgPpe]);

  const qualityChartData = useMemo(
    () =>
      [
        { name: 'Conforme', value: qhseMetrics.conformeCount, color: '#14243A' },
        { name: 'À vérifier', value: qhseMetrics.toVerifyCount, color: '#FF8A24' },
        { name: 'Non conforme', value: qhseMetrics.nonConformeCount, color: '#DC2626' },
      ].filter((d) => d.value > 0),
    [qhseMetrics]
  );

  const safetyChartData = useMemo(() => {
    const levels: { key: SafetyIncidentRecord['severity']; label: string }[] = [
      { key: 'mineur', label: 'Mineur' },
      { key: 'modere', label: 'Modéré' },
      { key: 'grave', label: 'Grave' },
    ];
    return levels.map((lvl) => ({
      gravite: lvl.label,
      ouverts: orgIncidents.filter((i) => i.severity === lvl.key && i.status !== 'cloture').length,
      clotures: orgIncidents.filter((i) => i.severity === lvl.key && i.status === 'cloture').length,
    }));
  }, [orgIncidents]);

  // Modals
  const [showQcModal, setShowQcModal] = useState(false);
  const [showIncidentModal, setShowIncidentModal] = useState(false);
  const [showPpeModal, setShowPpeModal] = useState(false);

  const [qcForm, setQcForm] = useState({
    projectId: orgProjects[0]?.id || '',
    partId: '',
    lot: 'Fondations' as QualityLotType,
    overallStatus: 'conforme' as QualityCheckStatus,
    reserves: '',
    correctiveAction: '',
    engineerValidatedBy: '',
    customChecklistPoint: '',
  });

  const [incForm, setIncForm] = useState({
    projectId: orgProjects[0]?.id || '',
    type: 'risque_signale' as SafetyIncidentRecord['type'],
    severity: 'modere' as SafetyIncidentRecord['severity'],
    location: '',
    description: '',
    personsInvolved: '',
    correctiveAction: '',
  });

  const [ppeForm, setPpeForm] = useState({
    workerId: orgWorkers[0]?.id || '',
    projectId: orgProjects[0]?.id || '',
    equipmentName: 'Casque chantier + Chaussures S3 + Gilet haute visibilité',
    quantity: '1',
    renewalDate: '2027-05-01',
    condition: 'bon' as PpeAssignmentRecord['condition'],
  });

  const handleCreateQualityCheck = (e: React.FormEvent) => {
    e.preventDefault();
    const tpl = QUALITY_LOT_TEMPLATES[qcForm.lot];
    const today = new Date().toISOString().slice(0, 10);
    const points = [...tpl.checks];
    if (qcForm.customChecklistPoint.trim()) {
      points.push(qcForm.customChecklistPoint.trim());
    }

    const record: QualityCheckRecord = {
      id: createId('qc'),
      organizationId,
      projectId: qcForm.projectId || orgProjects[0]?.id || '',
      partId: qcForm.partId || undefined,
      lot: qcForm.lot,
      date: today,
      inspectorName: currentUserName,
      overallStatus: qcForm.overallStatus,
      items: points.map((label) => ({
        id: createId('qci'),
        label,
        result: qcForm.overallStatus,
        comment: '',
      })),
      reserves: qcForm.reserves.trim() || 'RAS',
      correctiveAction: qcForm.correctiveAction.trim() || 'Suivi standard',
      structuralRequiresEngineer: tpl.structuralRequiresEngineer,
      engineerValidatedBy: qcForm.engineerValidatedBy.trim() || undefined,
      validationHistory: [
        {
          id: createId('qvh'),
          date: today,
          actorName: currentUserName,
          status: qcForm.overallStatus,
          note: `Inspection lot ${qcForm.lot} enregistrée.`,
        },
      ],
    };

    onUpdateState((prev) => ({
      ...prev,
      qualityChecks: [record, ...prev.qualityChecks],
      notifications:
        record.overallStatus === 'non_conforme'
          ? [
              {
                id: createId('not'),
                organizationId,
                type: 'qualite_reserve',
                level: 'urgent',
                title: `Réserve qualité : lot ${record.lot}`,
                message: record.reserves,
                date: today,
                read: false,
                linkTab: 'quality_safety',
                projectId: record.projectId,
              },
              ...prev.notifications,
            ]
          : prev.notifications,
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'CONTROLE_QUALITE',
          entity: 'QualityCheckRecord',
          details: `Lot ${record.lot} (${record.overallStatus})`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));

    setShowQcModal(false);
  };

  const handleUpdateQualityItem = (
    qcId: string,
    itemId: string,
    nextResult: QualityCheckStatus
  ) => {
    const today = new Date().toISOString().slice(0, 10);
    onUpdateState((prev) => ({
      ...prev,
      qualityChecks: prev.qualityChecks.map((q) => {
        if (q.id !== qcId) return q;
        const nextItems = q.items.map((it) =>
          it.id === itemId ? { ...it, result: nextResult } : it
        );
        const hasNonConf = nextItems.some((it) => it.result === 'non_conforme');
        const hasPending = nextItems.some((it) => it.result === 'a_verifier');
        const overallStatus: QualityCheckStatus = hasNonConf
          ? 'non_conforme'
          : hasPending
            ? 'a_verifier'
            : 'conforme';
        return {
          ...q,
          items: nextItems,
          overallStatus,
          validationHistory: [
            ...q.validationHistory,
            {
              id: createId('qvh'),
              date: today,
              actorName: currentUserName,
              status: overallStatus,
              note: `Point de contrôle mis à jour (${nextResult}).`,
            },
          ],
        };
      }),
    }));
  };

  const handleCreateIncident = (e: React.FormEvent) => {
    e.preventDefault();
    if (!incForm.description.trim()) return;
    const today = new Date().toISOString().slice(0, 10);
    const inc: SafetyIncidentRecord = {
      id: createId('saf'),
      organizationId,
      projectId: incForm.projectId || orgProjects[0]?.id || '',
      date: today,
      location: incForm.location.trim() || 'Zone chantier principale',
      type: incForm.type,
      severity: incForm.severity,
      status: 'ouvert',
      description: incForm.description.trim(),
      personsInvolved: incForm.personsInvolved.trim() || 'Non précisé',
      correctiveAction:
        incForm.correctiveAction.trim() || 'Sécurisation immédiate et briefing équipe.',
      reportedBy: currentUserName,
    };

    onUpdateState((prev) => ({
      ...prev,
      safetyIncidents: [inc, ...prev.safetyIncidents],
      notifications: [
        {
          id: createId('not'),
          organizationId,
          type: 'securite_incident',
          level: inc.severity === 'grave' ? 'urgent' : 'attention',
          title: `Sécurité chantier (${inc.severity}) : ${inc.location}`,
          message: inc.description,
          date: today,
          read: false,
          linkTab: 'quality_safety',
          projectId: inc.projectId,
        },
        ...prev.notifications,
      ],
    }));

    setIncForm({
      projectId: orgProjects[0]?.id || '',
      type: 'risque_signale',
      severity: 'modere',
      location: '',
      description: '',
      personsInvolved: '',
      correctiveAction: '',
    });
    setShowIncidentModal(false);
  };

  const handleCloseIncident = (incId: string) => {
    onUpdateState((prev) => ({
      ...prev,
      safetyIncidents: prev.safetyIncidents.map((i) =>
        i.id === incId ? { ...i, status: 'cloture' } : i
      ),
    }));
  };

  const handleAssignPpe = (e: React.FormEvent) => {
    e.preventDefault();
    const worker = orgWorkers.find((w) => w.id === ppeForm.workerId);
    if (!worker) return;
    const rec: PpeAssignmentRecord = {
      id: createId('ppe'),
      organizationId,
      projectId: ppeForm.projectId || undefined,
      workerId: worker.id,
      workerName: worker.name,
      equipmentName: ppeForm.equipmentName.trim() || 'Kit EPI complet',
      quantity: Math.max(1, Number(ppeForm.quantity) || 1),
      assignedDate: new Date().toISOString().slice(0, 10),
      renewalDate: ppeForm.renewalDate,
      condition: ppeForm.condition,
    };

    onUpdateState((prev) => ({
      ...prev,
      ppeAssignments: [rec, ...prev.ppeAssignments],
    }));
    setShowPpeModal(false);
  };

  return (
    <div className="space-y-6">
      {/* KPIs QHSE */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Taux de conformité"
          accent="navy"
          icon={<ClipboardCheck className="w-4 h-4" />}
          value={<AnimatedNumber value={qhseMetrics.conformityRate} formatter={(v) => `${Math.round(v)}%`} />}
          sublabel={`${qhseMetrics.conformeCount} / ${orgQuality.length} fiches conformes`}
        />
        <KpiCard
          label="Réserves / Non-conformes"
          accent={qhseMetrics.nonConformeCount > 0 ? 'danger' : 'steel'}
          icon={<AlertTriangle className="w-4 h-4" />}
          value={<AnimatedNumber value={qhseMetrics.nonConformeCount + qhseMetrics.toVerifyCount} />}
          sublabel={`${qhseMetrics.nonConformeCount} non conforme(s) · ${qhseMetrics.toVerifyCount} à vérifier`}
        />
        <KpiCard
          label="Incidents sécurité ouverts"
          accent={qhseMetrics.openIncidents > 0 ? 'orange' : 'success'}
          icon={<ShieldAlert className="w-4 h-4" />}
          value={<AnimatedNumber value={qhseMetrics.openIncidents} />}
          sublabel={`${orgIncidents.length} événement(s) au registre`}
        />
        <KpiCard
          label="Équipements EPI actifs"
          accent="steel"
          icon={<HardHat className="w-4 h-4" />}
          value={<AnimatedNumber value={orgPpe.length} />}
          sublabel={`${qhseMetrics.ppeGood} lot(s) en bon état`}
        />
      </div>

      {/* Graphiques QHSE (données réelles) */}
      {(qualityChartData.length > 0 || orgIncidents.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ChartCard
            title="Statut des contrôles qualité"
            subtitle="Répartition des fiches par verdict technique"
          >
            {qualityChartData.length === 0 ? (
              <div className="h-52 flex items-center justify-center text-sm text-slate-500">
                Aucune fiche qualité sur ce chantier.
              </div>
            ) : (
              <div className="relative h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={qualityChartData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={3}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                    >
                      {qualityChartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={
                        <ChartTooltip
                          valueFormatter={(v) => `${v} fiche${v > 1 ? 's' : ''}`}
                        />
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Conformité
                  </span>
                  <span className="text-base font-display font-extrabold text-[#14243A] tabular-nums">
                    {qhseMetrics.conformityRate}%
                  </span>
                </div>
              </div>
            )}
          </ChartCard>

          <ChartCard
            title="Incidents sécurité par gravité"
            subtitle="Suivi Ouverts vs Clôturés"
          >
            {orgIncidents.length === 0 ? (
              <div className="h-52 flex items-center justify-center text-sm text-slate-500">
                Aucun incident signalé sur ce périmètre.
              </div>
            ) : (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={safetyChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="gravite" tick={{ fontSize: 11, fill: '#203B59' }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#7892AA' }} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: 'rgba(20, 36, 58, 0.04)' }} content={<ChartTooltip />} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="ouverts" name="Ouverts" fill="#FF8A24" radius={[5, 5, 0, 0]} />
                    <Bar dataKey="clotures" name="Clôturés" fill="#14243A" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </ChartCard>
        </div>
      )}

      {/* Barre d'outils */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
        <SegmentedTabs
          layoutId="qhse-subtab"
          value={subTab}
          onChange={setSubTab}
          options={[
            { id: 'quality', label: `Contrôle Qualité (${orgQuality.length})` },
            { id: 'safety', label: `Sécurité & EPI (${orgIncidents.length})` },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filtrer par projet"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white text-[#14243A]"
          >
            <option value="all">Tous les chantiers</option>
            {orgProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {subTab === 'quality' ? (
            <button
              type="button"
              onClick={() => setShowQcModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs btp-btn-primary rounded-xl whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Nouveau contrôle qualité
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPpeModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Attribuer EPI
              </button>
              <button
                type="button"
                onClick={() => setShowIncidentModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs btp-btn-primary rounded-xl whitespace-nowrap"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Signaler incident / risque
              </button>
            </div>
          )}
        </div>
      </div>

      {subTab === 'quality' ? (
        orgQuality.length === 0 ? (
          <EmptyState
            title="Aucun contrôle qualité enregistré"
            description="Créez des fiches de contrôle personnalisables sur les 13 corps d'état BTP avec suivi des réserves et validation ingénieur."
            actionLabel="+ Nouveau contrôle qualité"
            onAction={() => setShowQcModal(true)}
          />
        ) : (
          <div className="space-y-4">
            {orgQuality.map((qc) => {
              const proj = orgProjects.find((p) => p.id === qc.projectId);
              const badge = STATUS_BADGE[qc.overallStatus];
              return (
                <div
                  key={qc.id}
                  className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-500">
                        {proj?.name} · Contrôlé par {qc.inspectorName} le {formatDateFR(qc.date)}
                      </p>
                      <h3 className="text-base font-display font-bold text-[#14243A] mt-0.5">
                        Lot : {qc.lot}
                      </h3>
                    </div>
                    <StatusLabel label={badge.label} tone={badge.tone} />
                  </div>

                  {qc.structuralRequiresEngineer && !qc.engineerValidatedBy && (
                    <div className="flex items-center gap-2 px-3 py-2.5 bg-[#FF8A24]/14 border border-[#FF8A24]/45 rounded-xl text-xs text-[#14243A]">
                      <AlertTriangle className="w-4 h-4 text-[#C25400] shrink-0" />
                      <span>
                        <strong>Lot structurel :</strong> une validation finale par un ingénieur génie civil ou bureau de contrôle est requise.
                      </span>
                    </div>
                  )}

                  {qc.engineerValidatedBy && (
                    <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      Visa ingénieur enregistré : {qc.engineerValidatedBy}
                    </p>
                  )}

                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {qc.items.map((item) => (
                      <div
                        key={item.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#F5F7FA]/60"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[#14243A]">{item.label}</p>
                          {item.comment && (
                            <p className="text-slate-500 mt-0.5">{item.comment}</p>
                          )}
                        </div>
                        <select
                          aria-label={`Statut ${item.label}`}
                          value={item.result}
                          onChange={(e) =>
                            handleUpdateQualityItem(
                              qc.id,
                              item.id,
                              e.target.value as QualityCheckStatus
                            )
                          }
                          className="px-2.5 py-1 border border-slate-300 rounded-lg bg-white text-xs font-medium text-[#14243A]"
                        >
                          <option value="conforme">Conforme</option>
                          <option value="a_verifier">À vérifier</option>
                          <option value="non_conforme">Non conforme</option>
                        </select>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#F5F7FA] p-3.5 rounded-xl">
                    <p>
                      <strong className="text-[#14243A]">Réserves :</strong> {qc.reserves}
                    </p>
                    <p>
                      <strong className="text-[#14243A]">Actions correctives :</strong> {qc.correctiveAction}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Registre incidents & risques */}
          <div className="lg:col-span-7 space-y-3">
            <h3 className="text-sm font-display font-bold text-[#14243A]">
              Registre incidents, accidents & contrôles sécurité ({orgIncidents.length})
            </h3>
            {orgIncidents.length === 0 ? (
              <EmptyState
                title="Aucun incident ou risque signalé"
                description="Enregistrez vos rondes de sécurité, risques détectés et mesures correctives."
                actionLabel="+ Signaler"
                onAction={() => setShowIncidentModal(true)}
              />
            ) : (
              orgIncidents.map((inc) => {
                const proj = orgProjects.find((p) => p.id === inc.projectId);
                return (
                  <div
                    key={inc.id}
                    className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-2.5 text-xs shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-slate-500">
                          {proj?.name} · {inc.location} · {formatDateFR(inc.date)}
                        </p>
                        <p className="text-sm font-display font-bold text-[#14243A] mt-0.5">
                          {inc.description}
                        </p>
                      </div>
                      <StatusLabel
                        label={
                          inc.status === 'cloture'
                            ? 'Clôturé'
                            : inc.severity === 'grave'
                              ? 'Grave (Ouvert)'
                              : 'Ouvert'
                        }
                        tone={
                          inc.status === 'cloture'
                            ? 'success'
                            : inc.severity === 'grave'
                              ? 'danger'
                              : 'warning'
                        }
                      />
                    </div>
                    <p className="text-slate-600">
                      <strong>Personnes :</strong> {inc.personsInvolved} · <strong>Déclarant :</strong>{' '}
                      {inc.reportedBy}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                      <span className="text-slate-700">
                        <strong>Mesure corrective :</strong> {inc.correctiveAction}
                      </span>
                      {inc.status !== 'cloture' && (
                        <button
                          type="button"
                          onClick={() => handleCloseIncident(inc.id)}
                          className="px-2.5 py-1 font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                        >
                          Clôturer action
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Suivi EPI */}
          <div className="lg:col-span-5 space-y-3">
            <h3 className="text-sm font-display font-bold text-[#14243A]">
              Équipements de Protection Individuelle — EPI ({orgPpe.length})
            </h3>
            <div className="bg-white border border-slate-200/90 rounded-2xl divide-y divide-slate-100 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
              {orgPpe.length === 0 ? (
                <p className="p-5 text-xs text-slate-500 text-center">
                  Aucune attribution EPI enregistrée.
                </p>
              ) : (
                orgPpe.map((ppe) => (
                  <div key={ppe.id} className="p-4 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#14243A]">{ppe.workerName}</span>
                      <StatusLabel
                        label={
                          ppe.condition === 'bon'
                            ? 'Bon état'
                            : ppe.condition === 'a_remplacer'
                              ? 'À remplacer'
                              : 'Perdu'
                        }
                        tone={
                          ppe.condition === 'bon'
                            ? 'success'
                            : ppe.condition === 'a_remplacer'
                              ? 'warning'
                              : 'danger'
                        }
                      />
                    </div>
                    <p className="text-slate-700">
                      {ppe.equipmentName} (Qté : {ppe.quantity})
                    </p>
                    <p className="text-slate-500 font-mono">
                      Remis le {formatDateFR(ppe.assignedDate)} · Renouvellement :{' '}
                      {formatDateFR(ppe.renewalDate)}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Contrôle Qualité */}
      <Modal
        open={showQcModal}
        onClose={() => setShowQcModal(false)}
        title="Nouvelle fiche de contrôle qualité"
      >
        <form onSubmit={handleCreateQualityCheck} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chantier</label>
              <select
                value={qcForm.projectId}
                onChange={(e) => setQcForm({ ...qcForm, projectId: e.target.value })}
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
              <label className="block text-xs font-medium text-slate-700 mb-1">Corps d’état</label>
              <select
                value={qcForm.lot}
                onChange={(e) =>
                  setQcForm({ ...qcForm, lot: e.target.value as QualityLotType })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {QUALITY_LOTS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Statut initial
              </label>
              <select
                value={qcForm.overallStatus}
                onChange={(e) =>
                  setQcForm({
                    ...qcForm,
                    overallStatus: e.target.value as QualityCheckStatus,
                  })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                <option value="conforme">Conforme</option>
                <option value="a_verifier">À vérifier</option>
                <option value="non_conforme">Non conforme</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Partie (optionnel)
              </label>
              <select
                value={qcForm.partId}
                onChange={(e) => setQcForm({ ...qcForm, partId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                <option value="">Tout le chantier</option>
                {orgParts
                  .filter((pt) => pt.projectId === qcForm.projectId)
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Point de contrôle personnalisé (optionnel)
            </label>
            <input
              type="text"
              placeholder="Ex. Contrôle épaisseur enrobage 3 cm..."
              value={qcForm.customChecklistPoint}
              onChange={(e) =>
                setQcForm({ ...qcForm, customChecklistPoint: e.target.value })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Réserves & actions correctives
            </label>
            <textarea
              rows={2}
              value={qcForm.reserves}
              onChange={(e) => setQcForm({ ...qcForm, reserves: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Visa ingénieur / bureau de contrôle (si lot structurel)
            </label>
            <input
              type="text"
              placeholder="Ex. Ing. M. Diouf — Bureau Veritas"
              value={qcForm.engineerValidatedBy}
              onChange={(e) =>
                setQcForm({ ...qcForm, engineerValidatedBy: e.target.value })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowQcModal(false)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm btp-btn-primary rounded-xl"
            >
              Enregistrer la fiche
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Incident / Risque */}
      <Modal
        open={showIncidentModal}
        onClose={() => setShowIncidentModal(false)}
        title="Signaler un incident, risque ou contrôle sécurité"
      >
        <form onSubmit={handleCreateIncident} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chantier</label>
              <select
                value={incForm.projectId}
                onChange={(e) => setIncForm({ ...incForm, projectId: e.target.value })}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white"
              >
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nature</label>
              <select
                value={incForm.type}
                onChange={(e) =>
                  setIncForm({
                    ...incForm,
                    type: e.target.value as SafetyIncidentRecord['type'],
                  })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white"
              >
                <option value="risque_signale">Risque signalé</option>
                <option value="incident">Incident</option>
                <option value="accident">Accident</option>
                <option value="controle_securite">Contrôle sécurité</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Gravité</label>
              <select
                value={incForm.severity}
                onChange={(e) =>
                  setIncForm({
                    ...incForm,
                    severity: e.target.value as SafetyIncidentRecord['severity'],
                  })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white"
              >
                <option value="mineur">Mineur</option>
                <option value="modere">Modéré</option>
                <option value="grave">Grave (alerte urgente)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Lieu précis sur chantier
            </label>
            <input
              type="text"
              placeholder="Ex. Échafaudage façade Est R+2"
              value={incForm.location}
              onChange={(e) => setIncForm({ ...incForm, location: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
            <textarea
              rows={2}
              required
              value={incForm.description}
              onChange={(e) => setIncForm({ ...incForm, description: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Mesure corrective immédiate
            </label>
            <input
              type="text"
              value={incForm.correctiveAction}
              onChange={(e) =>
                setIncForm({ ...incForm, correctiveAction: e.target.value })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowIncidentModal(false)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm btp-btn-primary rounded-xl"
            >
              Enregistrer et alerter
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Attribution EPI */}
      <Modal
        open={showPpeModal}
        onClose={() => setShowPpeModal(false)}
        title="Attribuer des équipements EPI"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAssignPpe} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Ouvrier</label>
            <select
              value={ppeForm.workerId}
              onChange={(e) => setPpeForm({ ...ppeForm, workerId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              {orgWorkers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.role})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Équipement EPI</label>
            <input
              type="text"
              required
              value={ppeForm.equipmentName}
              onChange={(e) => setPpeForm({ ...ppeForm, equipmentName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantité</label>
              <input
                type="number"
                min={1}
                value={ppeForm.quantity}
                onChange={(e) => setPpeForm({ ...ppeForm, quantity: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Prochain renouvellement
              </label>
              <input
                type="date"
                value={ppeForm.renewalDate}
                onChange={(e) => setPpeForm({ ...ppeForm, renewalDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowPpeModal(false)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm btp-btn-navy rounded-xl"
            >
              Enregistrer remise EPI
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
