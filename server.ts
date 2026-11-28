import 'dotenv/config';
import crypto from 'node:crypto';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import {
  FunctionDeclaration,
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionCall,
  type Part,
} from '@google/genai';
import { ROLE_LABELS, getMediaPermissions } from './src/config/btpConstants.ts';
import type { ClientPortalConfig, TenantType, UserRole } from './src/types/btp.ts';
import {
  buildCompactNiaDatasetSummary,
  executeBtpCalculation,
  executeInspectSiteData,
  extractGroundedSources,
  shouldAttemptExternalWebSearch,
  type NiaDynamicProposal,
  type NiaExecutionStep,
  type NiaGroundedSource,
  type NiaScopedDataset,
} from './src/utils/niaServerEngine.ts';
import {
  enforceServerNiaDatasetScope,
  isRoleAllowedForAdminApi,
  isRoleAllowedForStorageUpload,
  normalizeStorageObjectPath,
  type VerifiedSessionContext,
} from './src/utils/rbacPolicy.ts';
import { ServerAuthStore, parseCookieHeader } from './src/utils/serverAuthStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_ID = 'gemini-4-hydrogen';
const FALLBACK_MODEL_ID = 'gemini-3.1-flash-lite';
const SESSION_COOKIE_NAME = 'btp_session';
const GEMINI_CALL_TIMEOUT_MS = 22_000;

const authStore = new ServerAuthStore(process.env.SESSION_SECRET);

function isSupabaseServerConfigured(): boolean {
  const url = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anon = String(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return Boolean(url && anon && url.startsWith('https://'));
}

function getSupabaseServerClients() {
  const url = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anon = String(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const serviceRole = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !anon) return null;
  return {
    anonClient: createClient(url, anon, { auth: { persistSession: false } }),
    serviceClient: serviceRole
      ? createClient(url, serviceRole, { auth: { persistSession: false } })
      : null,
  };
}

interface NiaMessagePayload {
  role: 'user' | 'assistant';
  content: string;
}

interface NiaAttachmentPayload {
  id?: string;
  name?: string;
  mimeType?: string;
  sizeKB?: number;
  kind?: 'image' | 'pdf' | 'text' | 'project_doc';
  base64Data?: string;
  textContent?: string;
  projectSummary?: string;
}

interface NiaChatRequestBody {
  message?: string;
  history?: NiaMessagePayload[];
  dataset?: NiaScopedDataset | null;
  clientPortalConfigs?: ClientPortalConfig[];
  contextSummary?: string;
  organizationName?: string;
  userRoleLabel?: string;
  attachments?: NiaAttachmentPayload[];
}

interface NiaArchitectRequestBody {
  briefSummary?: string;
  envelopeSummary?: string;
  selectedConceptLabel?: string;
  organizationName?: string;
}

type SearchStatus = 'none' | 'verified' | 'no_sources' | 'unavailable';

const ALLOWED_BINARY_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

// Note : ne JAMAIS demander au modèle d'invoquer une fonction nommée "googleSearch"
// (Google Search est un outil intégré côté serveur, pas une functionDeclaration).
const NIA_COPILOT_SYSTEM_INSTRUCTION = `Tu es NIA, le Copilote BTP intelligent de la plateforme BTP PRO (marché Sénégal & Afrique de l'Ouest, devise FCFA / XOF, fuseau Africa/Dakar).

LIBERTÉ DE CONVERSATION & ADAPTATION :
- Comprends librement toute demande en langage naturel (simple, complexe, imprécise ou multi-étapes), ainsi que les documents, photos, devis, factures ou plans joints.
- Exploite le fil de la conversation pour répondre naturellement aux questions de suivi sans jamais obliger l'utilisateur à tout répéter.
- Distingue toujours les hypothèses discutées dans la conversation des DONNÉES OFFICIELLES BTP PRO du chantier.

MOTEUR D'ANALYSE & CHOIX DES CAPACITÉS :
1. Questions générales / connaissances techniques stables : réponds directement de manière claire et rigoureuse sans lancer de recherche inutile.
2. Questions sur les chantiers, budgets, dépenses, stocks, fournisseurs, tâches ou retards de l'utilisateur : utilise uniquement les fonctions déclarées \`inspecter_donnees_chantier\` et les données officielles BTP PRO de l'organisation active. N'invente JAMAIS un stock, un montant, une facture ou une tâche absente. Si une donnée manque ou appartient à une autre organisation, dis-le explicitement.
3. Questions nécessitant des informations récentes ou externes (prix actuels ciment/fer/sable/matériaux au Sénégal, normes, comparaison de matériaux) : utilise uniquement la recherche Google intégrée lorsque disponible, sans jamais tenter d'appeler une fonction personnalisée nommée googleSearch.
   - Ne prétends JAMAIS avoir effectué une recherche si aucune source web n'a été consultée.
   - Pour les prix trouvés sur Internet : précise la date de consultation, la zone géographique, la source et rappelle qu'un prix web indicatif n'est PAS un devis fournisseur confirmé.
4. Questions nécessitant des calculs : utilise la fonction déclarée \`calculer_btp\` pour effectuer des calculs déterministes vérifiables.
5. Actions opérationnelles ou financières : utilise la fonction déclarée \`proposer_action_btp\` pour préparer une proposition soumise à confirmation humaine explicite. Tu ne modifies JAMAIS directement les données ou finances.

QUALITÉ & TRANSPARENCE DES RÉPONSES :
- Adapte la profondeur à la question : réponse concise pour une question simple ; analyse structurée pour une question complexe.
- Distingue clairement : [Données BTP PRO], [Calculs / Estimations], [Hypothèses], [Informations Web] et [Recommandations].
- Pour tout conseil touchant à la structure ou à la sécurité chantier, rappelle obligatoirement la validation par un ingénieur génie civil qualifié.
- Réponds exclusivement en français professionnel.`;

const INSPECT_DATA_DECL: FunctionDeclaration = {
  name: 'inspecter_donnees_chantier',
  description:
    'Consulte les données internes officielles et autorisées BTP PRO de l’organisation active (projets, parties, budgets, dépenses, stocks matériaux, planning/retards, écarts, fournisseurs, qualité, sécurité, personnel, documents). À appeler pour toute question portant sur un chantier réel de l’utilisateur.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      domain: {
        type: Type.STRING,
        description:
          'Domaine à inspecter: tout, budget_depenses, stocks_materiaux, planning_retards, analyse_ecarts, personnel',
      },
      projectName: {
        type: Type.STRING,
        description: 'Nom optionnel du chantier ou projet demandé par l’utilisateur.',
      },
      keyword: {
        type: Type.STRING,
        description: 'Mot-clé optionnel (ex: ciment, terrasse, carrelage, bitume).',
      },
    },
    required: ['domain'],
  },
};

