import type {
  AppTab,
  BtpAppState,
  MaterialCatalogItem,
  PartMaterialRequirement,
  PurchaseOrder,
  StockMovement,
  UserRole,
} from '../types/btp';
import { getMediaPermissions } from '../config/btpConstants';
import { calculateMaterialSummary, type MaterialStockSummary } from './calculations';

export function todayIsoDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  if (!isoDate || !Number.isFinite(deltaDays) || deltaDays === 0) return isoDate;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const shifted = new Date(utc + Math.round(deltaDays) * 86400000);
  return shifted.toISOString().slice(0, 10);
}

export function mergePartMaterialRequirement(
  requirements: PartMaterialRequirement[],
  incoming: PartMaterialRequirement
): PartMaterialRequirement[] {
  const idx = requirements.findIndex(
    (r) =>
      r.organizationId === incoming.organizationId &&
      r.projectId === incoming.projectId &&
      r.partId === incoming.partId &&
      r.materialId === incoming.materialId &&
      r.depotId === incoming.depotId
  );

  if (idx === -1) {
    return [...requirements, incoming];
  }

  return requirements.map((r, i) =>
    i === idx
      ? {
          ...r,
          plannedQty: Math.round((r.plannedQty + Math.max(0, incoming.plannedQty)) * 100) / 100,
          estimatedUnitPrice:
            incoming.estimatedUnitPrice > 0
              ? incoming.estimatedUnitPrice
              : r.estimatedUnitPrice,
        }
      : r
  );
}

export function applyPurchaseOrderToRequirements(
  requirements: PartMaterialRequirement[],
  order: PurchaseOrder,
  action: 'ordered' | 'received',
  deliveredQuantities?: Record<string, number>
): PartMaterialRequirement[] {
  let nextReqs = [...requirements];

  for (const item of order.items) {
    const qty =
      action === 'ordered'
        ? Math.max(0, item.quantity)
        : Math.max(
            0,
            deliveredQuantities?.[item.materialId] ??
              Math.max(0, item.quantity - item.deliveredQty)
          );
    if (qty <= 0) continue;

    // Prefer exact (projectId, partId, materialId), fall back to (projectId, materialId)
    let matchIndex = nextReqs.findIndex(
      (r) =>
        r.organizationId === order.organizationId &&
        r.projectId === order.projectId &&
        r.partId === order.partId &&
        r.materialId === item.materialId
    );
    if (matchIndex === -1 && order.partId) {
      matchIndex = nextReqs.findIndex(
        (r) =>
          r.organizationId === order.organizationId &&
          r.projectId === order.projectId &&
          r.materialId === item.materialId
      );
    }

    if (matchIndex !== -1) {
      const target = nextReqs[matchIndex];
      nextReqs[matchIndex] =
        action === 'ordered'
          ? {
              ...target,
              orderedQty: Math.round((target.orderedQty + qty) * 100) / 100,
            }
          : {
              ...target,
              receivedQty: Math.round((target.receivedQty + qty) * 100) / 100,
              actualTotalCost: Math.round(target.actualTotalCost + qty * item.unitPrice),
            };
    }
  }

  return nextReqs;
}

export interface GlobalSearchResult {
  id: string;
  title: string;
  subtitle: string;
  tab: AppTab;
  projectId?: string;
}

