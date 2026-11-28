import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  FunctionDeclaration,
  GoogleGenAI,
  Type,
  type Content,
  type FunctionCall,
  type Part,
} from '@google/genai';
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_ID = 'gemini-4-hydrogen';
const FALLBACK_MODEL_ID = 'gemini-3.1-flash-lite';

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

const NIA_COPILOT_SYSTEM_INSTRUCTION = `Tu es NIA, le Copilote BTP intelligent de la plateforme BTP PRO (marché Sénégal & Afrique de l'Ouest, devise FCFA / XOF, fuseau Africa/Dakar).

LIBERTÉ DE CONVERSATION & ADAPTATION :
- Comprends librement toute demande en langage naturel (simple, complexe, imprécise ou multi-étapes), ainsi que les documents, photos, devis, factures ou plans joints.
- Exploite le fil de la conversation pour répondre naturellement aux questions de suivi ("Et si je réduis le salon ?", "Compare avec la variante précédente") sans jamais obliger l'utilisateur à tout répéter.
- Distingue toujours les hypothèses discutées dans la conversation des DONNÉES OFFICIELLES BTP PRO du chantier.

MOTEUR D'ANALYSE & CHOIX DES CAPACITÉS :
1. Questions générales / connaissances techniques stables (ex. temps de séchage béton, bonnes pratiques coffrage) : réponds directement de manière claire et rigoureuse sans lancer de recherche inutile.
2. Questions sur les chantiers, budgets, dépenses, stocks, fournisseurs, tâches ou retards de l'utilisateur : utilise l'outil \`inspecter_donnees_chantier\` et les données officielles BTP PRO de l'organisation active. N'invente JAMAIS un stock, un montant, une facture ou une tâche absente. Si une donnée manque ou appartient à une autre organisation, dis-le explicitement.
3. Questions nécessitant des informations récentes ou externes (prix actuels ciment/fer/sable/matériaux au Sénégal, évolution des prix, normes et réglementations, comparaison de matériaux, marché et fournisseurs en Afrique) : utilise l'outil de recherche Google (\`googleSearch\`) AVANT de répondre.
   - Ne prétends JAMAIS avoir effectué une recherche si l'outil n'a pas été exécuté.
   - Pour les prix trouvés sur Internet : précise la date de consultation, la zone géographique, la source et rappelle qu'un prix web indicatif n'est PAS un devis fournisseur confirmé.
4. Questions nécessitant des calculs (quantités de ciment/fer/sable/parpaings/carrelage, coûts estimatifs par m²/région, écarts budgétaires) : utilise l'outil \`calculer_btp\` pour effectuer des calculs déterministes vérifiables.
5. Actions opérationnelles ou financières (préparer un bon de commande, rapport journalier, note budgétaire, variante ou ajustement de planning) : utilise \`proposer_action_btp\` pour préparer une proposition soumise à confirmation humaine explicite. Tu ne modifies JAMAIS directement les données ou finances.

QUALITÉ & TRANSPARENCE DES RÉPONSES :
- Adapte la profondeur à la question : réponse concise pour une question simple ; analyse structurée et argumentée pour une question complexe (Compréhension, Données utilisées, Méthode & hypothèses, Calculs/Tableaux, Résultats, Risques/Points de vigilance, Recommandations concrètes, Sources).
- Distingue clairement : [Données BTP PRO], [Calculs / Estimations], [Hypothèses], [Informations Web] et [Recommandations].
- Pour tout conseil touchant à la structure (fondations, poteaux, poutres, dalles, ferraillage, surélévation) ou à la sécurité chantier, rappelle obligatoirement la validation par un ingénieur génie civil qualifié ou un bureau de contrôle.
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
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
  throw lastError;
}

function formatGeminiError(err: unknown): { status: number; code: string; message: string } {
  const errObj = err as { status?: number; message?: string; name?: string };
  const rawMessage = err instanceof Error ? err.message : String(err || 'Erreur serveur');
  const status = typeof errObj?.status === 'number' ? errObj.status : 500;
  console.error('[NIA Gemini Error]', { status, rawMessage: rawMessage.slice(0, 600) });

  if (errObj?.name === 'AbortError' || rawMessage.toLowerCase().includes('timeout')) {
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
  organizationName?: string;
  userRoleLabel?: string;
}): string {
  const today = new Date().toISOString().slice(0, 10);
  const compactSummary = buildCompactNiaDatasetSummary(params.dataset, params.contextSummary);

  return [
    NIA_COPILOT_SYSTEM_INSTRUCTION,
    '',
    `DATE COURANTE SERVEUR : ${today} (Fuseau Africa/Dakar)`,
    `ORGANISATION ACTIVE (ISOLATION MULTI-TENANT STRICTE) : ${String(params.organizationName || params.dataset?.permissionsContext?.organizationName || 'Non spécifiée').slice(0, 140)}`,
    `PROFIL UTILISATEUR ACTIF : ${String(params.userRoleLabel || params.dataset?.permissionsContext?.userRoleLabel || 'Utilisateur').slice(0, 80)}`,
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

// shouldAttemptExternalWebSearch est importé depuis ./src/utils/niaServerEngine.ts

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
  callbacks: OrchestrationCallbacks = {}
): Promise<OrchestrationResult> {
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const history = Array.isArray(body.history) ? body.history : [];
  const attachments = Array.isArray(body.attachments) ? body.attachments : [];
  const dataset = body.dataset ?? null;

  const systemInstruction = buildSystemInstructionWithScope({
    dataset,
    contextSummary: body.contextSummary,
    organizationName: body.organizationName,
    userRoleLabel: body.userRoleLabel,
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
    detail: body.organizationName || undefined,
    status: 'done',
  });

  let finalText = '';
  let usedModel = MODEL_ID;
  let searchInvoked = false;
  let searchStatus: SearchStatus = 'none';

  // --- VOIE PRINCIPALE : ORCHESTRATION HYBRIDE STREAMÉE (Google Search + Outils internes) ---
  try {
    const workingContents: Content[] = [...conversationContents];

    for (let turn = 0; turn < 4; turn++) {
      let emittedDeltaThisTurn = false;
      const runHybridStreamTurn = async (modelId: string) => {
        const stream = await ai.models.generateContentStream({
          model: modelId,
          contents: workingContents,
          config: {
            systemInstruction,
            tools: HYBRID_TOOLS,
            toolConfig: { includeServerSideToolInvocations: true },
          },
        });

        const turnModelParts: Part[] = [];
        const turnFunctionCalls: FunctionCall[] = [];
        let turnText = '';

        for await (const chunk of stream) {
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
          return await runHybridStreamTurn(modelId);
        } catch (err) {
          // Ne pas rejouer sur modèle de repli si du texte a déjà été envoyé au client sur ce tour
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

      // Exécuter les appels d'outils internes côté serveur
      workingContents.push({
        role: 'model',
        parts:
          turnModelParts.length > 0
            ? turnModelParts
            : turnFunctionCalls.map((fc) => ({ functionCall: fc })),
      });

      const responseParts: Part[] = [];
      for (const fc of turnFunctionCalls) {
        const exec = executeToolCall(fc, dataset, proposedActions);
        emitStep(exec.step);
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
    console.warn('[NIA Hybrid Fallback]', { status, message: hybridMsg.slice(0, 300) });
    // Propager immédiatement uniquement les erreurs fatales de clé API / permissions
    if (status === 403 || hybridMsg.includes('API_KEY_INVALID') || hybridMsg.includes('PERMISSION_DENIED')) {
      throw hybridErr;
    }

    // --- VOIE DE REPLI MULTI-ÉTAPES (séparation Outils internes puis Google Search puis Synthèse streamée) ---
    const workingContents: Content[] = [...conversationContents];
    const toolFindings: Array<{ name: string; result: Record<string, unknown> }> = [];

    try {
      for (let t = 0; t < 2; t++) {
        const { result: internalResp, modelUsed } = await runWithModelFallback((modelId) =>
          ai.models.generateContent({
            model: modelId,
            contents: workingContents,
            config: {
              systemInstruction,
              tools: INTERNAL_ONLY_TOOLS,
            },
          })
        );
        usedModel = modelUsed;
        const calls = internalResp.functionCalls;
        const modelContent = internalResp.candidates?.[0]?.content;
        if (!calls || calls.length === 0) {
          if (!shouldAttemptExternalWebSearch(message) && internalResp.text?.trim()) {
            finalText = internalResp.text.trim();
            callbacks.onDelta?.(finalText);
          }
          break;
        }
        if (modelContent) workingContents.push(modelContent);
        const fnResponses: Part[] = [];
        for (const fc of calls) {
          const exec = executeToolCall(fc, dataset, proposedActions);
          emitStep(exec.step);
          toolFindings.push({ name: fc.name || 'tool', result: exec.responsePayload });
          fnResponses.push({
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
        workingContents.push({ role: 'user', parts: fnResponses });
      }
    } catch {
      // Continuer avec la synthèse compacte déjà présente dans systemInstruction
    }

    let webSummary = '';
    if (!finalText && shouldAttemptExternalWebSearch(message)) {
      try {
        const { result: searchResp, modelUsed } = await runWithModelFallback((modelId) =>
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
          })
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
        console.warn('[NIA Google Search Unavailable]', { errStatus, message: sMsg.slice(0, 400) });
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
        toolFindings.length > 0
          ? `Résultats des outils internes exécutés :\n${JSON.stringify(toolFindings, null, 2)}`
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

      // Boucle de synthèse supportant proposer_action_btp même en voie de repli
      for (let st = 0; st < 2; st++) {
        let emittedSynthDelta = false;
        const { result: synthTurn, modelUsed } = await runWithModelFallback(async (modelId) => {
          try {
            const stream = await ai.models.generateContentStream({
              model: modelId,
              contents: synthContents,
              config: {
                systemInstruction,
                tools: INTERNAL_ONLY_TOOLS,
              },
            });

            const turnParts: Part[] = [];
            const turnCalls: FunctionCall[] = [];
            let textAcc = '';

            for await (const chunk of stream) {
              const candParts = chunk.candidates?.[0]?.content?.parts;
              if (Array.isArray(candParts)) {
                turnParts.push(...candParts);
              }
              if (Array.isArray(chunk.functionCalls) && chunk.functionCalls.length > 0) {
                turnCalls.push(...chunk.functionCalls);
              }
              if (chunk.text && turnCalls.length === 0) {
                emittedSynthDelta = true;
                textAcc += chunk.text;
                callbacks.onDelta?.(chunk.text);
              }
            }
            return { turnParts, turnCalls, textAcc };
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

        if (synthTurn.turnCalls.length === 0) {
          finalText = synthTurn.textAcc.trim();
          break;
        }

        synthContents.push({
          role: 'model',
          parts:
            synthTurn.turnParts.length > 0
              ? synthTurn.turnParts
              : synthTurn.turnCalls.map((fc) => ({ functionCall: fc })),
        });
        const fnResponses: Part[] = [];
        for (const fc of synthTurn.turnCalls) {
          const exec = executeToolCall(fc, dataset, proposedActions);
          emitStep(exec.step);
          fnResponses.push({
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
        synthContents.push({ role: 'user', parts: fnResponses });
      }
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

const niaRateBuckets = new Map<string, number[]>();

function checkNiaRateLimit(req: Request, res: Response, next: () => void) {
  const ip = String(req.ip || req.socket.remoteAddress || 'local');
  const now = Date.now();
  const windowMs = 60_000;
  const maxRequests = 30;
  const prev = (niaRateBuckets.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (prev.length >= maxRequests) {
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'Trop de requêtes adressées à NIA en une minute. Patientez quelques secondes.',
    });
    return;
  }
  prev.push(now);
  niaRateBuckets.set(ip, prev);
  next();
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));
  app.use('/api/nia', checkNiaRateLimit);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'btp-pro-api',
      model: MODEL_ID,
      geminiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/nia/chat-stream', async (req: Request, res: Response) => {
    const body = (req.body || {}) as NiaChatRequestBody;
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!message || message.length > 6000) {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Veuillez saisir une question valide (maximum 6000 caractères).',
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

    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
      }
    });

    const writeEvent = (event: string, data: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await runNiaOrchestration(ai, body, {
        onStep: (step) => writeEvent('step', step),
        onDelta: (text) => writeEvent('delta', { text }),
        onSources: (payload) => writeEvent('sources', payload),
        onProposals: (proposals) => writeEvent('proposals', { proposals }),
      });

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

  app.post('/api/nia/chat', async (req: Request, res: Response) => {
    const body = (req.body || {}) as NiaChatRequestBody;
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!message || message.length > 6000) {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Veuillez saisir une question valide (maximum 6000 caractères).',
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

    try {
      const result = await runNiaOrchestration(ai, body);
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

  app.post('/api/nia/architect', async (req: Request, res: Response) => {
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
        `Analyse architecturale préliminaire au Sénégal (BTP PRO) pour : ${String(body.organizationName || 'Client').slice(0, 120)}`,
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

      const response = await ai.models.generateContent({
        model: MODEL_ID,
        contents: prompt,
        config: {
          systemInstruction: NIA_COPILOT_SYSTEM_INSTRUCTION,
        },
      });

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
        model: MODEL_ID,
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