const CALCULATE_BTP_DECL: FunctionDeclaration = {
  name: 'calculer_btp',
  description:
    'Effectue un calcul déterministe BTP (quantités de matériaux avec déduction du stock BTP PRO disponible, ou simulation budgétaire au Sénégal selon surface, niveaux, région et standing).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      calculationType: {
        type: Type.STRING,
        description: "'materiaux' pour un calcul de matériaux, ou 'budget_construction' pour une simulation budgétaire m² au Sénégal.",
      },
      workType: {
        type: Type.STRING,
        description:
          "Pour calculationType='materiaux': maconnerie_mur, cloture, dalle_beton, fondations, enduit, carrelage, peinture.",
      },
      quantity: {
        type: Type.NUMBER,
        description: 'Surface en m² ou volume en m³ selon workType.',
      },
      thicknessCm: {
        type: Type.NUMBER,
        description: 'Épaisseur en cm (optionnel pour dalle_beton).',
      },
      wastePercent: {
        type: Type.NUMBER,
        description: 'Marge de perte/casse en % (par défaut 8).',
      },
      builtAreaSqm: {
        type: Type.NUMBER,
        description: "Pour calculationType='budget_construction': surface bâtie totale en m².",
      },
      floors: {
        type: Type.NUMBER,
        description: 'Nombre de niveaux (1 = R+0, 2 = R+1, etc.).',
      },
      region: {
        type: Type.STRING,
        description: 'Région au Sénégal (Dakar, Thiès, Saint-Louis, Mbour, Ziguinchor...).',
      },
      finishTier: {
        type: Type.STRING,
        description: 'economique, standard, ou haut_de_gamme.',
      },
    },
    required: ['calculationType'],
  },
};

const PROPOSE_ACTION_DECL: FunctionDeclaration = {
  name: 'proposer_action_btp',
  description:
    'Prépare une proposition d’action concrète soumise à validation humaine explicite dans l’interface BTP PRO (brouillon de commande, rapport journalier, note budgétaire, variante ou ajustement planning). Ne modifie jamais directement la base.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      kind: {
        type: Type.STRING,
        description:
          'draft_order | draft_daily_report | draft_budget_note | draft_planning_adjustment | draft_change_request',
      },
      title: {
        type: Type.STRING,
        description: 'Titre court et clair de l’action proposée.',
      },
      description: {
        type: Type.STRING,
        description: 'Description détaillée de l’action à valider par l’utilisateur.',
      },
      rationale: {
        type: Type.STRING,
        description: 'Justification technique ou financière.',
      },
      impactPreview: {
        type: Type.STRING,
        description: 'Aperçu de l’impact budgétaire, délai ou stock avant confirmation.',
      },
      projectId: {
        type: Type.STRING,
        description: 'ID du projet concerné si connu dans le dataset.',
      },
      materialId: {
        type: Type.STRING,
        description: 'ID du matériau si kind=draft_order.',
      },
      suggestedQty: {
        type: Type.NUMBER,
        description: 'Quantité suggérée si kind=draft_order.',
      },
      estimatedCostDelta: {
        type: Type.NUMBER,
        description: 'Impact financier estimatif en FCFA (si applicable).',
      },
      estimatedDaysDelta: {
        type: Type.NUMBER,
        description: 'Impact délai estimé en jours (si applicable).',
      },
    },
    required: ['kind', 'title', 'description', 'rationale', 'impactPreview'],
  },
};

const HYBRID_TOOLS = [
  { googleSearch: {} },
  {
    functionDeclarations: [
      INSPECT_DATA_DECL,
      CALCULATE_BTP_DECL,
      PROPOSE_ACTION_DECL,
    ],
  },
];

const INTERNAL_ONLY_TOOLS = [
  {
    functionDeclarations: [
      INSPECT_DATA_DECL,
      CALCULATE_BTP_DECL,
      PROPOSE_ACTION_DECL,
    ],
  },
];

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Requête annulée.');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      const err = new Error(`Délai dépassé (${ms} ms)`);
      err.name = 'AbortError';
      reject(err);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Requête annulée par le client.');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

function isTransientModelError(err: unknown): boolean {
  const errObj = err as { status?: number; message?: string };
  const status = typeof errObj?.status === 'number' ? errObj.status : 0;
  const raw = err instanceof Error ? err.message : String(err || '');
  return (
    status === 429 ||
    status === 503 ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('high demand')
  );
}

async function runWithModelFallback<T>(
  operation: (modelId: string) => Promise<T>
): Promise<{ result: T; modelUsed: string }> {
  const candidates = [MODEL_ID, FALLBACK_MODEL_ID];
  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const result = await operation(model);
      return { result, modelUsed: model };
    } catch (err) {
      lastError = err;
      if (!isTransientModelError(err) || i === candidates.length - 1) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw lastError;
}

function formatGeminiError(err: unknown): { status: number; code: string; message: string } {
  const errObj = err as { status?: number; message?: string; name?: string };
  const rawMessage = err instanceof Error ? err.message : String(err || 'Erreur serveur');
  const status = typeof errObj?.status === 'number' ? errObj.status : 500;
  console.error('[NIA Gemini Error]', { status, code: errObj?.name || 'ERR', detail: rawMessage.slice(0, 260) });

  if (errObj?.name === 'AbortError' || rawMessage.toLowerCase().includes('timeout') || rawMessage.includes('Délai dépassé')) {
    return {
      status: 504,
      code: 'TIMEOUT',
      message:
        'Le délai de réponse de NIA a expiré. Essayez de préciser votre demande ou de scinder une analyse très volumineuse.',
    };
  }
  if (status === 503 || rawMessage.includes('UNAVAILABLE') || rawMessage.includes('high demand')) {
    return {
      status: 503,
      code: 'MODEL_OVERLOADED',
      message:
        'Les serveurs Gemini connaissent un pic temporaire de charge (503). Veuillez réessayer dans quelques secondes.',
    };
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message:
        'Le quota de requêtes Gemini / recherche est temporairement saturé (429). Réessayez dans quelques instants ou vérifiez votre facturation dans Settings > Secrets.',
    };
  }
  if (status === 403 || rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      code: 'API_KEY_ERROR',
      message:
        'La clé API Gemini configurée côté serveur est invalide ou manque d’autorisations. Vérifiez GEMINI_API_KEY dans Settings > Secrets.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    code: 'GEMINI_API_ERROR',
    message: 'Impossible d’obtenir une réponse de NIA pour le moment. Veuillez réessayer.',
  };
}

function buildConversationContents(params: {
  message: string;
  history: NiaMessagePayload[];
  attachments: NiaAttachmentPayload[];
}): Content[] {
  const contents: Content[] = [];

  for (const h of params.history.slice(-12)) {
    const text = String(h.content || '').trim().slice(0, 4000);
    if (!text) continue;
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text }],
    });
  }

  const userParts: Part[] = [];
  for (const att of params.attachments.slice(0, 3)) {
    const safeName = String(att.name || 'piece-jointe').slice(0, 120);
    const mime = String(att.mimeType || '').toLowerCase();

    if (
      att.base64Data &&
      ALLOWED_BINARY_MIMES.has(mime) &&
      att.base64Data.length <= 6 * 1024 * 1024
    ) {
      userParts.push({
        text: `[Pièce jointe binaire : ${safeName} (${mime}, ${att.sizeKB ?? 0} Ko)]`,
      });
      userParts.push({
        inlineData: {
          mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
          data: att.base64Data,
        },
      });
    } else if (att.textContent) {
      userParts.push({
        text: `[Contenu du document joint "${safeName}"]\n${String(att.textContent).slice(0, 12000)}`,
      });
    } else if (att.projectSummary) {
      userParts.push({
        text: `[Document / photo issu de BTP PRO : ${safeName}]\n${String(att.projectSummary).slice(0, 2500)}`,
      });
    }
  }

  userParts.push({ text: params.message });
  contents.push({
    role: 'user',
    parts: userParts,
  });

  return contents;
}

