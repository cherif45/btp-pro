import type { FinishTier } from '../types/btp';
import {
  DEFAULT_LOT_SHARES,
  DEFAULT_UNIT_PRICES_PER_SQM,
  simulateBudgetScenarios,
} from './budgetSimulator';
import {
  calculateWorkMaterials,
  DEFAULT_CALCULATOR_HYPOTHESES,
  type CalculatorWorkType,
} from './materialsCalculator';

export interface NiaGroundedSource {
  title: string;
  uri: string;
  domain: string;
}

export type NiaStepPhase =
  | 'intent'
  | 'internal_data'
  | 'calculation'
  | 'web_search'
  | 'synthesis';

export interface NiaExecutionStep {
  id: string;
  phase: NiaStepPhase;
  label: string;
  detail?: string;
  status: 'running' | 'done' | 'warning';
}

export interface NiaDynamicProposal {
  id: string;
  kind:
    | 'draft_order'
    | 'draft_daily_report'
    | 'draft_budget_note'
    | 'draft_planning_adjustment'
    | 'draft_change_request';
  title: string;
  description: string;
  rationale: string;
  impactPreview: string;
  projectId?: string;
  materialId?: string;
  suggestedQty?: number;
  estimatedCostDelta?: number;
  estimatedDaysDelta?: number;
}

export interface NiaScopedDataset {
  dateCourante: string;
  devise: string;
  permissionsContext: {
    organizationId: string;
    organizationName: string;
    userRole: string;
    userRoleLabel: string;
    restrictedSections: string[];
  };
  projets: Array<{
    id: string;
    nom: string;
    type: string;
    statut: string;
    ville: string;
    region: string;
    surfaceTerrainM2: number;
    surfaceBatieM2: number;
    etages: number;
    chambres: number;
    responsable: string;
    dateDebut: string;
    dateFinPrevue: string;
    progressionPhysiquePct: number;
    budgetInitialXOF: number;
    depensesComptabiliseesXOF: number;
    engagementsXOF: number;
    facturesRecuesXOF: number;
    paiementsEffectuesXOF: number;
    restantAPayerXOF: number;
    soldeRestantXOF: number;
    consommationBudgetPct: number;
    enDepassementBudget: boolean;
    parties: Array<{
      id: string;
      nom: string;
      categorie: string;
      poids: number;
      budgetPrevuXOF: number;
      depenseReelleXOF: number;
      soldePartieXOF: number;
      consommationPct: number;
      progressionPhysiquePct: number;
      tachesBloquees: string[];
      tachesEnRetard: string[];
    }>;
  }>;
  depensesDetaillees: Array<{
    date: string;
    projet: string;
    partie: string;
    libelle: string;
    categorie: string;
    stade: string;
    montantXOF: number;
    payeXOF: number;
    statut: string;
    reference: string;
  }>;
  planningEtRetards: Array<{
    tache: string;
    projet: string;
    partie: string;
    phase: string;
    statut: string;
    quantitePrevue: number;
    quantiteRealisee: number;
    unite: string;
    progressionPct: number;
    dateDebut: string;
    dateFinPrevue: string;
    dateFinReelle?: string;
    enRetard: boolean;
    joursRetard: number;
    echeanceSous7Jours: boolean;
    dependancesNonTerminees: string[];
    bloqueChaineCritique: boolean;
    responsable: string;
  }>;
  stocksEtBesoins: Array<{
    id: string;
    materiau: string;
    categorie: string;
    unite: string;
    prixEstimatifCatalogueXOF: number;
    stockDisponible: number;
    recu: number;
    utilise: number;
    perdu: number;
    seuilAlerte: number;
    alerteStockFaible: boolean;
    quantiteRestanteAAcquerir: number;
    coutEstimeRestantXOF: number;
  }>;
  depots: Array<{
    nom: string;
    localisation: string;
    responsable: string;
  }>;
  fournisseursEtCommandes: {
    fournisseurs: Array<{
      nom: string;
      telephone: string;
      produits: string[];
      note: number;
      adresse: string;
    }>;
    commandes: Array<{
      reference: string;
      projet: string;
      statut: string;
      date: string;
      livraisonPrevue: string;
      montantXOF: number;
      articles: string[];
    }>;
  };
  personnelEtMainDoeuvre: {
    accessible: boolean;
    effectifActif: number;
    totalAvancesXOF?: number;
    totalPayeXOF?: number;
    ouvriers?: Array<{
      nom: string;
      fonction: string;
      tauxJournalierXOF: number;
      avancesXOF: number;
      payeXOF: number;
    }>;
  };
  modificationsEtVariantes: Array<{
    titre: string;
    projet: string;
    statut: string;
    impactFinancierEstimatifXOF: number;
    impactDelaiJours: number;
    appliqueeAuProjet: boolean;
  }>;
  qualiteEtSecurite: {
    controlesTotal: number;
    controlesNonConformesOuAVerifier: Array<{
      lot: string;
      projet: string;
      statut: string;
      reserves: string;
      visaIngenieurRequis: boolean;
    }>;
    incidentsOuverts: Array<{
      type: string;
      projet: string;
      gravite: string;
      description: string;
      action: string;
    }>;
  };
  maintenanceApresLivraison: Array<{
    equipement: string;
    projet: string;
    statut: string;
    finGarantie: string;
    prochaineRevision: string;
  }>;
  documentsEtMediasAutorises: Array<{
    type: 'document' | 'photo' | 'video';
    titre: string;
    categorie: string;
    projet: string;
    date: string;
    fichier: string;
  }>;
  derniersRapports: Array<{
    date: string;
    projet: string;
    auteur: string;
    effectif: number;
    travaux: string;
    problemes: string;
    retards: string;
  }>;
}

