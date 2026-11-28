import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Camera,
  Download,
  Eye,
  FileText,
  Lock,
  MessageSquarePlus,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type {
  BtpAppState,
  ClientObservation,
  ClientPortalConfig,
  DocumentItem,
  ProjectMediaItem,
  UserRole,
} from '../types/btp';
import { createId, filterByOrganization } from '../services/repository';
import { fileStorageService } from '../services/fileStorage';
import {
  calculateBudgetMetrics,
  calculateProjectPhysicalProgress,
  calculateTaskProgress,
  formatDateFR,
  formatXOF,
} from '../utils/calculations';
import { ProgressBar } from '../components/ui/ProgressBar';
import { SafeImage } from '../components/ui/SafeImage';
import { getTaskStatusMeta, StatusLabel } from '../components/ui/StatusBadge';
import { EmptyState } from '../components/ui/EmptyState';

const ClientResolvedPhoto: React.FC<{
  media: ProjectMediaItem;
  className?: string;
}> = ({ media, className = '' }) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | undefined>(media.previewUrl);

  useEffect(() => {
    let mounted = true;
    fileStorageService
      .getPreviewUrl(media.prototypeFileId, media.previewUrl)
      .then((url) => {
        if (mounted) setResolvedUrl(url);
      });
    return () => {
      mounted = false;
    };
  }, [media.prototypeFileId, media.previewUrl]);

  if (media.mediaType === 'video' && resolvedUrl) {
    return (
      <video
        src={resolvedUrl}
        controls
        playsInline
        preload="metadata"
        className={className}
      />
    );
  }
  return <SafeImage src={resolvedUrl} alt={media.title} className={className} />;
};

interface ClientPortalPageProps {
  state: BtpAppState;
  organizationId: string;
  currentUserName: string;
  currentUserEmail?: string;
  currentUserRole: UserRole;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
}

