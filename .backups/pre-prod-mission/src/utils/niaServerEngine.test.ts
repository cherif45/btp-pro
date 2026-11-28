import test from 'node:test';
import assert from 'node:assert/strict';
import {
  executeBtpCalculation,
  executeInspectSiteData,
  extractGroundedSources,
  sanitizeExternalUrl,
  type NiaScopedDataset,
} from './niaServerEngine';

const MOCK_DATASET: NiaScopedDataset = {
  dateCourante: '2026-11-27',
  devise: 'FCFA / XOF',
  permissionsContext: {
    organizationId: 'org-particulier-diop',
    organizationName: 'Famille Diop — Projet Almadies',
    userRole: 'particulier',
    userRoleLabel: 'Particulier propriétaire',
    restrictedSections: [],
  },
  projets: [
    {
      id: 'proj-villa-almadies',
      nom: 'Villa Familiale Almadies',
      type: 'Villa R+1',
      statut: 'en_cours',
      ville: 'Almadies, Dakar',
      region: 'Dakar',
      surfaceTerrainM2: 400,
      surfaceBatieM2: 260,
      etages: 2,
      chambres: 5,
      responsable: 'Amadou Diop',
      dateDebut: '2026-08-01',
      dateFinPrevue: '2027-02-15',
      progressionPhysiquePct: 73.9,
      budgetInitialXOF: 68500000,
      depensesComptabiliseesXOF: 37200000,
      engagementsXOF: 2000000,
      facturesRecuesXOF: 5000000,
      paiementsEffectuesXOF: 33650000,
      restantAPayerXOF: 3550000,
      soldeRestantXOF: 31300000,
      consommationBudgetPct: 54.3,
      enDepassementBudget: false,
      parties: [
        {
          id: 'part-terrasse',
          nom: 'Terrasse & Piscine',
          categorie: 'Extérieur & Aménagement',
          poids: 20,
          budgetPrevuXOF: 12000000,
          depenseReelleXOF: 13200000,
          soldePartieXOF: -1200000,
          consommationPct: 110,
          progressionPhysiquePct: 60,
          tachesBloquees: ['Fouille bassin'],
          tachesEnRetard: [],
        },
      ],
    },
  ],
  depensesDetaillees: [
    {
      date: '2026-11-18',
      projet: 'Villa Familiale Almadies',
      partie: 'Terrasse & Piscine',
      libelle: 'Location mini-pelle',
      categorie: 'Location matériel',
      stade: 'facture_recue',
      montantXOF: 1950000,
      payeXOF: 0,
      statut: 'validee',
      reference: 'FAC-102',
    },
  ],
  planningEtRetards: [
    {
      tache: 'Maçonnerie agglos',
      projet: 'Villa Familiale Almadies',
      partie: 'Villa principale',
      phase: 'Gros œuvre',
      statut: 'en_cours',
      quantitePrevue: 400,
      quantiteRealisee: 310,
      unite: 'm²',
      progressionPct: 77.5,
      dateDebut: '2026-10-01',
      dateFinPrevue: '2026-10-30',
      enRetard: true,
      joursRetard: 28,
      echeanceSous7Jours: false,
      dependancesNonTerminees: [],
      bloqueChaineCritique: true,
      responsable: 'Modou Ndiaye',
    },
  ],
  stocksEtBesoins: [
    {
      id: 'mat-ciment',
      materiau: 'Ciment Portland CEM II 42.5 (sac 50 kg)',
      categorie: 'Ciment',
      unite: 'sacs',
      prixEstimatifCatalogueXOF: 4500,
      stockDisponible: 30,
      recu: 450,
      utilise: 420,
      perdu: 0,
      seuilAlerte: 60,
      alerteStockFaible: true,
      quantiteRestanteAAcquerir: 120,
      coutEstimeRestantXOF: 540000,
    },
  ],
  depots: [],
  fournisseursEtCommandes: { fournisseurs: [], commandes: [] },
  personnelEtMainDoeuvre: { accessible: true, effectifActif: 8 },
  modificationsEtVariantes: [],
  qualiteEtSecurite: { controlesTotal: 2, controlesNonConformesOuAVerifier: [], incidentsOuverts: [] },
  maintenanceApresLivraison: [],
  documentsEtMediasAutorises: [],
  derniersRapports: [],
};