export function buildGlobalSearchResults(params: {
  query: string;
  state: BtpAppState;
  organizationId: string;
  allowedTabs: AppTab[];
  userRole: UserRole;
  userEmail?: string;
}): GlobalSearchResult[] {
  const q = params.query.trim().toLowerCase();
  if (!q) return [];

  const { state, organizationId, allowedTabs, userRole } = params;
  const canViewPrivate = getMediaPermissions(userRole).canViewPrivate;
  const allowedSet = new Set<AppTab>(allowedTabs);

  const normalizedEmail = String(params.userEmail || '').trim().toLowerCase();
  const matchedUserIds = new Set(
    state.users
      .filter((u) => u.organizationId === organizationId && normalizedEmail && u.email.toLowerCase() === normalizedEmail)
      .map((u) => u.id)
  );
  const memberProjectIds = new Set(
    (state.projectMembers || [])
      .filter((pm) => pm.organizationId === organizationId && matchedUserIds.has(pm.userId))
      .map((pm) => pm.projectId)
  );

  const clientEnabledProjectIds =
    userRole === 'client'
      ? new Set(
          state.clientPortalConfigs
            .filter((c) => {
              if (c.organizationId !== organizationId || !c.enabled) return false;
              if (memberProjectIds.has(c.projectId)) return true;
              const cfgEmail = String(c.clientEmail || '').trim().toLowerCase();
              return Boolean(normalizedEmail && cfgEmail && cfgEmail === normalizedEmail);
            })
            .map((c) => c.projectId)
        )
      : null;

  const isProjectVisible = (projectId: string) =>
    !clientEnabledProjectIds || clientEnabledProjectIds.has(projectId);

  const results: GlobalSearchResult[] = [];

  if (allowedSet.has('projects')) {
    for (const p of state.projects) {
      if (p.organizationId !== organizationId || !isProjectVisible(p.id)) continue;
      if (`${p.name} ${p.city} ${p.type}`.toLowerCase().includes(q)) {
        results.push({
          id: p.id,
          title: p.name,
          subtitle: `Projet · ${p.city}`,
          tab: 'projects',
          projectId: p.id,
        });
      }
    }
    for (const pt of state.parts) {
      if (pt.organizationId !== organizationId || !isProjectVisible(pt.projectId)) continue;
      if (`${pt.name} ${pt.category}`.toLowerCase().includes(q)) {
        results.push({
          id: pt.id,
          title: pt.name,
          subtitle: `Partie · ${pt.category}`,
          tab: 'projects',
          projectId: pt.projectId,
        });
      }
    }
    for (const pm of state.projectMedia) {
      if (pm.organizationId !== organizationId || !isProjectVisible(pm.projectId)) continue;
      if (pm.isPrivate && !canViewPrivate) continue;
      if (`${pm.title} ${pm.description}`.toLowerCase().includes(q)) {
        results.push({
          id: pm.id,
          title: pm.title,
          subtitle: `Photo chantier · ${pm.capturedAt}`,
          tab: 'projects',
          projectId: pm.projectId,
        });
      }
    }
    for (const chg of state.changeRequests) {
      if (chg.organizationId !== organizationId || !isProjectVisible(chg.projectId)) continue;
      if (`${chg.title} ${chg.category}`.toLowerCase().includes(q)) {
        results.push({
          id: chg.id,
          title: chg.title,
          subtitle: `Modification · ${chg.category}`,
          tab: 'projects',
          projectId: chg.projectId,
        });
      }
    }
  } else if (allowedSet.has('client_portal') && userRole === 'client') {
    for (const p of state.projects) {
      if (p.organizationId !== organizationId || !isProjectVisible(p.id)) continue;
      if (`${p.name} ${p.city} ${p.type}`.toLowerCase().includes(q)) {
        results.push({
          id: p.id,
          title: p.name,
          subtitle: `Chantier partagé · ${p.city}`,
          tab: 'client_portal',
          projectId: p.id,
        });
      }
    }
  }

  if (allowedSet.has('materials')) {
    for (const m of state.materialsCatalog) {
      if (m.organizationId !== organizationId) continue;
      if (`${m.name} ${m.category}`.toLowerCase().includes(q)) {
        results.push({
          id: m.id,
          title: m.name,
          subtitle: `Matériau · ${m.unit}`,
          tab: 'materials',
        });
      }
    }
  }

  if (allowedSet.has('finances')) {
    for (const e of state.expenses) {
      if (e.organizationId !== organizationId || !isProjectVisible(e.projectId)) continue;
      if (`${e.label} ${e.receiptRef}`.toLowerCase().includes(q)) {
        results.push({
          id: e.id,
          title: e.label,
          subtitle: `Dépense · ${e.receiptRef}`,
          tab: 'finances',
        });
      }
    }
  }

  if (allowedSet.has('documents')) {
    for (const d of state.documents) {
      if (d.organizationId !== organizationId) continue;
      if (d.projectId && !isProjectVisible(d.projectId)) continue;
      if (d.isPrivate && !canViewPrivate) continue;
      if (`${d.title} ${d.fileName} ${d.category}`.toLowerCase().includes(q)) {
        results.push({
          id: d.id,
          title: d.title,
          subtitle: `Document · ${d.category}`,
          tab: 'documents',
        });
      }
    }
  }

  if (allowedSet.has('quality_safety')) {
    for (const qc of state.qualityChecks) {
      if (qc.organizationId !== organizationId || !isProjectVisible(qc.projectId)) continue;
      if (`${qc.lot} ${qc.reserves}`.toLowerCase().includes(q)) {
        results.push({
          id: qc.id,
          title: `Contrôle ${qc.lot}`,
          subtitle: `Qualité · ${qc.date}`,
          tab: 'quality_safety',
        });
      }
    }
  }

  if (allowedSet.has('maintenance')) {
    for (const eq of state.maintenanceEquipments) {
      if (eq.organizationId !== organizationId || !isProjectVisible(eq.projectId)) continue;
      if (`${eq.name} ${eq.category} ${eq.brandModel}`.toLowerCase().includes(q)) {
        results.push({
          id: eq.id,
          title: eq.name,
          subtitle: `Maintenance · ${eq.category}`,
          tab: 'maintenance',
        });
      }
    }
  }

  return results.slice(0, 8);
}

export function computeScopedStockReportRows(params: {
  materials: MaterialCatalogItem[];
  requirements: PartMaterialRequirement[];
  movements: StockMovement[];
  projectFilter: string;
  partFilter: string;
  dateFrom?: string;
  dateTo?: string;
}): Array<{ material: MaterialCatalogItem; summary: MaterialStockSummary }> {
  const {
    materials,
    requirements,
    movements,
    projectFilter,
    partFilter,
    dateFrom,
    dateTo,
  } = params;

  const scopedReqs = requirements.filter((r) => {
    if (projectFilter !== 'all' && r.projectId !== projectFilter) return false;
    if (partFilter !== 'all' && r.partId !== partFilter) return false;
    return true;
  });

  const scopedMovements = movements.filter((mv) => {
    if (projectFilter !== 'all' && mv.projectId !== projectFilter) return false;
    if (partFilter !== 'all' && mv.partId !== partFilter) return false;
    if (dateFrom && mv.date < dateFrom) return false;
    if (dateTo && mv.date > dateTo) return false;
    return true;
  });

  const hasScopeFilter =
    projectFilter !== 'all' || partFilter !== 'all' || Boolean(dateFrom) || Boolean(dateTo);

  const rows = materials.map((material) => ({
    material,
    summary: calculateMaterialSummary(material, scopedReqs, scopedMovements),
  }));

  if (!hasScopeFilter) {
    return rows;
  }

  return rows.filter(
    ({ summary }) =>
      summary.plannedQty > 0 ||
      summary.receivedQty > 0 ||
      summary.usedQty > 0 ||
      summary.availableStock > 0
  );
}
