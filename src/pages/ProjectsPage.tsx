import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Archive,
  Building2,
  Camera,
  Check,
  Edit3,
  FileDiff,
  Layers,
  MapPin,
  Package,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  BtpAppState,
  ConstructionPart,
  ConstructionType,
  Phase,
  Project,
  ProjectStatus,
  Task,
  TaskPriority,
  TaskStatus,
  UserRole,
} from '../types/btp';
import {
  CONSTRUCTION_TYPES,
  PART_CATEGORIES,
  PHASE_TEMPLATES,
  SENEGAL_REGIONS,
  getMediaPermissions,
} from '../config/btpConstants';
import { createId, filterByOrganization } from '../services/repository';
import {
  calculateBudgetMetrics,
  calculateMaterialSummary,
  calculateProjectPhysicalProgress,
  calculateRemainingTaskQuantity,
  calculateTaskProgress,
  calculateWeightedTasksProgress,
  formatDateFR,
  formatXOF,
} from '../utils/calculations';
import {
  addDaysIso,
  mergePartMaterialRequirement,
  todayIsoDate,
} from '../utils/interconnections';
import { checkOrganizationQuota } from '../utils/rbacPolicy';
import { ConfirmDialog, Modal } from '../components/ui/Modal';
import { ProgressBar } from '../components/ui/ProgressBar';
import { SafeImage } from '../components/ui/SafeImage';
import {
  getProjectStatusMeta,
  getTaskStatusMeta,
  StatusLabel,
} from '../components/ui/StatusBadge';
import { EmptyState } from '../components/ui/EmptyState';
import { ProjectMediaDocumentsWorkspace } from '../components/media/ProjectMediaDocumentsWorkspace';
import { ProjectChangesPanel } from '../components/projects/ProjectChangesPanel';
import { SegmentedTabs } from '../components/ui/PremiumCard';

interface ProjectsPageProps {
  state: BtpAppState;
  organizationId: string;
  selectedProjectId: string | null;
  onSelectProject: (projectId: string | null) => void;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  currentUserName: string;
  currentUserRole: UserRole;
  openNewProjectSignal?: boolean;
  onConsumeNewProjectSignal?: () => void;
}

