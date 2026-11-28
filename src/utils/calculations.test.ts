import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTaskProgress,
  calculateWeightedTasksProgress,
  calculateProjectPhysicalProgress,
  calculateBudgetMetrics,
  calculateMaterialSummary,
  calculateWorkerRemuneration,
} from './calculations';
import type {
  ConstructionPart,
  Expense,
  MaterialCatalogItem,
  PartMaterialRequirement,
  StockMovement,
  Task,
  Worker,
  AttendanceRecord,
} from '../types/btp';

test('calculateTaskProgress handles valid quantities, zero division, negatives, and cap at 100%', () => {
  assert.equal(calculateTaskProgress({ plannedQty: 50, realizedQty: 30, status: 'en_cours' }), 60);
  assert.equal(calculateTaskProgress({ plannedQty: 0, realizedQty: 10, status: 'en_cours' }), 0);
  assert.equal(calculateTaskProgress({ plannedQty: 20, realizedQty: -5, status: 'a_faire' }), 0);
  assert.equal(calculateTaskProgress({ plannedQty: 20, realizedQty: 30, status: 'termine' }), 100);
});

test('calculateProjectPhysicalProgress uses explicit part weights rather than naive unweighted average', () => {
  const parts: ConstructionPart[] = [
    {
      id: 'p1',
      organizationId: 'o1',
      projectId: 'proj1',
      name: 'Maison principale',
      category: 'Bâtiment principal',
      plannedBudget: 20000000,
      weight: 80,
      description: '',
      startDate: '2026-01-01',
      endDate: '2026-06-01',
      managerName: 'Moussa',
      archived: false,
    },
    {
      id: 'p2',
      organizationId: 'o1',
      projectId: 'proj1',
      name: 'Terrasse',
      category: 'Extérieur & Aménagement',
      plannedBudget: 2500000,
      weight: 20,
      description: '',
      startDate: '2026-01-01',
      endDate: '2026-03-01',
      managerName: 'Moussa',
      archived: false,
    },
  ];

  const tasks: Task[] = [
    {
      id: 't1',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'p1',
      phaseId: 'ph1',
      name: 'Élévation',
      description: '',
      plannedQty: 100,
      realizedQty: 25,
      unit: 'm²',
      plannedBudget: 1000000,
      actualCost: 250000,
      startDate: '2026-01-01',
      endDate: '2026-02-01',
      assigneeName: 'Moussa',
      priority: 'haute',
      status: 'en_cours',
    },
    {
      id: 't2',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'p2',
      phaseId: 'ph2',
      name: 'Dalle terrasse',
      description: '',
      plannedQty: 10,
      realizedQty: 10,
      unit: 'm³',
      plannedBudget: 500000,
      actualCost: 500000,
      startDate: '2026-01-01',
      endDate: '2026-02-01',
      assigneeName: 'Moussa',
      priority: 'normale',
      status: 'termine',
    },
  ];

  // p1 = 25% (weight 80), p2 = 100% (weight 20) => (25*80 + 100*20) / 100 = 40%
  assert.equal(calculateWeightedTasksProgress([tasks[0]]), 25);
  assert.equal(calculateProjectPhysicalProgress(parts, tasks), 40);
});

test('calculateBudgetMetrics prevents double counting, excludes cancelled/forecast from spent, and tracks terrasse example', () => {
  const expenses: Expense[] = [
    {
      id: 'e1',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'p2',
      label: 'Achat ciment & fer terrasse',
      category: 'Matériaux',
      stage: 'paiement_effectue',
      amount: 1200000,
      paidAmount: 1200000,
      date: '2026-02-01',
      paymentMethod: 'Wave',
      receiptRef: 'REC-01',
      authorName: 'Awa',
      status: 'payee',
    },
    {
      id: 'e1', // duplicate ID must be ignored
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'p2',
      label: 'Achat ciment & fer terrasse',
      category: 'Matériaux',
      stage: 'paiement_effectue',
      amount: 1200000,
      paidAmount: 1200000,
      date: '2026-02-01',
      paymentMethod: 'Wave',
      receiptRef: 'REC-01',
      authorName: 'Awa',
      status: 'payee',
    },
    {
      id: 'e2',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'p2',
      label: 'Carrelage annulé',
      category: 'Matériaux',
      stage: 'facture_recue',
      amount: 500000,
      paidAmount: 0,
      date: '2026-02-02',
      paymentMethod: 'Virement bancaire',
      receiptRef: 'FAC-02',
      authorName: 'Awa',
      status: 'annulee',
    },
    {
      id: 'e3',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'p2',
      label: 'Estimation main d’œuvre future',
      category: 'Main-d’œuvre',
      stage: 'previsionnel',
      amount: 300000,
      paidAmount: 0,
      date: '2026-02-10',
      paymentMethod: 'Espèces',
      receiptRef: 'PREV-01',
      authorName: 'Awa',
      status: 'en_attente',
    },
  ];

  const metrics = calculateBudgetMetrics(2500000, expenses);
  assert.equal(metrics.accountedSpent, 1200000);
  assert.equal(metrics.budgetBalance, 1300000);
  assert.equal(metrics.consumptionPercent, 48);
  assert.equal(metrics.forecastExpenses, 300000);
});

