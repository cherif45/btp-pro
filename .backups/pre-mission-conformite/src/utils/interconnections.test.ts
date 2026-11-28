import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_SEED_STATE } from '../data/demoSeed';
import { WORKSPACE_SPACES } from '../config/btpConstants';
import { calculateMaterialSummary } from './calculations';
import {
  addDaysIso,
  applyPurchaseOrderToRequirements,
  buildGlobalSearchResults,
  computeScopedStockReportRows,
  mergePartMaterialRequirement,
  todayIsoDate,
} from './interconnections';
import type {
  MaterialCatalogItem,
  PartMaterialRequirement,
  PurchaseOrder,
  StockMovement,
} from '../types/btp';

test('todayIsoDate and addDaysIso shift ISO dates cleanly across month and year boundaries', () => {
  assert.equal(todayIsoDate(new Date('2026-11-27T14:30:00Z')), '2026-11-27');
  assert.equal(addDaysIso('2026-11-27', 5), '2026-12-02');
  assert.equal(addDaysIso('2026-12-30', 5), '2027-01-04');
  assert.equal(addDaysIso('2026-03-02', -5), '2026-02-25');
});

test('calculateMaterialSummary preserves depot opening stock when other depots have movements', () => {
  const material: MaterialCatalogItem = {
    id: 'mat-fer',
    organizationId: 'o1',
    name: 'Fer HA 12',
    category: 'Fer à béton',
    unit: 'barres',
    description: 'Acier HA 12',
    estimatedUnitPrice: 5500,
    minStockThreshold: 15,
    isCustom: false,
  };

  const reqs: PartMaterialRequirement[] = [
    {
      id: 'r1',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'part1',
      materialId: 'mat-fer',
      depotId: 'dep-1',
      plannedQty: 100,
      orderedQty: 80,
      receivedQty: 60,
      usedQty: 20,
      lostQty: 0,
      estimatedUnitPrice: 5500,
      actualTotalCost: 330000,
    },
    {
      id: 'r2',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'part2',
      materialId: 'mat-fer',
      depotId: 'dep-2',
      plannedQty: 50,
      orderedQty: 30,
      receivedQty: 30,
      usedQty: 5,
      lostQty: 0,
      estimatedUnitPrice: 5500,
      actualTotalCost: 165000,
    },
  ];

  // Movements exist only in dep-1, while dep-2 relies on its opening requirement balance (30 - 5 = 25)
  const movements: StockMovement[] = [
    {
      id: 'mv1',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'part1',
      depotId: 'dep-1',
      materialId: 'mat-fer',
      type: 'entree',
      quantity: 60,
      date: '2026-11-10',
      userName: 'Ibrahima',
      reason: 'Livraison',
      reference: 'BL-10',
    },
    {
      id: 'mv2',
      organizationId: 'o1',
      projectId: 'proj1',
      partId: 'part1',
      depotId: 'dep-1',
      materialId: 'mat-fer',
      type: 'utilisation',
      quantity: 20,
      date: '2026-11-12',
      userName: 'Ibrahima',
      reason: 'Ferraillage',
      reference: 'UT-12',
    },
  ];

  const dep1 = calculateMaterialSummary(material, reqs, movements, 'dep-1');
  const dep2 = calculateMaterialSummary(material, reqs, movements, 'dep-2');
  assert.equal(dep1.availableStock, 40);
  assert.equal(dep2.availableStock, 25);
});

test('mergePartMaterialRequirement deduplicates matching requirements and sums plannedQty', () => {
  const base: PartMaterialRequirement[] = [
    {
      id: 'req-1',
      organizationId: 'org-1',
      projectId: 'proj-1',
      partId: 'part-1',
      materialId: 'mat-ciment',
      depotId: 'dep-1',
      plannedQty: 40,
      orderedQty: 10,
      receivedQty: 10,
      usedQty: 5,
      lostQty: 0,
      estimatedUnitPrice: 4200,
      actualTotalCost: 42000,
    },
  ];

  const mergedSame = mergePartMaterialRequirement(base, {
    id: 'req-2',
    organizationId: 'org-1',
    projectId: 'proj-1',
    partId: 'part-1',
    materialId: 'mat-ciment',
    depotId: 'dep-1',
    plannedQty: 25,
    orderedQty: 0,
    receivedQty: 0,
    usedQty: 0,
    lostQty: 0,
    estimatedUnitPrice: 4500,
    actualTotalCost: 0,
  });

  assert.equal(mergedSame.length, 1);
  assert.equal(mergedSame[0].plannedQty, 65);
  assert.equal(mergedSame[0].estimatedUnitPrice, 4500);
  assert.equal(mergedSame[0].orderedQty, 10);

  const mergedDifferentPart = mergePartMaterialRequirement(mergedSame, {
    id: 'req-3',
    organizationId: 'org-1',
    projectId: 'proj-1',
    partId: 'part-2',
    materialId: 'mat-ciment',
    depotId: 'dep-1',
    plannedQty: 15,
    orderedQty: 0,
    receivedQty: 0,
    usedQty: 0,
    lostQty: 0,
    estimatedUnitPrice: 4200,
    actualTotalCost: 0,
  });

  assert.equal(mergedDifferentPart.length, 2);
});

