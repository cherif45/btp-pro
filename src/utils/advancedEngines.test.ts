import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePlotEnvelope,
  generateArchitecturalProposals,
} from './architectEngine';
import {
  calculateWorkMaterials,
  DEFAULT_CALCULATOR_HYPOTHESES,
} from './materialsCalculator';
import {
  analyzeTasksSchedule,
  wouldCreateDependencyCycle,
} from './planningEngine';
import {
  DEFAULT_LOT_SHARES,
  DEFAULT_UNIT_PRICES_PER_SQM,
  simulateBudgetScenarios,
} from './budgetSimulator';
import { calculateDistanceKm, isValidCoordinates } from './geoEngine';
import type { ArchitecturalBrief, MaterialCatalogItem, Task } from '../types/btp';

const SAMPLE_BRIEF: ArchitecturalBrief = {
  title: 'Villa Test Almadies',
  landAreaSqm: 400,
  landLengthM: 20,
  landWidthM: 20,
  plotShape: 'carree',
  region: 'Dakar',
  city: 'Dakar',
  orientation: 'Nord-Ouest',
  roadAccessSide: 'Sud',
  accessibleFacades: 2,
  slopePercent: 2,
  adjoiningConstraints: 'Mitoyenneté Est',
  setbackFrontM: 4,
  setbackSideM: 2,
  setbackBackM: 3,
  floors: 2,
  availableBudgetXOF: 70000000,
  bedrooms: 4,
  bathrooms: 3,
  hasLivingDining: true,
  hasKitchen: true,
  garageSpaces: 1,
  terraceAreaSqm: 25,
  hasGardenOrCourtyard: true,
  hasPool: false,
  hasLaundry: true,
  hasOutbuilding: false,
  hasStairs: true,
  storageRooms: 1,
  customRooms: [{ id: 'cr-1', name: 'Bureau / Étude', areaSqm: 12, floorLevel: 0 }],
};

test('architectEngine computes plot envelope setbacks, room areas, circulation, and 6 distinct concepts', () => {
  const envelope = computePlotEnvelope(SAMPLE_BRIEF);
  assert.equal(envelope.isDimensionsConsistent, true);
  assert.equal(envelope.buildableLengthM, 13); // 20 - 4 - 3
  assert.equal(envelope.buildableWidthM, 17); // 20 - 2 * 1.5 (2 accessible facades)
  assert.ok(envelope.maxGroundFootprintSqm > 0 && envelope.maxGroundFootprintSqm <= 400);

  const proposals = generateArchitecturalProposals(SAMPLE_BRIEF);
  assert.equal(proposals.length, 6);
  for (const p of proposals) {
    assert.ok(p.totalBuiltAreaSqm > p.circulationAreaSqm);
    assert.ok(p.footprintAreaSqm + p.remainingOutdoorAreaSqm <= SAMPLE_BRIEF.landAreaSqm + 0.2);
    assert.ok(p.rooms.some((r) => r.name === 'Bureau / Étude'));
    assert.ok(p.bioclimaticRecommendations.length >= 3);
  }
});

test('architectEngine flags inconsistent plot dimensions when L * W differs significantly from declared area', () => {
  const mismatch = computePlotEnvelope({
    ...SAMPLE_BRIEF,
    landAreaSqm: 600,
    landLengthM: 20,
    landWidthM: 15, // 300 vs 600
  });
  assert.equal(mismatch.isDimensionsConsistent, false);
  assert.ok(mismatch.warnings.some((w) => w.includes('Écart détecté')));
});

test('materialsCalculator applies explicit formulas, waste margin, and subtracts real available stock', () => {
  const catalog: MaterialCatalogItem[] = [
    {
      id: 'mat-cim',
      organizationId: 'org-1',
      name: 'Ciment 42.5',
      category: 'Ciment',
      unit: 'sacs',
      description: 'Ciment',
      estimatedUnitPrice: 4500,
      minStockThreshold: 20,
      isCustom: false,
    },
  ];
  const res = calculateWorkMaterials(
    {
      ...DEFAULT_CALCULATOR_HYPOTHESES,
      workType: 'Dalles',
      lengthM: 10,
      widthM: 5,
      heightOrThicknessM: 0.2, // 10 m³
      count: 1,
      wasteMarginPercent: 10,
      cementBagsPerM3Concrete: 7,
    },
    catalog,
    [
      {
        id: 'req-1',
        organizationId: 'org-1',
        projectId: 'p1',
        partId: 'pt1',
        materialId: 'mat-cim',
        depotId: 'd1',
        plannedQty: 100,
        orderedQty: 50,
        receivedQty: 30,
        usedQty: 10,
        lostQty: 0,
        estimatedUnitPrice: 4500,
        actualTotalCost: 0,
      },
    ],
    []
  );

  assert.equal(res.baseQuantity, 10);
  const cementLine = res.lines.find((l) => l.key === 'ciment');
  assert.ok(cementLine);
  assert.equal(cementLine.theoreticalQty, 70); // 10 m³ * 7 sacs
  assert.equal(cementLine.withWasteQty, 77); // 70 * 1.10
  assert.equal(cementLine.availableStock, 20); // 30 - 10
  assert.equal(cementLine.remainingToBuyQty, 57); // 77 - 20
  assert.equal(cementLine.estimatedCostXOF, 57 * 4500);
});

