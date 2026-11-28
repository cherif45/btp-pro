import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileDiff,
  GitCommitHorizontal,
  History,
  Plus,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type {
  BtpAppState,
  ChangeRequestStatus,
  ConstructionPart,
  Project,
  ProjectChangeRequest,
  UserRole,
} from '../../types/btp';
import { canApproveProjectChanges } from '../../config/btpConstants';
import { createId, filterByOrganization } from '../../services/repository';
import { formatDateFR, formatXOF } from '../../utils/calculations';
import { addDaysIso } from '../../utils/interconnections';
import { analyzeChangeRequestImpact } from '../../services/niaService';
import { ConfirmDialog, Modal } from '../ui/Modal';
import { StatusLabel } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';

interface ProjectChangesPanelProps {
  state: BtpAppState;
  organizationId: string;
  project: Project;
  parts: ConstructionPart[];
  currentUserName: string;
  currentUserRole: UserRole;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
}

const STATUS_META: Record<
  ChangeRequestStatus,
  { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }
> = {
  proposee: { label: 'Proposée', tone: 'info' },
  en_etude: { label: 'En étude', tone: 'warning' },
  approuvee: { label: 'Approuvée', tone: 'success' },
  refusee: { label: 'Refusée', tone: 'danger' },
  realisee: { label: 'Réalisée', tone: 'success' },
};

const CATEGORIES: ProjectChangeRequest['category'][] = [
  'Ajout de pièce',
  'Modification terrasse/extérieur',
  'Agrandissement',
  'Ajout d’étage',
  'Changement de matériaux',
  'Niveau de finition',
  'Ajout / Suppression de partie',
];

