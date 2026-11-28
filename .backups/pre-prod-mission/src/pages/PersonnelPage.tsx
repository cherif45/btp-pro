import React, { useMemo, useState } from 'react';
import { CalendarCheck, Plus, Search, UserCheck } from 'lucide-react';
import type { BtpAppState, Expense, Worker } from '../types/btp';
import { createId, filterByOrganization } from '../services/repository';
import {
  calculateWorkerRemuneration,
  formatDateFR,
  formatXOF,
} from '../utils/calculations';
import { todayIsoDate } from '../utils/interconnections';
import { Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { StatusLabel } from '../components/ui/StatusBadge';
import { SegmentedTabs } from '../components/ui/PremiumCard';

interface PersonnelPageProps {
  state: BtpAppState;
  organizationId: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
}

export const PersonnelPage: React.FC<PersonnelPageProps> = ({
  state,
  organizationId,
  onUpdateState,
}) => {
  const [subTab, setSubTab] = useState<'team' | 'attendance'>('team');
  const [search, setSearch] = useState('');
  const [showWorkerModal, setShowWorkerModal] = useState(false);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [advanceInput, setAdvanceInput] = useState('10000');
  const [payInput, setPayInput] = useState('15000');
  const [recordPayrollExpense, setRecordPayrollExpense] = useState(false);

  const [attendanceDate, setAttendanceDate] = useState(() => todayIsoDate());
  const [attendanceProjectId, setAttendanceProjectId] = useState('');

  const orgWorkers = useMemo(
    () => filterByOrganization(state.workers, organizationId),
    [state.workers, organizationId]
  );
  const orgAttendances = useMemo(
    () => filterByOrganization(state.attendances, organizationId),
    [state.attendances, organizationId]
  );
  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const orgParts = useMemo(
    () => filterByOrganization(state.parts, organizationId),
    [state.parts, organizationId]
  );
  const selectedWorker =
    orgWorkers.find((w) => w.id === selectedWorkerId) ?? null;
  const effectiveAttendanceProjectId = orgProjects.some(
    (p) => p.id === attendanceProjectId
  )
    ? attendanceProjectId
    : orgProjects[0]?.id || '';

  const [wForm, setWForm] = useState({
    name: '',
    role: 'Maçon' as Worker['role'],
    phone: '+221 ',
    dailyRate: '8500',
    assignedPartId: '',
  });

  const handleCreateWorker = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wForm.name.trim()) return;
    const newWorker: Worker = {
      id: createId('wrk'),
      organizationId,
      name: wForm.name.trim(),
      role: wForm.role,
      phone: wForm.phone.trim(),
      dailyRate: Math.max(0, Number(wForm.dailyRate) || 0),
      assignedPartIds: wForm.assignedPartId ? [wForm.assignedPartId] : [],
      advancesTotal: 0,
      paidTotal: 0,
      status: 'actif',
    };
    onUpdateState((prev) => ({
      ...prev,
      workers: [newWorker, ...prev.workers],
    }));
    setWForm({
      name: '',
      role: 'Maçon',
      phone: '+221 ',
      dailyRate: '8500',
      assignedPartId: '',
    });
    setShowWorkerModal(false);
  };

  const handleSetAttendance = (
    worker: Worker,
    status: 'present' | 'demi_journee' | 'absent'
  ) => {
    const targetProjectId = effectiveAttendanceProjectId;
    const targetPartId =
      worker.assignedPartIds[0] ||
      orgParts.find((pt) => pt.projectId === targetProjectId)?.id ||
      '';

    onUpdateState((prev) => {
      const existing = prev.attendances.find(
        (a) => a.workerId === worker.id && a.date === attendanceDate
      );
      if (existing) {
        return {
          ...prev,
          attendances: prev.attendances.map((a) =>
            a.id === existing.id ? { ...a, status } : a
          ),
        };
      }
      return {
        ...prev,
        attendances: [
          ...prev.attendances,
          {
            id: createId('att'),
            organizationId,
            workerId: worker.id,
            projectId: targetProjectId,
            partId: targetPartId,
            date: attendanceDate,
            status,
          },
        ],
      };
    });
  };

  const handleAddAdvanceOrPayment = (type: 'advance' | 'payment') => {
    if (!selectedWorker) return;
    const amount = Math.max(
      0,
      Math.round(Number(type === 'advance' ? advanceInput : payInput) || 0)
    );
    if (amount <= 0) return;
    const today = todayIsoDate();
    const firstPartId = selectedWorker.assignedPartIds[0];
    const partProjectId = firstPartId
      ? orgParts.find((pt) => pt.id === firstPartId)?.projectId
      : undefined;
    const targetProjectId = partProjectId || effectiveAttendanceProjectId;

    onUpdateState((prev) => {
      const optionalExpense: Expense[] =
        recordPayrollExpense && targetProjectId
          ? [
              {
                id: createId('exp'),
                organizationId,
                projectId: targetProjectId,
                partId: firstPartId || '',
                category: 'Main-d’œuvre',
                stage: 'paiement_effectue',
                label: `${type === 'advance' ? 'Avance' : 'Paie'} ouvrier — ${selectedWorker.name}`,
                amount,
                paidAmount: amount,
                date: today,
                status: 'payee',
                paymentMethod: 'Espèces',
                receiptRef: `MO-${Date.now().toString().slice(-4)}`,
                authorName: 'Personnel / Direction',
              },
            ]
          : [];

      return {
        ...prev,
        workers: prev.workers.map((w) => {
          if (w.id !== selectedWorker.id) return w;
          return type === 'advance'
            ? { ...w, advancesTotal: w.advancesTotal + amount }
            : { ...w, paidTotal: w.paidTotal + amount };
        }),
        expenses: [...optionalExpense, ...prev.expenses],
        auditLogs: [
          {
            id: createId('aud'),
            organizationId,
            actorName: 'Personnel / Direction',
            action: type === 'advance' ? 'AVANCE_OUVRIER' : 'PAIEMENT_OUVRIER',
            entity: 'Worker',
            details: `${type === 'advance' ? 'Avance' : 'Paiement'} ${formatXOF(amount)} pour ${selectedWorker.name}${
              recordPayrollExpense && targetProjectId ? ' (+ dépense Finances)' : ''
            }`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      };
    });
  };

  const filteredWorkers = orgWorkers.filter((w) =>
    `${w.name} ${w.role}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <SegmentedTabs
          layoutId="personnel-tabs"
          value={subTab}
          onChange={setSubTab}
          options={[
            { id: 'team', label: `Équipes & Rémunérations (${orgWorkers.length})` },
            { id: 'attendance', label: 'Pointage des présences' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-4 h-4 text-[#7892AA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Rechercher un travailleur..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-56 pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-xl bg-[#F5F7FA] focus:bg-white focus:border-[#FF8A24] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setWForm((p) => ({ ...p, assignedPartId: orgParts[0]?.id || '' }));
              setShowWorkerModal(true);
            }}
            className="btp-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-xl whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajouter personnel
          </button>
        </div>
      </div>

      {subTab === 'team' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          {filteredWorkers.length === 0 ? (
            <EmptyState
              title="Aucun personnel enregistré"
              description="Ajoutez vos ouvriers, maçons, chefs de chantier et responsables."
              actionLabel="+ Ajouter un travailleur"
              onAction={() => setShowWorkerModal(true)}
            />
          ) : (
            <div className="overflow-x-auto btp-scroll-light">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#14243A]/[0.03] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                    <th className="py-3 px-4">Travailleur</th>
                    <th className="py-3 px-3">Parties affectées</th>
                    <th className="py-3 px-3 text-right">Taux/jour</th>
                    <th className="py-3 px-3 text-right">Jours pointés</th>
                    <th className="py-3 px-3 text-right">Avances + Payé</th>
                    <th className="py-3 px-4 text-right">Fiche</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredWorkers.map((w) => {
                    const rem = calculateWorkerRemuneration(w, orgAttendances);
                    const assignedNames = w.assignedPartIds
                      .map((id) => orgParts.find((pt) => pt.id === id)?.name)
                      .filter(Boolean);
                    return (
                      <tr key={w.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{w.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {w.role} · {w.phone}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          {assignedNames.length > 0 ? assignedNames.join(', ') : 'Non affecté'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          {formatXOF(w.dailyRate)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold">
                          {rem.daysWorked} j
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          {formatXOF(w.advancesTotal + w.paidTotal)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setRecordPayrollExpense(false);
                              setSelectedWorkerId(w.id);
                            }}
                            className="btp-btn-navy inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg"
                          >
                            <UserCheck className="w-3.5 h-3.5 text-[#FFB15C]" />
                            Fiche
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'attendance' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#14243A] text-[#FFB15C] flex items-center justify-center shrink-0">
                <CalendarCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-display font-bold text-[#14243A]">
                  Feuille de présence du {formatDateFR(attendanceDate)}
                </h3>
                <p className="text-xs text-slate-500">
                  Les présences recalculent automatiquement les journées travaillées.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Date de pointage"
                value={attendanceDate}
                onChange={(e) => setAttendanceDate(e.target.value)}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-xl bg-white"
              />
              <select
                aria-label="Chantier du pointage"
                value={effectiveAttendanceProjectId}
                onChange={(e) => setAttendanceProjectId(e.target.value)}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredWorkers.map((w) => {
              const rec = orgAttendances.find(
                (a) => a.workerId === w.id && a.date === attendanceDate
              );
              return (
                <div
                  key={w.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold text-[#14243A]">{w.name}</p>
                    <p className="text-xs text-slate-500">
                      {w.role} · {formatXOF(w.dailyRate)}/jour
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'present', label: 'Présent (1j)' },
                        { id: 'demi_journee', label: 'Demi-journée (0.5j)' },
                        { id: 'absent', label: 'Absent' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSetAttendance(w, opt.id)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors ${
                          rec?.status === opt.id
                            ? opt.id === 'absent'
                              ? 'bg-red-600 text-white border-red-600'
                              : opt.id === 'demi_journee'
                                ? 'bg-[#FF8A24] text-[#14243A] border-[#FF8A24]'
                                : 'bg-[#14243A] text-white border-[#14243A]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal Ajouter Travailleur */}
      <Modal
        open={showWorkerModal}
        onClose={() => setShowWorkerModal(false)}
        title="Ajouter un membre du personnel"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateWorker} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nom complet *</label>
              <input
                type="text"
                required
                value={wForm.name}
                onChange={(e) => setWForm({ ...wForm, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Fonction</label>
              <select
                value={wForm.role}
                onChange={(e) => setWForm({ ...wForm, role: e.target.value as Worker['role'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="Ouvrier">Ouvrier</option>
                <option value="Maçon">Maçon</option>
                <option value="Ferrailleur">Ferrailleur</option>
                <option value="Électricien">Électricien</option>
                <option value="Plombier">Plombier</option>
                <option value="Chef de chantier">Chef de chantier</option>
                <option value="Conducteur travaux">Conducteur travaux</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
              <input
                type="text"
                value={wForm.phone}
                onChange={(e) => setWForm({ ...wForm, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Taux journalier (FCFA) *
              </label>
              <input
                type="number"
                min={0}
                required
                value={wForm.dailyRate}
                onChange={(e) => setWForm({ ...wForm, dailyRate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Affecter à une partie
            </label>
            <select
              value={wForm.assignedPartId}
              onChange={(e) => setWForm({ ...wForm, assignedPartId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Aucune pour l'instant</option>
              {orgParts.map((pt) => (
                <option key={pt.id} value={pt.id}>
                  {pt.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowWorkerModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </Modal>

      {/* Fiche détaillée travailleur */}
      <Modal
        open={Boolean(selectedWorker)}
        onClose={() => {
          setSelectedWorkerId(null);
          setRecordPayrollExpense(false);
        }}
        title={selectedWorker ? `Fiche travailleur — ${selectedWorker.name}` : ''}
        subtitle={selectedWorker ? `${selectedWorker.role} · ${selectedWorker.phone}` : ''}
      >
        {selectedWorker && (() => {
          const rem = calculateWorkerRemuneration(selectedWorker, orgAttendances);
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl text-xs tabular-nums">
                <div>
                  <span className="text-slate-500 block">Jours pointés</span>
                  <span className="font-bold text-slate-900 text-sm">{rem.daysWorked} j</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Gains bruts</span>
                  <span className="font-bold text-slate-900 text-sm">{formatXOF(rem.grossEarned)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Avances reçues</span>
                  <span className="font-bold text-amber-700 text-sm">
                    {formatXOF(selectedWorker.advancesTotal)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Rémunération payée</span>
                  <span className="font-bold text-emerald-700 text-sm">
                    {formatXOF(selectedWorker.paidTotal)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-[#F5F7FA]/70">
                  <h4 className="text-xs font-bold text-[#14243A]">Enregistrer une avance</h4>
                  <input
                    type="number"
                    min={500}
                    value={advanceInput}
                    onChange={(e) => setAdvanceInput(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddAdvanceOrPayment('advance')}
                    className="btp-btn-primary w-full py-2 text-xs rounded-xl"
                  >
                    + Verser avance
                  </button>
                </div>

                <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-[#F5F7FA]/70">
                  <h4 className="text-xs font-bold text-[#14243A]">Enregistrer un paiement</h4>
                  <input
                    type="number"
                    min={500}
                    value={payInput}
                    onChange={(e) => setPayInput(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddAdvanceOrPayment('payment')}
                    className="btp-btn-navy w-full py-2 text-xs rounded-xl"
                  >
                    + Verser paie
                  </button>
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={recordPayrollExpense}
                  onChange={(e) => setRecordPayrollExpense(e.target.checked)}
                  className="mt-0.5 accent-[#FF8A24]"
                />
                <span className="text-slate-700">
                  <strong className="text-[#14243A] block">
                    Comptabiliser également en dépense Main-d’œuvre (Finances)
                  </strong>
                  Décochez si la paie a déjà été saisie séparément en comptabilité pour éviter tout doublon.
                </span>
              </label>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                <StatusLabel label="Dossier actif" tone="success" />
                <span className="text-slate-500">
                  Solde calculé sur pointages : {formatXOF(rem.remainingDue)}
                </span>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
};
