import { DEMO_SEED_STATE } from '../data/demoSeed';
import type { BtpAppState } from '../types/btp';

const STORAGE_KEY = 'btp_pro_prototype_state_v1';

export interface BtpRepository {
  loadState(): BtpAppState;
  saveState(state: BtpAppState): void;
  resetDemoState(): BtpAppState;
}

class LocalStorageBtpRepository implements BtpRepository {
  loadState(): BtpAppState {
    if (typeof window === 'undefined') {
      return structuredClone(DEMO_SEED_STATE);
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const initial = structuredClone(DEMO_SEED_STATE);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
        return initial;
      }
      const parsed = JSON.parse(raw) as Partial<BtpAppState>;
      const fallback = structuredClone(DEMO_SEED_STATE);
      // Merge defensively against demo seed keys in case schema evolved
      return {
        ...fallback,
        ...parsed,
        mediaCategories:
          Array.isArray(parsed.mediaCategories) && parsed.mediaCategories.length > 0
            ? parsed.mediaCategories
            : fallback.mediaCategories,
        projectMedia: Array.isArray(parsed.projectMedia)
          ? parsed.projectMedia
          : fallback.projectMedia,
        documents: Array.isArray(parsed.documents)
          ? parsed.documents
          : fallback.documents,
        changeRequests: Array.isArray(parsed.changeRequests)
          ? parsed.changeRequests
          : fallback.changeRequests,
        architecturalDesigns: Array.isArray(parsed.architecturalDesigns)
          ? parsed.architecturalDesigns
          : fallback.architecturalDesigns,
        budgetSimulations: Array.isArray(parsed.budgetSimulations)
          ? parsed.budgetSimulations
          : fallback.budgetSimulations,
        qualityChecks: Array.isArray(parsed.qualityChecks)
          ? parsed.qualityChecks
          : fallback.qualityChecks,
        safetyIncidents: Array.isArray(parsed.safetyIncidents)
          ? parsed.safetyIncidents
          : fallback.safetyIncidents,
        ppeAssignments: Array.isArray(parsed.ppeAssignments)
          ? parsed.ppeAssignments
          : fallback.ppeAssignments,
        clientPortalConfigs: Array.isArray(parsed.clientPortalConfigs)
          ? parsed.clientPortalConfigs
          : fallback.clientPortalConfigs,
        clientObservations: Array.isArray(parsed.clientObservations)
          ? parsed.clientObservations
          : fallback.clientObservations,
        maintenanceEquipments: Array.isArray(parsed.maintenanceEquipments)
          ? parsed.maintenanceEquipments
          : fallback.maintenanceEquipments,
        maintenanceInterventions: Array.isArray(parsed.maintenanceInterventions)
          ? parsed.maintenanceInterventions
          : fallback.maintenanceInterventions,
      };
    } catch {
      return structuredClone(DEMO_SEED_STATE);
    }
  }

  saveState(state: BtpAppState): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors in prototype mode
    }
  }

  resetDemoState(): BtpAppState {
    const fresh = structuredClone(DEMO_SEED_STATE);
    this.saveState(fresh);
    return fresh;
  }
}

export const btpRepository: BtpRepository = new LocalStorageBtpRepository();

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

/**
 * Filtre strictement les enregistrements par organisation (isolation multi-tenant).
 */
export function filterByOrganization<T extends { organizationId: string }>(
  items: T[],
  organizationId: string
): T[] {
  return items.filter((item) => item.organizationId === organizationId);
}
