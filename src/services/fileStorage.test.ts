import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canUserAccessItem,
  groupMediaChronologically,
  validateUploadFile,
} from './fileStorage';
import type { MediaCategoryItem, Phase, ProjectMediaItem } from '../types/btp';

test('validateUploadFile accepts valid photos, videos, PDF, architectural DWG, Word, and Excel while rejecting executables', () => {
  const okPhoto = validateUploadFile({
    fileName: 'facade_r1.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 1_500_000,
    mode: 'photo',
    usedStorageKB: 1000,
    maxStorageMB: 250,
  });
  assert.equal(okPhoto.valid, true);
  assert.equal(okPhoto.detectedKind, 'photo');

  const okDwg = validateUploadFile({
    fileName: 'plan_rdc.dwg',
    mimeType: 'application/acad',
    fileSizeBytes: 4_200_000,
    mode: 'document',
    usedStorageKB: 1000,
    maxStorageMB: 250,
    selectedCategory: 'Plans',
  });
  assert.equal(okDwg.valid, true);
  assert.equal(okDwg.detectedKind, 'plan');

  const okWord = validateUploadFile({
    fileName: 'contrat_sous_traitance.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    fileSizeBytes: 450_000,
    mode: 'document',
    usedStorageKB: 1000,
    maxStorageMB: 250,
  });
  assert.equal(okWord.valid, true);
  assert.equal(okWord.detectedKind, 'word');

  const okExcel = validateUploadFile({
    fileName: 'dqe_chantier.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    fileSizeBytes: 320_000,
    mode: 'document',
    usedStorageKB: 1000,
    maxStorageMB: 250,
  });
  assert.equal(okExcel.valid, true);
  assert.equal(okExcel.detectedKind, 'excel');

  const badExe = validateUploadFile({
    fileName: 'malware.exe',
    mimeType: 'application/x-msdownload',
    fileSizeBytes: 500_000,
    mode: 'document',
    usedStorageKB: 1000,
    maxStorageMB: 250,
  });
  assert.equal(badExe.valid, false);
});

test('validateUploadFile enforces file size caps and organization storage quota', () => {
  const oversizedPhoto = validateUploadFile({
    fileName: 'raw_drone.png',
    mimeType: 'image/png',
    fileSizeBytes: 12 * 1024 * 1024,
    mode: 'photo',
    usedStorageKB: 0,
    maxStorageMB: 250,
  });
  assert.equal(oversizedPhoto.valid, false);

  const quotaExceeded = validateUploadFile({
    fileName: 'devis_final.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 5 * 1024 * 1024,
    mode: 'document',
    usedStorageKB: 248 * 1024,
    maxStorageMB: 250,
  });
  assert.equal(quotaExceeded.valid, false);
});

test('groupMediaChronologically groups photos accurately by month and stage', () => {
  const categories: MediaCategoryItem[] = [
    { id: 'cat-1', organizationId: 'org-1', name: 'Avant travaux', stageOrder: 1, description: '', isSystem: true },
    { id: 'cat-2', organizationId: 'org-1', name: 'Gros œuvre', stageOrder: 3, description: '', isSystem: true },
  ];
  const phases: Phase[] = [];
  const media: ProjectMediaItem[] = [
    {
      id: 'm1',
      organizationId: 'org-1',
      projectId: 'p1',
      categoryId: 'cat-1',
      title: 'Terrain nu',
      description: 'Avant démarrage',
      capturedAt: '2026-07-02',
      mediaType: 'photo',
      fileName: 'a.jpg',
      mimeType: 'image/jpeg',
      fileSizeKB: 800,
      storageBucket: 'btp-site-photos',
      storagePath: 'supabase://btp-site-photos/a.jpg',
      isPrivate: false,
      uploadedBy: 'Cheikh',
      uploadedByRole: 'particulier',
      createdAt: '2026-07-02',
    },
    {
      id: 'm2',
      organizationId: 'org-1',
      projectId: 'p1',
      categoryId: 'cat-2',
      title: 'Dalle R+1',
      description: 'Coulage',
      capturedAt: '2026-11-18',
      mediaType: 'photo',
      fileName: 'b.jpg',
      mimeType: 'image/jpeg',
      fileSizeKB: 900,
      storageBucket: 'btp-site-photos',
      storagePath: 'supabase://btp-site-photos/b.jpg',
      isPrivate: false,
      uploadedBy: 'Cheikh',
      uploadedByRole: 'particulier',
      createdAt: '2026-11-18',
    },
  ];

  const byMonth = groupMediaChronologically(media, 'month', categories, phases);
  assert.equal(byMonth.length, 2);
  assert.equal(byMonth[0].key, '2026-11');

  const byStage = groupMediaChronologically(media, 'stage', categories, phases);
  assert.equal(byStage.length, 2);
  assert.equal(byStage[0].key, 'cat-cat-1');
});

test('canUserAccessItem isolates tenants and protects private files by role', () => {
  assert.equal(
    canUserAccessItem({ organizationId: 'org-1', isPrivate: true }, 'org-2', 'admin'),
    false
  );
  assert.equal(
    canUserAccessItem({ organizationId: 'org-1', isPrivate: true }, 'org-1', 'ouvrier'),
    false
  );
  assert.equal(
    canUserAccessItem({ organizationId: 'org-1', isPrivate: true }, 'org-1', 'particulier'),
    true
  );
  assert.equal(
    canUserAccessItem({ organizationId: 'org-1', isPrivate: false }, 'org-1', 'ouvrier'),
    true
  );
});
