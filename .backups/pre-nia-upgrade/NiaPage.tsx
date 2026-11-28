import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  FilePlus2,
  Send,
  ShieldCheck,
  ShoppingCart,
  X,
} from 'lucide-react';
import type {
  AppTab,
  BtpAppState,
  Organization,
  PurchaseOrder,
} from '../types/btp';
import {
  askNiaAssistant,
  buildNiaActionProposals,
  computeLocalSiteBrief,
  generateDailyReportDraftFromContext,
  type NiaActionProposal,
  type NiaChatMessage,
} from '../services/niaService';
import { createId, filterByOrganization } from '../services/repository';
import { formatXOF } from '../utils/calculations';
import { ConfirmDialog } from '../components/ui/Modal';

interface NiaPageProps {
  state: BtpAppState;
  organization: Organization;
  userRoleLabel: string;
  currentUserName: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  onNavigate?: (tab: AppTab, projectId?: string) => void;
}

const SUGGESTED_PROMPTS = [
  'Fais-moi un bilan complet multi-chantiers et compare leurs avancées.',
  'Quels matériaux dois-je commander en priorité cette semaine ?',
  'Analyse mes tâches en retard ou bloquantes et propose un plan de rattrapage.',
  'Quel est l’impact des demandes de modifications en cours ?',
  'Résume nos réserves qualité ouvertes et incidents sécurité.',
  'Compare nos derniers prix fournisseurs et recommande les achats prioritaires.',
];