function buildSystemInstructionWithScope(params: {
  dataset: NiaScopedDataset | null;
  contextSummary?: string;
  session: VerifiedSessionContext;
}): string {
  const today = new Date().toISOString().slice(0, 10);
  const compactSummary = buildCompactNiaDatasetSummary(params.dataset, params.contextSummary);
  const orgName =
    params.dataset?.permissionsContext?.organizationName || params.session.organizationName;
  const roleLabel =
    ROLE_LABELS[params.session.role] ||
    params.dataset?.permissionsContext?.userRoleLabel ||
    'Utilisateur';

  return [
    NIA_COPILOT_SYSTEM_INSTRUCTION,
    '',
    `DATE COURANTE SERVEUR : ${today} (Fuseau Africa/Dakar)`,
    `ORGANISATION ACTIVE AUTHENTIFIÉE (ISOLATION MULTI-TENANT STRICTE) : ${orgName}`,
    `PROFIL UTILISATEUR AUTHENTIFIÉ : ${roleLabel} (${params.session.role})`,
    params.dataset?.permissionsContext?.restrictedSections?.length
      ? `SECTIONS RESTREINTES POUR CE PROFIL : ${params.dataset.permissionsContext.restrictedSections.join(', ')}`
      : 'SECTIONS RESTREINTES : Aucune restriction spécifique hors isolation multi-tenant.',
    '',
    '--- SYNTHÈSE COMPACTE OFFICIELLE BTP PRO (POUR CETTE ORGANISATION UNIQUEMENT) ---',
    compactSummary,
    '--- FIN DE LA SYNTHÈSE COMPACTE ---',
  ].join('\n');
}

function executeToolCall(
  call: FunctionCall,
  dataset: NiaScopedDataset | null,
  proposedActions: NiaDynamicProposal[]
): {
  responsePayload: Record<string, unknown>;
  step: NiaExecutionStep;
} {
  const name = call.name || '';
  const args = (call.args || {}) as Record<string, unknown>;

  if (name === 'inspecter_donnees_chantier') {
    const result = executeInspectSiteData(dataset, {
      domain: typeof args.domain === 'string' ? args.domain : undefined,
      projectName: typeof args.projectName === 'string' ? args.projectName : undefined,
      keyword: typeof args.keyword === 'string' ? args.keyword : undefined,
    });
    return {
      responsePayload: result,
      step: {
        id: `step-data-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        phase: 'internal_data',
        label: 'Consultation des données BTP PRO',
        detail: `${String(args.domain || 'tout')}${args.projectName ? ` · ${args.projectName}` : ''}`,
        status: result.ok === false ? 'warning' : 'done',
      },
    };
  }

  if (name === 'calculer_btp') {
    const result = executeBtpCalculation(dataset, {
      calculationType: typeof args.calculationType === 'string' ? args.calculationType : undefined,
      workType: typeof args.workType === 'string' ? args.workType : undefined,
      quantity: typeof args.quantity === 'number' ? args.quantity : Number(args.quantity),
      thicknessCm: typeof args.thicknessCm === 'number' ? args.thicknessCm : undefined,
      wastePercent: typeof args.wastePercent === 'number' ? args.wastePercent : undefined,
      builtAreaSqm: typeof args.builtAreaSqm === 'number' ? args.builtAreaSqm : undefined,
      floors: typeof args.floors === 'number' ? args.floors : undefined,
      region: typeof args.region === 'string' ? args.region : undefined,
      finishTier: typeof args.finishTier === 'string' ? args.finishTier : undefined,
    });
    return {
      responsePayload: result,
      step: {
        id: `step-calc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        phase: 'calculation',
        label: 'Calcul technique & chiffrage BTP',
        detail: `${String(args.workType || args.calculationType || 'calcul')}`,
        status: 'done',
      },
    };
  }

  if (name === 'proposer_action_btp') {
    const validKinds = new Set([
      'draft_order',
      'draft_daily_report',
      'draft_budget_note',
      'draft_planning_adjustment',
      'draft_change_request',
    ]);
    const kind =
      typeof args.kind === 'string' && validKinds.has(args.kind)
        ? (args.kind as NiaDynamicProposal['kind'])
        : 'draft_budget_note';

    const proposal: NiaDynamicProposal = {
      id: `nia-prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      title: String(args.title || 'Proposition NIA').slice(0, 140),
      description: String(args.description || '').slice(0, 400),
      rationale: String(args.rationale || '').slice(0, 300),
      impactPreview: String(args.impactPreview || 'Validation humaine requise avant application.').slice(0, 300),
      projectId: typeof args.projectId === 'string' ? args.projectId : dataset?.projets[0]?.id,
      materialId: typeof args.materialId === 'string' ? args.materialId : undefined,
      suggestedQty: typeof args.suggestedQty === 'number' ? args.suggestedQty : undefined,
      estimatedCostDelta:
        typeof args.estimatedCostDelta === 'number' ? args.estimatedCostDelta : undefined,
      estimatedDaysDelta:
        typeof args.estimatedDaysDelta === 'number' ? args.estimatedDaysDelta : undefined,
    };
    proposedActions.push(proposal);

    return {
      responsePayload: {
        ok: true,
        queuedForHumanConfirmation: true,
        proposalId: proposal.id,
        message:
          'Proposition enregistrée dans l’interface utilisateur. Elle ne sera exécutée que si l’utilisateur clique sur Accepter et confirme.',
      },
      step: {
        id: `step-prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        phase: 'synthesis',
        label: 'Proposition d’action préparée',
        detail: proposal.title,
        status: 'done',
      },
    };
  }

  return {
    responsePayload: { ok: false, error: `Outil inconnu: ${name}` },
    step: {
      id: `step-unk-${Date.now()}`,
      phase: 'internal_data',
      label: `Outil non reconnu (${name})`,
      status: 'warning',
    },
  };
}

interface OrchestrationCallbacks {
  onStep?: (step: NiaExecutionStep) => void;
  onDelta?: (text: string) => void;
  onSources?: (payload: {
    sources: NiaGroundedSource[];
    webSearchQueries: string[];
    searchStatus: SearchStatus;
  }) => void;
  onProposals?: (proposals: NiaDynamicProposal[]) => void;
}

interface OrchestrationResult {
  reply: string;
  model: string;
  sources: NiaGroundedSource[];
  webSearchQueries: string[];
  searchStatus: SearchStatus;
  steps: NiaExecutionStep[];
  proposedActions: NiaDynamicProposal[];
}