export const ClientPortalPage: React.FC<ClientPortalPageProps> = ({
  state,
  organizationId,
  currentUserName,
  currentUserEmail,
  currentUserRole,
  onUpdateState,
}) => {
  const isClientRole = currentUserRole === 'client';
  const [previewAsClient, setPreviewAsClient] = useState(false);

  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const orgConfigs = useMemo(
    () => filterByOrganization(state.clientPortalConfigs, organizationId),
    [state.clientPortalConfigs, organizationId]
  );

  // Projets strictement autorisés pour le client (email portail ou affectation project_members)
  const clientAllowedProjects = useMemo(() => {
    const normalizedEmail = String(currentUserEmail || '').trim().toLowerCase();
    const matchedUserIds = new Set(
      state.users
        .filter(
          (u) =>
            u.organizationId === organizationId &&
            normalizedEmail &&
            u.email.toLowerCase() === normalizedEmail
        )
        .map((u) => u.id)
    );
    const memberProjectIds = new Set(
      (state.projectMembers || [])
        .filter((pm) => pm.organizationId === organizationId && matchedUserIds.has(pm.userId))
        .map((pm) => pm.projectId)
    );

    const enabledProjectIds = new Set(
      orgConfigs
        .filter((c) => {
          if (!c.enabled) return false;
          if (!isClientRole) return true; // Aperçu entreprise
          if (memberProjectIds.has(c.projectId)) return true;
          const cfgEmail = String(c.clientEmail || '').trim().toLowerCase();
          return Boolean(normalizedEmail && cfgEmail && cfgEmail === normalizedEmail);
        })
        .map((c) => c.projectId)
    );
    return orgProjects.filter((p) => enabledProjectIds.has(p.id));
  }, [orgProjects, orgConfigs, isClientRole, currentUserEmail, state.users, state.projectMembers, organizationId]);

  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    () => clientAllowedProjects[0]?.id || orgProjects[0]?.id || ''
  );

  const [obsCategory, setObsCategory] =
    useState<ClientObservation['category']>('observation');
  const [obsMessage, setObsMessage] = useState('');
  const [docDownloadNotice, setDocDownloadNotice] = useState('');

  const handleDownloadSharedDoc = async (doc: DocumentItem) => {
    setDocDownloadNotice('');
    const resolved = await fileStorageService.getPreviewUrl(
      doc.prototypeFileId,
      doc.previewUrl
    );
    if (!resolved || resolved.startsWith('idb://')) {
      setDocDownloadNotice(
        `Le fichier « ${doc.title} » est une fiche documentaire sans pièce jointe binaire locale.`
      );
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = resolved;
    anchor.download = doc.fileName || doc.title;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  const showClientWorkspace = isClientRole || previewAsClient;
  const visibleProjects = showClientWorkspace ? clientAllowedProjects : orgProjects;
  const activeProject =
    visibleProjects.find((p) => p.id === selectedProjectId) ??
    visibleProjects[0] ??
    null;

  const activeConfig: ClientPortalConfig | undefined = activeProject
    ? orgConfigs.find((c) => c.projectId === activeProject.id)
    : undefined;

  const togglePermission = (
    projectId: string,
    field: keyof Omit<
      ClientPortalConfig,
      'id' | 'organizationId' | 'projectId' | 'clientName' | 'clientEmail' | 'updatedAt'
    >
  ) => {
    const today = new Date().toISOString().slice(0, 10);
    onUpdateState((prev) => {
      const exists = prev.clientPortalConfigs.some(
        (c) => c.organizationId === organizationId && c.projectId === projectId
      );
      if (!exists) {
        const created: ClientPortalConfig = {
          id: createId('cpc'),
          organizationId,
          projectId,
          clientName: 'Client maître d’ouvrage',
          clientEmail: 'client@exemple.sn',
          enabled: field === 'enabled' ? true : true,
          allowProgress: true,
          allowMedia: true,
          allowDailyReports: true,
          allowSchedule: true,
          allowAuthorizedExpenses: false,
          allowDocuments: true,
          allowObservations: true,
          [field]: true,
          updatedAt: today,
        };
        return {
          ...prev,
          clientPortalConfigs: [...prev.clientPortalConfigs, created],
        };
      }
      return {
        ...prev,
        clientPortalConfigs: prev.clientPortalConfigs.map((c) =>
          c.organizationId === organizationId && c.projectId === projectId
            ? { ...c, [field]: !c[field], updatedAt: today }
            : c
        ),
        auditLogs: [
          {
            id: createId('aud'),
            organizationId,
            actorName: currentUserName,
            action: 'CONFIG_PORTAIL_CLIENT',
            entity: 'ClientPortalConfig',
            details: `Modification permission "${field}" sur projet ${projectId}`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      };
    });
  };

  const updateClientIdentity = (
    projectId: string,
    patch: { clientName?: string; clientEmail?: string }
  ) => {
    const today = new Date().toISOString().slice(0, 10);
    onUpdateState((prev) => {
      const exists = prev.clientPortalConfigs.some(
        (c) => c.organizationId === organizationId && c.projectId === projectId
      );
      if (!exists) {
        const created: ClientPortalConfig = {
          id: createId('cpc'),
          organizationId,
          projectId,
          clientName: patch.clientName ?? 'Client maître d’ouvrage',
          clientEmail: patch.clientEmail ?? '',
          enabled: false,
          allowProgress: true,
          allowMedia: true,
          allowDailyReports: true,
          allowSchedule: true,
          allowAuthorizedExpenses: false,
          allowDocuments: true,
          allowObservations: true,
          updatedAt: today,
        };
        return {
          ...prev,
          clientPortalConfigs: [...prev.clientPortalConfigs, created],
        };
      }
      return {
        ...prev,
        clientPortalConfigs: prev.clientPortalConfigs.map((c) =>
          c.organizationId === organizationId && c.projectId === projectId
            ? { ...c, ...patch, updatedAt: today }
            : c
        ),
      };
    });
  };

  const handleSubmitObservation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !obsMessage.trim()) return;
    const today = new Date().toISOString().slice(0, 10);
    const obs: ClientObservation = {
      id: createId('cobs'),
      organizationId,
      projectId: activeProject.id,
      authorName: isClientRole
        ? activeConfig?.clientName || currentUserName
        : currentUserName,
      authorRole: currentUserRole,
      category: obsCategory,
      message: obsMessage.trim(),
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };

    onUpdateState((prev) => ({
      ...prev,
      clientObservations: [obs, ...prev.clientObservations],
      notifications: [
        {
          id: createId('not'),
          organizationId,
          type: 'client_observation',
          level: 'info',
          title: `Nouveau message client (${activeProject.name})`,
          message: obs.message,
          date: today,
          read: false,
          linkTab: 'client_portal',
          projectId: activeProject.id,
        },
        ...prev.notifications,
      ],
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: obs.authorName,
          action: 'OBSERVATION_CLIENT',
          entity: 'ClientObservation',
          details: `Commentaire client sur ${activeProject.name}`,
          timestamp: obs.createdAt,
        },
        ...prev.auditLogs,
      ],
    }));

    setObsMessage('');
  };

  const projParts = activeProject
    ? filterByOrganization(state.parts, organizationId).filter(
        (pt) => pt.projectId === activeProject.id && !pt.archived
      )
    : [];
  const projTasks = activeProject
    ? filterByOrganization(state.tasks, organizationId).filter(
        (t) => t.projectId === activeProject.id
      )
    : [];
  // Filtrage strict : jamais les photos/documents privés !
  const sharedMedia = activeProject
    ? filterByOrganization(state.projectMedia, organizationId).filter(
        (m) => m.projectId === activeProject.id && !m.isPrivate
      )
    : [];
  const sharedDocs = activeProject
    ? filterByOrganization(state.documents, organizationId).filter(
        (d) => d.projectId === activeProject.id && !d.isPrivate
      )
    : [];
  const projReports = activeProject
    ? filterByOrganization(state.dailyReports, organizationId)
        .filter((r) => r.projectId === activeProject.id)
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];
  const authorizedExpenses = activeProject
    ? filterByOrganization(state.expenses, organizationId).filter(
        (ex) => ex.projectId === activeProject.id && ex.status !== 'annulee'
      )
    : [];
  const projObservations = activeProject
    ? filterByOrganization(state.clientObservations, organizationId).filter(
        (o) => o.projectId === activeProject.id
      )
    : [];

  return (
    <div className="space-y-6">
      {/* En-tête isolation & mode */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[#14243A] text-[#FFB15C] border border-[#203B59] rounded-xl shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-[#14243A]">
              {showClientWorkspace
                ? 'Espace Client — Suivi à distance sécurisé'
                : 'Administration de l’Espace Client (Permissions par chantier)'}
            </h2>
            <p className="text-xs text-slate-500">
              {showClientWorkspace
                ? 'Accès strictement cloisonné aux seuls chantiers, médias publics et données financières autorisés pour ce projet.'
                : 'Configurez ce que le maître d’ouvrage peut consulter à distance pour chaque chantier.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {visibleProjects.length > 0 && (
            <select
              aria-label="Choisir le chantier"
              value={activeProject?.id || ''}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white font-medium text-[#14243A]"
            >
              {visibleProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          {!isClientRole && (
            <button
              type="button"
              onClick={() => setPreviewAsClient((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-xl border whitespace-nowrap transition-colors ${
                previewAsClient
                  ? 'btp-btn-primary border-[#FF8A24]'
                  : 'bg-white text-[#14243A] font-semibold border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              {previewAsClient ? 'Revenir aux permissions' : 'Aperçu vue Client'}
            </button>
          )}
        </div>
      </div>

      {/* Configurateur Entreprise (caché pour le rôle client !) */}
      {!showClientWorkspace && activeProject && (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-display font-bold text-[#14243A]">
                Droits d’accès à distance — {activeProject.name}
              </h3>
              <p className="text-xs text-slate-500">
                Les fichiers marqués « Privés » et les comptes internes ne sont jamais exposés au client.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#14243A] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(activeConfig?.enabled)}
                onChange={() => togglePermission(activeProject.id, 'enabled')}
                className="accent-[#FF8A24]"
              />
              Activer le portail pour ce chantier
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Nom du client / Maître d’ouvrage autorisé
              </label>
              <input
                type="text"
                value={activeConfig?.clientName || ''}
                onChange={(e) =>
                  updateClientIdentity(activeProject.id, { clientName: e.target.value })
                }
                placeholder="Ex : SCI Horizon Invest Dakar"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Email de connexion client autorisé (isolation stricte)
              </label>
              <input
                type="email"
                value={activeConfig?.clientEmail || ''}
                onChange={(e) =>
                  updateClientIdentity(activeProject.id, { clientEmail: e.target.value })
                }
                placeholder="Ex : client@exemple.sn"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {(
              [
                ['allowProgress', 'Avancement physique global & parties'],
                ['allowMedia', 'Galerie photos & vidéos (non privées uniquement)'],
                ['allowDailyReports', 'Rapports journaliers d’exécution'],
                ['allowSchedule', 'Planning & prochaines échéances'],
                ['allowAuthorizedExpenses', 'Dépenses autorisées & solde facturé'],
                ['allowDocuments', 'Documents partagés (non privés uniquement)'],
                ['allowObservations', 'Envoi de commentaires & validations client'],
              ] as const
            ).map(([field, label]) => (
              <label
                key={field}
                className="flex items-center gap-2.5 p-3 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-50 transition-colors"
              >
                <input
                  type="checkbox"
                  checked={Boolean(activeConfig?.[field])}
                  onChange={() => togglePermission(activeProject.id, field)}
                  className="accent-[#FF8A24]"
                />
                <span className="font-medium text-[#14243A]">{label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Vue Client Isolée */}
      {!activeProject || !activeConfig?.enabled ? (
        <EmptyState
          title="Aucun chantier partagé dans cet Espace Client"
          description="L’entreprise ou le maître d’œuvre n’a pas encore activé l’accès à distance pour ce chantier."
        />
      ) : (
        <div className="space-y-6">
          {/* Synthèse projet autorisée */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs text-slate-500">
                  {activeProject.district}, {activeProject.city} · Responsable :{' '}
                  {activeProject.managerName}
                </p>
                <h3 className="text-xl font-bold text-slate-900">
                  {activeProject.name}
                </h3>
              </div>
              <StatusLabel
                label={`Client : ${activeConfig.clientName}`}
                tone="info"
              />
            </div>

            {activeConfig.allowProgress && (
              <ProgressBar
                label="Avancement physique du chantier"
                percent={calculateProjectPhysicalProgress(projParts, projTasks)}
                sublabel={`Livraison prévue : ${formatDateFR(activeProject.expectedEndDate)}`}
                tone="physical"
              />
            )}

            {activeConfig.allowAuthorizedExpenses ? (
              (() => {
                const bm = calculateBudgetMetrics(
                  activeProject.initialBudget,
                  authorizedExpenses
                );
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs tabular-nums">
                    <div className="p-3 bg-slate-50 rounded-lg">
                      <span className="text-slate-500 block">Budget convenu</span>
                      <span className="font-bold text-slate-900">
                        {formatXOF(activeProject.initialBudget)}
                      </span>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg">
                      <span className="text-slate-500 block">Montant comptabilisé</span>
                      <span className="font-bold text-slate-900">
                        {formatXOF(bm.accountedSpent)}
                      </span>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg">
                      <span className="text-slate-500 block">Reste budgétaire</span>
                      <span className="font-bold text-emerald-700">
                        {formatXOF(bm.budgetBalance)}
                      </span>
                    </div>
                  </div>
                );
              })()
            ) : (
              <p className="text-xs text-slate-500 flex items-center gap-1.5 pt-2 border-t border-slate-100">
                <Lock className="w-3.5 h-3.5" />
                Les détails comptables internes ne sont pas partagés sur ce portail client.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Photos autorisées uniquement (!isPrivate) */}
            {activeConfig.allowMedia && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Camera className="w-4 h-4 text-orange-600" />
                  Photos partagées ({sharedMedia.length})
                </h4>
                {sharedMedia.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucune photo publique partagée.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {sharedMedia.slice(0, 6).map((m) => (
                      <div
                        key={m.id}
                        className="border border-slate-200 rounded-lg overflow-hidden"
                      >
                        <ClientResolvedPhoto
                          media={m}
                          className="w-full h-28 object-cover"
                        />
                        <div className="p-2 text-[11px]">
                          <p className="font-semibold text-slate-900 truncate">{m.title}</p>
                          <p className="text-slate-500">{formatDateFR(m.capturedAt)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Rapports & Documents partagés */}
            <div className="space-y-4">
              {activeConfig.allowDailyReports && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                  <h4 className="text-sm font-bold text-slate-900">
                    Rapports d’avancement ({projReports.length})
                  </h4>
                  {projReports.slice(0, 3).map((r) => (
                    <div
                      key={r.id}
                      className="text-xs p-3 bg-slate-50 rounded-lg border border-slate-200"
                    >
                      <p className="font-semibold text-slate-900">
                        {formatDateFR(r.date)} · {r.authorName}
                      </p>
                      <p className="text-slate-600 mt-1">{r.workDone}</p>
                    </div>
                  ))}
                </div>
              )}

              {activeConfig.allowDocuments && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-slate-700" />
                    Documents partagés ({sharedDocs.length})
                  </h4>
                  {docDownloadNotice && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      {docDownloadNotice}
                    </p>
                  )}
                  {sharedDocs.length === 0 ? (
                    <p className="text-xs text-slate-500">Aucun document partagé.</p>
                  ) : (
                    sharedDocs.map((d) => (
                      <div
                        key={d.id}
                        className="text-xs flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-slate-900 truncate block">
                            {d.title}
                          </span>
                          <span className="text-[11px] text-slate-500 font-mono">
                            {d.category} · {d.fileName}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadSharedDoc(d)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#14243A] bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0"
                        >
                          <Download className="w-3 h-3" />
                          Télécharger
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Planning & prochaines échéances (permission allowSchedule) */}
          {activeConfig.allowSchedule && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-orange-600" />
                  Planning & prochaines échéances ({projTasks.length})
                </h4>
                <span className="text-[11px] text-slate-500">
                  Vue lecture seule autorisée par l’entreprise
                </span>
              </div>
              {projTasks.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Aucune tâche planifiée sur ce chantier.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {[...projTasks]
                    .sort((a, b) => a.endDate.localeCompare(b.endDate))
                    .map((task) => {
                      const part = projParts.find((pt) => pt.id === task.partId);
                      const statusMeta = getTaskStatusMeta(task.status);
                      const progress = calculateTaskProgress(task);
                      return (
                        <div
                          key={task.id}
                          className="p-3 bg-slate-50/80 border border-slate-200 rounded-lg space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">
                                {task.name}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {part?.name || 'Général'} · {formatDateFR(task.startDate)} →{' '}
                                {formatDateFR(task.endDate)}
                              </p>
                            </div>
                            <StatusLabel
                              label={statusMeta.label}
                              tone={statusMeta.tone}
                            />
                          </div>
                          <div className="flex items-center gap-2 tabular-nums">
                            <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#FF8A24] rounded-full"
                                style={{ width: `${progress}%` }}
                              />
                            </div>
                            <span className="font-mono font-semibold text-slate-700 text-[11px]">
                              {progress}%
                            </span>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {/* Observations client */}
          {activeConfig.allowObservations && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <MessageSquarePlus className="w-4 h-4 text-orange-600" />
                Observations & validations du maître d’ouvrage
              </h4>

              <form onSubmit={handleSubmitObservation} className="flex flex-wrap gap-2">
                <select
                  value={obsCategory}
                  onChange={(e) =>
                    setObsCategory(e.target.value as ClientObservation['category'])
                  }
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="observation">Observation</option>
                  <option value="question">Question technique</option>
                  <option value="validation">Validation d’étape</option>
                </select>
                <input
                  type="text"
                  placeholder="Transmettre un commentaire ou une validation à l’équipe chantier..."
                  value={obsMessage}
                  onChange={(e) => setObsMessage(e.target.value)}
                  className="flex-1 min-w-[220px] px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="btp-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs rounded-xl"
                >
                  <Send className="w-3.5 h-3.5" />
                  Envoyer
                </button>
              </form>

              <div className="space-y-2">
                {projObservations.map((obs) => (
                  <div
                    key={obs.id}
                    className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {obs.authorName} ({obs.category})
                      </span>
                      <span className="font-mono text-slate-500">{obs.createdAt}</span>
                    </div>
                    <p className="text-slate-700 mt-1">{obs.message}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