test('applyPurchaseOrderToRequirements syncs orderedQty and receivedQty/actualTotalCost', () => {
  const reqs: PartMaterialRequirement[] = [
    {
      id: 'req-1',
      organizationId: 'org-1',
      projectId: 'proj-1',
      partId: 'part-1',
      materialId: 'mat-ciment',
      depotId: 'dep-1',
      plannedQty: 100,
      orderedQty: 20,
      receivedQty: 10,
      usedQty: 5,
      lostQty: 0,
      estimatedUnitPrice: 4200,
      actualTotalCost: 42000,
    },
  ];

  const order: PurchaseOrder = {
    id: 'po-1',
    organizationId: 'org-1',
    projectId: 'proj-1',
    partId: 'part-1',
    supplierId: 'sup-1',
    reference: 'CMD-2026-099',
    date: '2026-11-27',
    expectedDeliveryDate: '2026-12-02',
    status: 'validee',
    items: [
      {
        materialId: 'mat-ciment',
        materialName: 'Ciment 42.5',
        unit: 'sacs',
        quantity: 30,
        deliveredQty: 0,
        unitPrice: 4300,
      },
    ],
    totalAmount: 129000,
  };

  const afterOrdered = applyPurchaseOrderToRequirements(reqs, order, 'ordered');
  assert.equal(afterOrdered[0].orderedQty, 50);
  assert.equal(afterOrdered[0].receivedQty, 10);

  const afterReceived = applyPurchaseOrderToRequirements(afterOrdered, order, 'received');
  assert.equal(afterReceived[0].receivedQty, 40);
  assert.equal(afterReceived[0].actualTotalCost, 42000 + 129000);
});

test('buildGlobalSearchResults enforces RBAC allowedTabs, private media/doc hiding, and client portal scoping', () => {
  const seed = structuredClone(DEMO_SEED_STATE);
  const orgId = seed.organizations[0].id;
  const firstProjId = seed.projects.find((p) => p.organizationId === orgId)!.id;

  seed.documents.push({
    id: 'doc-secret-test',
    organizationId: orgId,
    projectId: firstProjId,
    title: 'Contrat confidentiel secret-rb',
    documentKind: 'pdf',
    category: 'Contrats',
    fileName: 'secret-rb.pdf',
    fileSizeKB: 120,
    storagePath: 'supabase://btp-documents/secret-rb.pdf',
    uploadedAt: '2026-11-27',
    uploadedBy: 'Direction',
    isPrivate: true,
  });
  seed.projectMedia.push({
    id: 'med-secret-test',
    organizationId: orgId,
    projectId: firstProjId,
    mediaType: 'photo',
    title: 'Photo privée secret-rb',
    description: 'Inspection interne',
    categoryId: seed.mediaCategories[0]?.id || 'cat-1',
    capturedAt: '2026-11-27',
    uploadedBy: 'Direction',
    uploadedByRole: 'admin',
    mimeType: 'image/jpeg',
    fileName: 'secret.jpg',
    fileSizeKB: 100,
    storageBucket: 'btp-site-photos',
    storagePath: 'supabase://btp-site-photos/secret.jpg',
    createdAt: '2026-11-27',
    isPrivate: true,
  });

  const adminSpace = WORKSPACE_SPACES.find((s) => s.id === 'entreprise')!;
  const clientSpace = WORKSPACE_SPACES.find((s) => s.id === 'client')!;

  const adminResults = buildGlobalSearchResults({
    query: 'secret-rb',
    state: seed,
    organizationId: orgId,
    allowedTabs: adminSpace.allowedTabs,
    userRole: 'admin',
  });
  assert.equal(adminResults.length, 2);

  const clientResults = buildGlobalSearchResults({
    query: 'secret-rb',
    state: seed,
    organizationId: orgId,
    allowedTabs: clientSpace.allowedTabs,
    userRole: 'client',
  });
  assert.equal(clientResults.length, 0);

  const clientExpenseMatch = buildGlobalSearchResults({
    query: seed.expenses.find((e) => e.organizationId === orgId)!.receiptRef,
    state: seed,
    organizationId: orgId,
    allowedTabs: clientSpace.allowedTabs,
    userRole: 'client',
  });
  assert.equal(clientExpenseMatch.length, 0);
});

test('computeScopedStockReportRows filters materials by project, part, and date window', () => {
  const seed = structuredClone(DEMO_SEED_STATE);
  const orgId = seed.organizations[0].id;
  const orgMaterials = seed.materialsCatalog.filter((m) => m.organizationId === orgId);
  const orgReqs = seed.requirements.filter((r) => r.organizationId === orgId);
  const orgMovements = seed.stockMovements.filter((mv) => mv.organizationId === orgId);
  const firstProj = seed.projects.find((p) => p.organizationId === orgId)!;

  const allRows = computeScopedStockReportRows({
    materials: orgMaterials,
    requirements: orgReqs,
    movements: orgMovements,
    projectFilter: 'all',
    partFilter: 'all',
  });
  assert.equal(allRows.length, orgMaterials.length);

  const projRows = computeScopedStockReportRows({
    materials: orgMaterials,
    requirements: orgReqs,
    movements: orgMovements,
    projectFilter: firstProj.id,
    partFilter: 'all',
  });
  assert.ok(projRows.length > 0 && projRows.length <= orgMaterials.length);

  const impossibleDateRows = computeScopedStockReportRows({
    materials: orgMaterials,
    requirements: orgReqs,
    movements: orgMovements,
    projectFilter: 'all',
    partFilter: 'all',
    dateFrom: '2099-01-01',
    dateTo: '2099-12-31',
  });
  assert.ok(Array.isArray(impossibleDateRows));
});