export function shouldAttemptExternalWebSearch(message: string): boolean {
  const text = String(message || '').trim();
  if (!text) return false;

  const hasExplicitWebOrMarketIntent =
    /\b(internet|google|web|actualit[eé]|tendance|[eé]volution des prix|prix actuels?|prix moyen|tarif moyen|prix du march[eé]|cours du|au s[eé]n[eé]gal|en afrique|norme|r[eé]glement|dtu|eurocode|permis de construire|code de l'urbanisme|comparer.*mat[eé]riaux|meilleur mat[eé]riau|2025|2026)\b/i.test(
      text
    );
  if (hasExplicitWebOrMarketIntent) {
    // Even if it mentions a year like 2026 or Sénégal, don't force Google Search for purely internal site questions
    const isPurelyInternalQuery =
      /\b(en stock|mon stock|notre stock|nos stocks|nos commandes|derni[eè]re commande|nos d[eé]penses|notre budget|notre chantier|nos t[aâ]ches|mes projets|dans btp pro|retard sur)\b/i.test(
        text
      ) && !/\b(internet|google|web|prix actuels?|prix moyen|prix du march[eé]|norme|dtu|eurocode|compar)\b/i.test(text);
    return !isPurelyInternalQuery;
  }

  // Fallback for "prix <matériau>" / "coût <matériau>" when asking about market price rather than our internal expenses
  const asksMarketMaterialPrice =
    /\b(prix|co[uû]t|tarif)\b.{0,28}\b(ciment|fer|acier|sable|gravier|parpaing|carrelage|peinture|brique)\b/i.test(
      text
    ) &&
    !/\b(catalogue|stock|d[eé]pense|commande|facture|notre|mon|nos|mes|btp pro|budget|projet)\b/i.test(
      text
    );

  return asksMarketMaterialPrice;
}