test('calculateMaterialSummary keeps stock independent from expenses and handles transfers between depots', () => {
  const cement: MaterialCatalogItem = {
    id: 'mat-ciment',
    organizationId: 'o1',
    name: 'Ciment Portland 42.5',
    category: 'Ciment',
    unit: 'sacs',
    description: 'Sac 50kg',
    estimatedUnitPrice: 4200,
    minStockThreshold: 20,
    isCustom: false,
  };

  const reqs: PartMaterialRequirement[] = [
    {
      id: 'r1',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'p1',
      materialId: 'mat-ciment',
      depotId: 'd1',
      plannedQty: 100,
      orderedQty: 80,
      receivedQty: 60,
      usedQty: 15,
      lostQty: 0,
      estimatedUnitPrice: 4200,
      actualTotalCost: 252000,
    },
  ];

  const movements: StockMovement[] = [
    {
      id: 'm1',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'p1',
      depotId: 'd1',
      materialId: 'mat-ciment',
      type: 'entree',
      quantity: 60,
      date: '2026-02-01',
      userName: 'Ibrahima',
      reason: 'Réception commande',
      reference: 'BL-001',
    },
    {
      id: 'm2',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'p1',
      depotId: 'd1',
      materialId: 'mat-ciment',
      type: 'utilisation',
      quantity: 15,
      date: '2026-02-02',
      userName: 'Ibrahima',
      reason: 'Coulage semelles',
      reference: 'SORT-01',
    },
    {
      id: 'm3',
      organizationId: 'o1',
      projectId: 'proj1',
      depotId: 'd1',
      targetDepotId: 'd2',
      materialId: 'mat-ciment',
      type: 'transfert',
      quantity: 10,
      date: '2026-02-03',
      userName: 'Ibrahima',
      reason: 'Transfert chantier annexe',
      reference: 'TRF-01',
    },
  ];

  const d1Summary = calculateMaterialSummary(cement, reqs, movements, 'd1');
  assert.equal(d1Summary.availableStock, 35); // 60 - 15 - 10

  const d2Summary = calculateMaterialSummary(cement, reqs, movements, 'd2');
  assert.equal(d2Summary.availableStock, 10);

  const globalSummary = calculateMaterialSummary(cement, reqs, movements);
  assert.equal(globalSummary.availableStock, 45); // 60 - 15
});

test('calculateWorkerRemuneration computes days worked and remaining due accurately', () => {
  const worker: Worker = {
    id: 'w1',
    organizationId: 'o1',
    name: 'Modou Ndiaye',
    role: 'Maçon',
    phone: '+221 77 000 00 00',
    dailyRate: 8000,
    assignedPartIds: ['p1'],
    advancesTotal: 5000,
    paidTotal: 8000,
    status: 'actif',
  };

  const attendances: AttendanceRecord[] = [
    { id: 'a1', organizationId: 'o1', workerId: 'w1', projectId: 'proj1', partId: 'p1', date: '2026-02-01', status: 'present' },
    { id: 'a2', organizationId: 'o1', workerId: 'w1', projectId: 'proj1', partId: 'p1', date: '2026-02-02', status: 'present' },
    { id: 'a3', organizationId: 'o1', workerId: 'w1', projectId: 'proj1', partId: 'p1', date: '2026-02-03', status: 'demi_journee' },
    { id: 'a4', organizationId: 'o1', workerId: 'w1', projectId: 'proj1', partId: 'p1', date: '2026-02-04', status: 'absent' },
  ];

  const result = calculateWorkerRemuneration(worker, attendances);
  assert.equal(result.daysWorked, 2.5);
  assert.equal(result.grossEarned, 20000);
  assert.equal(result.remainingDue, 7000);
});
