import type {
  BtpAppState,
  MediaCategoryItem,
  Phase,
  ProjectDocumentKind,
  ProjectMediaItem,
  UserRole,
} from '../types/btp';
import { getMediaPermissions } from '../config/btpConstants';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import { filterByOrganization } from './repository';

export const FILE_SIZE_LIMITS_MB = {
  photo: 10,
  video: 50,
  document: 25,
} as const;

export const ACCEPTED_PHOTO_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif'];
export const ACCEPTED_VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'm4v'];
export const ACCEPTED_DOCUMENT_EXTENSIONS = [
  'pdf',
  'dwg',
  'dxf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
  'txt',
  ...ACCEPTED_PHOTO_EXTENSIONS,
  ...ACCEPTED_VIDEO_EXTENSIONS,
];

export const ALLOWED_EXTENSION_ACCEPT_ATTR =
  '.jpg,.jpeg,.png,.webp,.heic,.mp4,.webm,.mov,.pdf,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.csv';

export interface FileValidationResult {
  valid: boolean;
  error?: string;
  extension: string;
  fileSizeKB: number;
  detectedKind: ProjectDocumentKind;
  mediaType?: 'photo' | 'video';
}

export interface StorageQuotaStatus {
  usedKB: number;
  usedMB: number;
  maxMB: number;
  percentUsed: number;
  remainingMB: number;
  isExceeded: boolean;
}