export function buildCompactNiaDatasetSummary(dataset: NiaScopedDataset | null, contextSummary?: string): string {
  if (!dataset) {
    return String(contextSummary || '{}').slice(0, 6000);
  }
  const projets = Array.isArray(dataset.projets) ? dataset.projets : [];
  const depenses = Array.isArray(dataset.depensesDetaillees) ? dataset.depensesDetaillees : [];
  const planning = Array.isArray(dataset.planningEtRetards) ? dataset.planningEtRetards : [];
  const stocks = Array.isArray(dataset.stocksEtBesoins) ? dataset.stocksEtBesoins : [];
  const commandes = Array.isArray(dataset.fournisseursEtCommandes?.commandes)
    ? dataset.fournisseursEtCommandes.commandes
    : [];
  const fournisseurs = Array.isArray(dataset.fournisseursEtCommandes?.fournisseurs)
    ? dataset.fournisseursEtCommandes.fournisseurs
    : [];
  const incidentsOuverts = Array.isArray(dataset.qualiteEtSecurite?.incidentsOuverts)
    ? dataset.qualiteEtSecurite.incidentsOuverts
    : [];

  const summary = {
    dateCourante: dataset.dateCourante || new Date().toISOString().slice(0, 10),
    organisation: dataset.permissionsContext?.organizationName || 'Organisation active',
    profil: dataset.permissionsContext?.userRoleLabel || 'Utilisateur',
    sectionsRestreintes: Array.isArray(dataset.permissionsContext?.restrictedSections)
      ? dataset.permissionsContext.restrictedSections
      : [],
    projets: projets.slice(0, 12).map((p) => ({
      id: p.id,
      nom: p.nom,
      statut: p.statut,
      region: p.region,
      progressionPhysiquePct: p.progressionPhysiquePct,
      budgetInitialXOF: p.budgetInitialXOF,
      depensesComptabiliseesXOF: p.depensesComptabiliseesXOF,
      soldeRestantXOF: p.soldeRestantXOF,
      consommationBudgetPct: p.consommationBudgetPct,
      dateFinPrevue: p.dateFinPrevue,
      partiesEnTension: (Array.isArray(p.parties) ? p.parties : [])
        .filter((pt) => pt.depenseReelleXOF > pt.budgetPrevuXOF || (pt.tachesEnRetard?.length ?? 0) > 0 || (pt.tachesBloquees?.length ?? 0) > 0)
        .map((pt) => ({
          nom: pt.nom,
          depassementXOF: Math.max(0, pt.depenseReelleXOF - pt.budgetPrevuXOF),
          tachesEnRetard: pt.tachesEnRetard ?? [],
          tachesBloquees: pt.tachesBloquees ?? [],
        })),
    })),
    stocksAlerte: stocks
      .filter((s) => s.alerteStockFaible)
      .slice(0, 12)
      .map((s) => ({
        id: s.id,
        materiau: s.materiau,
        stockDisponible: s.stockDisponible,
        seuilAlerte: s.seuilAlerte,
        unite: s.unite,
      })),
    compteurs: {
      nbProjets: projets.length,
      nbDepenses: depenses.length,
      nbTachesPlanning: planning.length,
      nbTachesEnRetard: planning.filter((t) => t.enRetard).length,
      nbMateriauxCatalogue: stocks.length,
      nbCommandes: commandes.length,
      nbFournisseurs: fournisseurs.length,
      effectifActif: dataset.personnelEtMainDoeuvre?.accessible ? dataset.personnelEtMainDoeuvre.effectifActif : null,
      nbIncidentsOuverts: incidentsOuverts.length,
    },
    instruction:
      'Utilisez systématiquement inspecter_donnees_chantier pour obtenir les listes détaillées (dépenses, stocks complets, tâches, fournisseurs, rapports, variantes).',
  };
  return JSON.stringify(summary);
}

export function sanitizeExternalUrl(rawUrl: string): { valid: boolean; url: string; domain: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { valid: false, url: '', domain: '' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, url: '', domain: '' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254'
    ) {
      return { valid: false, url: '', domain: '' };
    }
    return {
      valid: true,
      url: parsed.toString(),
      domain: host.replace(/^www\./, ''),
    };
  } catch {
    return { valid: false, url: '', domain: '' };
  }
}