async function runNiaOrchestration(
  ai: GoogleGenAI,
  body: NiaChatRequestBody,
  session: VerifiedSessionContext,
  scopedDataset: NiaScopedDataset | null,
  signal?: AbortSignal,
  callbacks: OrchestrationCallbacks = {}
): Promise<OrchestrationResult> {
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const history = Array.isArray(body.history) ? body.history : [];
  const attachments = Array.isArray(body.attachments) ? body.attachments : [];

  const systemInstruction = buildSystemInstructionWithScope({
    dataset: scopedDataset,
    contextSummary: body.contextSummary,
    session,
  });

  const conversationContents = buildConversationContents({
    message,
    history,
    attachments,
  });

  const steps: NiaExecutionStep[] = [];
  const sourcesMap = new Map<string, NiaGroundedSource>();
  const querySet = new Set<string>();
  const proposedActions: NiaDynamicProposal[] = [];
  const accumulatedToolFindings: Array<{ name: string; result: Record<string, unknown> }> = [];

  const emitStep = (step: NiaExecutionStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    callbacks.onStep?.(step);
  };

  const mergeGrounding = (meta: unknown): boolean => {
    const extracted = extractGroundedSources(meta);
    let added = false;
    for (const q of extracted.webSearchQueries) {
      if (!querySet.has(q)) {
        querySet.add(q);
        added = true;
      }
    }
    for (const s of extracted.sources) {
      if (!sourcesMap.has(s.uri)) {
        sourcesMap.set(s.uri, s);
        added = true;
      }
    }
    return added;
  };

  emitStep({
    id: 'intent',
    phase: 'intent',
    label: 'Analyse de la demande et des permissions',
    detail: `${session.organizationName} · ${ROLE_LABELS[session.role]}`,
    status: 'done',
  });

  let finalText = '';
  let usedModel = MODEL_ID;
  let searchInvoked = false;
  let searchStatus: SearchStatus = 'none';
  const needsWebSearch = shouldAttemptExternalWebSearch(message);

  // --- VOIE PRINCIPALE : ORCHESTRATION HYBRIDE STREAMÉE (ou outils internes seuls si pas de recherche web nécessaire) ---
  const workingContents: Content[] = [...conversationContents];

  try {
    const activeTools = needsWebSearch ? HYBRID_TOOLS : INTERNAL_ONLY_TOOLS;
    const activeToolConfig = needsWebSearch ? { includeServerSideToolInvocations: true } : undefined;

    for (let turn = 0; turn < 3; turn++) {
      let emittedDeltaThisTurn = false;

      const runStreamTurn = async (modelId: string) => {
        const stream = await withTimeout(
          ai.models.generateContentStream({
            model: modelId,
            contents: workingContents,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              tools: activeTools,
              ...(activeToolConfig ? { toolConfig: activeToolConfig } : {}),
            },
          }),
          GEMINI_CALL_TIMEOUT_MS,
          signal
        );

        const turnModelParts: Part[] = [];
        const turnFunctionCalls: FunctionCall[] = [];
        let turnText = '';

        for await (const chunk of stream) {
          if (signal?.aborted) {
            const abortErr = new Error('Requête annulée par le client.');
            abortErr.name = 'AbortError';
            throw abortErr;
          }
          const cand = chunk.candidates?.[0];
          if (cand?.groundingMetadata) {
            const added = mergeGrounding(cand.groundingMetadata);
            if (querySet.size > 0 || sourcesMap.size > 0) {
              searchInvoked = true;
              searchStatus = sourcesMap.size > 0 ? 'verified' : 'no_sources';
              if (added) {
                emitStep({
                  id: 'web-search',
                  phase: 'web_search',
                  label:
                    sourcesMap.size > 0
                      ? `Recherche Google effectuée (${sourcesMap.size} source${sourcesMap.size > 1 ? 's' : ''})`
                      : 'Recherche Google exécutée (aucune source citable)',
                  detail: Array.from(querySet).join(' · ') || undefined,
                  status: sourcesMap.size > 0 ? 'done' : 'warning',
                });
                callbacks.onSources?.({
                  sources: Array.from(sourcesMap.values()),
                  webSearchQueries: Array.from(querySet),
                  searchStatus,
                });
              }
            }
          }

          const candParts = cand?.content?.parts;
          if (Array.isArray(candParts)) {
            for (const p of candParts) {
              turnModelParts.push(p);
            }
          }

          if (Array.isArray(chunk.functionCalls) && chunk.functionCalls.length > 0) {
            turnFunctionCalls.push(...chunk.functionCalls);
          }

          if (chunk.text && turnFunctionCalls.length === 0) {
            emittedDeltaThisTurn = true;
            turnText += chunk.text;
            callbacks.onDelta?.(chunk.text);
          }
        }

        return { turnModelParts, turnFunctionCalls, turnText };
      };

      const {
        result: { turnModelParts, turnFunctionCalls, turnText },
        modelUsed,
      } = await runWithModelFallback(async (modelId) => {
        try {
          return await runStreamTurn(modelId);
        } catch (err) {
          if (emittedDeltaThisTurn) {
            const wrapped = err instanceof Error ? err : new Error(String(err));
            (wrapped as { status?: number }).status = 500;
            throw wrapped;
          }
          throw err;
        }
      });
      usedModel = modelUsed;

      if (turnFunctionCalls.length === 0) {
        finalText = turnText.trim();
        break;
      }

      workingContents.push({
        role: 'model',
        parts:
          turnModelParts.length > 0
            ? turnModelParts
            : turnFunctionCalls.map((fc) => ({ functionCall: fc })),
      });

      const responseParts: Part[] = [];
      for (const fc of turnFunctionCalls) {
        const exec = executeToolCall(fc, scopedDataset, proposedActions);
        emitStep(exec.step);
        accumulatedToolFindings.push({
          name: fc.name || 'tool',
          result: exec.responsePayload,
        });
        responseParts.push({
          functionResponse: {
            id: fc.id,
            name: fc.name || 'unknown',
            response: exec.responsePayload,
          },
        });
      }

      if (proposedActions.length > 0) {
        callbacks.onProposals?.([...proposedActions]);
      }

      workingContents.push({
        role: 'user',
        parts: responseParts,
      });
    }
  } catch (hybridErr: unknown) {
    const hybridMsg = hybridErr instanceof Error ? hybridErr.message : String(hybridErr);
    const status = (hybridErr as { status?: number })?.status;
    console.warn('[NIA Hybrid Fallback]', { status, message: hybridMsg.slice(0, 260) });
    if (
      (hybridErr as { name?: string })?.name === 'AbortError' ||
      status === 403 ||
      hybridMsg.includes('API_KEY_INVALID') ||
      hybridMsg.includes('PERMISSION_DENIED')
    ) {
      throw hybridErr;
    }

    // --- VOIE DE REPLI OPTIMISÉE (conserve les outils déjà exécutés, évite tout appel redondant) ---
    if (accumulatedToolFindings.length === 0) {
      try {
        const { result: internalResp, modelUsed } = await runWithModelFallback((modelId) =>
          withTimeout(
            ai.models.generateContent({
              model: modelId,
              contents: workingContents,
              config: {
                systemInstruction,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                tools: INTERNAL_ONLY_TOOLS,
              },
            }),
            GEMINI_CALL_TIMEOUT_MS,
            signal
          )
        );
        usedModel = modelUsed;
        const calls = internalResp.functionCalls;
        if (calls && calls.length > 0) {
          for (const fc of calls) {
            const exec = executeToolCall(fc, scopedDataset, proposedActions);
            emitStep(exec.step);
            accumulatedToolFindings.push({ name: fc.name || 'tool', result: exec.responsePayload });
          }
          if (proposedActions.length > 0) {
            callbacks.onProposals?.([...proposedActions]);
          }
        } else if (!needsWebSearch && internalResp.text?.trim()) {
          finalText = internalResp.text.trim();
          callbacks.onDelta?.(finalText);
        }
      } catch {
        // Poursuite avec la synthèse compacte déjà dans systemInstruction
      }
    }

    let webSummary = '';
    if (!finalText && needsWebSearch && sourcesMap.size === 0) {
      try {
        const { result: searchResp, modelUsed } = await runWithModelFallback((modelId) =>
          withTimeout(
            ai.models.generateContent({
              model: modelId,
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Effectue une recherche factuelle et récente (marché BTP Sénégal / Afrique de l'Ouest si pertinent) pour répondre à cette demande : ${message}`,
                    },
                  ],
                },
              ],
              config: {
                tools: [{ googleSearch: {} }],
              },
            }),
            GEMINI_CALL_TIMEOUT_MS,
            signal
          )
        );
        usedModel = modelUsed;

        const meta = searchResp.candidates?.[0]?.groundingMetadata;
        mergeGrounding(meta);
        searchInvoked = true;
        searchStatus = sourcesMap.size > 0 ? 'verified' : 'no_sources';
        webSummary = searchResp.text?.trim() || '';

        emitStep({
          id: 'web-search',
          phase: 'web_search',
          label:
            sourcesMap.size > 0
              ? `Recherche Google effectuée (${sourcesMap.size} source${sourcesMap.size > 1 ? 's' : ''})`
              : 'Recherche Google exécutée (aucune source suffisamment fiable)',
          detail: Array.from(querySet).join(' · ') || undefined,
          status: sourcesMap.size > 0 ? 'done' : 'warning',
        });
        callbacks.onSources?.({
          sources: Array.from(sourcesMap.values()),
          webSearchQueries: Array.from(querySet),
          searchStatus,
        });
      } catch (searchErr: unknown) {
        const sMsg = searchErr instanceof Error ? searchErr.message : String(searchErr);
        const errStatus = (searchErr as { status?: number })?.status;
        console.warn('[NIA Google Search Unavailable]', { errStatus, message: sMsg.slice(0, 260) });
        searchStatus = 'unavailable';
        const reasonDetail =
          errStatus === 429 || sMsg.includes('RESOURCE_EXHAUSTED')
            ? 'Quota recherche Gemini saturé (429) — réponse basée sur le contexte interne'
            : errStatus === 503 || sMsg.includes('UNAVAILABLE')
              ? 'Service Gemini momentanément surchargé (503) — réponse basée sur le contexte interne'
              : 'Recherche Web indisponible — réponse basée uniquement sur les données internes BTP PRO';
        emitStep({
          id: 'web-search',
          phase: 'web_search',
          label: 'Recherche Internet indisponible',
          detail: reasonDetail,
          status: 'warning',
        });
        callbacks.onSources?.({
          sources: [],
          webSearchQueries: [],
          searchStatus: 'unavailable',
        });
      }
    }

    if (!finalText) {
      const synthesisPromptParts: string[] = [
        `Question de l'utilisateur : ${message}`,
        accumulatedToolFindings.length > 0
          ? `Résultats des outils internes déjà exécutés :\n${JSON.stringify(accumulatedToolFindings, null, 2)}`
          : '',
        webSummary
          ? `Résultats récents issus de Google Search :\n${webSummary}`
          : searchStatus === 'unavailable'
            ? "Note système : La recherche Internet était indisponible pour cette requête. Indique-le honnêtement à l'utilisateur et n'invente aucune information web récente."
            : '',
      ].filter(Boolean);

      const synthContents: Content[] = [
        ...conversationContents.slice(0, -1),
        { role: 'user', parts: [{ text: synthesisPromptParts.join('\n\n') }] },
      ];

      let emittedSynthDelta = false;
      const { result: synthTurn, modelUsed } = await runWithModelFallback(async (modelId) => {
        try {
          const stream = await withTimeout(
            ai.models.generateContentStream({
              model: modelId,
              contents: synthContents,
              config: {
                systemInstruction,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                tools: INTERNAL_ONLY_TOOLS,
              },
            }),
            GEMINI_CALL_TIMEOUT_MS,
            signal
          );

          const turnCalls: FunctionCall[] = [];
          let textAcc = '';

          for await (const chunk of stream) {
            if (Array.isArray(chunk.functionCalls) && chunk.functionCalls.length > 0) {
              turnCalls.push(...chunk.functionCalls);
            }
            if (chunk.text && turnCalls.length === 0) {
              emittedSynthDelta = true;
              textAcc += chunk.text;
              callbacks.onDelta?.(chunk.text);
            }
          }
          return { turnCalls, textAcc };
        } catch (err) {
          if (emittedSynthDelta) {
            const wrapped = err instanceof Error ? err : new Error(String(err));
            (wrapped as { status?: number }).status = 500;
            throw wrapped;
          }
          throw err;
        }
      });
      usedModel = modelUsed;

      if (synthTurn.turnCalls.length > 0) {
        for (const fc of synthTurn.turnCalls) {
          const exec = executeToolCall(fc, scopedDataset, proposedActions);
          emitStep(exec.step);
        }
        if (proposedActions.length > 0) {
          callbacks.onProposals?.([...proposedActions]);
        }
      }
      finalText = synthTurn.textAcc.trim();
    }
  }

  if (searchInvoked && sourcesMap.size === 0) {
    searchStatus = 'no_sources';
  }

  return {
    reply: finalText,
    model: usedModel,
    sources: Array.from(sourcesMap.values()),
    webSearchQueries: Array.from(querySet),
    searchStatus,
    steps,
    proposedActions,
  };
}

