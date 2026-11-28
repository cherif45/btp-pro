import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Lock,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BtpAppState,
  DocumentCategory,
  DocumentItem,
  MediaCategoryItem,
  ProjectDocumentKind,
  ProjectMediaItem,
  UserRole,
} from '../../types/btp';
import {
  DOCUMENT_CATEGORIES,
  getMediaPermissions,
} from '../../config/btpConstants';
import { createId, filterByOrganization } from '../../services/repository';
import {
  ALLOWED_EXTENSION_ACCEPT_ATTR,
  canUserAccessItem,
  fileStorageService,
  getOrganizationStorageQuota,
  groupMediaChronologically,
  type TimelineGroupMode,
  validateUploadFile,
} from '../../services/fileStorage';
import { formatDateFR } from '../../utils/calculations';
import { ConfirmDialog, Modal } from '../ui/Modal';
import { EmptyState } from '../ui/EmptyState';
import { SafeImage } from '../ui/SafeImage';
import { BeforeAfterSlider } from './BeforeAfterSlider';
import { SegmentedTabs } from '../ui/PremiumCard';

interface ProjectMediaDocumentsWorkspaceProps {
  state: BtpAppState;
  organizationId: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  currentUserName: string;
  currentUserRole: UserRole;
  lockedProjectId?: string;
  initialPartId?: string;
}

interface StagedPhotoUpload {
  tempId: string;
  file: File;
  objectUrl: string;
  title: string;
  description: string;
  workDoneSummary: string;
  fileSizeKB: number;
}

const DOC_KIND_LABELS: Record<ProjectDocumentKind, string> = {
  photo: 'Photo',
  video: 'Vidéo',
  pdf: 'Document PDF',
  plan: 'Plan architectural',
  devis: 'Devis',
  facture: 'Facture',
  recu: 'Reçu',
  word: 'Document Word',
  excel: 'Fichier Excel',
  autre: 'Autre document',
};

function useResolvedAssetUrl(prototypeFileId?: string, previewUrl?: string): string | undefined {
  const [resolved, setResolved] = useState<string | undefined>(previewUrl);

  useEffect(() => {
    let mounted = true;
    fileStorageService.getPreviewUrl(prototypeFileId, previewUrl).then((url) => {
      if (mounted) setResolved(url);
    });
    return () => {
      mounted = false;
    };
  }, [prototypeFileId, previewUrl]);

  return resolved;
}

const ResolvedMediaThumbnail: React.FC<{
  media: ProjectMediaItem;
  className?: string;
}> = ({ media, className = '' }) => {
  const url = useResolvedAssetUrl(media.prototypeFileId, media.previewUrl);
  if (media.mediaType === 'video' && url) {
    return (
      <video
        src={url}
        className={className}
        muted
        playsInline
        preload="metadata"
      />
    );
  }
  return <SafeImage src={url} alt={media.title} className={className} />;
};

const ResolvedDocumentPreviewCard: React.FC<{
  doc: DocumentItem;
}> = ({ doc }) => {
  const url = useResolvedAssetUrl(doc.prototypeFileId, doc.previewUrl);
  const kind = doc.documentKind || 'autre';

  if (kind === 'photo' && url) {
    return <SafeImage src={url} alt={doc.title} className="w-full h-full object-cover" />;
  }
  if (kind === 'video' && url) {
    return (
      <div className="w-full h-full bg-slate-900 flex items-center justify-center relative">
        <video src={url} className="w-full h-full object-cover opacity-80" muted playsInline preload="metadata" />
        <Film className="w-7 h-7 text-white absolute" />
      </div>
    );
  }

  const Icon =
    kind === 'excel'
      ? FileSpreadsheet
      : kind === 'video'
        ? Film
        : kind === 'photo'
          ? ImageIcon
          : FileText;

  return (
    <div className="w-full h-full bg-slate-50 border-b border-slate-100 flex flex-col items-center justify-center text-slate-500 gap-1">
      <Icon className="w-7 h-7 text-slate-400" />
      <span className="text-[11px] font-medium text-slate-600">
        {DOC_KIND_LABELS[kind]}
      </span>
    </div>
  );
};

export const ProjectMediaDocumentsWorkspace: React.FC<
  ProjectMediaDocumentsWorkspaceProps
