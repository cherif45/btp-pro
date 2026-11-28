import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellPlus,
  CheckCircle2,
  Plus,
  Wrench,
} from 'lucide-react';
import type {
  BtpAppState,
  MaintenanceEquipment,
  MaintenanceIntervention,
} from '../types/btp';
import { createId, filterByOrganization } from '../services/repository';
import { formatDateFR, formatXOF } from '../utils/calculations';
import { addDaysIso, todayIsoDate } from '../utils/interconnections';
import { Modal } from '../components/ui/Modal';
import { StatusLabel } from '../components/ui/StatusBadge';
import { EmptyState } from '../components/ui/EmptyState';

interface MaintenancePageProps {
  state: BtpAppState;
  organizationId: string;
  currentUserName: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
}

export const MaintenancePage: React.FC<MaintenancePageProps> = ({
  state,
  organizationId,
  currentUserName,
  onUpdateState,
}) => {
  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const deliveredFirst = useMemo(
    () =>
      [...orgProjects].sort((a, b) =>
        a.status === 'termine' && b.status !== 'termine' ? -1 : 1
      ),
    [orgProjects]
  );

  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    deliveredFirst[0]?.id || 'all'
  );
  const [showEqModal, setShowEqModal] = useState(false);
  const [showIntModal, setShowIntModal] = useState(false);
  const [notifFeedback, setNotifFeedback] = useState('');

  const orgEquipments = useMemo(
    () =>
      filterByOrganization(state.maintenanceEquipments, organizationId).filter(
        (e) => selectedProjectId === 'all' || e.projectId === selectedProjectId
      ),
    [state.maintenanceEquipments, organizationId, selectedProjectId]
  );
  const orgInterventions = useMemo(
    () =>
      filterByOrganization(state.maintenanceInterventions, organizationId).filter(
        (i) => selectedProjectId === 'all' || i.projectId === selectedProjectId
      ),
    [state.maintenanceInterventions, organizationId, selectedProjectId]
  );

  const today = todayIsoDate();
  const plus30 = addDaysIso(today, 30);

  const dueEquipments = orgEquipments.filter(
    (e) => e.status === 'a_reviser' || e.nextMaintenanceDate <= plus30
  );

  const [eqForm, setEqForm] = useState(() => ({
    projectId: deliveredFirst[0]?.id || '',
    name: '',
    category: 'Plomberie & Hydraulique',
    brandModel: '',
    installedAt: today,
    warrantyEndDate: addDaysIso(today, 730),
    nextMaintenanceDate: addDaysIso(today, 180),
    maintenanceFrequencyMonths: '6',
    providerName: '',
    providerPhone: '',
    notes: '',
  }));

  const [intForm, setIntForm] = useState({
    projectId: deliveredFirst[0]?.id || '',
    equipmentId: orgEquipments[0]?.id || '',
    title: '',
    type: 'preventif' as MaintenanceIntervention['type'],
    date: today,
    providerName: '',
    costXOF: '35000',
    status: 'realisee' as MaintenanceIntervention['status'],
    notes: '',
  });

  const handleCreateEquipment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eqForm.name.trim()) return;
    const eq: MaintenanceEquipment = {
      id: createId('meq'),
      organizationId,
      projectId: eqForm.projectId || orgProjects[0]?.id || '',
      name: eqForm.name.trim(),
      category: eqForm.category,
      brandModel: eqForm.brandModel.trim() || 'Standard',
      installedAt: eqForm.installedAt,
      warrantyEndDate: eqForm.warrantyEndDate,
      nextMaintenanceDate: eqForm.nextMaintenanceDate,
      maintenanceFrequencyMonths: Math.max(
        1,
        Number(eqForm.maintenanceFrequencyMonths) || 6
      ),
      providerName: eqForm.providerName.trim() || 'Prestataire local',
      providerPhone: eqForm.providerPhone.trim() || '+221 77 000 00 00',
      status: 'actif',
      notes: eqForm.notes.trim(),
    };

    onUpdateState((prev) => ({
      ...prev,
      maintenanceEquipments: [eq, ...prev.maintenanceEquipments],
    }));
    setEqForm({ ...eqForm, name: '', brandModel: '', notes: '' });
    setShowEqModal(false);
  };

  const handleCreateIntervention = (e: React.FormEvent) => {
    e.preventDefault();
    if (!intForm.title.trim()) return;
    const item: MaintenanceIntervention = {
      id: createId('mint'),
      organizationId,
      projectId: intForm.projectId || orgProjects[0]?.id || '',
      equipmentId: intForm.equipmentId || undefined,
      title: intForm.title.trim(),
      type: intForm.type,
      date: intForm.date,
      providerName: intForm.providerName.trim() || currentUserName,
      costXOF: Math.max(0, Number(intForm.costXOF) || 0),
      status: intForm.status,
      notes: intForm.notes.trim(),
    };

    onUpdateState((prev) => ({
      ...prev,
      maintenanceInterventions: [item, ...prev.maintenanceInterventions],
      maintenanceEquipments: item.equipmentId
        ? prev.maintenanceEquipments.map((eq) =>
            eq.id === item.equipmentId && item.status === 'realisee'
              ? { ...eq, status: 'actif' }
              : eq
          )
        : prev.maintenanceEquipments,
    }));
    setIntForm({ ...intForm, title: '', notes: '' });
    setShowIntModal(false);
  };

  const handleGenerateMaintenanceReminders = () => {
    if (dueEquipments.length === 0) return;
    const isAlreadyNotified = (
      notifs: BtpAppState['notifications'],
      eq: MaintenanceEquipment
    ) =>
      notifs.some(
        (n) =>
          n.organizationId === organizationId &&
          n.type === 'maintenance_echeance' &&
          !n.read &&
          n.projectId === eq.projectId &&
          n.title === `Maintenance prévue : ${eq.name}`
      );

    const newCount = dueEquipments.filter(
      (eq) => !isAlreadyNotified(state.notifications, eq)
    ).length;

    if (newCount === 0) {
      setNotifFeedback(
        'Tous les rappels de maintenance pour ces équipements sont déjà actifs dans Notifications.'
      );
      return;
    }

    onUpdateState((prev) => {
      const toCreate = dueEquipments.filter(
        (eq) => !isAlreadyNotified(prev.notifications, eq)
      );
      if (toCreate.length === 0) return prev;
      return {
        ...prev,
        notifications: [
          ...toCreate.map((eq) => ({
            id: createId('not'),
            organizationId,
            type: 'maintenance_echeance' as const,
            level: 'attention' as const,
            title: `Maintenance prévue : ${eq.name}`,
            message: `Révision programmée le ${formatDateFR(eq.nextMaintenanceDate)} (${eq.providerName}).`,
            date: today,
            read: false,
            linkTab: 'maintenance' as const,
            projectId: eq.projectId,
          })),
          ...prev.notifications,
        ],
      };
    });
    setNotifFeedback(
      `${newCount} rappel(s) de maintenance ajouté(s) dans le centre Notifications.`
    );
  };

  const totalMaintenanceCost = orgInterventions.reduce(
    (s, i) => s + i.costXOF,
    0
  );

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-[#14243A] text-[#FFB15C] rounded-xl flex items-center justify-center shrink-0 border border-[#203B59]">
            <Wrench className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-[#14243A]">
              Maintenance & SAV après construction
            </h2>
            <p className="text-xs text-slate-500">
              Carnet du bâtiment livré, garanties équipements, entretien préventif et coûts d’intervention
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filtrer par bâtiment / chantier"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white font-semibold text-[#14243A]"
          >
            <option value="all">Tous les bâtiments ({orgProjects.length})</option>
            {deliveredFirst.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.status === 'termine' ? '(Livré)' : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowEqModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Équipement
          </button>
          <button
            type="button"
            onClick={() => setShowIntModal(true)}
            className="btp-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-xl"
          >
            <Plus className="w-3.5 h-3.5" />
            Intervention
          </button>
        </div>
      </div>

      {dueEquipments.length > 0 && (
        <div className="bg-[#FF8A24]/[0.1] border border-[#FF8A24]/35 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-[#14243A]">
            <AlertTriangle className="w-4 h-4 text-[#C25400] shrink-0 mt-0.5" />
            <span>
              <strong>{dueEquipments.length}</strong> équipement(s) nécessitent une révision ou arrivent à échéance d’entretien sous 30 jours.
            </span>
          </div>
          <button
            type="button"
            onClick={handleGenerateMaintenanceReminders}
            className="btp-btn-navy inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-xl shrink-0"
          >
            <BellPlus className="w-3.5 h-3.5 text-[#FFB15C]" />
            Générer rappels Notifications
          </button>
        </div>
      )}

      {notifFeedback && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          {notifFeedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Équipements & Garanties */}
        <div className="lg:col-span-7 space-y-3">
          <h3 className="text-sm font-display font-bold text-[#14243A]">
            Registre des équipements & garanties ({orgEquipments.length})
          </h3>
          {orgEquipments.length === 0 ? (
            <EmptyState
              title="Aucun équipement enregistré pour ce bâtiment"
              description="Ajoutez pompes, groupes électrogènes, climatisation, étanchéité ou ascenseurs pour suivre leurs garanties et révisions."
              actionLabel="+ Ajouter un équipement"
              onAction={() => setShowEqModal(true)}
            />
          ) : (
            <div className="space-y-3">
              {orgEquipments.map((eq) => {
                const proj = orgProjects.find((p) => p.id === eq.projectId);
                return (
                  <div
                    key={eq.id}
                    className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-2.5 text-xs shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)] hover:border-[#7892AA]/60 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-slate-500">
                          {proj?.name} · {eq.category} · {eq.brandModel}
                        </p>
                        <h4 className="text-sm font-display font-bold text-[#14243A] mt-0.5">
                          {eq.name}
                        </h4>
                      </div>
                      <StatusLabel
                        label={
                          eq.status === 'actif'
                            ? 'En service'
                            : eq.status === 'a_reviser'
                              ? 'À réviser'
                              : 'Hors service'
                        }
                        tone={
                          eq.status === 'actif'
                            ? 'success'
                            : eq.status === 'a_reviser'
                              ? 'warning'
                              : 'danger'
                        }
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2.5 border-t border-slate-100 tabular-nums">
                      <div>
                        <span className="text-slate-500 block">Installé le</span>
                        <span className="font-mono font-semibold text-[#14243A]">
                          {formatDateFR(eq.installedAt)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Fin garantie</span>
                        <span className="font-mono font-semibold text-[#14243A]">
                          {formatDateFR(eq.warrantyEndDate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Prochaine révision</span>
                        <span className="font-mono font-bold text-[#C25400]">
                          {formatDateFR(eq.nextMaintenanceDate)}
                        </span>
                      </div>
                    </div>
                    <p className="text-slate-600">
                      <strong className="text-[#14243A]">Prestataire :</strong> {eq.providerName} ({eq.providerPhone})
                      {eq.notes ? ` · ${eq.notes}` : ''}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Interventions & Coûts */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-display font-bold text-[#14243A]">
              Historique interventions ({orgInterventions.length})
            </h3>
            <span className="px-2.5 py-1 rounded-lg bg-[#14243A] text-white text-xs font-mono font-bold tabular-nums">
              Total SAV : {formatXOF(totalMaintenanceCost)}
            </span>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl divide-y divide-slate-100 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)]">
            {orgInterventions.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 text-center">
                Aucune intervention enregistrée.
              </p>
            ) : (
              orgInterventions.map((it) => (
                <div key={it.id} className="p-4 text-xs space-y-1 hover:bg-[#F5F7FA]/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#14243A]">{it.title}</span>
                    <span className="font-mono font-bold text-[#14243A] tabular-nums">
                      {formatXOF(it.costXOF)}
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {formatDateFR(it.date)} · {it.type} · {it.providerName}
                  </p>
                  {it.notes && <p className="text-slate-600">{it.notes}</p>}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Modal Équipement */}
      <Modal
        open={showEqModal}
        onClose={() => setShowEqModal(false)}
        title="Ajouter un équipement au carnet de maintenance"
      >
        <form onSubmit={handleCreateEquipment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Bâtiment / Projet
              </label>
              <select
                value={eqForm.projectId}
                onChange={(e) => setEqForm({ ...eqForm, projectId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Catégorie
              </label>
              <input
                type="text"
                value={eqForm.category}
                onChange={(e) => setEqForm({ ...eqForm, category: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Équipement *
              </label>
              <input
                type="text"
                required
                placeholder="Ex. Groupe électrogène 20 kVA"
                value={eqForm.name}
                onChange={(e) => setEqForm({ ...eqForm, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Marque / Modèle
              </label>
              <input
                type="text"
                value={eqForm.brandModel}
                onChange={(e) => setEqForm({ ...eqForm, brandModel: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Installation
              </label>
              <input
                type="date"
                value={eqForm.installedAt}
                onChange={(e) => setEqForm({ ...eqForm, installedAt: e.target.value })}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Fin garantie
              </label>
              <input
                type="date"
                value={eqForm.warrantyEndDate}
                onChange={(e) =>
                  setEqForm({ ...eqForm, warrantyEndDate: e.target.value })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Prochaine révision
              </label>
              <input
                type="date"
                value={eqForm.nextMaintenanceDate}
                onChange={(e) =>
                  setEqForm({ ...eqForm, nextMaintenanceDate: e.target.value })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Prestataire
              </label>
              <input
                type="text"
                value={eqForm.providerName}
                onChange={(e) =>
                  setEqForm({ ...eqForm, providerName: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Téléphone
              </label>
              <input
                type="text"
                value={eqForm.providerPhone}
                onChange={(e) =>
                  setEqForm({ ...eqForm, providerPhone: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowEqModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
            >
              Enregistrer équipement
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Intervention */}
      <Modal
        open={showIntModal}
        onClose={() => setShowIntModal(false)}
        title="Enregistrer une intervention de maintenance"
      >
        <form onSubmit={handleCreateIntervention} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Objet de l’intervention *
            </label>
            <input
              type="text"
              required
              placeholder="Ex. Remplacement joint pompe & vidange filtre"
              value={intForm.title}
              onChange={(e) => setIntForm({ ...intForm, title: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select
                value={intForm.type}
                onChange={(e) =>
                  setIntForm({
                    ...intForm,
                    type: e.target.value as MaintenanceIntervention['type'],
                  })
                }
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="preventif">Préventif</option>
                <option value="reparation">Réparation</option>
                <option value="garantie">Sous garantie</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={intForm.date}
                onChange={(e) => setIntForm({ ...intForm, date: e.target.value })}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Coût (FCFA)
              </label>
              <input
                type="number"
                min={0}
                value={intForm.costXOF}
                onChange={(e) => setIntForm({ ...intForm, costXOF: e.target.value })}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Équipement lié
              </label>
              <select
                value={intForm.equipmentId}
                onChange={(e) => setIntForm({ ...intForm, equipmentId: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Intervention bâtiment général</option>
                {orgEquipments.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Prestataire
              </label>
              <input
                type="text"
                value={intForm.providerName}
                onChange={(e) =>
                  setIntForm({ ...intForm, providerName: e.target.value })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowIntModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
            >
              Enregistrer intervention
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