// --- RATE LIMITERS PAR CATÉGORIE ---
const rateLimitBuckets = new Map<string, number[]>();

function createRateLimiter(bucketPrefix: string, maxRequests: number, windowMs = 60_000) {
  return (req: Request, res: Response, next: () => void) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'local');
    const key = `${bucketPrefix}:${ip}`;
    const now = Date.now();
    const prev = (rateLimitBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (prev.length >= maxRequests) {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Trop de requêtes en une minute. Patientez quelques instants.',
      });
      return;
    }
    prev.push(now);
    rateLimitBuckets.set(key, prev);
    if (rateLimitBuckets.size > 4000) {
      const oldestKey = rateLimitBuckets.keys().next().value;
      if (oldestKey) rateLimitBuckets.delete(oldestKey);
    }
    next();
  };
}

// --- EXTRACTION & VÉRIFICATION DE SESSION SERVEUR ---
function extractRawToken(req: Request): string | null {
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

async function resolveSessionFromRequest(req: Request): Promise<VerifiedSessionContext | null> {
  const token = extractRawToken(req);
  if (!token) return null;

  // 1. Si Supabase est configuré, tenter d'abord la validation JWT Supabase
  if (isSupabaseServerConfigured()) {
    const clients = getSupabaseServerClients();
    if (clients) {
      const { data, error } = await clients.anonClient.auth.getUser(token);
      if (!error && data.user) {
        const dbClient = clients.serviceClient ?? createClient(
          String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''),
          String(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''),
          {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { persistSession: false },
          }
        );
        const { data: profile } = await dbClient
          .from('profiles')
          .select('id, organization_id, name, email, role, status, organizations(name, status)')
          .eq('auth_user_id', data.user.id)
          .maybeSingle();

        if (profile && profile.status === 'active') {
          const orgInfo = profile.organizations as unknown as { name?: string; status?: string } | null;
          if (orgInfo?.status === 'suspended') return null;
          return {
            userId: String(profile.id),
            email: String(profile.email || data.user.email || ''),
            name: String(profile.name || data.user.user_metadata?.full_name || 'Utilisateur'),
            organizationId: String(profile.organization_id),
            organizationName: String(orgInfo?.name || 'Organisation active'),
            role: profile.role as UserRole,
            isDemoSession: false,
            authMode: 'supabase',
            expiresAt: Date.now() + 60 * 60 * 1000,
          };
        }
      }
    }
  }

  // 2. Sinon (mode local / staging), valider le jeton HMAC-SHA256 signé côté serveur
  return authStore.verifyToken(token);
}