export function extractGroundedSources(groundingMetadata: unknown): {
  sources: NiaGroundedSource[];
  webSearchQueries: string[];
} {
  if (!groundingMetadata || typeof groundingMetadata !== 'object') {
    return { sources: [], webSearchQueries: [] };
  }
  const meta = groundingMetadata as {
    webSearchQueries?: unknown;
    groundingChunks?: Array<{
      web?: { uri?: string; title?: string };
    }>;
  };

  const queries = Array.isArray(meta.webSearchQueries)
    ? meta.webSearchQueries
        .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
        .map((q) => q.trim())
    : [];

  const seenUris = new Set<string>();
  const sources: NiaGroundedSource[] = [];

  if (Array.isArray(meta.groundingChunks)) {
    for (const chunk of meta.groundingChunks) {
      const uri = chunk?.web?.uri;
      if (!uri) continue;
      const checked = sanitizeExternalUrl(uri);
      if (!checked.valid || seenUris.has(checked.url)) continue;
      seenUris.add(checked.url);
      const rawTitle = (chunk?.web?.title || '').trim();
      sources.push({
        title: rawTitle || checked.domain,
        uri: checked.url,
        domain: checked.domain,
      });
    }
  }

  return { sources, webSearchQueries: queries };
}

export function executeInspectSiteData(
  dataset: NiaScopedDataset | null,
  args: { domain?: string; projectName?: string; keyword?: string }
): Record<string, unknown> {
  if (!dataset) {
    return {
      ok: false,
      error: 'CONTEXTE_INDISPONIBLE',
      message: 'Aucune donnée interne BTP PRO n’a été fournie pour cette session.',
    };
  }

  const domain = String(args.domain || 'tout').toLowerCase();
  const projectFilter = String(args.projectName || '').trim().toLowerCase();
  const keyword = String(args.keyword || '').trim().toLowerCase();

  const allProjects = Array.isArray(dataset.projets) ? dataset.projets : [];
  const allExpenses = Array.isArray(dataset.depensesDetaillees) ? dataset.depensesDetaillees : [];
  const allTasks = Array.isArray(dataset.planningEtRetards) ? dataset.planningEtRetards : [];
  const allStocks = Array.isArray(dataset.stocksEtBesoins) ? dataset.stocksEtBesoins : [];
  const allDepots = Array.isArray(dataset.depots) ? dataset.depots : [];
  const allSuppliers = Array.isArray(dataset.fournisseursEtCommandes?.fournisseurs)
    ? dataset.fournisseursEtCommandes.fournisseurs
    : [];
  const allOrders = Array.isArray(dataset.fournisseursEtCommandes?.commandes)
    ? dataset.fournisseursEtCommandes.commandes
    : [];
  const allReports = Array.isArray(dataset.derniersRapports) ? dataset.derniersRapports : [];

  // Check if user requested a project/organization outside the active tenant
  if (projectFilter) {
    const matched = allProjects.filter((p) =>
      p.nom.toLowerCase().includes(projectFilter)
    );
    if (matched.length === 0) {
      return {
        ok: false,
        accessOrDataUnavailable: true,
        activeOrganization: dataset.permissionsContext?.organizationName,
        availableProjects: allProjects.map((p) => p.nom),
        message: `Aucun chantier nommé "${args.projectName}" n’existe dans le périmètre autorisé de "${dataset.permissionsContext?.organizationName}". Si ce chantier appartient à une autre organisation, son accès est strictement bloqué par l’isolation multi-tenant.`,
      };
    }
  }

  const filterByProject = <T extends { projet?: string; nom?: string }>(items: T[]) => {
    if (!projectFilter) return items;
    return items.filter((item) =>
      (item.projet || item.nom || '').toLowerCase().includes(projectFilter)
    );
  };

  if (
    (domain === 'personnel' || domain === 'ouvriers') &&
    !dataset.personnelEtMainDoeuvre?.accessible
  ) {
    return {
      ok: false,
      restricted: true,
      message: `Les données salariales du personnel ne sont pas accessibles pour le profil "${dataset.permissionsContext?.userRoleLabel}".`,
    };
  }

  const restricted = Array.isArray(dataset.permissionsContext?.restrictedSections)
    ? dataset.permissionsContext.restrictedSections
    : [];

  if (domain === 'budget_depenses') {
    if (restricted.includes('finances')) {
      return {
        ok: false,
        restricted: true,
        message: `L’accès détaillé aux dépenses et budgets est restreint pour le profil "${dataset.permissionsContext?.userRoleLabel}".`,
      };
    }
    const projets = filterByProject(allProjects);
    const depenses = filterByProject(allExpenses).filter(
      (d) => !keyword || `${d.libelle} ${d.categorie} ${d.partie}`.toLowerCase().includes(keyword)
    );
    return {
      ok: true,
      organisation: dataset.permissionsContext?.organizationName,
      projetsBudget: projets.map((p) => ({
        nom: p.nom,
        budgetInitialXOF: p.budgetInitialXOF,
        depensesComptabiliseesXOF: p.depensesComptabiliseesXOF,
        soldeRestantXOF: p.soldeRestantXOF,
        consommationBudgetPct: p.consommationBudgetPct,
        enDepassementBudget: p.enDepassementBudget,
        parties: p.parties,
      })),
      depensesCorrespondantes: depenses,
    };
  }

  if (domain === 'stocks_materiaux') {
    const stocks = allStocks.filter(
      (s) => !keyword || `${s.materiau} ${s.categorie}`.toLowerCase().includes(keyword)
    );
    if (keyword && stocks.length === 0) {
      return {
        ok: true,
        found: false,
        queriedKeyword: args.keyword,
        availableMaterials: allStocks.map((s) => s.materiau),
        message: `Aucun matériau correspondant à "${args.keyword}" dans le catalogue de ${dataset.permissionsContext?.organizationName}.`,
      };
    }
    return {
      ok: true,
      organisation: dataset.permissionsContext?.organizationName,
      stocksEtBesoins: stocks,
      depots: allDepots,
    };
  }

  if (domain === 'planning_retards') {
    const tasks = filterByProject(allTasks).filter(
      (t) => !keyword || `${t.tache} ${t.partie} ${t.phase}`.toLowerCase().includes(keyword)
    );
    return {
      ok: true,
      organisation: dataset.permissionsContext?.organizationName,
      dateCourante: dataset.dateCourante,
      tachesActivesOuEnRetard: tasks,
      resumeProjets: filterByProject(allProjects).map((p) => ({
        nom: p.nom,
        statut: p.statut,
        dateFinPrevue: p.dateFinPrevue,
        progressionPhysiquePct: p.progressionPhysiquePct,
      })),
    };
  }

  if (domain === 'analyse_ecarts') {
    const projets = filterByProject(allProjects);
    const overBudgetParts = projets.flatMap((p) =>
      (Array.isArray(p.parties) ? p.parties : [])
        .filter((pt) => pt.depenseReelleXOF > pt.budgetPrevuXOF || pt.consommationPct >= 85)
        .map((pt) => ({
          projet: p.nom,
          partie: pt.nom,
          budgetPrevuXOF: pt.budgetPrevuXOF,
          depenseReelleXOF: pt.depenseReelleXOF,
          ecartXOF: pt.depenseReelleXOF - pt.budgetPrevuXOF,
          consommationPct: pt.consommationPct,
          progressionPhysiquePct: pt.progressionPhysiquePct,
        }))
    );

    const categoryTotals = new Map<string, number>();
    for (const d of filterByProject(allExpenses)) {
      if (d.statut === 'annulee' || d.stade === 'previsionnel') continue;
      categoryTotals.set(d.categorie, (categoryTotals.get(d.categorie) ?? 0) + d.montantXOF);
    }

    const delayedTasks = filterByProject(allTasks).filter((t) => t.enRetard || t.statut === 'bloque');
    const lowStocks = allStocks.filter((s) => s.alerteStockFaible);

    return {
      ok: true,
      organisation: dataset.permissionsContext?.organizationName,
      projetsEnTensionBudgetaire: overBudgetParts,
      repartitionDepensesParCategorieXOF: Object.fromEntries(categoryTotals.entries()),
      tachesEnRetardOuBloquees: delayedTasks,
      stocksSousSeuil: lowStocks,
    };
  }

  return {
    ok: true,
    organisation: dataset.permissionsContext?.organizationName,
    projets: filterByProject(allProjects).slice(0, 12),
    depensesDetaillees: filterByProject(allExpenses).slice(0, 25),
    planningEtRetards: filterByProject(allTasks).slice(0, 25),
    stocksEtBesoins: allStocks.slice(0, 35),
    fournisseursEtCommandes: {
      fournisseurs: allSuppliers.slice(0, 15),
      commandes: allOrders.slice(0, 15),
    },
    qualiteEtSecurite: dataset.qualiteEtSecurite,
    derniersRapports: allReports.slice(0, 6),
  };
}

