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

const REGION_COEFFICIENTS: Record<string, number> = {
  Dakar: 1.0,
  Thiès: 1.02,
  Thies: 1.02,
  Diourbel: 1.05,
  'Saint-Louis': 1.08,
  Kaolack: 1.07,
  Louga: 1.07,
  Fatick: 1.06,
  Ziguinchor: 1.14,
  Kolda: 1.15,
  Sédhiou: 1.15,
  Tambacounda: 1.16,
  Matam: 1.16,
  Kaffrine: 1.09,
  Kédougou: 1.2,
};

const TIER_BASE_COST_SQM: Record<string, { label: string; cost: number }> = {
  economique: { label: 'Économique', cost: 215000 },
  standard: { label: 'Standard', cost: 315000 },
  haut_de_gamme: { label: 'Haut de gamme', cost: 465000 },
};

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

  // Check if user requested a project/organization outside the active tenant
  if (projectFilter) {
    const matched = dataset.projets.filter((p) =>
      p.nom.toLowerCase().includes(projectFilter)
    );
    if (matched.length === 0) {
      return {
        ok: false,
        accessOrDataUnavailable: true,
        activeOrganization: dataset.permissionsContext.organizationName,
        availableProjects: dataset.projets.map((p) => p.nom),
        message: `Aucun chantier nommé "${args.projectName}" n’existe dans le périmètre autorisé de "${dataset.permissionsContext.organizationName}". Si ce chantier appartient à une autre organisation, son accès est strictement bloqué par l’isolation multi-tenant.`,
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
    !dataset.personnelEtMainDoeuvre.accessible
  ) {
    return {
      ok: false,
      restricted: true,
      message: `Les données salariales du personnel ne sont pas accessibles pour le profil "${dataset.permissionsContext.userRoleLabel}".`,
    };
  }

  const restricted = dataset.permissionsContext.restrictedSections;

  if (domain === 'budget_depenses') {
    if (restricted.includes('finances')) {
      return {
        ok: false,
        restricted: true,
        message: `L’accès détaillé aux dépenses et budgets est restreint pour le profil "${dataset.permissionsContext.userRoleLabel}".`,
      };
    }
    const projets = filterByProject(dataset.projets);
    const depenses = filterByProject(dataset.depensesDetaillees).filter(
      (d) => !keyword || `${d.libelle} ${d.categorie} ${d.partie}`.toLowerCase().includes(keyword)
    );
    return {
      ok: true,
      organisation: dataset.permissionsContext.organizationName,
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
    const stocks = dataset.stocksEtBesoins.filter(
      (s) => !keyword || `${s.materiau} ${s.categorie}`.toLowerCase().includes(keyword)
    );
    if (keyword && stocks.length === 0) {
      return {
        ok: true,
        found: false,
        queriedKeyword: args.keyword,
        availableMaterials: dataset.stocksEtBesoins.map((s) => s.materiau),
        message: `Aucun matériau correspondant à "${args.keyword}" dans le catalogue de ${dataset.permissionsContext.organizationName}.`,
      };
    }
    return {
      ok: true,
      organisation: dataset.permissionsContext.organizationName,
      stocksEtBesoins: stocks,
      depots: dataset.depots,
    };
  }

  if (domain === 'planning_retards') {
    const tasks = filterByProject(dataset.planningEtRetards).filter(
      (t) => !keyword || `${t.tache} ${t.partie} ${t.phase}`.toLowerCase().includes(keyword)
    );
    return {
      ok: true,
      organisation: dataset.permissionsContext.organizationName,
      dateCourante: dataset.dateCourante,
      tachesActivesOuEnRetard: tasks,
      resumeProjets: filterByProject(dataset.projets).map((p) => ({
        nom: p.nom,
        statut: p.statut,
        dateFinPrevue: p.dateFinPrevue,
        progressionPhysiquePct: p.progressionPhysiquePct,
      })),
    };
  }

  if (domain === 'analyse_ecarts') {
    const projets = filterByProject(dataset.projets);
    const overBudgetParts = projets.flatMap((p) =>
      p.parties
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
    for (const d of filterByProject(dataset.depensesDetaillees)) {
      if (d.statut === 'annulee' || d.stade === 'previsionnel') continue;
      categoryTotals.set(d.categorie, (categoryTotals.get(d.categorie) ?? 0) + d.montantXOF);
    }

    const delayedTasks = filterByProject(dataset.planningEtRetards).filter((t) => t.enRetard || t.statut === 'bloque');
    const lowStocks = dataset.stocksEtBesoins.filter((s) => s.alerteStockFaible);

    return {
      ok: true,
      organisation: dataset.permissionsContext.organizationName,
      projetsEnTensionBudgetaire: overBudgetParts,
      repartitionDepensesParCategorieXOF: Object.fromEntries(categoryTotals.entries()),
      tachesEnRetardOuBloquees: delayedTasks,
      stocksSousSeuil: lowStocks,
    };
  }

  return {
    ok: true,
    dataset,
  };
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
    const region = String(args.region || 'Dakar');
    const regionCoeff = REGION_COEFFICIENTS[region] ?? 1.05;
    const tierKey = String(args.finishTier || 'standard');
    const tierDef = TIER_BASE_COST_SQM[tierKey] ?? TIER_BASE_COST_SQM.standard;
    const floorFactor = floors >= 3 ? 1.1 : floors === 2 ? 1.05 : 1.0;

    const unitCostSqm = Math.round(tierDef.cost * regionCoeff * floorFactor);
    const totalEstimatedXOF = Math.round(builtArea * unitCostSqm);

    const lotShares: Array<{ lot: string; pct: number }> = [
      { lot: 'Gros œuvre', pct: 38 },
      { lot: 'Main-d’œuvre', pct: 18 },
      { lot: 'Finitions', pct: 13 },
      { lot: 'Second œuvre', pct: 10 },
      { lot: 'Électricité', pct: 5 },
      { lot: 'Plomberie', pct: 5 },
      { lot: 'Menuiserie', pct: 5 },
      { lot: 'Transport', pct: 3 },
      { lot: 'Imprévus (3%)', pct: 3 },
    ];

    return {
      ok: true,
      calculationType: 'budget_construction',
      hypotheses: {
        surfaceBatieM2: builtArea,
        niveaux: floors,
        region,
        coefficientRegional: regionCoeff,
        niveauFinition: tierDef.label,
        coutMoyenM2XOF: unitCostSqm,
      },
      totalEstimatifXOF: totalEstimatedXOF,
      decompositionParLot: lotShares.map((l) => ({
        lot: l.lot,
        partPct: l.pct,
        montantEstimatifXOF: Math.round((totalEstimatedXOF * l.pct) / 100),
      })),
      avertissement:
        'Estimation paramétrique indicative Sénégal. Ne remplace pas un devis quantitatif estimatif (DQE) d’ingénieur ou d’entreprise.',
    };
  }

  // Calcul déterministe de matériaux BTP (formules identiques au calculateur BTP PRO)
  const workType = String(args.workType || 'maconnerie_mur');
  const q = Math.max(0.1, Number(args.quantity) || 10);
  const wastePercent = Math.max(0, Math.min(25, Number(args.wastePercent ?? 8)));
  const wasteFactor = 1 + wastePercent / 100;
  const thicknessM = Math.max(0.05, (Number(args.thicknessCm) || 15) / 100);

  const lines: Array<{
    materiau: string;
    unite: string;
    quantiteNette: number;
    quantiteAvecPerte: number;
    stockDisponibleBtpPro: number | null;
    quantiteAAcquerir: number;
    coutEstimatifCatalogueXOF: number | null;
  }> = [];

  const pushLine = (name: string, unit: string, netQty: number, searchTerms: string[]) => {
    const withWaste = Math.ceil(Math.round(netQty * wasteFactor * 10000) / 1000) / 10;
    const matchedStock = dataset?.stocksEtBesoins.find((s) =>
      searchTerms.some((term) => s.materiau.toLowerCase().includes(term))
    );
    const available = matchedStock ? matchedStock.stockDisponible : null;
    const toAcquire = available !== null ? Math.max(0, Math.round((withWaste - available) * 10) / 10) : withWaste;
    const estCost = matchedStock
      ? Math.round(toAcquire * matchedStock.prixEstimatifCatalogueXOF)
      : null;

    lines.push({
      materiau: matchedStock ? matchedStock.materiau : name,
      unite: matchedStock ? matchedStock.unite : unit,
      quantiteNette: Math.round(netQty * 10) / 10,
      quantiteAvecPerte: withWaste,
      stockDisponibleBtpPro: available,
      quantiteAAcquerir: toAcquire,
      coutEstimatifCatalogueXOF: estCost,
    });
  };

  let formuleDetail = '';

  if (workType === 'dalle_beton' || workType === 'beton' || workType === 'fondations') {
    const volumeM3 = workType === 'dalle_beton' && q > 8 && !args.thicknessCm ? q * thicknessM : q;
    formuleDetail = `Béton dosé à 350 kg/m³ (7 sacs ciment 50kg, 0.45 m³ sable, 0.85 m³ gravier, ~85 kg acier/m³) sur ${volumeM3.toFixed(2)} m³ (+${wastePercent}% perte).`;
    pushLine('Ciment Portland 42.5 (50 kg)', 'sacs', volumeM3 * 7, ['ciment']);
    pushLine('Sable de dune lavé', 'm³', volumeM3 * 0.45, ['sable']);
    pushLine('Gravier concassé 15/25', 'm³', volumeM3 * 0.85, ['gravier']);
    pushLine('Fer à béton HA 10/12 (barres 12m)', 'barres', (volumeM3 * 85) / 10.6, ['fer', 'acier']);
  } else if (workType === 'carrelage') {
    formuleDetail = `Pose carrelage sur ${q} m² (colle ~5 kg/m² soit 0.2 sac 25kg/m², +${wastePercent}% découpes).`;
    pushLine('Carrelage', 'm²', q, ['carrelage']);
    pushLine('Ciment colle (25 kg)', 'sacs', q * 0.2, ['ciment']);
  } else if (workType === 'peinture') {
    formuleDetail = `Peinture 2 couches sur ${q} m² (rendement ~8 m²/L/couche -> 0.25 L/m²).`;
    pushLine('Peinture acrylique (seau 20L)', 'seaux', (q * 0.25) / 20, ['peinture']);
  } else if (workType === 'enduit') {
    formuleDetail = `Enduit mortier épaisseur 2 cm sur ${q} m² (~0.18 sac ciment et 0.025 m³ sable / m²).`;
    pushLine('Ciment Portland (50 kg)', 'sacs', q * 0.18, ['ciment']);
    pushLine('Sable fin', 'm³', q * 0.025, ['sable']);
  } else {
    // maconnerie_mur / cloture (parpaings 15x20x40 : ~12.5 unités/m²)
    formuleDetail = `Maçonnerie parpaings 15×20×40 sur ${q} m² (~12.5 parpaings/m², mortier 0.25 sac ciment + 0.03 m³ sable/m², +${wastePercent}% casse/perte).`;
    pushLine('Parpaings creux 15×20×40', 'unités', q * 12.5, ['parpaing', 'agglos', 'brique']);
    pushLine('Ciment Portland (50 kg)', 'sacs', q * 0.25, ['ciment']);
    pushLine('Sable de maçonnerie', 'm³', q * 0.03, ['sable']);
  }

  return {
    ok: true,
    calculationType: 'materiaux',
    workType,
    formuleUtilisee: formuleDetail,
    margePertePct: wastePercent,
    lignes: lines,
    totalCoutEstimatifCatalogueXOF: lines.reduce(
      (s, l) => s + (l.coutEstimatifCatalogueXOF ?? 0),
      0
    ),
  };
}
