import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Globe,
  Loader2,
  Paperclip,
  RotateCcw,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  AppTab,
  BtpAppState,
  NotificationItem,
  Organization,
  ProjectChangeRequest,
  PurchaseOrder,
  UserRole,
} from '../types/btp';
import {
  buildNiaActionProposals,
  clearNiaConversation,
  computeLocalSiteBrief,
  generateDailyReportDraftFromContext,
  loadNiaConversation,
  readChatAttachmentFile,
  saveNiaConversation,
  streamNiaAssistant,
  type NiaActionProposal,
  type NiaAttachmentInput,
  type NiaChatMessage,
  type NiaDynamicProposal,
  type NiaExecutionStep,
  type NiaGroundedSource,
  type NiaSearchStatus,
} from '../services/niaService';
import { canUserAccessItem } from '../services/fileStorage';
import { createId, filterByOrganization } from '../services/repository';
import { formatXOF } from '../utils/calculations';
import { checkOrganizationQuota } from '../utils/rbacPolicy';
import { sanitizeExternalUrl } from '../utils/niaServerEngine';
import { NiaMarkdown } from '../components/nia/NiaMarkdown';
import { ConfirmDialog, Modal } from '../components/ui/Modal';

interface NiaPageProps {
  state: BtpAppState;
  organization: Organization;
  userRoleLabel: string;
  currentUserRole?: UserRole;
  currentUserName: string;
  currentUserEmail?: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  onNavigate?: (tab: AppTab, projectId?: string) => void;
}

const OPTIONAL_EXAMPLE_PROMPTS = [
  'Analyse mon chantier et dis-moi pourquoi je dépasse mon budget.',
  'Quel est le prix actuel du sac de ciment au Sénégal ?',
  'Combien de sacs de ciment et parpaings faut-il pour un mur de 80 m² ?',
  'Quelles tâches sont en retard ou bloquantes sur mes chantiers ?',
  'Prépare-moi un bon de commande de ciment pour éviter une rupture.',
];

type UnifiedProposal = (NiaActionProposal | NiaDynamicProposal) & {
  sourceMessageId?: string;
};