export function extractFileExtension(fileName: string): string {
  const parts = fileName.trim().toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export function detectKindFromFile(
  fileName: string,
  mimeType = '',
  selectedCategory?: string
): ProjectDocumentKind {
  const ext = extractFileExtension(fileName);
  const mime = mimeType.toLowerCase();

  if (ACCEPTED_PHOTO_EXTENSIONS.includes(ext) || mime.startsWith('image/')) {
    return selectedCategory === 'Plans' ? 'plan' : 'photo';
  }
  if (ACCEPTED_VIDEO_EXTENSIONS.includes(ext) || mime.startsWith('video/')) {
    return 'video';
  }
  if (ext === 'dwg' || ext === 'dxf' || selectedCategory === 'Plans') {
    return 'plan';
  }
  if (ext === 'doc' || ext === 'docx' || mime.includes('wordprocessingml') || mime === 'application/msword') {
    return 'word';
  }
  if (
    ext === 'xls' ||
    ext === 'xlsx' ||
    ext === 'csv' ||
    mime.includes('spreadsheetml') ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'text/csv'
  ) {
    return 'excel';
  }
  if (selectedCategory === 'Devis') return 'devis';
  if (selectedCategory === 'Factures') return 'facture';
  if (selectedCategory === 'Reçus') return 'recu';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  return 'autre';
}

export function calculateOrganizationStorageUsageKB(
  state: Pick<BtpAppState, 'documents' | 'projectMedia'>,
  organizationId: string
): number {
  const docs = filterByOrganization(state.documents, organizationId);
  const media = filterByOrganization(state.projectMedia, organizationId);
  const docsKB = docs.reduce((sum, d) => sum + Math.max(0, d.fileSizeKB || 0), 0);
  const mediaKB = media.reduce((sum, m) => sum + Math.max(0, m.fileSizeKB || 0), 0);
  return docsKB + mediaKB;
}

export function getOrganizationStorageQuota(
  state: Pick<BtpAppState, 'organizations' | 'plans' | 'documents' | 'projectMedia'>,
  organizationId: string
): StorageQuotaStatus {
  const org = state.organizations.find((o) => o.id === organizationId);
  const plan = state.plans.find((p) => p.id === org?.planId);
  const maxMB = Math.max(50, plan?.maxStorageMB ?? 250);
  const usedKB = calculateOrganizationStorageUsageKB(state, organizationId);
  const usedMB = Math.round((usedKB / 1024) * 10) / 10;
  const percentUsed = Math.min(100, Math.round((usedMB / maxMB) * 1000) / 10);
  const remainingMB = Math.max(0, Math.round((maxMB - usedMB) * 10) / 10);
  return {
    usedKB,
    usedMB,
    maxMB,
    percentUsed,
    remainingMB,
    isExceeded: usedMB >= maxMB,
  };
}

export function validateUploadFile(params: {
  fileName: string;
  mimeType?: string;
  fileSizeBytes: number;
  mode: 'photo' | 'document';
  usedStorageKB: number;
  maxStorageMB: number;
  selectedCategory?: string;
}): FileValidationResult {
  const extension = extractFileExtension(params.fileName);
  const mime = (params.mimeType || '').toLowerCase();
  const fileSizeKB = Math.max(1, Math.ceil(Math.max(0, params.fileSizeBytes) / 1024));

  if (!params.fileName.trim() || !extension) {
    return {
      valid: false,
      error: 'Nom de fichier ou extension invalide.',
      extension,
      fileSizeKB,
      detectedKind: 'autre',
    };
  }

  if (params.fileSizeBytes <= 0) {
    return {
      valid: false,
      error: `Le fichier "${params.fileName}" est vide (0 octet).`,
      extension,
      fileSizeKB,
      detectedKind: 'autre',
    };
  }

  if (params.mode === 'photo') {
    const isPhoto = ACCEPTED_PHOTO_EXTENSIONS.includes(extension) || mime.startsWith('image/');
    if (!isPhoto) {
      return {
        valid: false,
        error: `Format non autorisé pour la galerie photo (${extension.toUpperCase()}). Formats acceptés : JPG, PNG, WEBP, HEIC.`,
        extension,
        fileSizeKB,
        detectedKind: 'autre',
      };
    }
    const maxBytes = FILE_SIZE_LIMITS_MB.photo * 1024 * 1024;
    if (params.fileSizeBytes > maxBytes) {
      return {
        valid: false,
        error: `La photo "${params.fileName}" dépasse la limite de ${FILE_SIZE_LIMITS_MB.photo} Mo.`,
        extension,
        fileSizeKB,
        detectedKind: 'photo',
      };
    }
  } else {
    const isAllowed =
      ACCEPTED_DOCUMENT_EXTENSIONS.includes(extension) ||
      mime.startsWith('image/') ||
      mime.startsWith('video/') ||
      mime === 'application/pdf';
    if (!isAllowed) {
      return {
        valid: false,
        error: `Format "${extension.toUpperCase()}" refusé par sécurité. Formats acceptés : Photos, Vidéos, PDF, DWG/DXF, Word, Excel, CSV.`,
        extension,
        fileSizeKB,
        detectedKind: 'autre',
      };
    }

    const isVideo = ACCEPTED_VIDEO_EXTENSIONS.includes(extension) || mime.startsWith('video/');
    const limitMB = isVideo ? FILE_SIZE_LIMITS_MB.video : FILE_SIZE_LIMITS_MB.document;
    if (params.fileSizeBytes > limitMB * 1024 * 1024) {
      return {
        valid: false,
        error: `Le fichier "${params.fileName}" dépasse la limite maximale de ${limitMB} Mo.`,
        extension,
        fileSizeKB,
        detectedKind: isVideo ? 'video' : 'autre',
      };
    }
  }

  const maxKB = Math.max(1, params.maxStorageMB) * 1024;
  if (params.usedStorageKB + fileSizeKB > maxKB) {
    return {
      valid: false,
      error: `Quota de stockage de l’organisation atteint (${params.maxStorageMB} Mo). Libérez de l’espace ou augmentez le forfait.`,
      extension,
      fileSizeKB,
      detectedKind: detectKindFromFile(params.fileName, mime, params.selectedCategory),
    };
  }

  const detectedKind = detectKindFromFile(params.fileName, mime, params.selectedCategory);
  return {
    valid: true,
    extension,
    fileSizeKB,
    detectedKind,
    mediaType: detectedKind === 'video' ? 'video' : detectedKind === 'photo' ? 'photo' : undefined,
  };
}

export function canUserAccessItem(
  item: { organizationId: string; isPrivate?: boolean },
  currentOrganizationId: string,
  userRole: UserRole
): boolean {
  if (item.organizationId !== currentOrganizationId) return false;
  if (!item.isPrivate) return true;
  return getMediaPermissions(userRole).canViewPrivate;
}

export type TimelineGroupMode = 'day' | 'week' | 'month' | 'stage';

export interface TimelineGroup {
  key: string;
  label: string;
  items: ProjectMediaItem[];
}

function getIsoWeekKey(dateStr: string): { key: string; label: string } {
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) {
    return { key: dateStr, label: dateStr };
  }
  const target = new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const paddedWeek = String(weekNo).padStart(2, '0');
  return {
    key: `${target.getUTCFullYear()}-W${paddedWeek}`,
    label: `Semaine ${weekNo} · ${target.getUTCFullYear()}`,
  };
}