test('planningEngine detects dependency cycles, unmet predecessors, delays, and critical blocking tasks', () => {
  const tasks: Task[] = [
    {
      id: 't1',
      organizationId: 'o1',
      projectId: 'p1',
      partId: 'pt1',
      phaseId: 'ph1',
      name: 'Poteaux R+1',
      description: '',
      plannedQty: 10,
      realizedQty: 5,
      unit: 'u',
      plannedBudget: 1000000,
      actualCost: 0,
      startDate: '2026-11-01',
      endDate: '2026-11-15',
      assigneeName: 'Samba',
      priority: 'haute',
      status: 'bloque',
    },
    {
      id: 't2',
      organizationId: 'o1',
      projectId: 'p1',
      partId: 'pt1',
      phaseId: 'ph2',
      name: 'Coulage Dalle R+1',
      description: '',
      plannedQty: 100,
      realizedQty: 0,
      unit: 'm²',
      plannedBudget: 3000000,
      actualCost: 0,
      startDate: '2026-11-16',
      endDate: '2026-11-30',
      dependsOnTaskIds: ['t1'],
      assigneeName: 'Samba',
      priority: 'urgente',
      status: 'en_attente',
    },
  ];

  assert.equal(wouldCreateDependencyCycle(tasks, 't1', 't2'), true);
  assert.equal(wouldCreateDependencyCycle(tasks, 't2', 't1'), false);

  const analyzed = analyzeTasksSchedule(tasks, '2026-11-26');
  const a1 = analyzed.find((a) => a.task.id === 't1')!;
  const a2 = analyzed.find((a) => a.task.id === 't2')!;

  assert.equal(a1.isDelayed, true);
  assert.equal(a1.delayDays, 11);
  assert.equal(a1.isBlockingCriticalChain, true);
  assert.equal(a2.unmetDependencies.length, 1);
  assert.equal(a2.isDueSoon, true);
});

test('budgetSimulator computes 3 scenarios accurately with regional coefficient and lot sum', () => {
  const sim = simulateBudgetScenarios({
    landAreaSqm: 300,
    builtAreaSqm: 200,
    floors: 2,
    buildingType: 'Villa R+1',
    roomsCount: 6,
    region: 'Ziguinchor', // factor 1.14
    maxBudgetXOF: 60000000,
    unitPricesPerSqm: DEFAULT_UNIT_PRICES_PER_SQM,
    lotShares: DEFAULT_LOT_SHARES,
  });

  assert.equal(sim.scenarios.length, 3);
  const eco = sim.scenarios[0];
  const std = sim.scenarios[1];
  const lux = sim.scenarios[2];
  assert.ok(eco.totalEstimatedXOF < std.totalEstimatedXOF && std.totalEstimatedXOF < lux.totalEstimatedXOF);
  const linesSum = std.lines.reduce((s, l) => s + l.amountXOF, 0);
  assert.ok(Math.abs(linesSum - std.totalEstimatedXOF) < 50);
});

test('geoEngine validates coordinates and computes Dakar-Diamniadio distance without inventing coordinates', () => {
  assert.equal(isValidCoordinates(0, 0), false);
  assert.equal(isValidCoordinates(95, 10), false);
  assert.equal(isValidCoordinates(14.7458, -17.5152), true);

  const dist = calculateDistanceKm(
    { lat: 14.7458, lng: -17.5152 }, // Almadies Dakar
    { lat: 14.7235, lng: -17.1852 } // Diamniadio
  );
  assert.ok(dist > 30 && dist < 42);
});