function createWelcomeMessage(
  organizationName: string,
  projectsCount: number,
  userRoleLabel: string,
  canViewFinances: boolean
): NiaChatMessage {
  const scopeNote = canViewFinances
    ? `vos ${projectsCount} projet(s), budgets en FCFA, stocks et plannings`
    : `les informations autorisées pour votre profil (${userRoleLabel})`;

  return {
    id: 'nia-welcome',
    role: 'assistant',
    content: `Bonjour ! Je suis **NIA**, votre copilote BTP pour **${organizationName}**.\n\nJe comprends vos demandes libres en langage naturel, j’analyse en direct ${scopeNote}, j’effectue des calculs techniques BTP et je peux consulter Internet (Google Search) pour les prix récents, normes ou comparatifs matériaux.\n\n*Aucune action financière ou modification n’est appliquée sans votre confirmation explicite.*`,
    timestamp: new Date().toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

function getStepIcon(phase: NiaExecutionStep['phase']) {
  switch (phase) {
    case 'internal_data':
      return <Database className="w-3.5 h-3.5 shrink-0" />;
    case 'calculation':
      return <Calculator className="w-3.5 h-3.5 shrink-0" />;
    case 'web_search':
      return <Globe className="w-3.5 h-3.5 shrink-0" />;
    default:
      return <Sparkles className="w-3.5 h-3.5 shrink-0" />;
  }
}

export const NiaPage: React.FC<NiaPageProps> = ({
  state,
  organization,
  userRoleLabel,
  currentUserRole = 'admin',
  currentUserName,
  currentUserEmail,
  onUpdateState,
  onNavigate,
}) => {
  const isClient = currentUserRole === 'client';
  const isWorker = currentUserRole === 'ouvrier';

  const allowedClientPortalMap = useMemo(() => {
    const configs = filterByOrganization(state.clientPortalConfigs, organization.id);
    const normalizedEmail = (currentUserEmail || '').trim().toLowerCase();
    const matchedUserIds = new Set(
      state.users
        .filter(
          (u) =>
            u.organizationId === organization.id &&
            u.status === 'active' &&
            normalizedEmail &&
            u.email.trim().toLowerCase() === normalizedEmail
        )
        .map((u) => u.id)
    );
    const memberProjectIds = new Set(
      (state.projectMembers || [])
        .filter(
          (pm) =>
            pm.organizationId === organization.id && matchedUserIds.has(pm.userId)
        )
        .map((pm) => pm.projectId)
    );
    return new Map(
      configs
        .filter((c) => {
          if (!c.enabled) return false;
          if (!isClient || !normalizedEmail) return true;
          return (
            c.clientEmail?.trim().toLowerCase() === normalizedEmail ||
            memberProjectIds.has(c.projectId)
          );
        })
        .map((c) => [c.projectId, c])
    );
  }, [state.clientPortalConfigs, state.projectMembers, state.users, organization.id, isClient, currentUserEmail]);

  const canViewFinances = useMemo(() => {
    if (isWorker) return false;
    if (!isClient) return true;
    return Array.from(allowedClientPortalMap.values()).some(
      (cfg) => cfg.allowAuthorizedExpenses
    );
  }, [isClient, isWorker, allowedClientPortalMap]);

  const brief = useMemo(
    () => computeLocalSiteBrief(state, organization.id),
    [state, organization.id]
  );

  const allSidebarProposals = useMemo(() => {
    if (isClient || isWorker) return [];
    return buildNiaActionProposals(state, organization.id);
  }, [state, organization.id, isClient, isWorker]);

  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [acceptedIds, setAcceptedIds] = useState<string[]>([]);
  const [pendingProposal, setPendingProposal] = useState<UnifiedProposal | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    text: string;
    targetTab: AppTab;
  } | null>(null);

  const visibleSidebarProposals = useMemo(
    () =>
      allSidebarProposals.filter(
        (p) => !dismissedIds.includes(p.id) && !acceptedIds.includes(p.id)
      ),
    [allSidebarProposals, dismissedIds, acceptedIds]
  );

  const authorizedProjectFiles = useMemo(() => {
    const projects = filterByOrganization(state.projects, organization.id);
    const projectMap = new Map(projects.map((p) => [p.id, p]));
    const docs = filterByOrganization(state.documents, organization.id)
      .filter((d) => {
        if (isClient) {
          if (!d.projectId) return false;
          const cfg = allowedClientPortalMap.get(d.projectId);
          if (!cfg || !cfg.allowDocuments) return false;
        }
        return canUserAccessItem(d, organization.id, currentUserRole);
      })
      .map((d) => ({
        id: d.id,
        kind: 'project_doc' as const,
        name: d.fileName || d.title,
        title: d.title,
        category: d.category,
        projectName: d.projectId ? projectMap.get(d.projectId)?.name || '—' : 'Général',
        date: d.uploadedAt,
        sizeKB: d.fileSizeKB || 1,
        mimeType: d.mimeType || 'application/octet-stream',
        summary: `Document BTP PRO : ${d.title} (catégorie ${d.category}, projet ${d.projectId ? projectMap.get(d.projectId)?.name || '—' : 'Général'}, fichier ${d.fileName}, déposé le ${d.uploadedAt} par ${d.uploadedBy}). ${d.description || ''}`,
      }));

    const media = filterByOrganization(state.projectMedia, organization.id)
      .filter((m) => {
        if (isClient) {
          const cfg = allowedClientPortalMap.get(m.projectId);
          if (!cfg || !cfg.allowMedia) return false;
        }
        return canUserAccessItem(m, organization.id, currentUserRole);
      })
      .map((m) => ({
        id: m.id,
        kind: 'project_doc' as const,
        name: m.fileName || m.title,
        title: m.title,
        category: m.mediaType === 'photo' ? 'Photo chantier' : 'Vidéo chantier',
        projectName: projectMap.get(m.projectId)?.name || '—',
        date: m.capturedAt,
        sizeKB: m.fileSizeKB || 1,
        mimeType: m.mimeType || 'image/jpeg',
        summary: `Média chantier BTP PRO (${m.mediaType}) : ${m.title} sur ${projectMap.get(m.projectId)?.name || '—'} le ${m.capturedAt}. Description : ${m.description}. Travaux : ${m.workDoneSummary || 'Non précisé'}.`,
      }));

    return [...docs, ...media];
  }, [
    state.documents,
    state.projectMedia,
    state.projects,
    organization.id,
    currentUserRole,
    isClient,
    allowedClientPortalMap,
  ]);

  const [messages, setMessages] = useState<NiaChatMessage[]>(() => {
    const saved = loadNiaConversation(organization.id, currentUserRole);
    return saved.length > 0
      ? saved
      : [
          createWelcomeMessage(
            organization.name,
            brief.projectsCount,
            userRoleLabel,
            canViewFinances
          ),
        ];
  });

  useEffect(() => {
    const saved = loadNiaConversation(organization.id, currentUserRole);
    setMessages(
      saved.length > 0
        ? saved
        : [
            createWelcomeMessage(
              organization.name,
              brief.projectsCount,
              userRoleLabel,
              canViewFinances
            ),
          ]
    );
    setDismissedIds([]);
    setAcceptedIds([]);
    setActionFeedback(null);
  }, [organization.id, organization.name, currentUserRole, userRoleLabel, brief.projectsCount, canViewFinances]);

  useEffect(() => {
    saveNiaConversation(organization.id, currentUserRole, messages);
  }, [messages, organization.id, currentUserRole]);

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<NiaAttachmentInput[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [showExamples, setShowExamples] = useState(false);
  const [showProjectFilesModal, setShowProjectFilesModal] = useState(false);

  const [loading, setLoading] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [liveSteps, setLiveSteps] = useState<NiaExecutionStep[]>([]);
  const [liveSources, setLiveSources] = useState<NiaGroundedSource[]>([]);
  const [liveQueries, setLiveQueries] = useState<string[]>([]);
  const [liveSearchStatus, setLiveSearchStatus] = useState<NiaSearchStatus>('none');

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, streamingText, liveSteps, loading]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(140, Math.max(46, ta.scrollHeight))}px`;
  }, [input]);

  const handleResetConversation = () => {
    if (loading && abortRef.current) {
      abortRef.current.abort();
    }
    clearNiaConversation(organization.id, currentUserRole);
    setMessages([
      createWelcomeMessage(
        organization.name,
        brief.projectsCount,
        userRoleLabel,
        canViewFinances
      ),
    ]);
    setAttachments([]);
    setAttachmentError(null);
    setStreamingText('');
    setLiveSteps([]);
    setLiveSources([]);
    setLiveQueries([]);
    setLiveSearchStatus('none');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setAttachmentError(null);
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = 3 - attachments.length;
    if (remainingSlots <= 0) {
      setAttachmentError('Maximum 3 pièces jointes par message.');
      return;
    }

    for (const file of files.slice(0, remainingSlots)) {
      try {
        const parsed = await readChatAttachmentFile(file);
        setAttachments((prev) => [...prev, parsed].slice(0, 3));
      } catch (err: unknown) {
        setAttachmentError(
          err instanceof Error ? err.message : `Impossible de charger "${file.name}".`
        );
      }
    }
  };

  const handleAttachProjectFile = (doc: (typeof authorizedProjectFiles)[number]) => {
    setAttachmentError(null);
    if (attachments.some((a) => a.id === doc.id)) {
      setShowProjectFilesModal(false);
      return;
    }
    if (attachments.length >= 3) {
      setAttachmentError('Maximum 3 pièces jointes par message.');
      setShowProjectFilesModal(false);
      return;
    }
    setAttachments((prev) => [
      ...prev,
      {
        id: doc.id,
        name: doc.title,
        mimeType: doc.mimeType,
        sizeKB: doc.sizeKB,
        kind: 'project_doc',
        projectSummary: doc.summary,
      },
    ]);
    setShowProjectFilesModal(false);
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
  };

  const handleSend = async (promptText?: string) => {
    const query = (promptText ?? input).trim();
    if (!query || loading) return;

    const quotaCheck = checkOrganizationQuota(state, organization.id, 'niaMessages', 1);
    if (!quotaCheck.allowed) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-quota-${Date.now()}`,
          role: 'assistant',
          content: quotaCheck.message || 'Quota mensuel de requêtes NIA atteint pour votre abonnement.',
          timestamp: new Date().toLocaleTimeString('fr-FR', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          isError: true,
        },
      ]);
      return;
    }

    const currentAttachments = promptText ? [] : [...attachments];
    const userMsg: NiaChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: query,
      timestamp: new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      attachments: currentAttachments.map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        sizeKB: a.sizeKB,
      })),
    };

    const priorHistory = [...messages];
    setMessages([...priorHistory, userMsg]);
    if (!promptText) {
      setInput('');
      setAttachments([]);
      setAttachmentError(null);
    }

    setLoading(true);
    setStreamingText('');
    setLiveSteps([]);
    setLiveSources([]);
    setLiveQueries([]);
    setLiveSearchStatus('none');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await streamNiaAssistant(
        {
          message: query,
          history: priorHistory,
          state,
          organization,
          userRole: currentUserRole,
          userRoleLabel,
          attachments: currentAttachments,
          signal: controller.signal,
        },
        {
          onStep: (step) => {
            setLiveSteps((prev) => {
              const idx = prev.findIndex((s) => s.id === step.id);
              if (idx >= 0) return [...prev.slice(0, idx), step, ...prev.slice(idx + 1)];
              return [...prev, step];
            });
          },
          onDelta: (delta) => {
            setStreamingText((prev) => prev + delta);
          },
          onSources: (payload) => {
            setLiveSources(payload.sources);
            setLiveQueries(payload.webSearchQueries);
            setLiveSearchStatus(payload.searchStatus);
          },
        }
      );

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          timestamp: new Date().toLocaleTimeString('fr-FR', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          sources: result.sources,
          webSearchQueries: result.webSearchQueries,
          searchStatus: result.searchStatus,
          steps: result.steps,
          proposedActions: result.proposedActions,
        },
      ]);
      onUpdateState((prev) => {
        const hasSub = prev.subscriptions.some(
          (s) => s.organizationId === organization.id
        );
        if (!hasSub) return prev;
        return {
          ...prev,
          subscriptions: prev.subscriptions.map((s) =>
            s.organizationId === organization.id
              ? { ...s, niaMessagesUsed: (s.niaMessagesUsed || 0) + 1 }
              : s
          ),
        };
      });
    } catch (err: unknown) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort && streamingText.trim()) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-stop-${Date.now()}`,
            role: 'assistant',
            content: `${streamingText.trim()}\n\n*(Génération interrompue par l’utilisateur.)*`,
            timestamp: new Date().toLocaleTimeString('fr-FR', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            sources: liveSources,
            webSearchQueries: liveQueries,
            searchStatus: liveSearchStatus,
            steps: liveSteps,
          },
        ]);
      } else if (!isAbort) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erreur lors de la communication avec le service NIA.';
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: msg,
            timestamp: new Date().toLocaleTimeString('fr-FR', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            isError: true,
          },
        ]);
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
      setStreamingText('');
      setLiveSteps([]);
      setLiveSources([]);
      setLiveQueries([]);
      setLiveSearchStatus('none');
    }
  };

  const handleExecuteProposal = () => {
    if (!pendingProposal) return;
    const prop = pendingProposal;
    const today = new Date().toISOString().slice(0, 10);
    const orgProjects = filterByOrganization(state.projects, organization.id);
    const targetProjectId = prop.projectId || orgProjects[0]?.id || '';

    if (prop.kind === 'draft_order') {
      const orgMaterials = filterByOrganization(state.materialsCatalog, organization.id);
      const mat =
        (prop.materialId ? orgMaterials.find((m) => m.id === prop.materialId) : undefined) ||
        orgMaterials.find((m) =>
          `${prop.title} ${prop.description}`.toLowerCase().includes(m.name.toLowerCase().split(' ')[0])
        ) ||
        orgMaterials[0];

      const supplier = filterByOrganization(state.suppliers, organization.id)[0];
      const linkedPart = filterByOrganization(state.parts, organization.id).find(
        (pt) => pt.projectId === targetProjectId && !pt.archived
      );
      const qty = Math.max(1, Number(prop.suggestedQty) || (mat ? mat.minStockThreshold * 2 : 50));

      if (mat) {
        const order: PurchaseOrder = {
          id: createId('cmd'),
          organizationId: organization.id,
          projectId: targetProjectId,
          partId: linkedPart?.id || '',
          supplierId: supplier?.id || '',
          reference: `CMD-NIA-${Date.now().toString().slice(-4)}`,
          date: today,
          expectedDeliveryDate: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10),
          status: 'brouillon',
          totalAmount: Math.round(qty * mat.estimatedUnitPrice),
          items: [
            {
              materialId: mat.id,
              materialName: mat.name,
              unit: mat.unit,
              quantity: qty,
              deliveredQty: 0,
              unitPrice: mat.estimatedUnitPrice,
            },
          ],
        };
        onUpdateState((prev) => ({
          ...prev,
          purchaseOrders: [order, ...prev.purchaseOrders],
          auditLogs: [
            {
              id: createId('aud'),
              organizationId: organization.id,
              actorName: currentUserName,
              action: 'VALIDATION_BROUILLON_NIA',
              entity: 'PurchaseOrder',
              details: `Brouillon ${order.reference} (${mat.name} × ${qty} ${mat.unit})`,
              timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
            },
            ...prev.auditLogs,
          ],
        }));
        setActionFeedback({
          text: `Brouillon de commande ${order.reference} créé dans Fournisseurs & Commandes (aucune dépense engagée).`,
          targetTab: 'suppliers',
        });
      }
    } else if (prop.kind === 'draft_daily_report' && targetProjectId) {
      const draftReport = generateDailyReportDraftFromContext(
        state,
        organization.id,
        targetProjectId,
        currentUserName,
        today
      );
      onUpdateState((prev) => ({
        ...prev,
        dailyReports: [draftReport, ...prev.dailyReports],
        auditLogs: [
          {
            id: createId('aud'),
            organizationId: organization.id,
            actorName: currentUserName,
            action: 'RAPPORT_PREPARE_NIA',
            entity: 'DailyReport',
            details: `Rapport journalier pré-rempli par NIA et validé pour ${today}`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      }));
      setActionFeedback({
        text: `Rapport journalier pré-rempli ajouté dans Rapports & Exports.`,
        targetTab: 'reports',
      });
    } else if (prop.kind === 'draft_change_request' && targetProjectId) {
      const targetPart = filterByOrganization(state.parts, organization.id).find(
        (pt) => pt.projectId === targetProjectId && !pt.archived
      );
      const changeReq: ProjectChangeRequest = {
        id: createId('chg'),
        organizationId: organization.id,
        projectId: targetProjectId,
        partId: targetPart?.id,
        title: prop.title,
        description: prop.description,
        category: 'Changement de matériaux',
        requestDate: today,
        authorName: currentUserName,
        justification: prop.rationale,
        initialPartBudget: targetPart?.plannedBudget || 0,
        estimatedCostDelta:
          'estimatedCostDelta' in prop && typeof prop.estimatedCostDelta === 'number'
            ? prop.estimatedCostDelta
            : 0,
        estimatedDaysDelta:
          'estimatedDaysDelta' in prop && typeof prop.estimatedDaysDelta === 'number'
            ? prop.estimatedDaysDelta
            : 0,
        materialsImpactSummary: prop.impactPreview,
        status: 'proposee',
        versionNumber: 1,
        versionHistory: [
          {
            id: createId('chgv'),
            date: today,
            actorName: currentUserName,
            fromStatus: 'creation',
            toStatus: 'proposee',
            note: 'Brouillon de variante préparé par NIA et validé pour étude.',
          },
        ],
        niaImpactNote: prop.impactPreview,
        appliedToProject: false,
      };
      onUpdateState((prev) => ({
        ...prev,
        changeRequests: [changeReq, ...prev.changeRequests],
        auditLogs: [
          {
            id: createId('aud'),
            organizationId: organization.id,
            actorName: currentUserName,
            action: 'VARIANTE_PROPOSEE_NIA',
            entity: 'ProjectChangeRequest',
            details: `Demande de modification « ${prop.title} » enregistrée au statut Proposée.`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      }));
      setActionFeedback({
        text: `Variante « ${prop.title} » enregistrée en étude dans Projets & Parties (non appliquée au budget).`,
        targetTab: 'projects',
      });
    } else {
      const targetTab: AppTab =
        prop.kind === 'draft_planning_adjustment' || prop.kind === 'planning_alert'
          ? 'planning'
          : 'finances';
      const notif: NotificationItem = {
        id: createId('notif'),
        organizationId: organization.id,
        type: targetTab === 'planning' ? 'chantier_retard' : 'budget_depasse',
        level: 'attention',
        title: prop.title,
        message: `${prop.description} (${prop.impactPreview})`,
        date: today,
        read: false,
        linkTab: targetTab,
        projectId: targetProjectId || undefined,
      };
      onUpdateState((prev) => ({
        ...prev,
        notifications: [notif, ...prev.notifications],
        auditLogs: [
          {
            id: createId('aud'),
            organizationId: organization.id,
            actorName: currentUserName,
            action: 'NOTE_OPERATIONNELLE_NIA',
            entity: targetTab === 'planning' ? 'Planning' : 'Finances',
            details: `${prop.title} — ${prop.impactPreview}`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      }));
      setActionFeedback({
        text: `Note opérationnelle « ${prop.title} » consignée dans le journal et les alertes.`,
        targetTab,
      });
    }

    setAcceptedIds((prev) => [...prev, prop.id]);
    setPendingProposal(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Colonne de synthèse temps réel + propositions */}
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#14243A] text-[#FFB15C] rounded-xl flex items-center justify-center shrink-0 border border-[#203B59]">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-display font-bold text-[#14243A]">
                NIA — Copilote BTP
              </h2>
              <p className="text-xs text-slate-500">
                Données réelles · Calculs · Recherche Google
              </p>
            </div>
          </div>

          {canViewFinances ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3 border-t border-slate-100 text-xs tabular-nums">
              <div className="p-3 bg-[#F5F7FA] border border-slate-200/70 rounded-xl">
                <span className="text-slate-500 block">Budget total</span>
                <span className="font-bold text-[#14243A]">{formatXOF(brief.totalBudget)}</span>
              </div>
              <div className="p-3 bg-[#F5F7FA] border border-slate-200/70 rounded-xl">
                <span className="text-slate-500 block">Dépenses réelles</span>
                <span className="font-bold text-[#14243A]">{formatXOF(brief.totalSpent)}</span>
              </div>
              <div className="p-3 bg-[#F5F7FA] border border-slate-200/70 rounded-xl">
                <span className="text-slate-500 block">Solde restant</span>
                <span className="font-bold text-emerald-700">
                  {formatXOF(brief.remainingBudget)}
                </span>
              </div>
              <div className="p-3 bg-[#F5F7FA] border border-slate-200/70 rounded-xl">
                <span className="text-slate-500 block">Physique globale</span>
                <span className="font-bold text-[#C25400]">
                  {brief.globalPhysicalProgress}%
                </span>
              </div>
            </div>
          ) : (
            <div className="p-3 bg-[#F5F7FA] border border-slate-200/70 rounded-xl text-xs text-slate-600">
              Périmètre restreint actif pour le profil <strong>{userRoleLabel}</strong> : les montants confidentiels et données salariales restent masqués.
            </div>
          )}

          <div className="space-y-1.5 text-xs pt-2 border-t border-slate-100">
            <p className="font-bold text-[#14243A]">Signaux détectés en direct :</p>
            <p className="text-slate-600">
              • Tâches bloquées / en retard :{' '}
              <strong className="text-[#14243A]">{brief.blockedTasksCount}</strong> /{' '}
              <strong className="text-[#14243A]">{brief.delayedTasksCount}</strong>
            </p>
            <p className="text-slate-600">
              • Réserves qualité / Incidents sécurité :{' '}
              <strong className="text-[#14243A]">{brief.openReservesCount}</strong> /{' '}
              <strong className="text-[#14243A]">{brief.openIncidentsCount}</strong>
            </p>
            <p className="text-slate-600">
              • Modifications en attente :{' '}
              <strong className="text-[#14243A]">{brief.pendingChangesCount}</strong>
            </p>
            <p className="text-slate-600">
              • Stocks faibles :{' '}
              <strong className="text-[#14243A]">
                {brief.lowStockNames.length > 0 ? brief.lowStockNames.join(', ') : 'Aucun'}
              </strong>
            </p>
          </div>
        </div>

        {/* Propositions d'actions soumises à validation */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-display font-bold text-[#14243A]">
              Propositions d’actions NIA
            </h3>
            <span className="text-[11px] font-bold text-[#C25400] bg-[#FF8A24]/15 border border-[#FF8A24]/40 px-2 py-0.5 rounded-lg">
              Validation requise
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            Rien n’est exécuté sans votre accord. Acceptez pour générer un brouillon modifiable, ou refusez.
          </p>

          {actionFeedback && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1.5">
              <p className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                {actionFeedback.text}
              </p>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate(actionFeedback.targetTab)}
                  className="text-emerald-800 font-semibold underline hover:text-emerald-950"
                >
                  Ouvrir le module concerné
                </button>
              )}
            </div>
          )}

          {visibleSidebarProposals.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              {isClient || isWorker
                ? 'Les propositions de commandes ou modifications sont réservées aux profils autorisés.'
                : 'Aucune nouvelle proposition en attente pour cette organisation.'}
            </p>
          ) : (
            <div className="space-y-3">
              {visibleSidebarProposals.map((prop) => (
                <div
                  key={prop.id}
                  className="p-3.5 border border-slate-200 rounded-xl bg-[#F5F7FA] space-y-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    {prop.kind === 'draft_order' ? (
                      <ShoppingCart className="w-4 h-4 text-[#C25400] shrink-0 mt-0.5" />
                    ) : (
                      <FilePlus2 className="w-4 h-4 text-[#14243A] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#14243A]">{prop.title}</p>
                      <p className="text-[11px] text-slate-600 mt-0.5">{prop.description}</p>
                      <p className="text-[11px] text-slate-500 mt-1 italic">
                        {prop.impactPreview}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDismissedIds((prev) => [...prev, prop.id])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                    >
                      <X className="w-3 h-3" />
                      Refuser
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingProposal(prop)}
                      className="btp-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-lg"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Accepter
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#14243A] text-slate-100 rounded-2xl p-4 text-xs space-y-2 border border-[#203B59] shadow-[0_6px_18px_-6px_rgba(20,36,58,0.3)]">
          <p className="font-display font-bold flex items-center gap-2 text-white">
            <ShieldCheck className="w-4 h-4 text-[#FF8A24] shrink-0" />
            Garde-fous professionnels
          </p>
          <p className="text-slate-300 leading-relaxed">
            Les calculs de structure, ferraillage et fondations exigent toujours la validation d’un ingénieur génie civil qualifié. Les prix trouvés sur Internet restent indicatifs jusqu’à réception d’un devis fournisseur.
          </p>
        </div>
      </div>

      {/* Espace conversationnel libre */}
      <div className="lg:col-span-8 bg-white border border-slate-200/90 rounded-2xl flex flex-col min-h-[600px] lg:h-[720px] overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-[#14243A] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#203B59] border border-[#7892AA]/30 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-[#FFB15C]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-display font-bold text-white truncate">
                Conversation libre avec NIA
              </h3>
              <p className="text-[11px] text-[#B2C3D4] truncate">
                {organization.name} · Profil {userRoleLabel} · Mémoire active
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetConversation}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#203B59] hover:bg-[#2b4c70] text-slate-100 text-[11px] font-medium border border-[#7892AA]/30 transition-colors"
              aria-label="Démarrer une nouvelle conversation"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#FFB15C]" />
              Nouvelle conversation
            </button>
          </div>
        </div>

        {/* Fil des messages */}
        <div
          ref={chatScrollRef}
          className="flex-1 overflow-y-auto btp-scroll-light p-4 sm:p-5 space-y-4 bg-[#F5F7FA]/55"
        >
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm shadow-xs ${
                  msg.role === 'user'
                    ? 'bg-[#14243A] text-white border border-[#203B59]'
                    : msg.isError
                      ? 'bg-red-50 border border-red-200 text-red-900'
                      : 'bg-white border border-slate-200/90 text-[#14243A]'
                }`}
              >
                {msg.isError && (
                  <p className="text-xs font-semibold text-red-700 flex items-center gap-1.5 mb-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    Information / Incident service NIA
                  </p>
                )}

                {/* Étapes réelles exécutées */}
                {msg.role === 'assistant' && msg.steps && msg.steps.length > 0 && (
                  <div className="mb-2.5 pb-2 border-b border-slate-100 flex flex-wrap gap-1.5">
                    {msg.steps.map((st) => (
                      <span
                        key={st.id}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium border ${
                          st.status === 'warning'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-[#F5F7FA] text-[#203B59] border-slate-200'
                        }`}
                        title={st.detail || st.label}
                      >
                        {getStepIcon(st.phase)}
                        <span>{st.label}</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Pièces jointes du message utilisateur */}
                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {msg.attachments.map((att) => (
                      <span
                        key={att.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/15 border border-white/20 text-[11px] text-slate-100"
                      >
                        <Paperclip className="w-3 h-3 text-[#FFB15C]" />
                        {att.name} ({att.sizeKB} Ko)
                      </span>
                    ))}
                  </div>
                )}

                {msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap leading-relaxed text-[13.5px]">
                    {msg.content}
                  </p>
                ) : (
                  <NiaMarkdown content={msg.content} />
                )}

                {/* Avertissement transparence si recherche web indisponible ou sans sources */}
                {msg.role === 'assistant' &&
                  (msg.searchStatus === 'unavailable' || msg.searchStatus === 'no_sources') && (
                    <div className="mt-2.5 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11.5px] text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        {msg.searchStatus === 'unavailable'
                          ? 'La recherche Internet était indisponible pour cette requête : aucune donnée externe récente n’a été inventée.'
                          : 'Recherche Google exécutée, mais aucune source web citable suffisamment fiable n’a été renvoyée pour ces chiffres.'}
                      </span>
                    </div>
                  )}

                {/* Sources Web vérifiées */}
                {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-2">
                    <p className="text-[11px] font-bold text-[#203B59] flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-[#FF8A24]" />
                      Sources consultées sur le web ({msg.sources.length})
                    </p>
                    {msg.webSearchQueries && msg.webSearchQueries.length > 0 && (
                      <p className="text-[10.5px] text-slate-500">
                        Requêtes : {msg.webSearchQueries.join(' · ')}
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {msg.sources.map((src) => {
                        const checked = sanitizeExternalUrl(src.uri);
                        if (!checked.valid) return null;
                        return (
                          <a
                            key={checked.url}
                            href={checked.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#F5F7FA] border border-slate-200 hover:border-[#FF8A24] text-[11px] text-[#14243A] transition-colors"
                          >
                            <span className="truncate font-medium">
                              {src.title} ({src.domain})
                            </span>
                            <ExternalLink className="w-3 h-3 text-[#C25400] shrink-0" />
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Propositions dynamiques issues de la conversation */}
                {msg.role === 'assistant' &&
                  msg.proposedActions &&
                  msg.proposedActions.length > 0 &&
                  !isClient &&
                  !isWorker && (
                    <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-2">
                      <p className="text-[11px] font-bold text-[#C25400]">
                        Actions proposées par NIA (confirmation requise) :
                      </p>
                      {msg.proposedActions.map((prop) => {
                        const isDone = acceptedIds.includes(prop.id);
                        const isDismissed = dismissedIds.includes(prop.id);
                        return (
                          <div
                            key={prop.id}
                            className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200 space-y-2"
                          >
                            <div>
                              <p className="text-xs font-bold text-[#14243A]">{prop.title}</p>
                              <p className="text-[11px] text-slate-600 mt-0.5">
                                {prop.description}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5 italic">
                                {prop.impactPreview}
                              </p>
                            </div>
                            {isDone ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Brouillon généré après confirmation
                              </span>
                            ) : isDismissed ? (
                              <span className="text-[11px] text-slate-400">
                                Proposition ignorée
                              </span>
                            ) : (
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDismissedIds((prev) => [...prev, prop.id])
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                                >
                                  <X className="w-3 h-3" />
                                  Refuser
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingProposal({ ...prop, sourceMessageId: msg.id })
                                  }
                                  className="btp-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-lg"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  Accepter
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                <span
                  className={`block mt-2 text-[10px] ${
                    msg.role === 'user' ? 'text-[#B2C3D4]' : 'text-slate-500'
                  }`}
                >
                  {msg.timestamp}
                </span>
              </div>
            </div>
          ))}

          {/* Flux SSE temps réel en cours */}
          {loading && (
            <div className="flex justify-start">
              <div className="max-w-[92%] sm:max-w-[85%] bg-white border border-slate-200 rounded-2xl px-4 py-3 text-sm shadow-xs space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#203B59]">
                  <Loader2 className="w-4 h-4 text-[#FF8A24] animate-spin shrink-0" />
                  <span>NIA traite votre demande...</span>
                </div>

                {liveSteps.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {liveSteps.map((st) => (
                      <span
                        key={st.id}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium border ${
                          st.status === 'warning'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-[#F5F7FA] text-[#203B59] border-slate-200'
                        }`}
                      >
                        {getStepIcon(st.phase)}
                        <span>{st.label}</span>
                      </span>
                    ))}
                  </div>
                )}

                {streamingText && (
                  <div className="pt-1 border-t border-slate-100">
                    <NiaMarkdown content={streamingText} />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Barre optionnelle d'exemples rapides (non bloquante) */}
        <div className="border-t border-slate-200/80 bg-white px-4 py-1.5">
          <button
            type="button"
            onClick={() => setShowExamples((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] font-medium text-slate-500 hover:text-[#14243A] py-1"
            aria-expanded={showExamples}
          >
            <span>Exemples de questions libres (facultatifs)</span>
            {showExamples ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
          {showExamples && (
            <div className="pb-2 pt-1 flex gap-2 overflow-x-auto btp-scroll-light">
              {OPTIONAL_EXAMPLE_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleSend(prompt)}
                  disabled={loading}
                  className="px-3 py-1.5 text-xs font-medium text-[#203B59] bg-[#F5F7FA] border border-slate-200 rounded-xl hover:border-[#FF8A24] hover:bg-[#FF8A24]/10 hover:text-[#14243A] transition-colors whitespace-nowrap shrink-0"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Zone de saisie libre + pièces jointes */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-3 sm:p-4 border-t border-slate-200 bg-white space-y-2"
        >
          {attachmentError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
              {attachmentError}
            </p>
          )}

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5F7FA] border border-slate-200 text-xs text-[#14243A]"
                >
                  <Paperclip className="w-3 h-3 text-[#C25400]" />
                  <span className="truncate max-w-[180px]">{att.name}</span>
                  <span className="text-[10px] text-slate-500">({att.sizeKB} Ko)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                    }
                    className="text-slate-400 hover:text-red-600"
                    aria-label={`Retirer ${att.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2 sm:gap-3">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.txt,.csv,.json,.md,.doc,.docx,.xls,.xlsx"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loading || attachments.length >= 3}
              title="Joindre un fichier (photo, PDF, devis, CSV...)"
              aria-label="Joindre un fichier local"
              className="p-2.5 rounded-xl border border-slate-300 bg-[#F5F7FA] text-[#203B59] hover:border-[#FF8A24] hover:text-[#14243A] disabled:opacity-40 shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowProjectFilesModal(true)}
              disabled={loading || attachments.length >= 3 || authorizedProjectFiles.length === 0}
              title="Joindre un document ou une photo du projet"
              aria-label="Joindre un document du projet BTP PRO"
              className="p-2.5 rounded-xl border border-slate-300 bg-[#F5F7FA] text-[#203B59] hover:border-[#FF8A24] hover:text-[#14243A] disabled:opacity-40 shrink-0"
            >
              <FolderOpen className="w-4 h-4" />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              placeholder="Posez librement n’importe quelle question à NIA (chantiers, prix matériaux au Sénégal, calculs, normes, suivi...) — Entrée pour envoyer, Maj+Entrée pour saut de ligne"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              aria-label="Message pour NIA"
              disabled={loading}
              className="flex-1 resize-none px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-[#F5F7FA] focus:bg-white focus:outline-none focus:border-[#FF8A24] leading-snug"
            />

            {loading ? (
              <button
                type="button"
                onClick={handleStopStreaming}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-xl bg-slate-800 text-white hover:bg-slate-900 shrink-0"
                aria-label="Arrêter la réponse"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Arrêter
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="btp-btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-sm rounded-xl disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Envoyer</span>
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Sélecteur de documents/photos autorisés du chantier */}
      <Modal
        open={showProjectFilesModal}
        onClose={() => setShowProjectFilesModal(false)}
        title="Joindre un document ou média BTP PRO"
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Seuls les documents et photos autorisés pour votre organisation ({organization.name}) et votre rôle ({userRoleLabel}) sont affichés.
          </p>
          {authorizedProjectFiles.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Aucun document ou média accessible pour ce profil.
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {authorizedProjectFiles.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => handleAttachProjectFile(doc)}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-[#F5F7FA] flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#14243A] truncate">{doc.title}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {doc.category} · {doc.projectName} · {doc.date}
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold text-[#C25400] shrink-0">
                    Joindre
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingProposal)}
        onClose={() => setPendingProposal(null)}
        onConfirm={handleExecuteProposal}
        title={pendingProposal?.title || 'Confirmer la proposition NIA'}
        message={
          pendingProposal
            ? `${pendingProposal.description} — ${pendingProposal.impactPreview}`
            : ''
        }
        confirmLabel="Confirmer et créer le brouillon"
      />
    </div>
  );
};