export function groupMediaChronologically(
  media: ProjectMediaItem[],
  mode: TimelineGroupMode,
  categories: MediaCategoryItem[],
  phases: Phase[]
): TimelineGroup[] {
  const sorted = [...media].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  const groupsMap = new Map<string, TimelineGroup>();

  for (const item of sorted) {
    let key = item.capturedAt;
    let label = item.capturedAt;

    if (mode === 'day') {
      const parsed = new Date(item.capturedAt);
      label = Number.isNaN(parsed.getTime())
        ? item.capturedAt
        : new Intl.DateTimeFormat('fr-FR', {
            weekday: 'long',
            day: '2-digit',
            month: 'long',
            year: 'numeric',
            timeZone: 'Africa/Dakar',
          }).format(parsed);
    } else if (mode === 'week') {
      const w = getIsoWeekKey(item.capturedAt);
      key = w.key;
      label = w.label;
    } else if (mode === 'month') {
      key = item.capturedAt.slice(0, 7);
      const parsed = new Date(`${key}-01`);
      label = Number.isNaN(parsed.getTime())
        ? key
        : new Intl.DateTimeFormat('fr-FR', {
            month: 'long',
            year: 'numeric',
            timeZone: 'Africa/Dakar',
          }).format(parsed);
    } else if (mode === 'stage') {
      const phase = item.phaseId ? phases.find((ph) => ph.id === item.phaseId) : undefined;
      const cat = categories.find((c) => c.id === item.categoryId);
      if (phase) {
        key = `phase-${phase.id}`;
        label = `Étape · ${phase.name}`;
      } else if (cat) {
        key = `cat-${cat.id}`;
        label = `Étape · ${cat.name}`;
      } else {
        key = 'stage-autres';
        label = 'Étape · Suivi général';
      }
    }

    const existing = groupsMap.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      groupsMap.set(key, { key, label, items: [item] });
    }
  }

  if (mode === 'stage') {
    return Array.from(groupsMap.values()).sort((a, b) => {
      const catA = categories.find((c) => `cat-${c.id}` === a.key);
      const catB = categories.find((c) => `cat-${c.id}` === b.key);
      if (catA && catB) return catA.stageOrder - catB.stageOrder;
      return a.label.localeCompare(b.label);
    });
  }

  return Array.from(groupsMap.values());
}

/**
 * Couche d'abstraction de stockage indépendante des composants UI.
 * Prototype : IndexedDB navigateur (+ repli mémoire) pour éviter de saturer localStorage.
 * Production cible : Supabase Storage privé (buckets btp-site-photos & btp-documents + URLs signées).
 */
export interface StoredFilePayload {
  id: string;
  dataUrl: string;
  mimeType: string;
  fileName: string;
  createdAt: string;
}

export interface FileStorageAdapter {
  readonly mode: 'prototype-browser' | 'supabase-storage';
  saveFile(file: File, params: {
    organizationId: string;
    projectId?: string;
    bucket: 'btp-documents' | 'btp-site-photos';
  }): Promise<{ prototypeFileId: string; storagePath: string; previewDataUrl: string }>;
  getPreviewUrl(prototypeFileId?: string, fallbackUrl?: string): Promise<string | undefined>;
  deleteFile(prototypeFileId?: string): Promise<void>;
  buildSupabaseStoragePath(params: {
    organizationId: string;
    projectId?: string;
    bucket: 'btp-documents' | 'btp-site-photos';
    fileName: string;
  }): string;
}

const IDB_NAME = 'btp_pro_prototype_storage';
const IDB_STORE = 'files';
const memoryFallbackStore = new Map<string, StoredFilePayload>();

function openPrototypeDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Lecture du fichier impossible.'));
      }
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier local.'));
    reader.readAsDataURL(file);
  });
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

class PrototypeFileStorageAdapter implements FileStorageAdapter {
  readonly mode = 'prototype-browser' as const;

  buildSupabaseStoragePath(params: {
    organizationId: string;
    projectId?: string;
    bucket: 'btp-documents' | 'btp-site-photos';
    fileName: string;
  }): string {
    const safeName = sanitizeFileName(params.fileName);
    const scope = params.projectId ? `${params.organizationId}/${params.projectId}` : `${params.organizationId}/general`;
    return `supabase://${params.bucket}/${scope}/${Date.now()}_${safeName}`;
  }