function mapWorkTypeToCalculator(rawWorkType: string): {
  calcWorkType: CalculatorWorkType;
  searchTermsByKey: Record<string, string[]>;
} {
  const normalized = rawWorkType.toLowerCase().trim();
  const searchTermsByKey: Record<string, string[]> = {
    ciment: ['ciment'],
    ciment_colle: ['ciment', 'colle'],
    sable: ['sable'],
    gravier: ['gravier', 'basalte'],
    acier: ['fer', 'acier'],
    bois: ['bois', 'coffrage', 'madrier', 'charpente'],
    parpaings: ['parpaing', 'agglo', 'brique'],
    carrelage: ['carrelage'],
    peinture: ['peinture'],
    couverture: ['tôle', 'toit', 'bois'],
    tuyaux: ['tuyau', 'plomberie', 'pvc'],
    raccords: ['plomberie'],
    cables: ['câble', 'electri', 'gaine'],
    appareillage: ['electri'],
  };

  if (normalized === 'dalle_beton' || normalized === 'dalles') {
    return { calcWorkType: 'Dalles', searchTermsByKey };
  }
  if (normalized === 'fondations') {
    return { calcWorkType: 'Fondations', searchTermsByKey };
  }
  if (normalized === 'beton') {
    return { calcWorkType: 'Béton', searchTermsByKey };
  }
  if (normalized === 'poteaux') {
    return { calcWorkType: 'Poteaux', searchTermsByKey };
  }
  if (normalized === 'poutres') {
    return { calcWorkType: 'Poutres', searchTermsByKey };
  }
  if (normalized === 'carrelage') {
    return { calcWorkType: 'Carrelage', searchTermsByKey };
  }
  if (normalized === 'peinture') {
    return { calcWorkType: 'Peinture', searchTermsByKey };
  }
  if (normalized === 'enduit' || normalized === 'enduits') {
    return { calcWorkType: 'Enduits', searchTermsByKey };
  }
  if (normalized === 'cloisons') {
    return { calcWorkType: 'Cloisons', searchTermsByKey };
  }
  if (normalized === 'toiture') {
    return { calcWorkType: 'Toiture', searchTermsByKey };
  }
  if (normalized === 'plomberie') {
    return { calcWorkType: 'Plomberie', searchTermsByKey };
  }
  if (normalized === 'electricite' || normalized === 'électricité') {
    return { calcWorkType: 'Électricité', searchTermsByKey };
  }
  return { calcWorkType: 'Murs', searchTermsByKey };
}