async function requireAuthMiddleware(req: Request, res: Response, next: () => void) {
  const session = await resolveSessionFromRequest(req);
  if (!session) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Session absente ou expirée. Veuillez vous connecter pour accéder à cette ressource.',
    });
    return;
  }
  (req as Request & { btpSession?: VerifiedSessionContext }).btpSession = session;
  next();
}

function getSessionFromReq(req: Request): VerifiedSessionContext {
  return (req as Request & { btpSession: VerifiedSessionContext }).btpSession;
}

function isDemoModeEnabled(): boolean {
  return authStore.isDemoModeEnabled() && !isSupabaseServerConfigured();
}

async function resolveClientAllowedProjectIds(
  req: Request,
  session: VerifiedSessionContext
): Promise<string[]> {
  if (session.role !== 'client') return [];
  const allowed = new Set<string>(authStore.getClientAllowedProjectIds(session.userId));

  if (session.authMode === 'supabase' && isSupabaseServerConfigured()) {
    const clients = getSupabaseServerClients();
    const token = extractRawToken(req);
    const dbClient =
      clients?.serviceClient ??
      (clients && token
        ? createClient(
            String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''),
            String(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''),
            {
              global: { headers: { Authorization: `Bearer ${token}` } },
              auth: { persistSession: false },
            }
          )
        : null);
    if (dbClient) {
      const [{ data: pmRows }, { data: portalRows }] = await Promise.all([
        dbClient
          .from('project_members')
          .select('project_id')
          .eq('organization_id', session.organizationId)
          .eq('user_id', session.userId),
        dbClient
          .from('client_portal_configs')
          .select('project_id, client_email, enabled')
          .eq('organization_id', session.organizationId)
          .eq('enabled', true),
      ]);
      for (const r of pmRows || []) {
        if (r.project_id) allowed.add(String(r.project_id));
      }
      const userEmail = String(session.email || '').trim().toLowerCase();
      for (const c of portalRows || []) {
        if (String(c.client_email || '').trim().toLowerCase() === userEmail && c.project_id) {
          allowed.add(String(c.project_id));
        }
      }
    }
  }

  return Array.from(allowed);
}