export const ProjectsPage: React.FC<ProjectsPageProps> = ({
  state,
  organizationId,
  selectedProjectId,
  onSelectProject,
  onUpdateState,
  currentUserName,
  currentUserRole,
  openNewProjectSignal,
  onConsumeNewProjectSignal,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);

  // Project Detail sub-states
  const [projectSection, setProjectSection] = useState<'structure' | 'media_docs' | 'changes'>('structure');
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [showPartModal, setShowPartModal] = useState(false);
  const [editingPart, setEditingPart] = useState<ConstructionPart | null>(null);
  const [partToDelete, setPartToDelete] = useState<ConstructionPart | null>(null);

  const [showPhaseModal, setShowPhaseModal] = useState(false);
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [showPartReqModal, setShowPartReqModal] = useState(false);

  React.useEffect(() => {
    setProjectSection('structure');
  }, [selectedProjectId]);

  React.useEffect(() => {
    if (openNewProjectSignal) {
      setShowProjectModal(true);
      onConsumeNewProjectSignal?.();
    }
  }, [openNewProjectSignal, onConsumeNewProjectSignal]);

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
  const orgExpenses = useMemo(
    () => filterByOrganization(state.expenses, organizationId),
    [state.expenses, organizationId]
  );
  const orgMaterials = useMemo(
    () => filterByOrganization(state.materialsCatalog, organizationId),
    [state.materialsCatalog, organizationId]
  );
  const orgReqs = useMemo(
    () => filterByOrganization(state.requirements, organizationId),
    [state.requirements, organizationId]
  );
  const orgMovements = useMemo(
    () => filterByOrganization(state.stockMovements, organizationId),
    [state.stockMovements, organizationId]
  );
  const orgDepots = useMemo(
    () => filterByOrganization(state.depots, organizationId),
    [state.depots, organizationId]
  );

  // Project creation / edit form state
  const [pForm, setPForm] = useState(() => ({
    name: '',
    type: 'Villa R+1' as ConstructionType,
    status: 'en_cours' as ProjectStatus,
    description: '',
    address: '',
    region: 'Dakar',
    city: 'Dakar',
    district: '',
    landArea: '400',
    builtArea: '240',
    floors: '2',
    rooms: '6',
    initialBudget: '45000000',
    startDate: todayIsoDate(),
    expectedEndDate: addDaysIso(todayIsoDate(), 270),
    managerName: currentUserName,
    photoUrl: '/src/assets/images/project_villa_almadies_1795694530182.jpg',
  }));
  const [formError, setFormError] = useState('');

  // Part creation / edit form state
  const [partForm, setPartForm] = useState(() => ({
    name: '',
    category: 'Extérieur & Aménagement',
    description: '',
    dimensions: '',
    plannedBudget: '2500000',
    weight: '15',
    startDate: todayIsoDate(),
    endDate: addDaysIso(todayIsoDate(), 90),
    managerName: currentUserName,
    photoUrl: '',
  }));

  // Phase form state
  const [phaseForm, setPhaseForm] = useState(() => ({
    useTemplate: true,
    templateName: PHASE_TEMPLATES[0],
    customName: '',
    plannedBudget: '1500000',
    startDate: todayIsoDate(),
    endDate: addDaysIso(todayIsoDate(), 45),
  }));

  // Task form state
  const [taskForm, setTaskForm] = useState(() => ({
    name: '',
    description: '',
    phaseId: '',
    plannedQty: '20',
    realizedQty: '0',
    unit: 'm²',
    plannedBudget: '800000',
    startDate: todayIsoDate(),
    endDate: addDaysIso(todayIsoDate(), 19),
    assigneeName: currentUserName,
    priority: 'normale' as TaskPriority,
    status: 'a_faire' as TaskStatus,
  }));

  // Part Material Requirement form state
  const [reqForm, setReqForm] = useState({
    materialId: '',
    depotId: '',
    plannedQty: '50',
  });

  const activeProject = useMemo(
    () => orgProjects.find((p) => p.id === selectedProjectId) ?? null,
    [orgProjects, selectedProjectId]
  );

  const projectParts = useMemo(
    () =>
      activeProject
        ? orgParts.filter((pt) => pt.projectId === activeProject.id && !pt.archived)
        : [],
    [activeProject, orgParts]
  );

  const archivedParts = useMemo(
    () =>
      activeProject
        ? orgParts.filter((pt) => pt.projectId === activeProject.id && pt.archived)
        : [],
    [activeProject, orgParts]
  );

  const activePart = useMemo(() => {
    if (!activeProject) return null;
    const found = projectParts.find((p) => p.id === selectedPartId);
    return found ?? projectParts[0] ?? null;
  }, [activeProject, projectParts, selectedPartId]);

  const filteredProjectsList = useMemo(() => {
    return orgProjects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (
        search.trim() &&
        !`${p.name} ${p.city} ${p.district} ${p.type}`
          .toLowerCase()
          .includes(search.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [orgProjects, statusFilter, search]);

  const openNewProjectModal = () => {
    setEditingProject(null);
    const today = todayIsoDate();
    setPForm({
      name: '',
      type: 'Villa R+1',
      status: 'en_cours',
      description: '',
      address: '',
      region: 'Dakar',
      city: 'Dakar',
      district: '',
      landArea: '400',
      builtArea: '240',
      floors: '2',
      rooms: '6',
      initialBudget: '45000000',
      startDate: today,
      expectedEndDate: addDaysIso(today, 270),
      managerName: currentUserName,
      photoUrl: '/src/assets/images/project_villa_almadies_1795694530182.jpg',
    });
    setFormError('');
    setShowProjectModal(true);
  };

  const openEditProjectModal = (proj: Project) => {
    setEditingProject(proj);
    setPForm({
      name: proj.name,
      type: proj.type,
      status: proj.status,
      description: proj.description,
      address: proj.address,
      region: proj.region,
      city: proj.city,
      district: proj.district,
      landArea: String(proj.landArea),
      builtArea: String(proj.builtArea),
      floors: String(proj.floors),
      rooms: String(proj.rooms),
      initialBudget: String(proj.initialBudget),
      startDate: proj.startDate,
      expectedEndDate: proj.expectedEndDate,
      managerName: proj.managerName,
      photoUrl: proj.photoUrl || '/src/assets/images/project_villa_almadies_1795694530182.jpg',
    });
    setFormError('');
    setShowProjectModal(true);
  };

  const handleSaveProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pForm.name.trim() || Number(pForm.initialBudget) <= 0) {
      setFormError('Veuillez renseigner un nom de projet et un budget initial valide.');
      return;
    }

    if (editingProject) {
      const updatedProject: Project = {
        ...editingProject,
        name: pForm.name.trim(),
        type: pForm.type,
        status: pForm.status,
        description: pForm.description.trim() || editingProject.description,
        address: pForm.address.trim() || editingProject.address,
        region: pForm.region,
        city: pForm.city.trim() || pForm.region,
        district: pForm.district.trim() || 'Centre',
        landArea: Math.max(0, Number(pForm.landArea) || 0),
        builtArea: Math.max(0, Number(pForm.builtArea) || 0),
        floors: Math.max(1, Number(pForm.floors) || 1),
        rooms: Math.max(1, Number(pForm.rooms) || 1),
        initialBudget: Math.max(0, Number(pForm.initialBudget) || 0),
        startDate: pForm.startDate,
        expectedEndDate: pForm.expectedEndDate,
        managerName: pForm.managerName.trim() || currentUserName,
        photoUrl: pForm.photoUrl,
      };
      onUpdateState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === editingProject.id ? updatedProject : p)),
        auditLogs: [
          {
            id: createId('aud'),
            organizationId,
            actorName: currentUserName,
            action: 'MODIFICATION_PROJET',
            entity: 'Project',
            details: `Mise à jour du projet "${updatedProject.name}" (statut : ${updatedProject.status}, budget : ${formatXOF(updatedProject.initialBudget)})`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      }));
      setFormError('');
      setEditingProject(null);
      setShowProjectModal(false);
      return;
    }

    const quotaCheck = checkOrganizationQuota(state, organizationId, 'projects', 1);
    if (!quotaCheck.allowed) {
      setFormError(quotaCheck.message || 'Quota de projets du plan atteint.');
      return;
    }

    const newId = createId('proj');
    const mainPartId = createId('part');
    const newProject: Project = {
      id: newId,
      organizationId,
      name: pForm.name.trim(),
      type: pForm.type,
      description: pForm.description.trim() || 'Projet de construction suivi sur BTP PRO.',
      address: pForm.address.trim() || 'À préciser',
      region: pForm.region,
      city: pForm.city.trim() || pForm.region,
      district: pForm.district.trim() || 'Centre',
      landArea: Math.max(0, Number(pForm.landArea) || 0),
      builtArea: Math.max(0, Number(pForm.builtArea) || 0),
      floors: Math.max(1, Number(pForm.floors) || 1),
      rooms: Math.max(1, Number(pForm.rooms) || 1),
      initialBudget: Math.max(0, Number(pForm.initialBudget) || 0),
      startDate: pForm.startDate,
      expectedEndDate: pForm.expectedEndDate,
      managerName: pForm.managerName.trim() || currentUserName,
      photoUrl: pForm.photoUrl,
      status: pForm.status,
    };

    const initialPart: ConstructionPart = {
      id: mainPartId,
      organizationId,
      projectId: newId,
      name: 'Ouvrage principal',
      category: 'Bâtiment principal',
      description: 'Partie principale créée à l’initialisation (modifiable librement).',
      dimensions: `${newProject.builtArea} m²`,
      plannedBudget: newProject.initialBudget,
      weight: 100,
      startDate: newProject.startDate,
      endDate: newProject.expectedEndDate,
      managerName: newProject.managerName,
      archived: false,
    };

    onUpdateState((prev) => ({
      ...prev,
      projects: [newProject, ...prev.projects],
      parts: [initialPart, ...prev.parts],
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'CREATION_PROJET',
          entity: 'Project',
          details: `Création du projet ${newProject.name} (${formatXOF(newProject.initialBudget)})`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));

    setFormError('');
    setShowProjectModal(false);
    onSelectProject(newId);
    setSelectedPartId(mainPartId);
  };

  const handleDeleteProjectConfirmed = () => {
    if (!projectToDelete) return;
    const target = projectToDelete;
    onUpdateState((prev) => ({
      ...prev,
      projects: prev.projects.filter((p) => p.id !== target.id),
      parts: prev.parts.filter((pt) => pt.projectId !== target.id),
      phases: prev.phases.filter((ph) => ph.projectId !== target.id),
      tasks: prev.tasks.filter((t) => t.projectId !== target.id),
      requirements: prev.requirements.filter((r) => r.projectId !== target.id),
      expenses: prev.expenses.filter((e) => e.projectId !== target.id),
      purchaseOrders: prev.purchaseOrders.filter((po) => po.projectId !== target.id),
      dailyReports: prev.dailyReports.filter((rep) => rep.projectId !== target.id),
      projectMedia: prev.projectMedia.filter((m) => m.projectId !== target.id),
      documents: prev.documents.filter((d) => d.projectId !== target.id),
      changeRequests: prev.changeRequests.filter((c) => c.projectId !== target.id),
      qualityChecks: prev.qualityChecks.filter((q) => q.projectId !== target.id),
      safetyIncidents: prev.safetyIncidents.filter((s) => s.projectId !== target.id),
      clientPortalConfigs: prev.clientPortalConfigs.filter((c) => c.projectId !== target.id),
      clientObservations: prev.clientObservations.filter((o) => o.projectId !== target.id),
      maintenanceEquipments: prev.maintenanceEquipments.filter((eq) => eq.projectId !== target.id),
      maintenanceInterventions: prev.maintenanceInterventions.filter((i) => i.projectId !== target.id),
      notifications: prev.notifications.filter((n) => n.projectId !== target.id),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'SUPPRESSION_PROJET',
          entity: 'Project',
          details: `Suppression complète et journalisée du projet "${target.name}"`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    if (selectedProjectId === target.id) {
      onSelectProject(null);
      setSelectedPartId(null);
    }
    setProjectToDelete(null);
  };

  const openAddPartModal = () => {
    setEditingPart(null);
    const today = todayIsoDate();
    setPartForm({
      name: '',
      category: 'Extérieur & Aménagement',
      description: '',
      dimensions: '',
      plannedBudget: '2500000',
      weight: '15',
      startDate: activeProject?.startDate || today,
      endDate: activeProject?.expectedEndDate || addDaysIso(today, 90),
      managerName: activeProject?.managerName || currentUserName,
      photoUrl: '',
    });
    setFormError('');
    setShowPartModal(true);
  };

  const openEditPartModal = (part: ConstructionPart) => {
    setEditingPart(part);
    setPartForm({
      name: part.name,
      category: part.category,
      description: part.description,
      dimensions: part.dimensions || '',
      plannedBudget: String(part.plannedBudget),
      weight: String(part.weight),
      startDate: part.startDate,
      endDate: part.endDate,
      managerName: part.managerName,
      photoUrl: part.photoUrl || '',
    });
    setFormError('');
    setShowPartModal(true);
  };

  const handleSavePart = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    if (!partForm.name.trim()) {
      setFormError('Le nom de la partie est obligatoire.');
      return;
    }
    const budget = Math.max(0, Number(partForm.plannedBudget) || 0);
    const weight = Math.max(1, Number(partForm.weight) || 1);

    if (editingPart) {
      onUpdateState((prev) => ({
        ...prev,
        parts: prev.parts.map((pt) =>
          pt.id === editingPart.id
            ? {
                ...pt,
                name: partForm.name.trim(),
                category: partForm.category,
                description: partForm.description.trim(),
                dimensions: partForm.dimensions.trim() || undefined,
                plannedBudget: budget,
                weight,
                startDate: partForm.startDate,
                endDate: partForm.endDate,
                managerName: partForm.managerName.trim() || currentUserName,
                photoUrl: partForm.photoUrl.trim() || undefined,
              }
            : pt
        ),
        auditLogs: [
          {
            id: createId('aud'),
            organizationId,
            actorName: currentUserName,
            action: 'MODIFICATION_PARTIE',
            entity: 'ConstructionPart',
            details: `Mise à jour partie "${partForm.name.trim()}"`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      }));
    } else {
      const newPartId = createId('part');
      const newPart: ConstructionPart = {
        id: newPartId,
        organizationId,
        projectId: activeProject.id,
        name: partForm.name.trim(),
        category: partForm.category,
        description: partForm.description.trim() || 'Partie personnalisée.',
        dimensions: partForm.dimensions.trim() || undefined,
        plannedBudget: budget,
        weight,
        startDate: partForm.startDate,
        endDate: partForm.endDate,
        managerName: partForm.managerName.trim() || currentUserName,
        photoUrl: partForm.photoUrl.trim() || undefined,
        archived: false,
      };
      onUpdateState((prev) => ({
        ...prev,
        parts: [...prev.parts, newPart],
        auditLogs: [
          {
            id: createId('aud'),
            organizationId,
            actorName: currentUserName,
            action: 'CREATION_PARTIE',
            entity: 'ConstructionPart',
            details: `Ajout libre de la partie "${newPart.name}" (${formatXOF(newPart.plannedBudget)})`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      }));
      setSelectedPartId(newPartId);
    }

    setShowPartModal(false);
  };

  const handleArchivePart = (part: ConstructionPart) => {
    onUpdateState((prev) => ({
      ...prev,
      parts: prev.parts.map((pt) =>
        pt.id === part.id ? { ...pt, archived: !pt.archived } : pt
      ),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: part.archived ? 'RESTAURATION_PARTIE' : 'ARCHIVAGE_PARTIE',
          entity: 'ConstructionPart',
          details: `${part.archived ? 'Restauration' : 'Archivage'} de "${part.name}"`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const handleDeletePartConfirmed = () => {
    if (!partToDelete) return;
    const target = partToDelete;
    onUpdateState((prev) => ({
      ...prev,
      parts: prev.parts.filter((p) => p.id !== target.id),
      phases: prev.phases.filter((ph) => ph.partId !== target.id),
      tasks: prev.tasks.filter((t) => t.partId !== target.id),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'SUPPRESSION_PARTIE',
          entity: 'ConstructionPart',
          details: `Suppression traçable de la partie "${target.name}"`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setSelectedPartId(null);
    setPartToDelete(null);
  };

  const handleAddPhase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !activePart) return;
    const phaseName = phaseForm.useTemplate
      ? phaseForm.templateName
      : phaseForm.customName.trim();
    if (!phaseName) {
      setFormError('Veuillez saisir ou sélectionner un nom de phase.');
      return;
    }
    const existingCount = orgPhases.filter((ph) => ph.partId === activePart.id).length;
    const newPhase: Phase = {
      id: createId('ph'),
      organizationId,
      projectId: activeProject.id,
      partId: activePart.id,
      name: phaseName,
      order: existingCount + 1,
      plannedBudget: Math.max(0, Number(phaseForm.plannedBudget) || 0),
      startDate: phaseForm.startDate,
      endDate: phaseForm.endDate,
      isTemplate: phaseForm.useTemplate,
    };
    onUpdateState((prev) => ({
      ...prev,
      phases: [...prev.phases, newPhase],
    }));
    setShowPhaseModal(false);
    setFormError('');
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !activePart) return;
    if (!taskForm.name.trim()) {
      setFormError('Le nom de la tâche est obligatoire.');
      return;
    }
    const partPhases = orgPhases.filter((ph) => ph.partId === activePart.id);
    const chosenPhaseId = taskForm.phaseId || partPhases[0]?.id || '';
    const newTask: Task = {
      id: createId('tsk'),
      organizationId,
      projectId: activeProject.id,
      partId: activePart.id,
      phaseId: chosenPhaseId,
      name: taskForm.name.trim(),
      description: taskForm.description.trim(),
      plannedQty: Math.max(0, Number(taskForm.plannedQty) || 0),
      realizedQty: Math.max(0, Number(taskForm.realizedQty) || 0),
      unit: taskForm.unit.trim() || 'unités',
      plannedBudget: Math.max(0, Number(taskForm.plannedBudget) || 0),
      actualCost: 0,
      startDate: taskForm.startDate,
      endDate: taskForm.endDate,
      assigneeName: taskForm.assigneeName.trim() || currentUserName,
      priority: taskForm.priority,
      status: taskForm.status,
    };
    onUpdateState((prev) => ({
      ...prev,
      tasks: [...prev.tasks, newTask],
    }));
    setShowTaskModal(false);
    setFormError('');
  };

  const handleUpdateTaskProgress = (task: Task, newRealized: number, newStatus: TaskStatus) => {
    const safeRealized = Math.max(0, Math.min(task.plannedQty > 0 ? task.plannedQty : newRealized, newRealized));
    onUpdateState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === task.id
          ? {
              ...t,
              realizedQty: safeRealized,
              status:
                task.plannedQty > 0 && safeRealized >= task.plannedQty
                  ? 'termine'
                  : newStatus,
            }
          : t
      ),
    }));
  };

  const handleAddPartRequirement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !activePart) return;
    const matId = reqForm.materialId || orgMaterials[0]?.id;
    const depotId = reqForm.depotId || orgDepots[0]?.id || 'dep-default';
    const mat = orgMaterials.find((m) => m.id === matId);
    if (!mat) return;
    const qty = Math.max(0.1, Number(reqForm.plannedQty) || 0);

    onUpdateState((prev) => ({
      ...prev,
      requirements: mergePartMaterialRequirement(prev.requirements, {
        id: createId('req'),
        organizationId,
        projectId: activeProject.id,
        partId: activePart.id,
        materialId: mat.id,
        depotId,
        plannedQty: qty,
        orderedQty: 0,
        receivedQty: 0,
        usedQty: 0,
        lostQty: 0,
        estimatedUnitPrice: mat.estimatedUnitPrice,
        actualTotalCost: 0,
      }),
    }));
    setShowPartReqModal(false);
  };

  // RENDER PROJECT DETAIL VIEW
  if (activeProject) {
    const allProjectTasks = orgTasks.filter((t) => t.projectId === activeProject.id);
    const allProjectExpenses = orgExpenses.filter((e) => e.projectId === activeProject.id);
    const projectPhysicalProgress = calculateProjectPhysicalProgress(projectParts, allProjectTasks);
    const projectBudgetMetrics = calculateBudgetMetrics(
      activeProject.initialBudget,
      allProjectExpenses
    );
    const statusMeta = getProjectStatusMeta(activeProject.status);

    const activePartPhases = activePart
      ? orgPhases.filter((ph) => ph.partId === activePart.id).sort((a, b) => a.order - b.order)
      : [];
    const activePartTasks = activePart
      ? orgTasks.filter((t) => t.partId === activePart.id)
      : [];
    const activePartExpenses = activePart
      ? orgExpenses.filter((e) => e.partId === activePart.id)
      : [];
    const activePartReqs = activePart
      ? orgReqs.filter((r) => r.partId === activePart.id)
      : [];

    const partPhysicalProgress = calculateWeightedTasksProgress(activePartTasks);
    const partBudgetMetrics = activePart
      ? calculateBudgetMetrics(activePart.plannedBudget, activePartExpenses)
      : null;

    const canViewPrivate = getMediaPermissions(currentUserRole).canViewPrivate;
    const projectMediaCount = filterByOrganization(state.projectMedia, organizationId).filter(
      (m) => m.projectId === activeProject.id && (canViewPrivate || !m.isPrivate)
    ).length;
    const projectDocumentsCount = filterByOrganization(state.documents, organizationId).filter(
      (d) => d.projectId === activeProject.id && (canViewPrivate || !d.isPrivate)
    ).length;
    const projectChangesCount = filterByOrganization(state.changeRequests, organizationId).filter(
      (c) => c.projectId === activeProject.id
    ).length;

    return (
      <div className="space-y-6">
        {/* Retour & En-tête Projet */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              onSelectProject(null);
              setSelectedPartId(null);
            }}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour aux projets
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openEditProjectModal(activeProject)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Modifier le projet
            </button>
            <button
              type="button"
              onClick={() => setProjectToDelete(activeProject)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Supprimer
            </button>
            <button
              type="button"
              onClick={openAddPartModal}
              className="btp-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm rounded-xl whitespace-nowrap"
            >
              + Ajouter une partie
            </button>
          </div>
        </div>

        {/* Fiche Synthèse Projet */}
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            <div className="lg:col-span-4 min-h-52 relative bg-[#14243A]">
              <SafeImage
                src={activeProject.photoUrl}
                alt={activeProject.name}
                className="w-full h-full object-cover max-h-72 lg:max-h-none"
              />
            </div>
            <div className="lg:col-span-8 p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                    <span className="font-semibold text-[#203B59]">{activeProject.type}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {activeProject.district}, {activeProject.city} ({activeProject.region})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Resp. {activeProject.managerName}</span>
                  </div>
                  <h2 className="text-2xl font-display font-bold text-[#14243A]">{activeProject.name}</h2>
                  <p className="mt-1 text-sm text-slate-600">{activeProject.description}</p>
                </div>
                <StatusLabel label={statusMeta.label} tone={statusMeta.tone} />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
                <div>
                  <span className="text-slate-500 block">Terrain / Bâti</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {activeProject.landArea} m² / {activeProject.builtArea} m²
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Niveaux / Pièces</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {activeProject.floors} niv. · {activeProject.rooms} pièces
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Démarrage</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatDateFR(activeProject.startDate)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Livraison prévue</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatDateFR(activeProject.expectedEndDate)}
                  </span>
                </div>
              </div>

              {/* 3 Indicateurs strictement distincts */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
                <ProgressBar
                  label="A. Progression physique pondérée"
                  percent={projectPhysicalProgress}
                  sublabel={`Calcul pondéré sur ${projectParts.length} partie(s)`}
                  tone="physical"
                />
                <ProgressBar
                  label="B. Consommation budgétaire"
                  percent={projectBudgetMetrics.consumptionPercent}
                  sublabel={`${formatXOF(projectBudgetMetrics.accountedSpent)} / ${formatXOF(projectBudgetMetrics.plannedBudget)}`}
                  tone={projectBudgetMetrics.isOverBudget ? 'danger' : 'budget'}
                />
                <div className="space-y-1">
                  <span className="text-xs font-medium text-slate-700 block">
                    C. Solde budgétaire & Engagements
                  </span>
                  <p
                    className={`text-lg font-bold tabular-nums ${
                      projectBudgetMetrics.budgetBalance < 0 ? 'text-red-600' : 'text-emerald-700'
                    }`}
                  >
                    {formatXOF(projectBudgetMetrics.budgetBalance)}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Reste à payer : {formatXOF(projectBudgetMetrics.remainingToPay)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Navigation interne au chantier : Structure vs Photos et documents */}
        <SegmentedTabs
          layoutId="project-detail-tabs"
          options={[
            { id: 'structure', label: `Parties, Phases & Tâches (${projectParts.length})` },
            { id: 'media_docs', label: `Photos & Documents (${projectMediaCount + projectDocumentsCount})` },
            { id: 'changes', label: `Modifications & Variantes (${projectChangesCount})` },
          ]}
          value={projectSection}
          onChange={(v) => setProjectSection(v as 'structure' | 'media_docs' | 'changes')}
        />

        {projectSection === 'media_docs' ? (
          <ProjectMediaDocumentsWorkspace
            state={state}
            organizationId={organizationId}
            onUpdateState={onUpdateState}
            currentUserName={currentUserName}
            currentUserRole={currentUserRole}
            lockedProjectId={activeProject.id}
            initialPartId={activePart?.id}
          />
        ) : projectSection === 'changes' ? (
          <ProjectChangesPanel
            state={state}
            organizationId={organizationId}
            project={activeProject}
            parts={projectParts}
            currentUserName={currentUserName}
            currentUserRole={currentUserRole}
            onUpdateState={onUpdateState}
          />
        ) : (
        /* Hiérarchie libre des parties & Espace dédié à la partie sélectionnée */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Liste des parties personnalisées */}
          <div className="lg:col-span-4 space-y-3">
            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#FF8A24]" />
                  Parties de la construction ({projectParts.length})
                </h3>
                <button
                  type="button"
                  onClick={openAddPartModal}
                  className="text-xs font-bold text-[#C25400] hover:text-[#14243A]"
                >
                  + Ajouter
                </button>
              </div>

              {projectParts.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Aucune partie active. Ajoutez librement une maison, terrasse, piscine, clôture...
                </p>
              ) : (
                <div className="space-y-2">
                  {projectParts.map((part) => {
                    const pTasks = orgTasks.filter((t) => t.partId === part.id);
                    const pExp = orgExpenses.filter((e) => e.partId === part.id);
                    const pPhys = calculateWeightedTasksProgress(pTasks);
                    const pBud = calculateBudgetMetrics(part.plannedBudget, pExp);
                    const isSelected = activePart?.id === part.id;

                    return (
                      <button
                        key={part.id}
                        type="button"
                        onClick={() => setSelectedPartId(part.id)}
                        className={`w-full text-left p-3 rounded-xl border transition-colors ${
                          isSelected
                            ? 'border-[#FF8A24] bg-[#FF8A24]/[0.08]'
                            : 'border-slate-200 bg-white hover:border-[#7892AA]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#14243A] truncate">
                              {part.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {part.category} · Poids {part.weight}
                            </p>
                          </div>
                          <span className="text-xs font-mono font-bold text-[#14243A] tabular-nums shrink-0">
                            {pPhys}%
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                          <span>Budget : {formatXOF(part.plannedBudget)}</span>
                          <span>Conso : {pBud.consumptionPercent}%</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {archivedParts.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <p className="text-xs font-medium text-slate-500 mb-2">
                    Parties archivées ({archivedParts.length})
                  </p>
                  <div className="space-y-1.5">
                    {archivedParts.map((ap) => (
                      <div
                        key={ap.id}
                        className="flex items-center justify-between text-xs text-slate-500 bg-slate-50 px-2.5 py-1.5 rounded"
                      >
                        <span className="truncate">{ap.name}</span>
                        <button
                          type="button"
                          onClick={() => handleArchivePart(ap)}
                          className="text-orange-600 hover:underline shrink-0 ml-2"
                        >
                          Restaurer
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Espace de gestion dédié de la partie sélectionnée */}
          <div className="lg:col-span-8">
            {!activePart || !partBudgetMetrics ? (
              <EmptyState
                title="Sélectionnez ou créez une partie"
                description="Chaque partie (Maison principale, Terrasse, Clôture, Piscine, Garage...) dispose de son budget, ses phases, ses tâches et ses matériaux."
                actionLabel="+ Ajouter une partie"
                onAction={openAddPartModal}
              />
            ) : (
              <div className="space-y-5">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                        <span>{activePart.category}</span>
                        {activePart.dimensions && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{activePart.dimensions}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>Pondération projet : {activePart.weight}</span>
                      </div>
                      <h3 className="text-xl font-bold text-slate-900">{activePart.name}</h3>
                      <p className="mt-1 text-sm text-slate-600">{activePart.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditPartModal(activePart)}
                        aria-label={`Modifier ${activePart.name}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Modifier
                      </button>
                      <button
                        type="button"
                        onClick={() => handleArchivePart(activePart)}
                        aria-label={`Archiver ${activePart.name}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Archiver
                      </button>
                      <button
                        type="button"
                        onClick={() => setPartToDelete(activePart)}
                        aria-label={`Supprimer ${activePart.name}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
                    <ProgressBar
                      label="Progression physique de la partie"
                      percent={partPhysicalProgress}
                      sublabel={`${activePartTasks.filter((t) => t.status === 'termine').length}/${activePartTasks.length} tâches terminées`}
                      tone="physical"
                    />
                    <ProgressBar
                      label="Consommation budgétaire de la partie"
                      percent={partBudgetMetrics.consumptionPercent}
                      sublabel={`Dépensé : ${formatXOF(partBudgetMetrics.accountedSpent)} · Solde : ${formatXOF(partBudgetMetrics.budgetBalance)}`}
                      tone={partBudgetMetrics.isOverBudget ? 'danger' : 'budget'}
                    />
                  </div>
                </div>

                {/* Phases & Tâches */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-base font-semibold text-slate-900">
                        Phases & Tâches ({activePartTasks.length})
                      </h4>
                      <p className="text-xs text-slate-500">
                        Mettez à jour les quantités réalisées pour recalculer la progression physique réelle.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setFormError('');
                          setShowPhaseModal(true);
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        + Ajouter une phase
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFormError('');
                          setTaskForm((prev) => ({
                            ...prev,
                            phaseId: activePartPhases[0]?.id || '',
                          }));
                          setShowTaskModal(true);
                        }}
                        className="btp-btn-navy px-3.5 py-1.5 text-xs font-semibold rounded-xl"
                      >
                        + Ajouter une tâche
                      </button>
                    </div>
                  </div>

                  {activePartPhases.length > 0 && (
                    <div className="flex flex-wrap gap-2 pb-2 border-b border-slate-100">
                      {activePartPhases.map((ph) => {
                        const phTasks = activePartTasks.filter((t) => t.phaseId === ph.id);
                        const phProg = calculateWeightedTasksProgress(phTasks);
                        return (
                          <div
                            key={ph.id}
                            className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                          >
                            <span className="font-semibold text-slate-900">{ph.name}</span>
                            <span className="text-slate-500 ml-2 tabular-nums">
                              {phProg}% ({phTasks.length} tâche{phTasks.length > 1 ? 's' : ''})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {activePartTasks.length === 0 ? (
                    <p className="text-sm text-slate-500 py-4 text-center">
                      Aucune tâche planifiée dans cette partie. Cliquez sur « + Ajouter une tâche ».
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                            <th className="py-2.5 pr-3">Tâche</th>
                            <th className="py-2.5 px-3">Quantité réalisée / prévue</th>
                            <th className="py-2.5 px-3">Reste</th>
                            <th className="py-2.5 px-3">Physique</th>
                            <th className="py-2.5 px-3">Statut</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {activePartTasks.map((task) => {
                            const prog = calculateTaskProgress(task);
                            const remaining = calculateRemainingTaskQuantity(task);
                            const st = getTaskStatusMeta(task.status);
                            return (
                              <tr key={task.id} className="hover:bg-slate-50/60">
                                <td className="py-3 pr-3">
                                  <p className="font-semibold text-slate-900">{task.name}</p>
                                  <p className="text-[11px] text-slate-500">
                                    {task.assigneeName} · Fin {formatDateFR(task.endDate)}
                                  </p>
                                </td>
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-1.5 tabular-nums">
                                    <input
                                      type="number"
                                      min={0}
                                      max={task.plannedQty > 0 ? task.plannedQty : undefined}
                                      step="any"
                                      aria-label={`Quantité réalisée pour ${task.name}`}
                                      value={task.realizedQty}
                                      onChange={(e) =>
                                        handleUpdateTaskProgress(
                                          task,
                                          Number(e.target.value),
                                          task.status
                                        )
                                      }
                                      className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                                    />
                                    <span className="text-slate-600">
                                      / {task.plannedQty} {task.unit}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-3 px-3 font-mono text-slate-700 tabular-nums">
                                  {remaining} {task.unit}
                                </td>
                                <td className="py-3 px-3 font-mono font-semibold text-emerald-700 tabular-nums">
                                  {prog}%
                                </td>
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-2">
                                    <StatusLabel label={st.label} tone={st.tone} />
                                    {task.status !== 'termine' && (
                                      <button
                                        type="button"
                                        title="Marquer terminé"
                                        aria-label={`Terminer ${task.name}`}
                                        onClick={() =>
                                          handleUpdateTaskProgress(
                                            task,
                                            task.plannedQty,
                                            'termine'
                                          )
                                        }
                                        className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Besoins en matériaux de la partie */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h4 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                        <Package className="w-4 h-4 text-slate-700" />
                        Besoins matériaux — {activePart.name}
                      </h4>
                      <p className="text-xs text-slate-500">
                        Estimation des quantités prévues, réceptionnées et utilisées sur cette partie.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setReqForm({
                          materialId: orgMaterials[0]?.id || '',
                          depotId: orgDepots[0]?.id || '',
                          plannedQty: '50',
                        });
                        setShowPartReqModal(true);
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      + Ajouter un besoin
                    </button>
                  </div>

                  {activePartReqs.length === 0 ? (
                    <p className="text-xs text-slate-500 py-3">
                      Aucun besoin matériel défini pour cette partie.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                            <th className="py-2 pr-3">Matériau</th>
                            <th className="py-2 px-3 text-right">Prévue</th>
                            <th className="py-2 px-3 text-right">Reçue</th>
                            <th className="py-2 px-3 text-right">Utilisée</th>
                            <th className="py-2 px-3 text-right">Stock dispo</th>
                            <th className="py-2 pl-3 text-right">Coût estimé</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {activePartReqs.map((req) => {
                            const mat = orgMaterials.find((m) => m.id === req.materialId);
                            if (!mat) return null;
                            const sum = calculateMaterialSummary(mat, [req], orgMovements);
                            return (
                              <tr key={req.id}>
                                <td className="py-2.5 pr-3 font-medium text-slate-900">
                                  {mat.name} ({mat.unit})
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono">{req.plannedQty}</td>
                                <td className="py-2.5 px-3 text-right font-mono">{req.receivedQty}</td>
                                <td className="py-2.5 px-3 text-right font-mono">{req.usedQty}</td>
                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900">
                                  {sum.availableStock}
                                </td>
                                <td className="py-2.5 pl-3 text-right font-mono">
                                  {formatXOF(req.plannedQty * req.estimatedUnitPrice)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        )}

        {/* Modales CRUD Partie / Phase / Tâche / Besoin */}
        <Modal
          open={showPartModal}
          onClose={() => setShowPartModal(false)}
          title={editingPart ? `Modifier : ${editingPart.name}` : '+ Ajouter une partie de construction'}
          subtitle="Créez librement toute partie (Maison principale, Terrasse, Garage, Piscine, Clôture, Extension...)."
        >
          <form onSubmit={handleSavePart} className="space-y-4">
            {formError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {formError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom de la partie *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex. Piscine extérieure, Garage, Terrasse..."
                  value={partForm.name}
                  onChange={(e) => setPartForm({ ...partForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catégorie
                </label>
                <select
                  value={partForm.category}
                  onChange={(e) => setPartForm({ ...partForm, category: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {PART_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={partForm.description}
                onChange={(e) => setPartForm({ ...partForm, description: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Surface / dimensions
                </label>
                <input
                  type="text"
                  placeholder="Ex. 8m x 4m"
                  value={partForm.dimensions}
                  onChange={(e) => setPartForm({ ...partForm, dimensions: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Budget prévisionnel (FCFA) *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={partForm.plannedBudget}
                  onChange={(e) => setPartForm({ ...partForm, plannedBudget: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pondération progression *
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={partForm.weight}
                  onChange={(e) => setPartForm({ ...partForm, weight: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date début</label>
                <input
                  type="date"
                  value={partForm.startDate}
                  onChange={(e) => setPartForm({ ...partForm, startDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date fin</label>
                <input
                  type="date"
                  value={partForm.endDate}
                  onChange={(e) => setPartForm({ ...partForm, endDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Responsable</label>
                <input
                  type="text"
                  value={partForm.managerName}
                  onChange={(e) => setPartForm({ ...partForm, managerName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPartModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
              >
                {editingPart ? 'Enregistrer' : 'Créer la partie'}
              </button>
            </div>
          </form>
        </Modal>

        <Modal
          open={showPhaseModal}
          onClose={() => setShowPhaseModal(false)}
          title="Ajouter une phase"
          subtitle={`Partie : ${activePart?.name ?? ''}`}
          maxWidthClass="max-w-lg"
        >
          <form onSubmit={handleAddPhase} className="space-y-4">
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setPhaseForm({ ...phaseForm, useTemplate: true })}
                className={`px-3 py-1.5 rounded-lg font-medium ${
                  phaseForm.useTemplate
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                Modèle standard BTP
              </button>
              <button
                type="button"
                onClick={() => setPhaseForm({ ...phaseForm, useTemplate: false })}
                className={`px-3 py-1.5 rounded-lg font-medium ${
                  !phaseForm.useTemplate
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                Phase personnalisée
              </button>
            </div>

            {phaseForm.useTemplate ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Modèle de phase
                </label>
                <select
                  value={phaseForm.templateName}
                  onChange={(e) => setPhaseForm({ ...phaseForm, templateName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {PHASE_TEMPLATES.map((tpl) => (
                    <option key={tpl} value={tpl}>
                      {tpl}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom personnalisé *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex. Étanchéité bassin, Pergola bois..."
                  value={phaseForm.customName}
                  onChange={(e) => setPhaseForm({ ...phaseForm, customName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Budget phase (FCFA)
                </label>
                <input
                  type="number"
                  min={0}
                  value={phaseForm.plannedBudget}
                  onChange={(e) => setPhaseForm({ ...phaseForm, plannedBudget: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Début</label>
                <input
                  type="date"
                  value={phaseForm.startDate}
                  onChange={(e) => setPhaseForm({ ...phaseForm, startDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Fin</label>
                <input
                  type="date"
                  value={phaseForm.endDate}
                  onChange={(e) => setPhaseForm({ ...phaseForm, endDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPhaseModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
              >
                Ajouter la phase
              </button>
            </div>
          </form>
        </Modal>

        <Modal
          open={showTaskModal}
          onClose={() => setShowTaskModal(false)}
          title="Ajouter une tâche quantifiable"
          subtitle={`Partie : ${activePart?.name ?? ''}`}
        >
          <form onSubmit={handleAddTask} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom de la tâche *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex. Excavation bassin 8x4"
                  value={taskForm.name}
                  onChange={(e) => setTaskForm({ ...taskForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phase</label>
                <select
                  value={taskForm.phaseId}
                  onChange={(e) => setTaskForm({ ...taskForm, phaseId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {activePartPhases.length === 0 ? (
                    <option value="">Phase générale</option>
                  ) : (
                    activePartPhases.map((ph) => (
                      <option key={ph.id} value={ph.id}>
                        {ph.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Qté prévue *</label>
                <input
                  type="number"
                  min={0.1}
                  step="any"
                  required
                  value={taskForm.plannedQty}
                  onChange={(e) => setTaskForm({ ...taskForm, plannedQty: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Qté réalisée</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={taskForm.realizedQty}
                  onChange={(e) => setTaskForm({ ...taskForm, realizedQty: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unité *</label>
                <input
                  type="text"
                  required
                  placeholder="m², m³, ml, u"
                  value={taskForm.unit}
                  onChange={(e) => setTaskForm({ ...taskForm, unit: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Budget (FCFA)</label>
                <input
                  type="number"
                  min={0}
                  value={taskForm.plannedBudget}
                  onChange={(e) => setTaskForm({ ...taskForm, plannedBudget: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Responsable</label>
                <input
                  type="text"
                  value={taskForm.assigneeName}
                  onChange={(e) => setTaskForm({ ...taskForm, assigneeName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Priorité</label>
                <select
                  value={taskForm.priority}
                  onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value as TaskPriority })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="basse">Basse</option>
                  <option value="normale">Normale</option>
                  <option value="haute">Haute</option>
                  <option value="urgente">Urgente</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                <select
                  value={taskForm.status}
                  onChange={(e) => setTaskForm({ ...taskForm, status: e.target.value as TaskStatus })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="a_faire">À faire</option>
                  <option value="en_cours">En cours</option>
                  <option value="en_attente">En attente</option>
                  <option value="bloque">Bloqué</option>
                  <option value="termine">Terminé</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date début</label>
                <input
                  type="date"
                  value={taskForm.startDate}
                  onChange={(e) => setTaskForm({ ...taskForm, startDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date fin prévue</label>
                <input
                  type="date"
                  value={taskForm.endDate}
                  onChange={(e) => setTaskForm({ ...taskForm, endDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowTaskModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
              >
                Créer la tâche
              </button>
            </div>
          </form>
        </Modal>

        <Modal
          open={showPartReqModal}
          onClose={() => setShowPartReqModal(false)}
          title="Ajouter un besoin matériel à la partie"
          subtitle={`Partie : ${activePart?.name ?? ''}`}
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleAddPartRequirement} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Matériau</label>
              <select
                value={reqForm.materialId}
                onChange={(e) => setReqForm({ ...reqForm, materialId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {orgMaterials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.unit} · {formatXOF(m.estimatedUnitPrice)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantité prévue</label>
              <input
                type="number"
                min={0.1}
                step="any"
                required
                value={reqForm.plannedQty}
                onChange={(e) => setReqForm({ ...reqForm, plannedQty: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Dépôt cible</label>
              <select
                value={reqForm.depotId}
                onChange={(e) => setReqForm({ ...reqForm, depotId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {orgDepots.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPartReqModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
              >
                Enregistrer le besoin
              </button>
            </div>
          </form>
        </Modal>

        <ConfirmDialog
          open={Boolean(partToDelete)}
          onClose={() => setPartToDelete(null)}
          onConfirm={handleDeletePartConfirmed}
          title="Supprimer cette partie ?"
          message={`La suppression de "${partToDelete?.name}" retirera ses phases et tâches associées et sera consignée dans le journal d'audit. Préférez l'archivage si vous souhaitez conserver l'historique actif.`}
          confirmLabel="Supprimer définitivement"
        />

        {/* Modal Modifier le Projet */}
        <Modal
          open={showProjectModal}
          onClose={() => {
            setShowProjectModal(false);
            setEditingProject(null);
          }}
          title={editingProject ? 'Modifier les informations du projet' : 'Créer un nouveau projet'}
        >
          <form onSubmit={handleSaveProject} className="space-y-4">
            {formError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {formError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Nom du projet *</label>
                <input
                  type="text"
                  required
                  value={pForm.name}
                  onChange={(e) => setPForm({ ...pForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                <select
                  value={pForm.status}
                  onChange={(e) => setPForm({ ...pForm, status: e.target.value as ProjectStatus })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="planifie">Planifié</option>
                  <option value="en_cours">En cours</option>
                  <option value="en_retard">En retard</option>
                  <option value="suspendu">Suspendu</option>
                  <option value="termine">Terminé</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={pForm.description}
                onChange={(e) => setPForm({ ...pForm, description: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Budget initial (FCFA)</label>
                <input
                  type="number"
                  min={1000}
                  required
                  value={pForm.initialBudget}
                  onChange={(e) => setPForm({ ...pForm, initialBudget: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Démarrage</label>
                <input
                  type="date"
                  value={pForm.startDate}
                  onChange={(e) => setPForm({ ...pForm, startDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Livraison prévue</label>
                <input
                  type="date"
                  value={pForm.expectedEndDate}
                  onChange={(e) => setPForm({ ...pForm, expectedEndDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Responsable</label>
              <input
                type="text"
                value={pForm.managerName}
                onChange={(e) => setPForm({ ...pForm, managerName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setShowProjectModal(false);
                  setEditingProject(null);
                }}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Annuler
              </button>
              <button type="submit" className="btp-btn-primary px-4 py-2 text-sm rounded-xl">
                Enregistrer
              </button>
            </div>
          </form>
        </Modal>

        <ConfirmDialog
          open={Boolean(projectToDelete)}
          onClose={() => setProjectToDelete(null)}
          onConfirm={handleDeleteProjectConfirmed}
          title="Supprimer ce projet et ses données ?"
          message={`La suppression de "${projectToDelete?.name}" retirera ses parties, tâches, dépenses, documents et photos associés de cette organisation. Cette action est consignée dans le journal d'audit.`}
          confirmLabel="Supprimer le projet"
        />
      </div>
    );
  }

  // RENDER PROJECTS LIST VIEW
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Rechercher un projet, ville, type..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FF8A24]"
            />
          </div>
          <select
            aria-label="Filtrer par statut"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-[#14243A]"
          >
            <option value="all">Tous les statuts</option>
            <option value="en_cours">En cours</option>
            <option value="en_retard">En retard</option>
            <option value="termine">Terminé</option>
            <option value="planifie">Planifié</option>
          </select>
        </div>

        <button
          type="button"
          onClick={openNewProjectModal}
          className="btp-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm rounded-xl whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nouveau projet
        </button>
      </div>

      {filteredProjectsList.length === 0 ? (
        <EmptyState
          title="Aucun projet correspondant"
          description="Modifiez vos filtres ou créez un nouveau projet de construction."
          actionLabel="+ Nouveau projet"
          onAction={openNewProjectModal}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredProjectsList.map((proj) => {
            const pParts = orgParts.filter((pt) => pt.projectId === proj.id && !pt.archived);
            const pTasks = orgTasks.filter((t) => t.projectId === proj.id);
            const pExp = orgExpenses.filter((e) => e.projectId === proj.id);
            const phys = calculateProjectPhysicalProgress(pParts, pTasks);
            const bm = calculateBudgetMetrics(proj.initialBudget, pExp);
            const statusMeta = getProjectStatusMeta(proj.status);

            return (
              <motion.div
                key={proj.id}
                whileHover={{ y: -3 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)] hover:shadow-[0_12px_28px_-10px_rgba(20,36,58,0.16)] hover:border-[#7892AA]/60 transition-colors"
              >
                <div className="h-44 relative bg-[#14243A] overflow-hidden">
                  <SafeImage
                    src={proj.photoUrl}
                    alt={proj.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-semibold text-[#203B59]">
                        {proj.type} · {pParts.length} partie{pParts.length > 1 ? 's' : ''}
                      </span>
                      <StatusLabel label={statusMeta.label} tone={statusMeta.tone} />
                    </div>
                    <h3 className="text-lg font-display font-bold text-[#14243A]">{proj.name}</h3>
                    <p className="mt-1 text-xs text-slate-500 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0 text-[#FF8A24]" />
                      {proj.district}, {proj.city} ({proj.region})
                    </p>
                  </div>

                  <div className="space-y-2.5 pt-3 border-t border-slate-100">
                    <ProgressBar label="Progression physique" percent={phys} tone="physical" size="sm" />
                    <ProgressBar
                      label="Budget consommé"
                      percent={bm.consumptionPercent}
                      sublabel={`${formatXOF(bm.accountedSpent)} / ${formatXOF(bm.plannedBudget)}`}
                      tone={bm.isOverBudget ? 'danger' : 'budget'}
                      size="sm"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(proj.id);
                      setSelectedPartId(pParts[0]?.id ?? null);
                    }}
                    className="btp-btn-navy w-full py-2.5 px-4 text-sm font-semibold rounded-xl flex items-center justify-center gap-2"
                  >
                    <Building2 className="w-4 h-4 text-[#FFB15C]" />
                    Ouvrir le chantier & parties
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Modal Nouveau Projet */}
      <Modal
        open={showProjectModal}
        onClose={() => {
          setShowProjectModal(false);
          setEditingProject(null);
        }}
        title={editingProject ? 'Modifier le projet' : 'Créer un nouveau projet de construction'}
        subtitle="Renseignez les caractéristiques techniques, foncières et budgétaires du chantier."
      >
        <form onSubmit={handleSaveProject} className="space-y-4">
          {formError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {formError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nom du projet *
              </label>
              <input
                type="text"
                required
                placeholder="Ex. Villa R+1 Somone"
                value={pForm.name}
                onChange={(e) => setPForm({ ...pForm, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Type de construction
              </label>
              <select
                value={pForm.type}
                onChange={(e) => setPForm({ ...pForm, type: e.target.value as ConstructionType })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {CONSTRUCTION_TYPES.map((ct) => (
                  <option key={ct} value={ct}>
                    {ct}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={pForm.description}
              onChange={(e) => setPForm({ ...pForm, description: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Adresse</label>
              <input
                type="text"
                value={pForm.address}
                onChange={(e) => setPForm({ ...pForm, address: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Région</label>
              <select
                value={pForm.region}
                onChange={(e) => setPForm({ ...pForm, region: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {SENEGAL_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quartier</label>
              <input
                type="text"
                value={pForm.district}
                onChange={(e) => setPForm({ ...pForm, district: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Terrain (m²)</label>
              <input
                type="number"
                min={0}
                value={pForm.landArea}
                onChange={(e) => setPForm({ ...pForm, landArea: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bâti (m²)</label>
              <input
                type="number"
                min={0}
                value={pForm.builtArea}
                onChange={(e) => setPForm({ ...pForm, builtArea: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Étages</label>
              <input
                type="number"
                min={1}
                value={pForm.floors}
                onChange={(e) => setPForm({ ...pForm, floors: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pièces</label>
              <input
                type="number"
                min={1}
                value={pForm.rooms}
                onChange={(e) => setPForm({ ...pForm, rooms: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Budget initial (FCFA) *
              </label>
              <input
                type="number"
                min={1000}
                required
                value={pForm.initialBudget}
                onChange={(e) => setPForm({ ...pForm, initialBudget: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Démarrage</label>
              <input
                type="date"
                value={pForm.startDate}
                onChange={(e) => setPForm({ ...pForm, startDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Livraison</label>
              <input
                type="date"
                value={pForm.expectedEndDate}
                onChange={(e) => setPForm({ ...pForm, expectedEndDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Responsable</label>
              <input
                type="text"
                value={pForm.managerName}
                onChange={(e) => setPForm({ ...pForm, managerName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Visuel chantier</label>
              <select
                value={pForm.photoUrl}
                onChange={(e) => setPForm({ ...pForm, photoUrl: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="/src/assets/images/project_villa_almadies_1795694530182.jpg">
                  Villa contemporaine
                </option>
                <option value="/src/assets/images/project_immeuble_plateau_1795694530540.jpg">
                  Immeuble R+4
                </option>
                <option value="/src/assets/images/project_entrepot_diamniadio_1795694532041.jpg">
                  Entrepôt industriel
                </option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowProjectModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
            >
              Créer le projet
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