  async saveFile(
    file: File,
    params: {
      organizationId: string;
      projectId?: string;
      bucket: 'btp-documents' | 'btp-site-photos';
    }
  ): Promise<{ prototypeFileId: string; storagePath: string; previewDataUrl: string }> {
    const prototypeFileId = `blob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const storagePath = this.buildSupabaseStoragePath({
      ...params,
      fileName: file.name,
    });
    const dataUrl = await readFileAsDataUrl(file);
    const payload: StoredFilePayload = {
      id: prototypeFileId,
      dataUrl,
      mimeType: file.type || 'application/octet-stream',
      fileName: file.name,
      createdAt: new Date().toISOString(),
    };

    memoryFallbackStore.set(prototypeFileId, payload);

    const db = await openPrototypeDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(payload);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    }

    return {
      prototypeFileId,
      storagePath,
      previewDataUrl: dataUrl,
    };
  }

  async getPreviewUrl(prototypeFileId?: string, fallbackUrl?: string): Promise<string | undefined> {
    if (fallbackUrl && !fallbackUrl.startsWith('idb://')) {
      return fallbackUrl;
    }
    if (!prototypeFileId) return fallbackUrl;

    const mem = memoryFallbackStore.get(prototypeFileId);
    if (mem) return mem.dataUrl;

    const db = await openPrototypeDb();
    if (!db) return fallbackUrl;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(prototypeFileId);
        req.onsuccess = () => {
          const res = req.result as StoredFilePayload | undefined;
          if (res?.dataUrl) {
            memoryFallbackStore.set(prototypeFileId, res);
            resolve(res.dataUrl);
          } else {
            resolve(fallbackUrl);
          }
        };
        req.onerror = () => resolve(fallbackUrl);
      } catch {
        resolve(fallbackUrl);
      }
    });
  }

  async deleteFile(prototypeFileId?: string): Promise<void> {
    if (!prototypeFileId) return;
    memoryFallbackStore.delete(prototypeFileId);
    const db = await openPrototypeDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(prototypeFileId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

class SupabaseFileStorageAdapter implements FileStorageAdapter {
  readonly mode = 'supabase-storage' as const;

  buildSupabaseStoragePath(params: {
    organizationId: string;
    projectId?: string;
    bucket: 'btp-documents' | 'btp-site-photos';
    fileName: string;
  }): string {
    const safeName = sanitizeFileName(params.fileName);
    const scope = params.projectId
      ? `${params.organizationId}/${params.projectId}`
      : `${params.organizationId}/general`;
    return `${scope}/${Date.now()}_${safeName}`;
  }

  async saveFile(
    file: File,
    params: {
      organizationId: string;
      projectId?: string;
      bucket: 'btp-documents' | 'btp-site-photos';
    }
  ): Promise<{ prototypeFileId: string; storagePath: string; previewDataUrl: string }> {
    const client = getSupabaseClient();
    if (!client) {
      throw new Error('Client Supabase non initialisé.');
    }
    const objectPath = this.buildSupabaseStoragePath({
      ...params,
      fileName: file.name,
    });
    const { error } = await client.storage.from(params.bucket).upload(objectPath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'application/octet-stream',
    });
    if (error) {
      throw new Error(`Upload Supabase Storage échoué : ${error.message}`);
    }
    const signed = await client.storage
      .from(params.bucket)
      .createSignedUrl(objectPath, 300);

    return {
      prototypeFileId: `${params.bucket}:${objectPath}`,
      storagePath: `supabase://${params.bucket}/${objectPath}`,
      previewDataUrl: signed.data?.signedUrl || '',
    };
  }

  async getPreviewUrl(prototypeFileId?: string, fallbackUrl?: string): Promise<string | undefined> {
    const client = getSupabaseClient();
    if (client && prototypeFileId && prototypeFileId.includes(':')) {
      const idx = prototypeFileId.indexOf(':');
      const bucket = prototypeFileId.slice(0, idx);
      const path = prototypeFileId.slice(idx + 1);
      if ((bucket === 'btp-documents' || bucket === 'btp-site-photos') && path) {
        const { data, error } = await client.storage.from(bucket).createSignedUrl(path, 300);
        if (!error && data?.signedUrl) {
          return data.signedUrl;
        }
      }
    }
    if (fallbackUrl && !fallbackUrl.startsWith('idb://') && !fallbackUrl.startsWith('supabase://')) {
      return fallbackUrl;
    }
    return undefined;
  }

  async deleteFile(prototypeFileId?: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client || !prototypeFileId || !prototypeFileId.includes(':')) return;
    const idx = prototypeFileId.indexOf(':');
    const bucket = prototypeFileId.slice(0, idx);
    const path = prototypeFileId.slice(idx + 1);
    if (bucket === 'btp-documents' || bucket === 'btp-site-photos') {
      await client.storage.from(bucket).remove([path]);
    }
  }
}

export const fileStorageService: FileStorageAdapter = isSupabaseConfigured()
  ? new SupabaseFileStorageAdapter()
  : new PrototypeFileStorageAdapter();