test('sanitizeExternalUrl blocks javascript, data, and private loopback URLs', () => {
  assert.equal(sanitizeExternalUrl('javascript:alert(1)').valid, false);
  assert.equal(sanitizeExternalUrl('http://127.0.0.1:8080/secret').valid, false);
  assert.equal(sanitizeExternalUrl('https://www.senegal-btp.sn/prix-ciment').valid, true);
  assert.equal(sanitizeExternalUrl('https://www.senegal-btp.sn/prix-ciment').domain, 'senegal-btp.sn');
});

test('extractGroundedSources extracts unique validated web URLs and queries', () => {
  const { sources, webSearchQueries } = extractGroundedSources({
    webSearchQueries: ['prix sac ciment senegal 2026'],
    groundingChunks: [
      { web: { uri: 'https://www.aps.sn/article/ciment', title: 'APS Sénégal' } },
      { web: { uri: 'https://www.aps.sn/article/ciment', title: 'Duplicate' } },
      { web: { uri: 'javascript:alert(1)', title: 'Bad' } },
    ],
  });
  assert.deepEqual(webSearchQueries, ['prix sac ciment senegal 2026']);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].domain, 'aps.sn');
});

test('executeInspectSiteData enforces cross-tenant rejection when external project is queried', () => {
  const res = executeInspectSiteData(MOCK_DATASET, {
    domain: 'budget_depenses',
    projectName: 'Immeuble Teranga Plateau',
  });
  assert.equal(res.ok, false);
  assert.equal(res.accessOrDataUnavailable, true);
});

test('executeInspectSiteData reports missing materials cleanly without inventing stock', () => {
  const res = executeInspectSiteData(MOCK_DATASET, {
    domain: 'stocks_materiaux',
    keyword: 'bitume',
  });
  assert.equal(res.ok, true);
  assert.equal(res.found, false);
});

test('executeBtpCalculation computes wall masonry materials and subtracts real BTP PRO cement stock', () => {
  const res = executeBtpCalculation(MOCK_DATASET, {
    calculationType: 'materiaux',
    workType: 'maconnerie_mur',
    quantity: 200,
    wastePercent: 10,
  });
  assert.equal(res.ok, true);
  const lignes = res.lignes as Array<{ materiau: string; quantiteAvecPerte: number; stockDisponibleBtpPro: number | null; quantiteAAcquerir: number }>;
  const ciment = lignes.find((l) => l.materiau.includes('Ciment'));
  assert.ok(ciment);
  assert.equal(ciment.quantiteAvecPerte, 33); // 200 * 0.025 * 6 * 1.10 (formule officielle calculateWorkMaterials)
  assert.equal(ciment.stockDisponibleBtpPro, 30);
  assert.equal(ciment.quantiteAAcquerir, 3);
});

test('executeBtpCalculation computes regional construction budget for Thiès vs Dakar in parity with simulator', () => {
  const dakar = executeBtpCalculation(MOCK_DATASET, {
    calculationType: 'budget_construction',
    builtAreaSqm: 140,
    floors: 1,
    region: 'Dakar',
    finishTier: 'standard',
  });
  const thies = executeBtpCalculation(MOCK_DATASET, {
    calculationType: 'budget_construction',
    builtAreaSqm: 140,
    floors: 1,
    region: 'Thiès',
    finishTier: 'standard',
  });
  assert.equal(dakar.totalEstimatifXOF, 140 * 265000);
  assert.ok((thies.totalEstimatifXOF as number) > (dakar.totalEstimatifXOF as number));
});