> = ({
  state,
  organizationId,
  onUpdateState,
  currentUserName,
  currentUserRole,
  lockedProjectId,
  initialPartId,
}) => {
  const permissions = useMemo(
    () => getMediaPermissions(currentUserRole),
    [currentUserRole]
  );

  const [activeSubTab, setActiveSubTab] = useState<'gallery' | 'timeline' | 'documents'>(
    'gallery'
  );

  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const orgParts = useMemo(
    () => filterByOrganization(state.parts, organizationId),
    [state.parts, organizationId]
  );
  const orgPhases = useMemo(
    () => filterByOrganization(state.phases, organizationId),
    [state.phases, organizationId]
  );
  const orgTasks = useMemo(
    () => filterByOrganization(state.tasks, organizationId),
    [state.tasks, organizationId]
  );
  const orgCategories = useMemo(
    () =>
      filterByOrganization(state.mediaCategories, organizationId).sort(
        (a, b) => a.stageOrder - b.stageOrder
      ),
    [state.mediaCategories, organizationId]
  );

  const orgMedia = useMemo(
    () =>
      filterByOrganization(state.projectMedia, organizationId).filter((item) => {
        if (lockedProjectId && item.projectId !== lockedProjectId) return false;
        return canUserAccessItem(item, organizationId, currentUserRole);
      }),
    [state.projectMedia, organizationId, lockedProjectId, currentUserRole]
  );

  const orgDocs = useMemo(
    () =>
      filterByOrganization(state.documents, organizationId).filter((doc) => {
        if (lockedProjectId && doc.projectId !== lockedProjectId) return false;
        return canUserAccessItem(doc, organizationId, currentUserRole);
      }),
    [state.documents, organizationId, lockedProjectId, currentUserRole]
  );

  const quota = useMemo(
    () => getOrganizationStorageQuota(state, organizationId),
    [state, organizationId]
  );

  // Filters: Gallery
  const [gallerySearch, setGallerySearch] = useState('');
  const [galleryProjectFilter, setGalleryProjectFilter] = useState(
    lockedProjectId || 'all'
  );
  const [galleryPartFilter, setGalleryPartFilter] = useState(initialPartId || 'all');
  const [galleryCategoryFilter, setGalleryCategoryFilter] = useState('all');
  const [gallerySortOrder, setGallerySortOrder] = useState<'desc' | 'asc'>('desc');

  // Filters: Timeline
  const [timelineMode, setTimelineMode] = useState<TimelineGroupMode>('month');
  const [timelineProjectFilter, setTimelineProjectFilter] = useState(
    lockedProjectId || orgProjects[0]?.id || ''
  );
  const [timelinePartFilter, setTimelinePartFilter] = useState('all');

  // Filters: Documents
  const [docSearch, setDocSearch] = useState('');
  const [docCategoryFilter, setDocCategoryFilter] = useState('all');
  const [docKindFilter, setDocKindFilter] = useState('all');
  const [docProjectFilter, setDocProjectFilter] = useState(lockedProjectId || 'all');

  // Sync lockedProjectId when switching projects
  useEffect(() => {
    if (lockedProjectId) {
      setGalleryProjectFilter(lockedProjectId);
      setTimelineProjectFilter(lockedProjectId);
      setDocProjectFilter(lockedProjectId);
    } else {
      setGalleryProjectFilter('all');
      setDocProjectFilter('all');
      setTimelineProjectFilter(orgProjects[0]?.id || '');
    }
  }, [lockedProjectId, orgProjects]);

  useEffect(() => {
    if (initialPartId && lockedProjectId) {
      setGalleryPartFilter('all');
    }
  }, [initialPartId, lockedProjectId]);

  // Photo Upload Modal & Staging
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const multiPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [showPhotoUploadModal, setShowPhotoUploadModal] = useState(false);
  const [stagedPhotos, setStagedPhotos] = useState<StagedPhotoUpload[]>([]);
  const [photoUploadError, setPhotoUploadError] = useState('');
  const [isSavingMedia, setIsSavingMedia] = useState(false);

  const [photoForm, setPhotoForm] = useState({
    projectId: lockedProjectId || orgProjects[0]?.id || '',
    partId: '',
    phaseId: '',
    taskId: '',
    categoryId: orgCategories[0]?.id || '',
    capturedAt: new Date().toISOString().slice(0, 10),
    workDoneSummary: '',
    isPrivate: false,
  });

  // Category creation modal
  const [showCatModal, setShowCatModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');

  // Lightbox & Edit Photo Modal & Delete Photo
  const [lightboxMediaId, setLightboxMediaId] = useState<string | null>(null);
  const [editingMedia, setEditingMedia] = useState<ProjectMediaItem | null>(null);
  const [editMediaForm, setEditMediaForm] = useState({
    title: '',
    description: '',
    workDoneSummary: '',
    capturedAt: '',
    categoryId: '',
    partId: '',
    phaseId: '',
    taskId: '',
    isPrivate: false,
  });
  const [mediaToDelete, setMediaToDelete] = useState<ProjectMediaItem | null>(null);

  // Document Upload & Preview & Delete
  const [showDocModal, setShowDocModal] = useState(false);
  const [docUploadError, setDocUploadError] = useState('');
  const [isSavingDoc, setIsSavingDoc] = useState(false);
  const [stagedDocFile, setStagedDocFile] = useState<{
    file: File;
    objectUrl: string;
    detectedKind: ProjectDocumentKind;
    fileSizeKB: number;
  } | null>(null);
  const [docForm, setDocForm] = useState({
    title: '',
    description: '',
    category: 'Plans' as DocumentCategory,
    projectId: lockedProjectId || orgProjects[0]?.id || '',
    partId: '',
    phaseId: '',
    taskId: '',
    isPrivate: false,
  });
  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);
  const [docToDelete, setDocToDelete] = useState<DocumentItem | null>(null);

  // Clean up object URLs on unmount/clear
  const clearStagedPhotos = () => {
    stagedPhotos.forEach((s) => URL.revokeObjectURL(s.objectUrl));
    setStagedPhotos([]);
    setPhotoUploadError('');
  };

  const clearStagedDoc = () => {
    if (stagedDocFile?.objectUrl) {
      URL.revokeObjectURL(stagedDocFile.objectUrl);
    }
    setStagedDocFile(null);
    setDocUploadError('');
  };

  const handleStagePhotoFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setPhotoUploadError('');
    const errors: string[] = [];
    const nextStaged: StagedPhotoUpload[] = [];
    let runningUsedKB =
      quota.usedKB + stagedPhotos.reduce((acc, s) => acc + s.fileSizeKB, 0);

    for (const file of Array.from(fileList)) {
      const check = validateUploadFile({
        fileName: file.name,
        mimeType: file.type,
        fileSizeBytes: file.size,
        mode: 'photo',
        usedStorageKB: runningUsedKB,
        maxStorageMB: quota.maxMB,
      });
      if (!check.valid) {
        errors.push(check.error || `Erreur sur ${file.name}`);
        continue;
      }
      runningUsedKB += check.fileSizeKB;
      const baseTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      nextStaged.push({
        tempId: createId('stg'),
        file,
        objectUrl: URL.createObjectURL(file),
        title: baseTitle || 'Photo chantier',
        description: '',
        workDoneSummary: '',
        fileSizeKB: check.fileSizeKB,
      });
    }

    if (errors.length > 0) {
      setPhotoUploadError(errors.join(' '));
    }
    if (nextStaged.length > 0) {
      setStagedPhotos((prev) => [...prev, ...nextStaged]);
      if (!showPhotoUploadModal) {
        setPhotoForm({
          projectId: lockedProjectId || orgProjects[0]?.id || '',
          partId: '',
          phaseId: '',
          taskId: '',
          categoryId: orgCategories[0]?.id || '',
          capturedAt: new Date().toISOString().slice(0, 10),
          workDoneSummary: '',
          isPrivate: false,
        });
        setShowPhotoUploadModal(true);
      }
    }
  };

  const handleSavePhotos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stagedPhotos.length === 0) {
      setPhotoUploadError('Sélectionnez ou prenez au moins une photo avant de valider.');
      return;
    }
    if (!photoForm.projectId) {
      setPhotoUploadError('Associez ces photos à un chantier.');
      return;
    }

    setIsSavingMedia(true);
    setPhotoUploadError('');
    try {
      const createdItems: ProjectMediaItem[] = [];
      for (const staged of stagedPhotos) {
        const stored = await fileStorageService.saveFile(staged.file, {
          organizationId,
          projectId: photoForm.projectId,
          bucket: 'btp-site-photos',
        });
        createdItems.push({
          id: createId('med'),
          organizationId,
          projectId: photoForm.projectId,
          partId: photoForm.partId || undefined,
          phaseId: photoForm.phaseId || undefined,
          taskId: photoForm.taskId || undefined,
          categoryId: photoForm.categoryId || orgCategories[0]?.id || '',
          title: staged.title.trim() || staged.file.name,
          description:
            staged.description.trim() ||
            `Photo importée le ${formatDateFR(photoForm.capturedAt)}`,
          workDoneSummary:
            staged.workDoneSummary.trim() || photoForm.workDoneSummary.trim() || undefined,
          capturedAt: photoForm.capturedAt,
          mediaType: 'photo',
          fileName: staged.file.name,
          mimeType: staged.file.type || 'image/jpeg',
          fileSizeKB: staged.fileSizeKB,
          storageBucket: 'btp-site-photos',
          storagePath: stored.storagePath,
          prototypeFileId: stored.prototypeFileId,
          previewUrl: stored.previewDataUrl,
          isPrivate: photoForm.isPrivate,
          uploadedBy: currentUserName,
          uploadedByRole: currentUserRole,
          createdAt: new Date().toISOString().slice(0, 10),
        });
      }

      onUpdateState((prev) => ({
        ...prev,
        projectMedia: [...createdItems, ...prev.projectMedia],
        auditLogs: [
          {
            id: createId('aud'),
            organizationId,
            actorName: currentUserName,
            action: 'IMPORT_PHOTOS_CHANTIER',
            entity: 'ProjectMedia',
            details: `${createdItems.length} photo(s) ajoutée(s) (${createdItems.map((c) => c.title).join(', ')})`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      }));

      clearStagedPhotos();
      setShowPhotoUploadModal(false);
    } catch (err) {
      setPhotoUploadError(
        err instanceof Error ? err.message : 'Erreur lors de la sauvegarde locale des photos.'
      );
    } finally {
      setIsSavingMedia(false);
    }
  };

  const handleSaveEditedMedia = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMedia || !permissions.canEdit) return;
    onUpdateState((prev) => ({
      ...prev,
      projectMedia: prev.projectMedia.map((m) =>
        m.id === editingMedia.id
          ? {
              ...m,
              title: editMediaForm.title.trim() || m.title,
              description: editMediaForm.description.trim(),
              workDoneSummary: editMediaForm.workDoneSummary.trim() || undefined,
              capturedAt: editMediaForm.capturedAt || m.capturedAt,
              categoryId: editMediaForm.categoryId || m.categoryId,
              partId: editMediaForm.partId || undefined,
              phaseId: editMediaForm.phaseId || undefined,
              taskId: editMediaForm.taskId || undefined,
              isPrivate: editMediaForm.isPrivate,
            }
          : m
      ),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'MODIFICATION_PHOTO',
          entity: 'ProjectMedia',
          details: `Mise à jour métadonnées photo "${editMediaForm.title.trim()}"`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setEditingMedia(null);
  };

  const handleDeleteMediaConfirmed = async () => {
    if (!mediaToDelete || !permissions.canDelete) return;
    const target = mediaToDelete;
    await fileStorageService.deleteFile(target.prototypeFileId);
    onUpdateState((prev) => ({
      ...prev,
      projectMedia: prev.projectMedia.filter((m) => m.id !== target.id),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'SUPPRESSION_PHOTO',
          entity: 'ProjectMedia',
          details: `Suppression contrôlée de "${target.title}"`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    if (lightboxMediaId === target.id) setLightboxMediaId(null);
    setMediaToDelete(null);
  };

  const handleCreateMediaCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const newCat: MediaCategoryItem = {
      id: createId('mcat'),
      organizationId,
      name: newCatName.trim(),
      stageOrder: orgCategories.length + 1,
      description: newCatDesc.trim() || 'Catégorie personnalisée de suivi photo.',
      isSystem: false,
    };
    onUpdateState((prev) => ({
      ...prev,
      mediaCategories: [...prev.mediaCategories, newCat],
    }));
    setNewCatName('');
    setNewCatDesc('');
    setShowCatModal(false);
  };

  const handleSelectDocFile = (file: File | undefined) => {
    if (!file) return;
    clearStagedDoc();
    const check = validateUploadFile({
      fileName: file.name,
      mimeType: file.type,
      fileSizeBytes: file.size,
      mode: 'document',
      usedStorageKB: quota.usedKB,
      maxStorageMB: quota.maxMB,
      selectedCategory: docForm.category,
    });
    if (!check.valid) {
      setDocUploadError(check.error || 'Fichier refusé.');
      return;
    }
    const defaultCategory: DocumentCategory =
      check.detectedKind === 'photo'
        ? 'Photos'
        : check.detectedKind === 'video'
          ? 'Vidéos'
          : check.detectedKind === 'word'
            ? 'Documents Word'
            : check.detectedKind === 'excel'
              ? 'Fichiers Excel'
              : check.detectedKind === 'plan'
                ? 'Plans'
                : docForm.category;

    setStagedDocFile({
      file,
      objectUrl: URL.createObjectURL(file),
      detectedKind: check.detectedKind,
      fileSizeKB: check.fileSizeKB,
    });
    setDocForm((prev) => ({
      ...prev,
      title: prev.title.trim() || file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
      category: defaultCategory,
    }));
  };

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docForm.title.trim()) {
      setDocUploadError('Veuillez renseigner un titre.');
      return;
    }
    if (!stagedDocFile) {
      setDocUploadError('Sélectionnez un fichier valide à importer.');
      return;
    }
    setIsSavingDoc(true);
    setDocUploadError('');
    try {
      const bucket =
        stagedDocFile.detectedKind === 'photo' || stagedDocFile.detectedKind === 'video'
          ? 'btp-site-photos'
          : 'btp-documents';
      const stored = await fileStorageService.saveFile(stagedDocFile.file, {
        organizationId,
        projectId: docForm.projectId || undefined,
        bucket,
      });
      const newDoc: DocumentItem = {
        id: createId('doc'),
        organizationId,
        projectId: docForm.projectId || undefined,
        partId: docForm.partId || undefined,
        phaseId: docForm.phaseId || undefined,
        taskId: docForm.taskId || undefined,
        title: docForm.title.trim(),
        description: docForm.description.trim() || undefined,
        category: docForm.category,
        documentKind: stagedDocFile.detectedKind,
        fileName: stagedDocFile.file.name,
        mimeType: stagedDocFile.file.type || 'application/octet-stream',
        fileSizeKB: stagedDocFile.fileSizeKB,
        uploadedAt: new Date().toISOString().slice(0, 10),
        uploadedBy: currentUserName,
        uploadedByRole: currentUserRole,
        storageBucket: bucket,
        storagePath: stored.storagePath,
        prototypeFileId: stored.prototypeFileId,
        previewUrl: stored.previewDataUrl,
        isPrivate: docForm.isPrivate,
      };

      onUpdateState((prev) => ({
        ...prev,
        documents: [newDoc, ...prev.documents],
        auditLogs: [
          {
            id: createId('aud'),
            organizationId,
            actorName: currentUserName,
            action: 'IMPORT_DOCUMENT',
            entity: 'ProjectDocument',
            details: `Import de "${newDoc.title}" (${newDoc.fileName}, ${newDoc.fileSizeKB} Ko)`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      }));

      clearStagedDoc();
      setShowDocModal(false);
    } catch (err) {
      setDocUploadError(
        err instanceof Error ? err.message : 'Erreur lors de l’importation du document.'
      );
    } finally {
      setIsSavingDoc(false);
    }
  };

  const handleDeleteDocConfirmed = async () => {
    if (!docToDelete || !permissions.canDelete) return;
    const target = docToDelete;
    await fileStorageService.deleteFile(target.prototypeFileId);
    onUpdateState((prev) => ({
      ...prev,
      documents: prev.documents.filter((d) => d.id !== target.id),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'SUPPRESSION_DOCUMENT',
          entity: 'ProjectDocument',
          details: `Suppression contrôlée de "${target.title}"`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setDocToDelete(null);
  };

  // Filtered lists
  const filteredGallery = useMemo(() => {
    const list = orgMedia.filter((m) => {
      if (galleryProjectFilter !== 'all' && m.projectId !== galleryProjectFilter) return false;
      if (galleryPartFilter !== 'all' && m.partId !== galleryPartFilter) return false;
      if (galleryCategoryFilter !== 'all' && m.categoryId !== galleryCategoryFilter) return false;
      if (gallerySearch.trim()) {
        const partName = orgParts.find((p) => p.id === m.partId)?.name || '';
        const catName = orgCategories.find((c) => c.id === m.categoryId)?.name || '';
        const haystack = `${m.title} ${m.description} ${m.workDoneSummary || ''} ${partName} ${catName}`.toLowerCase();
        if (!haystack.includes(gallerySearch.toLowerCase())) return false;
      }
      return true;
    });
    return [...list].sort((a, b) =>
      gallerySortOrder === 'desc'
        ? b.capturedAt.localeCompare(a.capturedAt)
        : a.capturedAt.localeCompare(b.capturedAt)
    );
  }, [
    orgMedia,
    galleryProjectFilter,
    galleryPartFilter,
    galleryCategoryFilter,
    gallerySearch,
    gallerySortOrder,
    orgParts,
    orgCategories,
  ]);

  const timelineProjectMedia = useMemo(() => {
    const targetProj = lockedProjectId || timelineProjectFilter;
    return orgMedia.filter((m) => {
      if (targetProj && m.projectId !== targetProj) return false;
      if (timelinePartFilter !== 'all' && m.partId !== timelinePartFilter) return false;
      return true;
    });
  }, [orgMedia, lockedProjectId, timelineProjectFilter, timelinePartFilter]);

  const timelineGroups = useMemo(
    () =>
      groupMediaChronologically(
        timelineProjectMedia,
        timelineMode,
        orgCategories,
        orgPhases
      ),
    [timelineProjectMedia, timelineMode, orgCategories, orgPhases]
  );

  const filteredDocs = useMemo(() => {
    return orgDocs.filter((d) => {
      if (docCategoryFilter !== 'all' && d.category !== docCategoryFilter) return false;
      if (docKindFilter !== 'all' && (d.documentKind || 'autre') !== docKindFilter) return false;
      if (docProjectFilter !== 'all' && d.projectId !== docProjectFilter) return false;
      if (docSearch.trim()) {
        const haystack = `${d.title} ${d.description || ''} ${d.fileName} ${d.category}`.toLowerCase();
        if (!haystack.includes(docSearch.toLowerCase())) return false;
      }
      return true;
    });
  }, [orgDocs, docCategoryFilter, docKindFilter, docProjectFilter, docSearch]);

  const lightboxIndex = filteredGallery.findIndex((m) => m.id === lightboxMediaId);
  const lightboxItem = lightboxIndex >= 0 ? filteredGallery[lightboxIndex] : null;
  const lightboxResolvedUrl = useResolvedAssetUrl(
    lightboxItem?.prototypeFileId,
    lightboxItem?.previewUrl
  );
  const previewDocUrl = useResolvedAssetUrl(
    previewDoc?.prototypeFileId,
    previewDoc?.previewUrl
  );

  const openPhotoUpload = () => {
    clearStagedPhotos();
    setPhotoForm({
      projectId: lockedProjectId || orgProjects[0]?.id || '',
      partId: '',
      phaseId: '',
      taskId: '',
      categoryId: orgCategories[0]?.id || '',
      capturedAt: new Date().toISOString().slice(0, 10),
      workDoneSummary: '',
      isPrivate: false,
    });
    setShowPhotoUploadModal(true);
  };

  return (
    <div className="space-y-5">
      {/* Hidden mobile camera & multi-file inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          handleStagePhotoFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={multiPhotoInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={(e) => {
          handleStagePhotoFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Bandeau Quota de stockage & Mode prototype */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#14243A] text-[#FFB15C] flex items-center justify-center shrink-0">
            <HardDrive className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-[#14243A]">
                Stockage organisation : {quota.usedMB} Mo / {quota.maxMB} Mo ({quota.percentUsed}%)
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-slate-600 tabular-nums">
                Reste disponible : {quota.remainingMB} Mo
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Stockage prototype navigateur (IndexedDB) — ne constitue pas un stockage de production. Prêt pour bascule Supabase Storage privé (<code className="font-mono">btp-site-photos</code> & <code className="font-mono">btp-documents</code>).
            </p>
          </div>
        </div>

        <div className="w-full lg:w-56 shrink-0 space-y-1">
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                quota.percentUsed >= 90 ? 'bg-red-600' : 'bg-[#FF8A24]'
              }`}
              style={{ width: `${Math.max(2, quota.percentUsed)}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 flex items-center justify-between">
            <span>{orgMedia.length} photo(s) · {orgDocs.length} doc(s)</span>
            <span>{permissions.canDelete ? 'Accès complet' : 'Édition limitée'}</span>
          </p>
        </div>
      </div>

      {/* Navigation 3 sous-rubriques */}
      <SegmentedTabs
        layoutId="media-docs-subtabs"
        options={[
          { id: 'gallery', label: `Galerie photo (${orgMedia.length})` },
          { id: 'timeline', label: 'Journal chronologique & Avant/Après' },
          { id: 'documents', label: `Espace documentaire (${orgDocs.length})` },
        ]}
        value={activeSubTab}
        onChange={(v) => setActiveSubTab(v as 'gallery' | 'timeline' | 'documents')}
      />

      {/* ================= 1. GALERIE PHOTO ================= */}
      {activeSubTab === 'gallery' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  placeholder="Rechercher photo, travaux, partie..."
                  value={gallerySearch}
                  onChange={(e) => setGallerySearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50"
                />
              </div>

              {!lockedProjectId && (
                <select
                  aria-label="Filtrer la galerie par chantier"
                  value={galleryProjectFilter}
                  onChange={(e) => {
                    setGalleryProjectFilter(e.target.value);
                    setGalleryPartFilter('all');
                  }}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="all">Tous les chantiers</option>
                  {orgProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Filtrer la galerie par partie"
                value={galleryPartFilter}
                onChange={(e) => setGalleryPartFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">Toutes les parties</option>
                {orgParts
                  .filter(
                    (pt) =>
                      !pt.archived &&
                      (galleryProjectFilter === 'all' || pt.projectId === galleryProjectFilter)
                  )
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
              </select>

              <select
                aria-label="Filtrer par catégorie photo"
                value={galleryCategoryFilter}
                onChange={(e) => setGalleryCategoryFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">Toutes étapes / catégories</option>
                {orgCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Trier les photos par date"
                value={gallerySortOrder}
                onChange={(e) => setGallerySortOrder(e.target.value as 'desc' | 'asc')}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="desc">Plus récentes</option>
                <option value="asc">Plus anciennes</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowCatModal(true)}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                + Catégorie
              </button>
              {permissions.canUpload && (
                <>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14243A] bg-slate-100 border border-slate-200 rounded-xl hover:bg-slate-200 whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Prendre une photo
                  </button>
                  <button
                    type="button"
                    onClick={openPhotoUpload}
                    className="btp-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs rounded-xl whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importer des photos
                  </button>
                </>
              )}
            </div>
          </div>

          {filteredGallery.length === 0 ? (
            <EmptyState
              title="Aucune photo enregistrée dans cette vue"
              description="Importez une ou plusieurs photos depuis votre téléphone ou ordinateur, associez-les à une partie et suivez l'avancement visuel du chantier."
              actionLabel="+ Importer des photos"
              onAction={openPhotoUpload}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredGallery.map((media) => {
                const proj = orgProjects.find((p) => p.id === media.projectId);
                const part = orgParts.find((pt) => pt.id === media.partId);
                const phase = orgPhases.find((ph) => ph.id === media.phaseId);
                const cat = orgCategories.find((c) => c.id === media.categoryId);

                return (
                  <article
                    key={media.id}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between group"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxMediaId(media.id)}
                      className="relative aspect-[4/3] bg-slate-100 overflow-hidden text-left block w-full"
                      aria-label={`Ouvrir la photo ${media.title}`}
                    >
                      <ResolvedMediaThumbnail
                        media={media}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                      />
                      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/75 via-slate-950/30 to-transparent pointer-events-none" />
                      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] text-white font-medium">
                        <span className="truncate">{formatDateFR(media.capturedAt)}</span>
                        {media.isPrivate && (
                          <span className="inline-flex items-center gap-1 shrink-0">
                            <Lock className="w-3 h-3" />
                            Privée
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="font-semibold text-orange-700 truncate">
                            {cat?.name || 'Suivi chantier'}
                          </span>
                          <span className="font-mono tabular-nums shrink-0">
                            {media.fileSizeKB} Ko
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 line-clamp-1">
                          {media.title}
                        </h4>
                        <p className="text-xs text-slate-600 line-clamp-2">
                          {media.description}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {proj?.name}
                          {part ? ` · ${part.name}` : ''}
                          {phase ? ` · ${phase.name}` : ''}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="truncate">Par {media.uploadedBy}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setLightboxMediaId(media.id)}
                            aria-label={`Aperçu ${media.title}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {permissions.canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMedia(media);
                                setEditMediaForm({
                                  title: media.title,
                                  description: media.description,
                                  workDoneSummary: media.workDoneSummary || '',
                                  capturedAt: media.capturedAt,
                                  categoryId: media.categoryId,
                                  partId: media.partId || '',
                                  phaseId: media.phaseId || '',
                                  taskId: media.taskId || '',
                                  isPrivate: media.isPrivate,
                                });
                              }}
                              aria-label={`Modifier ${media.title}`}
                              className="p-1.5 text-slate-500 hover:text-orange-600 rounded hover:bg-slate-100"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {permissions.canDelete && (
                            <button
                              type="button"
                              onClick={() => setMediaToDelete(media)}
                              aria-label={`Supprimer ${media.title}`}
                              className="p-1.5 text-slate-500 hover:text-red-600 rounded hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= 2. JOURNAL CHRONOLOGIQUE & AVANT/APRES ================= */}
      {activeSubTab === 'timeline' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {!lockedProjectId && (
                <select
                  aria-label="Chantier du journal chronologique"
                  value={timelineProjectFilter}
                  onChange={(e) => {
                    setTimelineProjectFilter(e.target.value);
                    setTimelinePartFilter('all');
                  }}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {orgProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Filtrer le journal par partie"
                value={timelinePartFilter}
                onChange={(e) => setTimelinePartFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">Toutes les parties</option>
                {orgParts
                  .filter(
                    (pt) =>
                      !pt.archived &&
                      pt.projectId === (lockedProjectId || timelineProjectFilter)
                  )
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
              </select>
            </div>

            <SegmentedTabs
              layoutId="timeline-group-mode"
              options={[
                { id: 'day', label: 'Par jour' },
                { id: 'week', label: 'Par semaine' },
                { id: 'month', label: 'Par mois' },
                { id: 'stage', label: 'Par étape' },
              ]}
              value={timelineMode}
              onChange={(v) => setTimelineMode(v as TimelineGroupMode)}
            />
          </div>

          <BeforeAfterSlider
            photos={timelineProjectMedia}
            parts={orgParts.filter(
              (pt) =>
                !pt.archived &&
                pt.projectId === (lockedProjectId || timelineProjectFilter)
            )}
          />

          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-6 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-base font-display font-bold text-[#14243A]">
                  Journal chronologique photographique ({timelineProjectMedia.length})
                </h4>
                <p className="text-xs text-slate-500">
                  Visualisez la progression réelle par date, partie concernée et travaux effectués.
                </p>
              </div>
              {permissions.canUpload && (
                <button
                  type="button"
                  onClick={openPhotoUpload}
                  className="btp-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xl"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter une étape photo
                </button>
              )}
            </div>

            {timelineGroups.length === 0 ? (
              <EmptyState
                title="Aucune entrée photographique pour ce chantier"
                description="Ajoutez des photos datées afin de tracer la frise chronologique d'évolution."
                actionLabel="+ Importer des photos"
                onAction={openPhotoUpload}
              />
            ) : (
              <div className="space-y-6">
                {timelineGroups.map((group) => (
                  <div key={group.key} className="space-y-3">
                    <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                      <Calendar className="w-4 h-4 text-orange-600" />
                      <h5 className="text-sm font-bold text-slate-900 capitalize">
                        {group.label}
                      </h5>
                      <span className="text-xs text-slate-500 tabular-nums">
                        · {group.items.length} photo{group.items.length > 1 ? 's' : ''}
                      </span>
                    </div>

                    <div className="relative pl-5 border-l border-slate-200 space-y-4">
                      {group.items.map((item) => {
                        const part = orgParts.find((pt) => pt.id === item.partId);
                        const phase = orgPhases.find((ph) => ph.id === item.phaseId);
                        const task = orgTasks.find((tk) => tk.id === item.taskId);
                        const cat = orgCategories.find((c) => c.id === item.categoryId);

                        return (
                          <div
                            key={item.id}
                            className="relative flex flex-col sm:flex-row gap-4 bg-slate-50/70 border border-slate-200 rounded-xl p-3.5"
                          >
                            <span
                              aria-hidden="true"
                              className="w-2.5 h-2.5 rounded-full bg-orange-600 absolute -left-[25px] top-5 ring-4 ring-white"
                            />
                            <button
                              type="button"
                              onClick={() => setLightboxMediaId(item.id)}
                              className="w-full sm:w-44 h-32 rounded-lg overflow-hidden bg-slate-200 shrink-0"
                            >
                              <ResolvedMediaThumbnail
                                media={item}
                                className="w-full h-full object-cover"
                              />
                            </button>
                            <div className="flex-1 min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                <span className="font-semibold text-slate-900 tabular-nums">
                                  {formatDateFR(item.capturedAt)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-orange-700">
                                  {cat?.name || 'Suivi'}
                                </span>
                                {part && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Partie : {part.name}</span>
                                  </>
                                )}
                                {phase && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Phase : {phase.name}</span>
                                  </>
                                )}
                              </div>
                              <h6 className="text-sm font-bold text-slate-900">
                                {item.title}
                              </h6>
                              <p className="text-xs text-slate-700">{item.description}</p>
                              {item.workDoneSummary && (
                                <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                                  <strong>Travaux réalisés :</strong> {item.workDoneSummary}
                                </p>
                              )}
                              {task && (
                                <p className="text-[11px] text-slate-500">
                                  Tâche associée : {task.name}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= 3. ESPACE DOCUMENTAIRE ================= */}
      {activeSubTab === 'documents' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  placeholder="Rechercher plan, devis, facture, Word, Excel..."
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50"
                />
              </div>

              <select
                aria-label="Filtrer par format ou type de document"
                value={docKindFilter}
                onChange={(e) => setDocKindFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">Tous les formats</option>
                {(Object.keys(DOC_KIND_LABELS) as ProjectDocumentKind[]).map((k) => (
                  <option key={k} value={k}>
                    {DOC_KIND_LABELS[k]}
                  </option>
                ))}
              </select>

              <select
                aria-label="Catégorie documentaire"
                value={docCategoryFilter}
                onChange={(e) => setDocCategoryFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">Toutes catégories</option>
                {DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              {!lockedProjectId && (
                <select
                  aria-label="Filtrer par projet"
                  value={docProjectFilter}
                  onChange={(e) => setDocProjectFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="all">Tous les projets</option>
                  {orgProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {permissions.canUpload && (
              <button
                type="button"
                onClick={() => {
                  clearStagedDoc();
                  setDocForm({
                    title: '',
                    description: '',
                    category: 'Plans',
                    projectId: lockedProjectId || orgProjects[0]?.id || '',
                    partId: '',
                    phaseId: '',
                    taskId: '',
                    isPrivate: false,
                  });
                  setShowDocModal(true);
                }}
                className="btp-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs rounded-xl shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Importer un document
              </button>
            )}
          </div>

          {filteredDocs.length === 0 ? (
            <EmptyState
              title="Aucun document dans cette sélection"
              description="Centralisez photos, vidéos, PDF, plans architecturaux, devis, factures, reçus, documents Word et fichiers Excel."
              actionLabel="+ Importer un document"
              onAction={() => setShowDocModal(true)}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredDocs.map((doc) => {
                const proj = orgProjects.find((p) => p.id === doc.projectId);
                const part = orgParts.find((pt) => pt.id === doc.partId);
                return (
                  <div
                    key={doc.id}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(doc)}
                      className="h-32 w-full text-left block overflow-hidden"
                      aria-label={`Consulter ${doc.title}`}
                    >
                      <ResolvedDocumentPreviewCard doc={doc} />
                    </button>
                    <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="font-semibold text-orange-700">
                            {doc.category}
                          </span>
                          <span className="flex items-center gap-1.5 font-mono tabular-nums">
                            {doc.isPrivate && <Lock className="w-3 h-3 text-slate-500" />}
                            {doc.fileSizeKB} Ko
                          </span>
                        </div>
                        <h4 className="mt-1 text-sm font-bold text-slate-900 line-clamp-1">
                          {doc.title}
                        </h4>
                        <p className="text-xs text-slate-500 truncate">{doc.fileName}</p>
                        {doc.description && (
                          <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                            {doc.description}
                          </p>
                        )}
                        {(proj || part) && (
                          <p className="mt-1 text-[11px] text-slate-500 truncate">
                            {proj?.name}
                            {part ? ` · ${part.name}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="truncate">
                          {formatDateFR(doc.uploadedAt)} · {doc.uploadedBy}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            aria-label={`Prévisualiser ${doc.title}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {permissions.canDelete && (
                            <button
                              type="button"
                              aria-label={`Supprimer ${doc.title}`}
                              onClick={() => setDocToDelete(doc)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= MODALE IMPORT PHOTOS (INDIVIDUEL / MULTIPLE / MOBILE) ================= */}
      <Modal
        open={showPhotoUploadModal}
        onClose={() => {
          clearStagedPhotos();
          setShowPhotoUploadModal(false);
        }}
        title="Importer des photos de chantier"
        subtitle="Import individuel ou multiple avec prévisualisation, date, description et rattachement chantier / partie."
      >
        <form onSubmit={handleSavePhotos} className="space-y-4">
          {photoUploadError && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {photoUploadError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 p-3 bg-slate-50 border border-dashed border-slate-300 rounded-xl">
            <button
              type="button"
              onClick={() => multiPhotoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              <Upload className="w-3.5 h-3.5" />
              Choisir des photos (multiple)
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
            >
              <Camera className="w-3.5 h-3.5" />
              Caméra téléphone
            </button>
            <span className="text-[11px] text-slate-500">
              JPG, PNG, WEBP, HEIC · Max 10 Mo / photo
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Chantier *
              </label>
              <select
                required
                disabled={Boolean(lockedProjectId)}
                value={photoForm.projectId}
                onChange={(e) =>
                  setPhotoForm({
                    ...photoForm,
                    projectId: e.target.value,
                    partId: '',
                    phaseId: '',
                    taskId: '',
                  })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
              >
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Partie concernée
              </label>
              <select
                value={photoForm.partId}
                onChange={(e) =>
                  setPhotoForm({
                    ...photoForm,
                    partId: e.target.value,
                    phaseId: '',
                    taskId: '',
                  })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Toute la construction</option>
                {orgParts
                  .filter((pt) => !pt.archived && pt.projectId === photoForm.projectId)
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Phase (facultatif)
              </label>
              <select
                value={photoForm.phaseId}
                onChange={(e) =>
                  setPhotoForm({ ...photoForm, phaseId: e.target.value, taskId: '' })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Aucune phase spécifique</option>
                {orgPhases
                  .filter(
                    (ph) =>
                      ph.projectId === photoForm.projectId &&
                      (!photoForm.partId || ph.partId === photoForm.partId)
                  )
                  .map((ph) => (
                    <option key={ph.id} value={ph.id}>
                      {ph.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tâche (facultatif)
              </label>
              <select
                value={photoForm.taskId}
                onChange={(e) => setPhotoForm({ ...photoForm, taskId: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Aucune tâche spécifique</option>
                {orgTasks
                  .filter(
                    (tk) =>
                      tk.projectId === photoForm.projectId &&
                      (!photoForm.partId || tk.partId === photoForm.partId) &&
                      (!photoForm.phaseId || tk.phaseId === photoForm.phaseId)
                  )
                  .map((tk) => (
                    <option key={tk.id} value={tk.id}>
                      {tk.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Catégorie / Étape
              </label>
              <select
                value={photoForm.categoryId}
                onChange={(e) => setPhotoForm({ ...photoForm, categoryId: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {orgCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Date de prise de vue *
              </label>
              <input
                type="date"
                required
                value={photoForm.capturedAt}
                onChange={(e) => setPhotoForm({ ...photoForm, capturedAt: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Travaux réalisés (commun aux photos)
            </label>
            <input
              type="text"
              placeholder="Ex. Coulage poutres R+1 et décoffrage terrasse"
              value={photoForm.workDoneSummary}
              onChange={(e) => setPhotoForm({ ...photoForm, workDoneSummary: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={photoForm.isPrivate}
              onChange={(e) => setPhotoForm({ ...photoForm, isPrivate: e.target.checked })}
              className="rounded border-slate-300 text-orange-600"
            />
            Fichier privé (accès restreint aux responsables autorisés lors de l’activation Supabase Storage)
          </label>

          {/* Prévisualisation avant validation */}
          {stagedPhotos.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <p className="text-xs font-semibold text-slate-900">
                Prévisualisation avant validation ({stagedPhotos.length} photo{stagedPhotos.length > 1 ? 's' : ''})
              </p>
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {stagedPhotos.map((staged) => (
                  <div
                    key={staged.tempId}
                    className="flex flex-col sm:flex-row gap-3 p-2.5 border border-slate-200 rounded-lg bg-slate-50"
                  >
                    <img
                      src={staged.objectUrl}
                      alt={staged.title}
                      className="w-full sm:w-24 h-24 object-cover rounded-md shrink-0"
                    />
                    <div className="flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={staged.title}
                          onChange={(e) =>
                            setStagedPhotos((prev) =>
                              prev.map((p) =>
                                p.tempId === staged.tempId ? { ...p, title: e.target.value } : p
                              )
                            )
                          }
                          placeholder="Titre de la photo"
                          className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded bg-white font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(staged.objectUrl);
                            setStagedPhotos((prev) =>
                              prev.filter((p) => p.tempId !== staged.tempId)
                            );
                          }}
                          className="text-xs text-red-600 hover:underline shrink-0"
                        >
                          Retirer
                        </button>
                      </div>
                      <input
                        type="text"
                        value={staged.description}
                        onChange={(e) =>
                          setStagedPhotos((prev) =>
                            prev.map((p) =>
                              p.tempId === staged.tempId
                                ? { ...p, description: e.target.value }
                                : p
                            )
                          )
                        }
                        placeholder="Description précise de l'avancement..."
                        className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                clearStagedPhotos();
                setShowPhotoUploadModal(false);
              }}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={isSavingMedia || stagedPhotos.length === 0}
              className="btp-btn-primary px-4 py-2 text-xs rounded-xl disabled:opacity-50"
            >
              {isSavingMedia ? 'Enregistrement...' : `Valider et enregistrer (${stagedPhotos.length})`}
            </button>
          </div>
        </form>
      </Modal>

      {/* ================= MODALE MODIFICATION PHOTO ================= */}
      <Modal
        open={Boolean(editingMedia)}
        onClose={() => setEditingMedia(null)}
        title={`Modifier : ${editingMedia?.title ?? ''}`}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveEditedMedia} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Titre *</label>
            <input
              type="text"
              required
              value={editMediaForm.title}
              onChange={(e) => setEditMediaForm({ ...editMediaForm, title: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={editMediaForm.description}
              onChange={(e) =>
                setEditMediaForm({ ...editMediaForm, description: e.target.value })
              }
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Travaux réalisés
            </label>
            <input
              type="text"
              value={editMediaForm.workDoneSummary}
              onChange={(e) =>
                setEditMediaForm({ ...editMediaForm, workDoneSummary: e.target.value })
              }
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={editMediaForm.capturedAt}
                onChange={(e) =>
                  setEditMediaForm({ ...editMediaForm, capturedAt: e.target.value })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
              <select
                value={editMediaForm.categoryId}
                onChange={(e) =>
                  setEditMediaForm({ ...editMediaForm, categoryId: e.target.value })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {orgCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Partie</label>
              <select
                value={editMediaForm.partId}
                onChange={(e) =>
                  setEditMediaForm({ ...editMediaForm, partId: e.target.value })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Toute la construction</option>
                {orgParts
                  .filter(
                    (pt) => !pt.archived && pt.projectId === editingMedia?.projectId
                  )
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={editMediaForm.isPrivate}
                  onChange={(e) =>
                    setEditMediaForm({ ...editMediaForm, isPrivate: e.target.checked })
                  }
                  className="rounded border-slate-300 text-orange-600"
                />
                Photo privée
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setEditingMedia(null)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-orange-600 rounded-lg hover:bg-orange-700"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </Modal>

      {/* ================= MODALE LIGHTBOX PHOTO ================= */}
      <Modal
        open={Boolean(lightboxItem)}
        onClose={() => setLightboxMediaId(null)}
        title={lightboxItem?.title || 'Aperçu photo'}
        subtitle={
          lightboxItem
            ? `${formatDateFR(lightboxItem.capturedAt)} · Par ${lightboxItem.uploadedBy}`
            : ''
        }
      >
        {lightboxItem && (
          <div className="space-y-4">
            <div className="relative bg-slate-950 rounded-xl overflow-hidden max-h-[60vh] flex items-center justify-center">
              <SafeImage
                src={lightboxResolvedUrl}
                alt={lightboxItem.title}
                className="max-h-[60vh] w-auto object-contain"
              />
              {lightboxIndex > 0 && (
                <button
                  type="button"
                  aria-label="Photo précédente"
                  onClick={() =>
                    setLightboxMediaId(filteredGallery[lightboxIndex - 1].id)
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-900/75 text-white hover:bg-slate-900"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              {lightboxIndex < filteredGallery.length - 1 && (
                <button
                  type="button"
                  aria-label="Photo suivante"
                  onClick={() =>
                    setLightboxMediaId(filteredGallery[lightboxIndex + 1].id)
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-900/75 text-white hover:bg-slate-900"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>
            <div className="space-y-1.5 text-xs text-slate-700">
              <p>{lightboxItem.description}</p>
              {lightboxItem.workDoneSummary && (
                <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
                  <strong>Travaux réalisés :</strong> {lightboxItem.workDoneSummary}
                </p>
              )}
              <p className="text-[11px] text-slate-500 font-mono">
                Chemin cible : {lightboxItem.storagePath}
              </p>
            </div>
          </div>
        )}
      </Modal>

      {/* ================= MODALE NOUVELLE CATEGORIE PHOTO ================= */}
      <Modal
        open={showCatModal}
        onClose={() => setShowCatModal(false)}
        title="Nouvelle catégorie photo"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateMediaCategory} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nom de la catégorie *
            </label>
            <input
              type="text"
              required
              placeholder="Ex. Étanchéité toiture, Pose portail..."
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Description
            </label>
            <input
              type="text"
              value={newCatDesc}
              onChange={(e) => setNewCatDesc(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowCatModal(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-orange-600 rounded-lg hover:bg-orange-700"
            >
              Créer
            </button>
          </div>
        </form>
      </Modal>

      {/* ================= MODALE IMPORT DOCUMENT COMPLET ================= */}
      <Modal
        open={showDocModal}
        onClose={() => {
          clearStagedDoc();
          setShowDocModal(false);
        }}
        title="Importer un document ou média"
        subtitle="Photos, vidéos, PDF, plans (DWG/DXF/PDF), devis, factures, reçus, Word et Excel."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveDocument} className="space-y-4">
          {docUploadError && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {docUploadError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Fichier à importer *
            </label>
            <input
              type="file"
              accept={ALLOWED_EXTENSION_ACCEPT_ATTR}
              onChange={(e) => handleSelectDocFile(e.target.files?.[0])}
              className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-900 file:text-white file:font-medium hover:file:bg-slate-800"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Max 25 Mo (documents) · 50 Mo (vidéos) · Contrôle automatique du quota organisation ({quota.remainingMB} Mo libres).
            </p>
          </div>

          {stagedDocFile && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900 truncate">
                  {stagedDocFile.file.name}
                </span>
                <span className="font-mono text-slate-600 shrink-0">
                  {DOC_KIND_LABELS[stagedDocFile.detectedKind]} · {stagedDocFile.fileSizeKB} Ko
                </span>
              </div>
              {stagedDocFile.detectedKind === 'photo' && (
                <img
                  src={stagedDocFile.objectUrl}
                  alt="Prévisualisation"
                  className="max-h-40 rounded-lg object-cover"
                />
              )}
              {stagedDocFile.detectedKind === 'video' && (
                <video
                  src={stagedDocFile.objectUrl}
                  controls
                  className="w-full max-h-44 rounded-lg bg-slate-900"
                />
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Titre *
              </label>
              <input
                type="text"
                required
                placeholder="Ex. Devis menuiserie aluminium"
                value={docForm.title}
                onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Catégorie
              </label>
              <select
                value={docForm.category}
                onChange={(e) =>
                  setDocForm({ ...docForm, category: e.target.value as DocumentCategory })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Projet lié
              </label>
              <select
                disabled={Boolean(lockedProjectId)}
                value={docForm.projectId}
                onChange={(e) =>
                  setDocForm({ ...docForm, projectId: e.target.value, partId: '', phaseId: '', taskId: '' })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
              >
                <option value="">Général organisation</option>
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Partie liée
              </label>
              <select
                value={docForm.partId}
                onChange={(e) => setDocForm({ ...docForm, partId: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Toute la construction</option>
                {orgParts
                  .filter((pt) => !pt.archived && pt.projectId === docForm.projectId)
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Description / Notes
            </label>
            <input
              type="text"
              placeholder="Ex. Version validée avec l'architecte"
              value={docForm.description}
              onChange={(e) => setDocForm({ ...docForm, description: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={docForm.isPrivate}
              onChange={(e) => setDocForm({ ...docForm, isPrivate: e.target.checked })}
              className="rounded border-slate-300 text-orange-600"
            />
            Document confidentiel (protégé par politique privée Supabase Storage)
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                clearStagedDoc();
                setShowDocModal(false);
              }}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={isSavingDoc || !stagedDocFile}
              className="btp-btn-primary px-4 py-2 text-xs rounded-xl disabled:opacity-50"
            >
              {isSavingDoc ? 'Enregistrement...' : 'Enregistrer le document'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ================= MODALE PREVISUALISATION DOCUMENT ================= */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc?.title || 'Consultation document'}
        subtitle={
          previewDoc
            ? `${previewDoc.fileName} · ${previewDoc.fileSizeKB} Ko · ${formatDateFR(previewDoc.uploadedAt)}`
            : ''
        }
      >
        {previewDoc && (
          <div className="space-y-4">
            {previewDoc.documentKind === 'photo' && previewDocUrl ? (
              <SafeImage
                src={previewDocUrl}
                alt={previewDoc.title}
                className="w-full max-h-[55vh] object-contain rounded-xl bg-slate-100"
              />
            ) : previewDoc.documentKind === 'video' && previewDocUrl ? (
              <video
                src={previewDocUrl}
                controls
                className="w-full max-h-[55vh] rounded-xl bg-slate-950"
              />
            ) : (previewDoc.documentKind === 'pdf' || previewDoc.documentKind === 'plan' || previewDoc.documentKind === 'devis' || previewDoc.documentKind === 'facture' || previewDoc.documentKind === 'recu') &&
              previewDocUrl &&
              previewDocUrl.startsWith('data:application/pdf') ? (
              <iframe
                title={previewDoc.title}
                src={previewDocUrl}
                className="w-full h-[55vh] rounded-xl border border-slate-200"
              />
            ) : (
              <div className="p-6 bg-slate-50 border border-slate-200 rounded-xl text-center space-y-2">
                <FileText className="w-10 h-10 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-900">
                  {previewDoc.fileName}
                </p>
                <p className="text-xs text-slate-600">
                  {previewDoc.description || 'Fichier prêt pour consultation ou téléchargement.'}
                </p>
                {!previewDocUrl && (
                  <p className="text-[11px] text-amber-700">
                    Fichier de démonstration — importez un fichier local ou connectez Supabase Storage pour télécharger le binaire réel.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
              <span className="text-slate-500 font-mono truncate max-w-md">
                {previewDoc.storagePath}
              </span>
              {previewDocUrl && (
                <a
                  href={previewDocUrl}
                  download={previewDoc.fileName}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  Télécharger
                </a>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(mediaToDelete)}
        onClose={() => setMediaToDelete(null)}
        onConfirm={handleDeleteMediaConfirmed}
        title="Supprimer cette photo ?"
        message={`La suppression de "${mediaToDelete?.title}" retirera le fichier du stockage local et sera enregistrée dans le journal d'audit.`}
        confirmLabel="Supprimer"
      />

      <ConfirmDialog
        open={Boolean(docToDelete)}
        onClose={() => setDocToDelete(null)}
        onConfirm={handleDeleteDocConfirmed}
        title="Supprimer ce document ?"
        message={`Voulez-vous retirer "${docToDelete?.title}" de l'espace documentaire ?`}
        confirmLabel="Supprimer"
      />
    </div>
  );
};