export function executeBtpCalculation(
  dataset: NiaScopedDataset | null,
  args: {
    calculationType?: string;
    workType?: string;
    quantity?: number;
    thicknessCm?: number;
    wastePercent?: number;
    builtAreaSqm?: number;
    floors?: number;
    region?: string;
    finishTier?: string;
  }
): Record<string, unknown> {
  const calcType = String(args.calculationType || 'materiaux');

  if (calcType === 'budget_construction') {
    const builtArea = Math.max(20, Number(args.builtAreaSqm) || 120);
    const floors = Math.max(1, Math.min(8, Number(args.floors) || 1));
    const rawRegion = String(args.region || 'Dakar').trim();
    const normalizedRegion = rawRegion.toLowerCase() === 'thies' ? 'Thiès' : rawRegion;
    const tierKey: FinishTier =
      args.finishTier === 'economique' || args.finishTier === 'haut_de_gamme'
        ? args.finishTier
        : 'standard';

    const simulation = simulateBudgetScenarios({
      landAreaSqm: Math.round(builtArea * 1.5),
      builtAreaSqm: builtArea,
      floors,
      buildingType: floors >= 3 ? 'Villa R+2' : floors === 2 ? 'Villa R+1' : 'Villa basse',
      roomsCount: Math.max(2, Math.round(builtArea / 30)),
      region: normalizedRegion,
      maxBudgetXOF: 0,
      unitPricesPerSqm: DEFAULT_UNIT_PRICES_PER_SQM,
      lotShares: DEFAULT_LOT_SHARES,
    });

    const selected =
      simulation.scenarios.find((s) => s.tier === tierKey) ?? simulation.scenarios[1];

    return {
      ok: true,
      calculationType: 'budget_construction',
      hypotheses: {
        surfaceBatieM2: builtArea,
        niveaux: floors,
        region: normalizedRegion,
        coefficientRegional: simulation.regionFactor,
        indiceLogistique: simulation.regionHint,
        multiplicateurNiveaux: simulation.floorMultiplier,
        niveauFinition: selected.label,
        coutMoyenM2XOF: selected.unitCostPerSqmXOF,
      },
      totalEstimatifXOF: selected.totalEstimatedXOF,
      decompositionParLot: selected.lines.map((l) => ({
        lot: l.lot,
        partPct: l.sharePercent,
        montantEstimatifXOF: l.amountXOF,
      })),
      avertissement: simulation.disclaimer,
    };
  }

  // Calcul déterministe unifié via calculateWorkMaterials (moteur officiel BTP PRO)
  const workType = String(args.workType || 'maconnerie_mur');
  const q = Math.max(0.1, Number(args.quantity) || 10);
  const wastePercent = Math.max(0, Math.min(25, Number(args.wastePercent ?? 8)));
  const { calcWorkType, searchTermsByKey } = mapWorkTypeToCalculator(workType);

  let lengthM = q;
  let widthM = 1;
  let heightOrThicknessM = 1;

  if (calcWorkType === 'Dalles') {
    if (args.thicknessCm || q > 8) {
      heightOrThicknessM = Math.max(0.05, (Number(args.thicknessCm) || 15) / 100);
    }
  } else if (calcWorkType === 'Enduits') {
    widthM = args.thicknessCm ? Math.max(0.01, Number(args.thicknessCm) / 100) : 0.02;
  }

  const officialResult = calculateWorkMaterials(
    {
      ...DEFAULT_CALCULATOR_HYPOTHESES,
      workType: calcWorkType,
      lengthM,
      widthM,
      heightOrThicknessM,
      count: 1,
      wasteMarginPercent: wastePercent,
    },
    [],
    [],
    []
  );

  const lines = officialResult.lines.map((line) => {
    const terms = searchTermsByKey[line.key] || [line.materialName.toLowerCase()];
    const matchedStock = (Array.isArray(dataset?.stocksEtBesoins) ? dataset.stocksEtBesoins : []).find((s) =>
      terms.some((term) => s.materiau.toLowerCase().includes(term))
    );
    const available = matchedStock ? matchedStock.stockDisponible : null;
    const toAcquire =
      available !== null
        ? Math.max(0, Math.round((line.withWasteQty - available) * 100) / 100)
        : line.withWasteQty;
    const estCost = matchedStock
      ? Math.round(toAcquire * matchedStock.prixEstimatifCatalogueXOF)
      : line.estimatedCostXOF;

    return {
      materiau: matchedStock ? matchedStock.materiau : line.materialName,
      unite: line.unit,
      formule: line.formulaDescription,
      quantiteNette: line.theoreticalQty,
      quantiteAvecPerte: line.withWasteQty,
      stockDisponibleBtpPro: available,
      quantiteAAcquerir: toAcquire,
      coutEstimatifCatalogueXOF: estCost,
    };
  });

  return {
    ok: true,
    calculationType: 'materiaux',
    workType,
    categorieOfficielle: officialResult.workType,
    quantiteBase: officialResult.baseQuantity,
    uniteBase: officialResult.baseUnit,
    margePertePct: wastePercent,
    lignes: lines,
    totalCoutEstimatifCatalogueXOF: lines.reduce(
      (s, l) => s + (l.coutEstimatifCatalogueXOF ?? 0),
      0
    ),
    avertissement: officialResult.engineeringDisclaimer,
  };
}