export const ProjectChangesPanel: React.FC<ProjectChangesPanelProps> = ({
  state,
  organizationId,
  project,
  parts,
  currentUserName,
  currentUserRole,
  onUpdateState,
}) => {
  const canApprove = canApproveProjectChanges(currentUserRole);
  const projectChanges = useMemo(
    () =>
      filterByOrganization(state.changeRequests, organizationId).filter(
        (c) => c.projectId === project.id
      ),
    [state.changeRequests, organizationId, project.id]
  );

  const [showNewModal, setShowNewModal] = useState(false);
  const [selectedChange, setSelectedChange] = useState<ProjectChangeRequest | null>(
    projectChanges[0] ?? null
  );
  const [confirmApply, setConfirmApply] = useState<ProjectChangeRequest | null>(null);

  const [form, setForm] = useState({
    title: '',
    description: '',
    partId: parts[0]?.id || '',
    category: CATEGORIES[0],
    justification: '',
    estimatedCostDelta: '1200000',
    estimatedDaysDelta: '7',
    materialsImpactSummary: '',
  });

  const handleCreateChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    const targetPart = parts.find((p) => p.id === form.partId);
    const initialPartBudget = targetPart ? targetPart.plannedBudget : project.initialBudget;
    const costDelta = Number(form.estimatedCostDelta) || 0;
    const daysDelta = Number(form.estimatedDaysDelta) || 0;
    const today = new Date().toISOString().slice(0, 10);

    const niaNote = analyzeChangeRequestImpact(
      {
        title: form.title.trim(),
        category: form.category,
        initialPartBudget,
        estimatedCostDelta: costDelta,
        estimatedDaysDelta: daysDelta,
      },
      project
    );

    const item: ProjectChangeRequest = {
      id: createId('chg'),
      organizationId,
      projectId: project.id,
      partId: form.partId || undefined,
      title: form.title.trim(),
      description: form.description.trim() || 'Demande de modification chantier.',
      category: form.category,
      requestDate: today,
      authorName: currentUserName,
      justification: form.justification.trim() || 'Ajustement souhaité sur chantier.',
      initialPartBudget,
      estimatedCostDelta: costDelta,
      estimatedDaysDelta: daysDelta,
      materialsImpactSummary:
        form.materialsImpactSummary.trim() || 'À chiffrer avec le calculateur matériaux.',
      status: 'proposee',
      versionNumber: 1,
      versionHistory: [
        {
          id: createId('chgh'),
          date: today,
          actorName: currentUserName,
          fromStatus: 'creation',
          toStatus: 'proposee',
          note: 'Demande soumise pour étude (aucun impact automatique appliqué).',
        },
      ],
      niaImpactNote: niaNote,
      appliedToProject: false,
    };

    onUpdateState((prev) => ({
      ...prev,
      changeRequests: [item, ...prev.changeRequests],
      notifications: [
        {
          id: createId('not'),
          organizationId,
          type: 'modification_chantier',
          level: 'info',
          title: `Nouvelle variante : ${item.title}`,
          message: `Impact estimé ${formatXOF(item.estimatedCostDelta)} sur ${project.name} — en attente d’étude.`,
          date: today,
          read: false,
          linkTab: 'projects',
          projectId: project.id,
        },
        ...prev.notifications,
      ],
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'CREATION_VARIANTE_CHANTIER',
          entity: 'ProjectChangeRequest',
          details: `Proposition « ${item.title} » (${formatXOF(costDelta)})`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));

    setSelectedChange(item);
    setShowNewModal(false);
    setForm({
      title: '',
      description: '',
      partId: parts[0]?.id || '',
      category: CATEGORIES[0],
      justification: '',
      estimatedCostDelta: '1200000',
      estimatedDaysDelta: '7',
      materialsImpactSummary: '',
    });
  };

  const handleTransitionStatus = (
    req: ProjectChangeRequest,
    nextStatus: ChangeRequestStatus
  ) => {
    if (!canApprove) return;
    const today = new Date().toISOString().slice(0, 10);
    const updated: ProjectChangeRequest = {
      ...req,
      status: nextStatus,
      versionNumber: req.versionNumber + 1,
      versionHistory: [
        ...req.versionHistory,
        {
          id: createId('chgh'),
          date: today,
          actorName: currentUserName,
          fromStatus: req.status,
          toStatus: nextStatus,
          note: `Statut passé à « ${STATUS_META[nextStatus].label} » par ${currentUserName}.`,
        },
      ],
    };

    onUpdateState((prev) => ({
      ...prev,
      changeRequests: prev.changeRequests.map((c) =>
        c.id === req.id ? updated : c
      ),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'STATUT_VARIANTE_CHANTIER',
          entity: 'ProjectChangeRequest',
          details: `${req.title} : ${req.status} -> ${nextStatus}`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setSelectedChange(updated);
  };

  const handleConfirmApplyToProject = () => {
    if (
      !canApprove ||
      !confirmApply ||
      confirmApply.status !== 'approuvee' ||
      confirmApply.appliedToProject
    ) {
      setConfirmApply(null);
      return;
    }
    const req = confirmApply;
    const today = new Date().toISOString().slice(0, 10);
    const daysDelta = Number(req.estimatedDaysDelta) || 0;
    const impactDetails = `${formatXOF(req.estimatedCostDelta)}${
      daysDelta !== 0 ? ` · délai ${daysDelta > 0 ? '+' : ''}${daysDelta} j` : ''
    }`;

    onUpdateState((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === req.projectId
          ? {
              ...p,
              initialBudget: Math.max(0, p.initialBudget + req.estimatedCostDelta),
              expectedEndDate:
                daysDelta !== 0 ? addDaysIso(p.expectedEndDate, daysDelta) : p.expectedEndDate,
            }
          : p
      ),
      parts: req.partId
        ? prev.parts.map((pt) =>
            pt.id === req.partId
              ? {
                  ...pt,
                  plannedBudget: Math.max(0, pt.plannedBudget + req.estimatedCostDelta),
                  endDate: daysDelta !== 0 ? addDaysIso(pt.endDate, daysDelta) : pt.endDate,
                }
              : pt
          )
        : prev.parts,
      changeRequests: prev.changeRequests.map((c) =>
        c.id === req.id
          ? {
              ...c,
              appliedToProject: true,
              versionNumber: c.versionNumber + 1,
              versionHistory: [
                ...c.versionHistory,
                {
                  id: createId('chgh'),
                  date: today,
                  actorName: currentUserName,
                  fromStatus: c.status,
                  toStatus: c.status,
                  note: `Impact budgétaire et planning (${impactDetails}) appliqué au projet après confirmation explicite.`,
                },
              ],
            }
          : c
      ),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'APPLICATION_VARIANTE_BUDGET',
          entity: 'Project',
          details: `Application approuvée de « ${req.title} » (${impactDetails})`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));

    setConfirmApply(null);
  };

  const active =
    projectChanges.find((c) => c.id === selectedChange?.id) ??
    projectChanges[0] ??
    null;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        <div>
          <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
            <FileDiff className="w-4 h-4 text-[#FF8A24]" />
            Modifications & Variantes de chantier ({projectChanges.length})
          </h3>
          <p className="text-xs text-slate-500">
            Comparatif initial vs variante, traçabilité des versions et validation obligatoire avant impact budgétaire
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewModal(true)}
          className="btp-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-xl whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Proposer une modification
        </button>
      </div>

      {projectChanges.length === 0 ? (
        <EmptyState
          title="Aucune modification enregistrée"
          description="Centralisez ici les demandes d'ajout de pièce, d'étage, de terrasse ou de changement de matériaux sans altérer le budget avant validation."
          actionLabel="+ Proposer une modification"
          onAction={() => setShowNewModal(true)}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Liste des variantes */}
          <div className="lg:col-span-5 space-y-2.5">
            {projectChanges.map((chg) => {
              const meta = STATUS_META[chg.status];
              const isSelected = active?.id === chg.id;
              return (
                <button
                  key={chg.id}
                  type="button"
                  onClick={() => setSelectedChange(chg)}
                  className={`w-full text-left p-4 rounded-2xl border transition-colors ${
                    isSelected
                      ? 'border-[#FF8A24] bg-[#FF8A24]/[0.07]'
                      : 'border-slate-200 bg-white hover:border-[#7892AA]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-[#14243A]">{chg.title}</p>
                    <StatusLabel label={meta.label} tone={meta.tone} />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {chg.category} · v{chg.versionNumber} · {formatDateFR(chg.requestDate)}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-xs font-mono tabular-nums">
                    <span
                      className={
                        chg.estimatedCostDelta >= 0 ? 'text-[#C25400] font-bold' : 'text-emerald-700 font-bold'
                      }
                    >
                      {chg.estimatedCostDelta >= 0 ? '+' : ''}
                      {formatXOF(chg.estimatedCostDelta)}
                    </span>
                    <span className="text-slate-600">
                      {chg.estimatedDaysDelta >= 0 ? '+' : ''}
                      {chg.estimatedDaysDelta} j
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Détail & Comparatif Initial vs Variante */}
          {active && (
            <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <span className="text-[11px] font-medium text-slate-500">
                    {active.category} · Auteur : {active.authorName} · Version {active.versionNumber}
                  </span>
                  <h4 className="text-base font-display font-bold text-[#14243A] mt-0.5">{active.title}</h4>
                  <p className="text-xs text-slate-600 mt-1">{active.description}</p>
                </div>
                <StatusLabel
                  label={STATUS_META[active.status].label}
                  tone={STATUS_META[active.status].tone}
                />
              </div>

              {/* Comparatif Initial vs Variante */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs tabular-nums">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-slate-500 block">Budget initial concerné</span>
                  <span className="font-bold font-mono text-[#14243A]">
                    {formatXOF(active.initialPartBudget)}
                  </span>
                </div>
                <div className="p-3 bg-[#FF8A24]/[0.1] rounded-xl border border-[#FF8A24]/30">
                  <span className="text-[#14243A] font-medium block">Nouveau total si validé</span>
                  <span className="font-bold font-mono text-[#C25400]">
                    {formatXOF(active.initialPartBudget + active.estimatedCostDelta)}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-slate-500 block">Impact délais & matériaux</span>
                  <span className="font-bold font-mono text-[#14243A]">
                    {active.estimatedDaysDelta >= 0 ? '+' : ''}
                    {active.estimatedDaysDelta} jour(s)
                  </span>
                </div>
              </div>

              <div className="text-xs space-y-1.5">
                <p>
                  <strong className="text-[#14243A]">Justification :</strong> {active.justification}
                </p>
                <p>
                  <strong className="text-[#14243A]">Impact matériaux :</strong> {active.materialsImpactSummary}
                </p>
              </div>

              {active.niaImpactNote && (
                <div className="p-3.5 bg-[#14243A] text-slate-100 rounded-xl text-xs leading-relaxed">
                  {active.niaImpactNote}
                </div>
              )}

              {/* Actions Workflow (Rôle autorisé uniquement) */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                {canApprove ? (
                  <>
                    {(active.status === 'proposee' || active.status === 'en_etude') && (
                      <>
                        {active.status === 'proposee' && (
                          <button
                            type="button"
                            onClick={() => handleTransitionStatus(active, 'en_etude')}
                            className="px-3 py-1.5 text-xs font-medium text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
                          >
                            Passer en étude
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleTransitionStatus(active, 'approuvee')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approuver
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTransitionStatus(active, 'refusee')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Refuser
                        </button>
                      </>
                    )}

                    {active.status === 'approuvee' && !active.appliedToProject && (
                      <button
                        type="button"
                        onClick={() => setConfirmApply(active)}
                        className="btp-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs rounded-xl"
                      >
                        <GitCommitHorizontal className="w-3.5 h-3.5" />
                        Appliquer au budget du projet
                      </button>
                    )}

                    {active.status === 'approuvee' && (
                      <button
                        type="button"
                        onClick={() => handleTransitionStatus(active, 'realisee')}
                        className="px-3 py-1.5 text-xs font-medium text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        Marquer réalisée
                      </button>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                    Validation réservée à l’administrateur, gestionnaire ou propriétaire.
                  </p>
                )}

                {active.appliedToProject && (
                  <span className="text-xs font-semibold text-emerald-700">
                    Impact budgétaire déjà intégré au projet.
                  </span>
                )}
              </div>

              {/* Historique immuable des versions */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-slate-500" />
                  Historique des versions
                </p>
                <div className="space-y-1.5">
                  {active.versionHistory.map((h) => (
                    <div
                      key={h.id}
                      className="text-[11px] bg-slate-50 border border-slate-200 rounded px-3 py-1.5 flex items-center justify-between gap-2"
                    >
                      <span>
                        <strong>{h.actorName}</strong> : {h.note}
                      </span>
                      <span className="font-mono text-slate-500 shrink-0">
                        {formatDateFR(h.date)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Nouvelle Variante */}
      <Modal
        open={showNewModal}
        onClose={() => setShowNewModal(false)}
        title="Proposer une modification / variante de chantier"
        subtitle="Aucune modification budgétaire n’est appliquée sans approbation explicite."
      >
        <form onSubmit={handleCreateChange} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Titre de la modification *
            </label>
            <input
              type="text"
              required
              placeholder="Ex. Ajout auvent garage ou surélévation R+2..."
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Catégorie
              </label>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm({
                    ...form,
                    category: e.target.value as ProjectChangeRequest['category'],
                  })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Partie concernée
              </label>
              <select
                value={form.partId}
                onChange={(e) => setForm({ ...form, partId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Ensemble du projet</option>
                {parts.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Description & justification
            </label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Écart coût estimé (FCFA, +/-)
              </label>
              <input
                type="number"
                value={form.estimatedCostDelta}
                onChange={(e) =>
                  setForm({ ...form, estimatedCostDelta: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Impact délai (jours, +/-)
              </label>
              <input
                type="number"
                value={form.estimatedDaysDelta}
                onChange={(e) =>
                  setForm({ ...form, estimatedDaysDelta: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Impact matériaux estimé
            </label>
            <input
              type="text"
              placeholder="Ex. +25 sacs ciment, +150 parpaings..."
              value={form.materialsImpactSummary}
              onChange={(e) =>
                setForm({ ...form, materialsImpactSummary: e.target.value })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowNewModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
            >
              Soumettre la variante
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmApply)}
        onClose={() => setConfirmApply(null)}
        onConfirm={handleConfirmApplyToProject}
        title="Appliquer cette modification approuvée au projet ?"
        message={`Le budget du projet et de la partie concernée sera ajusté de ${confirmApply ? formatXOF(confirmApply.estimatedCostDelta) : ''}${confirmApply && confirmApply.estimatedDaysDelta !== 0 ? ` et l’échéance décalée de ${confirmApply.estimatedDaysDelta > 0 ? '+' : ''}${confirmApply.estimatedDaysDelta} jour(s)` : ''}. Cette action est journalisée dans l'audit.`}
        confirmLabel="Confirmer l'application"
      />
    </div>
  );
};