function setSessionCookie(res: Response, token: string) {
  const isProdHttps = process.env.NODE_ENV === 'production' && String(process.env.APP_URL || '').startsWith('https://');
  const flags = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${8 * 60 * 60}`,
  ];
  if (isProdHttps) flags.push('Secure');
  res.setHeader('Set-Cookie', flags.join('; '));
}

function clearSessionCookie(res: Response) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

const serverStartTime = Date.now();

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16mb' }));

  // En-têtes de sécurité HTTP (sans bloquer l'iframe AI Studio)
  app.use((req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // CORS strict par liste blanche (jamais '*' sur les routes authentifiées)
    const origin = req.headers.origin;
    if (origin) {
      const allowedOrigins = new Set<string>([
        `http://localhost:${PORT}`,
        `http://127.0.0.1:${PORT}`,
      ]);
      if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
        try {
          allowedOrigins.add(new URL(process.env.APP_URL).origin);
        } catch {
          // Ignore malformed APP_URL
        }
      }
      if (process.env.ALLOWED_ORIGINS) {
        for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
          const clean = entry.trim();
          if (clean) allowedOrigins.add(clean);
        }
      }
      if (allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Journalisation structurée des appels API (sans secrets ni PII)
  app.use('/api', (req: Request, res: Response, next) => {
    const start = Date.now();
    const requestId = crypto.randomUUID().slice(0, 8);
    res.setHeader('X-Request-Id', requestId);
    res.on('finish', () => {
      if (req.path === '/health') return;
      console.info(
        JSON.stringify({
          type: 'api_access',
          requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - start,
          timestamp: new Date().toISOString(),
        })
      );
    });
    next();
  });

  // Protection CSRF pour les requêtes mutantes authentifiées par cookie (si aucun Bearer explicite)
  app.use('/api', (req: Request, res: Response, next) => {
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
    if (!isMutation) {
      next();
      return;
    }
    const authHeader = String(req.headers.authorization || '').trim();
    const cookies = parseCookieHeader(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME] && !authHeader.toLowerCase().startsWith('bearer ')) {
      const origin = String(req.headers.origin || '').trim();
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
      if (origin) {
        try {
          const originHost = new URL(origin).host;
          if (host && originHost !== host) {
            res.status(403).json({
              error: 'CSRF_ORIGIN_MISMATCH',
              message: 'Origine de requête non autorisée pour cette session cookie.',
            });
            return;
          }
        } catch {
          res.status(403).json({ error: 'CSRF_INVALID_ORIGIN', message: 'En-tête Origin invalide.' });
          return;
        }
      } else if (!req.headers['x-requested-with'] && String(req.headers['sec-fetch-site'] || '') === 'cross-site') {
        res.status(403).json({
          error: 'CSRF_CROSS_SITE_BLOCKED',
          message: 'Requête cross-site bloquée.',
        });
        return;
      }
    }
    next();
  });

  app.use('/api/auth', createRateLimiter('auth', 25));
  app.use('/api/org', createRateLimiter('org', 40));
  app.use('/api/nia', createRateLimiter('nia', 30));
  app.use('/api/storage', createRateLimiter('storage', 60));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'btp-pro-api',
      model: MODEL_ID,
      fallbackModel: FALLBACK_MODEL_ID,
      geminiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
      supabaseAuthConfigured: isSupabaseServerConfigured(),
      supabaseAdminConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      demoModeEnabled: isDemoModeEnabled(),
      uptimeSec: Math.round((Date.now() - serverStartTime) / 1000),
      timestamp: new Date().toISOString(),
    });
  });

  // --- ROUTES AUTHENTIFICATION & SESSION ---
  app.get('/api/auth/session', async (req: Request, res: Response) => {
    const session = await resolveSessionFromRequest(req);
    res.json({
      authenticated: Boolean(session),
      demoModeEnabled: isDemoModeEnabled(),
      session,
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { email, password } = (req.body || {}) as { email?: string; password?: string };
    const result = authStore.loginWithPassword({
      email: String(email || ''),
      password: String(password || ''),
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.code, message: result.message });
      return;
    }
    setSessionCookie(res, result.token);
    res.json({
      authenticated: true,
      token: result.token,
      session: result.session,
      user: result.user,
    });
  });

  app.post('/api/auth/register', (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      name?: string;
      email?: string;
      password?: string;
      accountType?: TenantType;
      organizationName?: string;
      phone?: string;
      inviteToken?: string;
    };
    const accountType: TenantType =
      body.accountType === 'particulier' ? 'particulier' : 'entreprise';
    const result = authStore.registerAccount({
      name: String(body.name || ''),
      email: String(body.email || ''),
      password: String(body.password || ''),
      accountType,
      organizationName: body.organizationName,
      phone: body.phone,
      inviteToken: body.inviteToken,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.code, message: result.message });
      return;
    }
    setSessionCookie(res, result.token);
    res.status(201).json({
      authenticated: true,
      token: result.token,
      session: result.session,
      user: result.user,
    });
  });

  app.post('/api/auth/demo-session', async (req: Request, res: Response) => {
    if (!isDemoModeEnabled()) {
      res.status(403).json({
        error: 'DEMO_DISABLED_IN_PRODUCTION',
        message: 'Le mode démonstration est désactivé en production ou lorsque Supabase Auth est actif.',
      });
      return;
    }
    const existing = await resolveSessionFromRequest(req);
    if (existing && !existing.isDemoSession) {
      res.status(403).json({
        error: 'CANNOT_SWITCH_FROM_REAL_ACCOUNT',
        message: 'Déconnectez votre compte personnel avant d’ouvrir une session de démonstration.',
      });
      return;
    }
    const body = (req.body || {}) as { organizationId?: string; role?: UserRole };
    const result = authStore.issueDemoSession({
      organizationId: String(body.organizationId || 'org-particulier-diop'),
      role: (body.role || 'particulier') as UserRole,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.code, message: result.message });
      return;
    }
    setSessionCookie(res, result.token);
    res.json({
      authenticated: true,
      token: result.token,
      session: result.session,
    });
  });

  app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
    const email = String((req.body as { email?: string })?.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'INVALID_EMAIL', message: 'Adresse email invalide.' });
      return;
    }
    res.json({
      ok: true,
      message:
        'Si un compte correspond à cet email et que Supabase Auth / SMTP est configuré, un lien de réinitialisation est expédié sans exposer de jeton dans le navigateur.',
    });
  });

  app.post('/api/auth/change-password', requireAuthMiddleware, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const { currentPassword, newPassword } = (req.body || {}) as {
      currentPassword?: string;
      newPassword?: string;
    };
    const result = authStore.changePassword({
      email: session.email,
      currentPassword: String(currentPassword || ''),
      newPassword: String(newPassword || ''),
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.code, message: result.message });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const token = extractRawToken(req);
    const session = await resolveSessionFromRequest(req);
    if (token) authStore.revokeToken(token, session);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/admin/auth-audit', requireAuthMiddleware, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    if (!isRoleAllowedForAdminApi(session.role)) {
      res.status(403).json({
        error: 'FORBIDDEN_ADMIN_ONLY',
        message: 'Accès réservé au profil Super Administrateur.',
      });
      return;
    }
    res.json({ audit: authStore.getAuditTrail() });
  });

  // --- ROUTES COLLABORATEURS, INVITATIONS & AFFECTATIONS PROJETS ---
  app.get('/api/org/members', requireAuthMiddleware, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const requestedOrgId =
      session.role === 'super_admin' && typeof req.query.organizationId === 'string'
        ? req.query.organizationId
        : session.organizationId;
    if (!['super_admin', 'admin', 'gestionnaire', 'particulier'].includes(session.role)) {
      res.status(403).json({
        error: 'FORBIDDEN_MEMBERS_VIEW',
        message: 'Accès réservé aux responsables de l’organisation.',
      });
      return;
    }
    res.json({
      members: authStore.listOrgMembers(requestedOrgId),
      invitations: authStore.listOrgInvitations(requestedOrgId),
    });
  });

  app.patch('/api/org/members/:id', requireAuthMiddleware, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const body = (req.body || {}) as {
      role?: UserRole;
      status?: 'active' | 'suspended';
      projectIds?: string[];
    };
    const result = authStore.updateMemberAccess({
      actorSession: session,
      targetUserId: req.params.id,
      role: body.role,
      status: body.status,
      projectIds: body.projectIds,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.code, message: result.message });
      return;
    }
    res.json({ ok: true, member: result.member });
  });

  app.get('/api/org/invitations', requireAuthMiddleware, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    if (!['super_admin', 'admin', 'particulier'].includes(session.role)) {
      res.status(403).json({
        error: 'FORBIDDEN_INVITES_VIEW',
        message: 'Accès réservé à l’administrateur d’organisation.',
      });
      return;
    }
    res.json({ invitations: authStore.listOrgInvitations(session.organizationId) });
  });

  app.post('/api/org/invitations', requireAuthMiddleware, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const body = (req.body || {}) as {
      email?: string;
      fullName?: string;
      role?: Exclude<UserRole, 'super_admin'>;
      projectIds?: string[];
      ttlDays?: number;
      maxUsersQuota?: number;
    };
    const result = authStore.createInvitation({
      actorSession: session,
      email: String(body.email || ''),
      fullName: body.fullName,
      role: (body.role || 'ouvrier') as Exclude<UserRole, 'super_admin'>,
      projectIds: Array.isArray(body.projectIds) ? body.projectIds : [],
      ttlDays: body.ttlDays,
      maxUsersQuota: body.maxUsersQuota,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.code, message: result.message });
      return;
    }
    res.status(201).json({
      ok: true,
      invitation: result.invitation,
      inviteToken: result.inviteToken,
    });
  });

  app.post('/api/org/invitations/:id/revoke', requireAuthMiddleware, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const result = authStore.revokeInvitation({
      actorSession: session,
      invitationId: req.params.id,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.code, message: result.message });
      return;
    }
    res.json({ ok: true, invitation: result.invitation });
  });

  app.post('/api/org/invitations/accept', (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      token?: string;
      name?: string;
      password?: string;
      phone?: string;
    };
    const result = authStore.acceptInvitation({
      token: String(body.token || ''),
      name: String(body.name || ''),
      password: String(body.password || ''),
      phone: body.phone,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.code, message: result.message });
      return;
    }
    setSessionCookie(res, result.token);
    res.status(201).json({
      authenticated: true,
      token: result.token,
      session: result.session,
      user: result.user,
      projectIds: result.projectIds,
    });
  });

  app.get('/api/org/client-assignments', requireAuthMiddleware, async (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const projectIds = await resolveClientAllowedProjectIds(req, session);
    res.json({ projectIds });
  });

  app.post('/api/org/client-assignments', requireAuthMiddleware, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const body = (req.body || {}) as { targetUserId?: string; projectIds?: string[] };
    const result = authStore.setClientAssignments({
      actorSession: session,
      targetUserId: String(body.targetUserId || ''),
      projectIds: Array.isArray(body.projectIds) ? body.projectIds : [],
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.code, message: result.message });
      return;
    }
    res.json({ ok: true, projectIds: result.projectIds });
  });

  // --- ROUTE SIGNATURES STORAGE PRIVÉ (Supabase Storage via Service Role ou vérification stricte) ---
  app.post('/api/storage/sign', requireAuthMiddleware, async (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const body = (req.body || {}) as {
      bucket?: 'btp-documents' | 'btp-site-photos';
      objectPath?: string;
      action?: 'download' | 'upload';
      isPrivate?: boolean;
    };

    const bucket = body.bucket;
    if (bucket !== 'btp-documents' && bucket !== 'btp-site-photos') {
      res.status(400).json({ error: 'INVALID_BUCKET', message: 'Bucket Storage non autorisé.' });
      return;
    }

    const normalized = normalizeStorageObjectPath(String(body.objectPath || ''));
    if (!normalized.ok) {
      res.status(400).json({ error: 'INVALID_PATH', message: normalized.message });
      return;
    }

    if (session.role !== 'super_admin' && normalized.orgId !== session.organizationId) {
      res.status(403).json({
        error: 'CROSS_TENANT_STORAGE_FORBIDDEN',
        message: 'Accès Storage refusé : le fichier appartient à une autre organisation.',
      });
      return;
    }
    if (body.action === 'upload' && !isRoleAllowedForStorageUpload(session.role)) {
      res.status(403).json({
        error: 'STORAGE_UPLOAD_FORBIDDEN',
        message: 'Ce profil ne peut pas téléverser de fichiers.',
      });
      return;
    }
    if (body.isPrivate && !getMediaPermissions(session.role).canViewPrivate) {
      res.status(403).json({
        error: 'PRIVATE_MEDIA_FORBIDDEN',
        message: 'Les médias ou documents privés sont masqués pour ce profil.',
      });
      return;
    }
    if (session.role === 'client') {
      const allowedProjects = await resolveClientAllowedProjectIds(req, session);
      if (normalized.scope === 'general' || !allowedProjects.includes(normalized.scope)) {
        res.status(403).json({
          error: 'CLIENT_PROJECT_STORAGE_FORBIDDEN',
          message: 'Accès Storage refusé : ce fichier n’est pas rattaché à un chantier partagé avec votre compte client.',
        });
        return;
      }
    }

    const clients = getSupabaseServerClients();
    if (!clients?.serviceClient) {
      res.status(501).json({
        error: 'SUPABASE_STORAGE_NOT_CONFIGURED',
        message: 'Supabase Storage non connecté dans cet environnement : le stockage local IndexedDB est utilisé.',
      });
      return;
    }

    const { data, error } = await clients.serviceClient.storage
      .from(bucket)
      .createSignedUrl(normalized.path, 300);
    if (error || !data?.signedUrl) {
      res.status(500).json({
        error: 'SIGNED_URL_ERROR',
        message: error?.message || 'Impossible de générer l’URL signée.',
      });
      return;
    }

    res.json({ signedUrl: data.signedUrl, expiresInSeconds: 300 });
  });

  // --- ROUTES NIA PROTÉGÉES PAR AUTH + RBAC + TENANT SCOPING SERVEUR ---
  app.post('/api/nia/chat-stream', requireAuthMiddleware, async (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const body = (req.body || {}) as NiaChatRequestBody;
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!message || message.length > 6000) {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Veuillez saisir une question valide (maximum 6000 caractères).',
      });
      return;
    }

    const clientAllowedIds = await resolveClientAllowedProjectIds(req, session);
    const scopedCheck = enforceServerNiaDatasetScope(body.dataset, session, {
      serverClientConfigs: Array.isArray(body.clientPortalConfigs) ? body.clientPortalConfigs : [],
      serverAllowedProjectIds: clientAllowedIds,
    });
    if (!scopedCheck.ok) {
      res.status(scopedCheck.status).json({
        error: scopedCheck.code,
        message: scopedCheck.message,
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_NOT_CONFIGURED',
        message:
          "La clé API Gemini (GEMINI_API_KEY) n'est pas configurée côté serveur. Ajoutez-la dans Settings > Secrets pour activer NIA.",
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
        abortController.abort();
      }
    });

    const writeEvent = (event: string, data: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await runNiaOrchestration(
        ai,
        body,
        session,
        scopedCheck.dataset,
        abortController.signal,
        {
          onStep: (step) => writeEvent('step', step),
          onDelta: (text) => writeEvent('delta', { text }),
          onSources: (payload) => writeEvent('sources', payload),
          onProposals: (proposals) => writeEvent('proposals', { proposals }),
        }
      );

      if (!result.reply) {
        writeEvent('error', {
          error: 'EMPTY_RESPONSE',
          message:
            "NIA n'a reçu aucune réponse exploitable du modèle. Veuillez reformuler votre question.",
        });
      } else {
        writeEvent('done', {
          ...result,
          timestamp: new Date().toISOString(),
        });
      }
      res.end();
    } catch (err: unknown) {
      const formatted = formatGeminiError(err);
      writeEvent('error', {
        error: formatted.code,
        message: formatted.message,
      });
      res.end();
    }
  });

  app.post('/api/nia/chat', requireAuthMiddleware, async (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const body = (req.body || {}) as NiaChatRequestBody;
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!message || message.length > 6000) {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Veuillez saisir une question valide (maximum 6000 caractères).',
      });
      return;
    }

    const clientAllowedIds = await resolveClientAllowedProjectIds(req, session);
    const scopedCheck = enforceServerNiaDatasetScope(body.dataset, session, {
      serverClientConfigs: Array.isArray(body.clientPortalConfigs) ? body.clientPortalConfigs : [],
      serverAllowedProjectIds: clientAllowedIds,
    });
    if (!scopedCheck.ok) {
      res.status(scopedCheck.status).json({
        error: scopedCheck.code,
        message: scopedCheck.message,
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_NOT_CONFIGURED',
        message:
          "La clé API Gemini (GEMINI_API_KEY) n'est pas configurée côté serveur. Ajoutez-la dans Settings > Secrets pour activer les réponses génératives de NIA.",
      });
      return;
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    try {
      const result = await runNiaOrchestration(
        ai,
        body,
        session,
        scopedCheck.dataset,
        abortController.signal
      );
      if (!result.reply) {
        res.status(502).json({
          error: 'EMPTY_RESPONSE',
          message:
            "NIA n'a reçu aucune réponse exploitable du modèle. Veuillez réessayer.",
        });
        return;
      }

      res.json({
        ...result,
        timestamp: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({
        error: formatted.code,
        message: formatted.message,
      });
    }
  });

  app.post('/api/nia/architect', requireAuthMiddleware, async (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    if (session.role === 'client' || session.role === 'ouvrier') {
      res.status(403).json({
        error: 'FORBIDDEN_ROLE',
        message: 'Ce module architectural IA est réservé aux profils autorisés.',
      });
      return;
    }

    const body = (req.body || {}) as NiaArchitectRequestBody;
    const briefSummary = typeof body.briefSummary === 'string' ? body.briefSummary.trim() : '';
    if (!briefSummary || briefSummary.length > 6000) {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Paramètres du terrain invalides pour analyse architecturale.',
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_NOT_CONFIGURED',
        message:
          "Clé API Gemini absente : les plans schématiques 2D et scores locaux restent disponibles, mais la note architecturale IA nécessite GEMINI_API_KEY.",
      });
      return;
    }

    try {
      const prompt = [
        `Analyse architecturale préliminaire au Sénégal (BTP PRO) pour : ${session.organizationName}`,
        `Concept sélectionné : ${String(body.selectedConceptLabel || 'Standard').slice(0, 120)}`,
        `Données terrain & programme :\n${briefSummary}`,
        body.envelopeSummary
          ? `Enveloppe constructible calculée :\n${String(body.envelopeSummary).slice(0, 2000)}`
          : '',
        '',
        'Fournis en 4 sections concises :',
        '1. Optimisation bioclimatique adaptée au climat sénégalais (ventilation traversante, protection solaire Ouest, reculs).',
        '2. Points de vigilance fonctionnels sur la distribution jour/nuit/service.',
        '3. Estimation des postes à surveiller vis-à-vis du budget en FCFA.',
        '4. Rappel obligatoire : étude géotechnique, notes de calcul béton armé et plans d’exécution doivent être validés par un architecte et un ingénieur génie civil agréés.',
      ]
        .filter(Boolean)
        .join('\n');

      const { result: response, modelUsed } = await runWithModelFallback((modelId) =>
        withTimeout(
          ai.models.generateContent({
            model: modelId,
            contents: prompt,
            config: {
              systemInstruction: NIA_COPILOT_SYSTEM_INSTRUCTION,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
          GEMINI_CALL_TIMEOUT_MS
        )
      );

      const notes = response.text?.trim();
      if (!notes) {
        res.status(502).json({
          error: 'EMPTY_RESPONSE',
          message: 'Aucune recommandation architecturale reçue du modèle.',
        });
        return;
      }

      res.json({
        notes,
        model: modelUsed,
        timestamp: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({
        error: formatted.code,
        message: `Analyse NIA Architecte indisponible (${formatted.message}).`,
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BTP PRO server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((error) => {
  console.error('Failed to start BTP PRO server:', error);
  process.exit(1);
});