export const NiaPage: React.FC<NiaPageProps> = ({
  state,
  organization,
  userRoleLabel,
  currentUserName,
  onUpdateState,
  onNavigate,
}) => {
  const brief = useMemo(
    () => computeLocalSiteBrief(state, organization.id),
    [state, organization.id]
  );
  const allProposals = useMemo(
    () => buildNiaActionProposals(state, organization.id),
    [state, organization.id]
  );
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [pendingProposal, setPendingProposal] = useState<NiaActionProposal | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    text: string;
    targetTab: AppTab;
  } | null>(null);

  const visibleProposals = useMemo(
    () => allProposals.filter((p) => !dismissedIds.includes(p.id)),
    [allProposals, dismissedIds]
  );

  const [messages, setMessages] = useState<NiaChatMessage[]>([
    {
      id: 'nia-welcome',
      role: 'assistant',
      content: `Bonjour ! Je suis NIA, votre conseillère BTP pour « ${organization.name} ». Je consulte en direct vos ${brief.projectsCount} projet(s), vos budgets en FCFA, vos stocks et vos tâches sans jamais modifier vos données sans votre validation.`,
      timestamp: new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSend = async (promptText?: string) => {
    const query = (promptText ?? input).trim();
    if (!query || loading) return;

    const userMsg: NiaChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: query,
      timestamp: new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!promptText) setInput('');
    setLoading(true);

    try {
      const result = await askNiaAssistant({
        message: query,
        history: nextHistory,
        state,
        organization,
        userRoleLabel,
      });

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
        },
      ]);
    } catch (err: unknown) {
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
    } finally {
      setLoading(false);
    }
  };

  const handleExecuteProposal = () => {
    if (!pendingProposal) return;
    const prop = pendingProposal;
    const today = new Date().toISOString().slice(0, 10);

    if (prop.kind === 'draft_order' && prop.materialId && prop.suggestedQty) {
      const mat = filterByOrganization(state.materialsCatalog, organization.id).find(
        (m) => m.id === prop.materialId
      );
      const supplier = filterByOrganization(state.suppliers, organization.id)[0];
      const linkedPart = filterByOrganization(state.parts, organization.id).find(
        (pt) => pt.projectId === (prop.projectId || '') && !pt.archived
      );
      if (mat) {
        const order: PurchaseOrder = {
          id: createId('cmd'),
          organizationId: organization.id,
          projectId: prop.projectId || '',
          partId: linkedPart?.id || '',
          supplierId: supplier?.id || '',
          reference: `CMD-NIA-${Date.now().toString().slice(-4)}`,
          date: today,
          expectedDeliveryDate: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10),
          status: 'brouillon',
          totalAmount: Math.round(prop.suggestedQty * mat.estimatedUnitPrice),
          items: [
            {
              materialId: mat.id,
              materialName: mat.name,
              unit: mat.unit,
              quantity: prop.suggestedQty,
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
              details: `Brouillon ${order.reference} (${mat.name} × ${prop.suggestedQty} ${mat.unit})`,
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
    } else if (prop.kind === 'draft_daily_report' && prop.projectId) {
      const draftReport = generateDailyReportDraftFromContext(
        state,
        organization.id,
        prop.projectId,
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
    }

    setDismissedIds((prev) => [...prev, prop.id]);
    setPendingProposal(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Contexte temps réel calculé depuis les données de l'app */}
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#14243A] text-[#FFB15C] rounded-xl flex items-center justify-center shrink-0 border border-[#203B59]">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-display font-bold text-[#14243A]">
                NIA — Conseillère BTP
              </h2>
              <p className="text-xs text-slate-500">
                Analyse sur les données réelles du tenant actif
              </p>
            </div>
          </div>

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

          <div className="space-y-1.5 text-xs pt-2 border-t border-slate-100">
            <p className="font-bold text-[#14243A]">Signaux détectés en direct :</p>
            <p className="text-slate-600">
              • Tâches bloquées / en retard : <strong className="text-[#14243A]">{brief.blockedTasksCount}</strong> /{' '}
              <strong className="text-[#14243A]">{brief.delayedTasksCount}</strong>
            </p>
            <p className="text-slate-600">
              • Réserves qualité / Incidents sécurité : <strong className="text-[#14243A]">{brief.openReservesCount}</strong> /{' '}
              <strong className="text-[#14243A]">{brief.openIncidentsCount}</strong>
            </p>
            <p className="text-slate-600">
              • Modifications en attente : <strong className="text-[#14243A]">{brief.pendingChangesCount}</strong>
            </p>
            <p className="text-slate-600">
              • Stocks faibles :{' '}
              <strong className="text-[#14243A]">
                {brief.lowStockNames.length > 0
                  ? brief.lowStockNames.join(', ')
                  : 'Aucun'}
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

          {visibleProposals.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              Aucune nouvelle proposition en attente pour cette organisation.
            </p>
          ) : (
            <div className="space-y-3">
              {visibleProposals.map((prop) => (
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
                      <p className="text-[11px] text-slate-500 mt-1 italic">{prop.impactPreview}</p>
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
            Les recommandations portant sur la structure, le ferraillage, les fondations et la sécurité doivent être validées par un ingénieur qualifié. NIA n’exécute aucune transaction ni suppression sans votre confirmation explicite.
          </p>
        </div>
      </div>

      {/* Espace de conversation */}
      <div className="lg:col-span-8 bg-white border border-slate-200/90 rounded-2xl flex flex-col h-[560px] lg:h-[640px] overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-[#14243A] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#203B59] border border-[#7892AA]/30 flex items-center justify-center">
              <Bot className="w-4 h-4 text-[#FFB15C]" />
            </div>
            <div>
              <h3 className="text-sm font-display font-bold text-white">
                Conversation avec NIA
              </h3>
              <p className="text-[11px] text-[#B2C3D4]">
                Contexte injecté : {organization.name} · Profil {userRoleLabel}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#203B59] text-[#FFB15C] text-[11px] font-semibold border border-[#7892AA]/30">
            Validation humaine active
          </span>
        </div>

        <div className="flex-1 overflow-y-auto btp-scroll-light p-5 space-y-4 bg-[#F5F7FA]/55">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap shadow-xs ${
                  msg.role === 'user'
                    ? 'bg-[#14243A] text-white border border-[#203B59]'
                    : msg.isError
                      ? 'bg-red-50 border border-red-200 text-red-900'
                      : 'bg-white border border-slate-200/90 text-[#14243A]'
                }`}
              >
                {msg.isError && (
                  <p className="text-xs font-semibold text-red-700 flex items-center gap-1.5 mb-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    Service Gemini requis
                  </p>
                )}
                <p>{msg.content}</p>
                <span
                  className={`block mt-1.5 text-[10px] ${
                    msg.role === 'user' ? 'text-[#B2C3D4]' : 'text-slate-500'
                  }`}
                >
                  {msg.timestamp}
                </span>
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="bg-white border border-slate-200 text-[#203B59] rounded-2xl px-4 py-3 text-xs font-medium shadow-xs">
                NIA analyse vos chantiers, budgets et stocks...
              </div>
            </div>
          )}
        </div>

        {/* Questions rapides */}
        <div className="px-4 py-2.5 border-t border-slate-200/80 bg-white flex gap-2 overflow-x-auto btp-scroll-light">
          {SUGGESTED_PROMPTS.map((prompt) => (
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

        {/* Zone de saisie */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-slate-200 flex items-center gap-3 bg-white"
        >
          <input
            type="text"
            placeholder="Posez une question à NIA sur vos chantiers, matériaux ou finances..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
            className="flex-1 px-4 py-2.5 text-sm border border-slate-300 rounded-xl bg-[#F5F7FA] focus:bg-white focus:outline-none focus:border-[#FF8A24]"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="btp-btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-sm rounded-xl disabled:opacity-50 shrink-0"
          >
            <Send className="w-4 h-4" />
            Envoyer
          </button>
        </form>
      </div>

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
