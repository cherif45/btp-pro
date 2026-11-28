export type TenantType = 'particulier' | 'entreprise';

export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'gestionnaire'
  | 'chef_chantier'
  | 'comptable'
  | 'magasinier'
  | 'ouvrier'
  | 'particulier'
  | 'client';

export type WorkspaceSpace =
  | 'particulier'
  | 'entreprise'
  | 'chantier'
  | 'comptabilite'
  | 'magasin'
  | 'client'
  | 'super_admin';

export interface SaasPlan {
  id: string;
  name: 'Gratuit' | 'Starter' | 'Professionnel' | 'Entreprise';
  targetAudience: string;
  monthlyPriceXOF: number;
  maxProjects: number;
  maxSites: number;
  maxUsers: number;
  maxStorageMB: number;
  maxNiaMessages: number;
  features: string[];
  isActive: boolean;
}

export interface Organization {
  id: string;
  name: string;
  type: TenantType;
  planId: string;
  status: 'active' | 'suspended';
  country: string;
  currency: 'XOF';
  timezone: 'Africa/Dakar';
  createdAt: string;
}

export interface UserAccount {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  avatarUrl?: string;
  status: 'active' | 'suspended';
}

export type ConstructionType =
  | 'Villa basse'
  | 'Villa R+1'
  | 'Villa R+2'
  | 'Immeuble'
  | 'Maison individuelle'
  | 'Bâtiment commercial'
  | 'Entrepôt'
  | 'Extension'
  | 'Autre';

export type ProjectStatus = 'en_cours' | 'termine' | 'en_retard' | 'planifie';

export interface GeoCoordinates {
  lat: number;
  lng: number;
  source: 'manual' | 'gps' | 'verified_site';
  updatedAt: string;
  note?: string;
}

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  type: ConstructionType;
  description: string;
  address: string;
  region: string;
  city: string;
  district: string;
  landArea: number;
  builtArea: number;
  floors: number;
  rooms: number;
  initialBudget: number;
  startDate: string;
  expectedEndDate: string;
  managerName: string;
  photoUrl: string;
  status: ProjectStatus;
  geo?: GeoCoordinates;
}

export type PartCategory =
  | 'Bâtiment principal'
  | 'Extérieur & Aménagement'
  | 'Ouvrage hydraulique'
  | 'Clôture & Sécurité'
  | 'Annexe & Dépendance'
  | 'Structure & Circulation'
  | 'Autre';

export interface ConstructionPart {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  category: PartCategory | string;
  description: string;
  dimensions?: string;
  plannedBudget: number;
  weight: number; // Explicit configurable weight for project aggregation
  startDate: string;
  endDate: string;
  managerName: string;
  photoUrl?: string;
  archived: boolean;
}

export interface Phase {
  id: string;
  organizationId: string;
  projectId: string;
  partId: string;
  name: string;
  order: number;
  plannedBudget: number;
  startDate: string;
  endDate: string;
  isTemplate: boolean;
}

export type TaskStatus = 'a_faire' | 'en_cours' | 'en_attente' | 'bloque' | 'termine';
export type TaskPriority = 'basse' | 'normale' | 'haute' | 'urgente';

export interface Task {
  id: string;
  organizationId: string;
  projectId: string;
  partId: string;
  phaseId: string;
  name: string;
  description: string;
  plannedQty: number;
  realizedQty: number;
  unit: string;
  plannedBudget: number;
  actualCost: number;
  startDate: string;
  endDate: string;
  actualStartDate?: string;
  actualEndDate?: string;
  dependsOnTaskIds?: string[];
  assigneeName: string;
  priority: TaskPriority;
  status: TaskStatus;
  photoUrl?: string;
}

export type MaterialCategory =
  | 'Ciment'
  | 'Fer à béton'
  | 'Sable'
  | 'Gravier'
  | 'Parpaings'
  | 'Briques'
  | 'Carrelage'
  | 'Peinture'
  | 'Bois'
  | 'Tuyaux'
  | 'Câbles'
  | 'Matériel électrique'
  | 'Matériel de plomberie'
  | 'Autres';

export interface MaterialCatalogItem {
  id: string;
  organizationId: string;
  name: string;
  category: MaterialCategory;
  unit: string;
  description: string;
  estimatedUnitPrice: number;
  minStockThreshold: number;
  isCustom: boolean;
}

export interface Depot {
  id: string;
  organizationId: string;
  name: string;
  location: string;
  managerName: string;
  geo?: GeoCoordinates;
}

export interface PartMaterialRequirement {
  id: string;
  organizationId: string;
  projectId: string;
  partId: string;
  materialId: string;
  depotId: string;
  plannedQty: number;
  orderedQty: number;
  receivedQty: number;
  usedQty: number;
  lostQty: number;
  estimatedUnitPrice: number;
  actualTotalCost: number;
}

export type StockMovementType =
  | 'entree'
  | 'sortie'
  | 'utilisation'
  | 'retour'
  | 'perte'
  | 'transfert'
  | 'correction';

export interface StockMovement {
  id: string;
  organizationId: string;
  projectId: string;
  partId?: string;
  depotId: string;
  targetDepotId?: string;
  materialId: string;
  type: StockMovementType;
  quantity: number;
  date: string;
  userName: string;
  reason: string;
  reference: string;
}

export type ExpenseCategory =
  | 'Matériaux'
  | 'Main-d’œuvre'
  | 'Transport'
  | 'Location matériel'
  | 'Sous-traitance'
  | 'Études & Plans'
  | 'Autres';

export type ExpenseStage =
  | 'previsionnel'
  | 'engagement'
  | 'facture_recue'
  | 'paiement_effectue';

export type ExpenseStatus = 'en_attente' | 'validee' | 'payee' | 'annulee';

export type PaymentMethod =
  | 'Espèces'
  | 'Virement bancaire'
  | 'Wave'
  | 'Orange Money'
  | 'Chèque';

export interface Expense {
  id: string;
  organizationId: string;
  projectId: string;
  partId: string;
  phaseId?: string;
  supplierId?: string;
  label: string;
  category: ExpenseCategory;
  stage: ExpenseStage;
  amount: number;
  paidAmount: number;
  date: string;
  paymentMethod: PaymentMethod;
  receiptRef: string;
  authorName: string;
  status: ExpenseStatus;
  cancelledReason?: string;
}

export interface Supplier {
  id: string;
  organizationId: string;
  name: string;
  phone: string;
  address: string;
  email: string;
  products: string[];
  rating: number;
}

export type OrderStatus =
  | 'brouillon'
  | 'validee'
  | 'envoyee'
  | 'livraison_partielle'
  | 'livree'
  | 'annulee';

export interface PurchaseOrderItem {
  materialId: string;
  materialName: string;
  unit: string;
  quantity: number;
  deliveredQty: number;
  unitPrice: number;
}

export interface PurchaseOrder {
  id: string;
  organizationId: string;
  projectId: string;
  partId: string;
  supplierId: string;
  reference: string;
  date: string;
  expectedDeliveryDate: string;
  status: OrderStatus;
  items: PurchaseOrderItem[];
  totalAmount: number;
}

export interface Worker {
  id: string;
  organizationId: string;
  name: string;
  role: 'Ouvrier' | 'Maçon' | 'Ferrailleur' | 'Électricien' | 'Plombier' | 'Chef de chantier' | 'Conducteur travaux';
  phone: string;
  dailyRate: number;
  assignedPartIds: string[];
  advancesTotal: number;
  paidTotal: number;
  status: 'actif' | 'inactif';
}

export interface AttendanceRecord {
  id: string;
  organizationId: string;
  workerId: string;
  projectId: string;
  partId: string;
  date: string;
  status: 'present' | 'absent' | 'demi_journee';
  note?: string;
}

export interface DailyReport {
  id: string;
  organizationId: string;
  projectId: string;
  partId: string;
  date: string;
  authorName: string;
  workDone: string;
  quantitiesSummary: string;
  materialsUsedSummary: string;
  workersCount: number;
  issues: string;
  delays: string;
  observations: string;
  photoUrl?: string;
}

export type DocumentCategory =
  | 'Plans'
  | 'Devis'
  | 'Factures'
  | 'Reçus'
  | 'Contrats'
  | 'Photos'
  | 'Vidéos'
  | 'Documents Word'
  | 'Fichiers Excel'
  | 'Documents administratifs'
  | 'Rapports'
  | 'Autres';

export type ProjectDocumentKind =
  | 'photo'
  | 'video'
  | 'pdf'
  | 'plan'
  | 'devis'
  | 'facture'
  | 'recu'
  | 'word'
  | 'excel'
  | 'autre';

export interface MediaCategoryItem {
  id: string;
  organizationId: string;
  name: string;
  stageOrder: number;
  description: string;
  isSystem: boolean;
}

export interface ProjectMediaItem {
  id: string;
  organizationId: string;
  projectId: string;
  partId?: string;
  phaseId?: string;
  taskId?: string;
  categoryId: string;
  title: string;
  description: string;
  workDoneSummary?: string;
  capturedAt: string;
  mediaType: 'photo' | 'video';
  fileName: string;
  mimeType: string;
  fileSizeKB: number;
  storageBucket: 'btp-site-photos';
  storagePath: string;
  prototypeFileId?: string;
  previewUrl?: string;
  isPrivate: boolean;
  uploadedBy: string;
  uploadedByRole: UserRole;
  createdAt: string;
}

export interface DocumentItem {
  id: string;
  organizationId: string;
  projectId?: string;
  partId?: string;
  phaseId?: string;
  taskId?: string;
  expenseId?: string;
  supplierId?: string;
  title: string;
  description?: string;
  category: DocumentCategory;
  documentKind?: ProjectDocumentKind;
  fileName: string;
  mimeType?: string;
  fileSizeKB: number;
  uploadedAt: string;
  uploadedBy: string;
  uploadedByRole?: UserRole;
  storageBucket?: 'btp-documents' | 'btp-site-photos';
  storagePath: string;
  prototypeFileId?: string;
  previewUrl?: string;
  isPrivate?: boolean;
}

export type NotificationType =
  | 'stock_faible'
  | 'budget_depasse'
  | 'chantier_retard'
  | 'tache_bloquee'
  | 'facture_impayee'
  | 'paiement_a_effectuer'
  | 'livraison_attendue'
  | 'echeance_proche'
  | 'rapport_manquant'
  | 'securite_incident'
  | 'qualite_reserve'
  | 'maintenance_echeance'
  | 'client_observation'
  | 'modification_chantier';

export type NotificationLevel = 'info' | 'attention' | 'urgent';

export interface NotificationItem {
  id: string;
  organizationId: string;
  type: NotificationType;
  level: NotificationLevel;
  title: string;
  message: string;
  date: string;
  read: boolean;
  linkTab?: AppTab;
  projectId?: string;
}

export interface AuditLog {
  id: string;
  organizationId: string;
  actorName: string;
  action: string;
  entity: string;
  details: string;
  timestamp: string;
}

// --- MODULES AVANCÉS (PROMPT 3) ---

export type ChangeRequestStatus =
  | 'proposee'
  | 'en_etude'
  | 'approuvee'
  | 'refusee'
  | 'realisee';

export interface ChangeRequestHistoryEntry {
  id: string;
  date: string;
  actorName: string;
  fromStatus: ChangeRequestStatus | 'creation';
  toStatus: ChangeRequestStatus;
  note: string;
}

export interface ProjectChangeRequest {
  id: string;
  organizationId: string;
  projectId: string;
  partId?: string;
  title: string;
  description: string;
  category:
    | 'Ajout de pièce'
    | 'Modification terrasse/extérieur'
    | 'Agrandissement'
    | 'Ajout d’étage'
    | 'Changement de matériaux'
    | 'Niveau de finition'
    | 'Ajout / Suppression de partie';
  requestDate: string;
  authorName: string;
  justification: string;
  initialPartBudget: number;
  estimatedCostDelta: number; // positive = surcoût, negative = économie
  estimatedDaysDelta: number;
  materialsImpactSummary: string;
  relatedDocumentIds?: string[];
  relatedMediaIds?: string[];
  status: ChangeRequestStatus;
  versionNumber: number;
  versionHistory: ChangeRequestHistoryEntry[];
  niaImpactNote?: string;
  appliedToProject?: boolean;
}

export type ArchitecturalConceptType =
  | 'compacte'
  | 'cour_interieure'
  | 'jardin'
  | 'terrasse'
  | 'evolutive'
  | 'petite_parcelle';

export type PlotShape = 'rectangulaire' | 'carree' | 'trapezoidale' | 'angle' | 'irreguliere';
export type CardinalOrientation = 'Nord' | 'Sud' | 'Est' | 'Ouest' | 'Nord-Est' | 'Nord-Ouest' | 'Sud-Est' | 'Sud-Ouest';

export interface CustomNeedRoom {
  id: string;
  name: string;
  areaSqm: number;
  floorLevel: number;
}

export interface ArchitecturalBrief {
  title: string;
  landAreaSqm: number;
  landLengthM: number;
  landWidthM: number;
  plotShape: PlotShape;
  region: string;
  city: string;
  orientation: CardinalOrientation;
  roadAccessSide: CardinalOrientation;
  accessibleFacades: 1 | 2 | 3 | 4;
  slopePercent: number;
  adjoiningConstraints: string;
  setbackFrontM: number;
  setbackSideM: number;
  setbackBackM: number;
  floors: number;
  availableBudgetXOF: number;
  bedrooms: number;
  bathrooms: number;
  hasLivingDining: boolean;
  hasKitchen: boolean;
  garageSpaces: number;
  terraceAreaSqm: number;
  hasGardenOrCourtyard: boolean;
  hasPool: boolean;
  hasLaundry: boolean;
  hasOutbuilding: boolean;
  hasStairs: boolean;
  storageRooms: number;
  customRooms: CustomNeedRoom[];
}

export interface ArchitecturalRoomPlan {
  id: string;
  name: string;
  zone: 'jour' | 'nuit' | 'service' | 'circulation' | 'exterieur';
  floor: number;
  widthM: number;
  depthM: number;
  areaSqm: number;
  xM: number;
  yM: number;
  doorsCount: number;
  windowsCount: number;
  furnitureHint: string;
}

export interface ArchitecturalProposal {
  id: string;
  concept: ArchitecturalConceptType;
  label: string;
  summary: string;
  footprintAreaSqm: number;
  totalBuiltAreaSqm: number;
  circulationAreaSqm: number;
  remainingOutdoorAreaSqm: number;
  roomsCount: number;
  ventilationScore: number; // 1..10
  daylightScore: number; // 1..10
  spaceOptimizationScore: number; // 1..10
  extensibilityNote: string;
  indicativeCostXOF: number;
  bioclimaticRecommendations: string[];
  warnings: string[];
  rooms: ArchitecturalRoomPlan[];
}

export interface ArchitecturalDesignRecord {
  id: string;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
  authorName: string;
  brief: ArchitecturalBrief;
  proposals: ArchitecturalProposal[];
  selectedConcept: ArchitecturalConceptType;
  aiArchitecturalNotes?: string;
  convertedProjectId?: string;
}

export type FinishTier = 'economique' | 'standard' | 'haut_de_gamme';

export interface BudgetSimulationLine {
  lot:
    | 'Gros œuvre'
    | 'Second œuvre'
    | 'Finitions'
    | 'Électricité'
    | 'Plomberie'
    | 'Menuiserie'
    | 'Main-d’œuvre'
    | 'Transport'
    | 'Imprévus';
  amountXOF: number;
  sharePercent: number;
}

export interface BudgetScenarioResult {
  tier: FinishTier;
  label: string;
  unitCostPerSqmXOF: number;
  lines: BudgetSimulationLine[];
  totalEstimatedXOF: number;
  budgetGapXOF: number; // maxBudget - totalEstimated
}

export interface BudgetSimulationRecord {
  id: string;
  organizationId: string;
  title: string;
  createdAt: string;
  landAreaSqm: number;
  builtAreaSqm: number;
  floors: number;
  buildingType: ConstructionType;
  roomsCount: number;
  region: string;
  maxBudgetXOF: number;
  selectedTier: FinishTier;
  totalEstimatedXOF: number;
  convertedProjectId?: string;
}

export type QualityLotType =
  | 'Terrassement'
  | 'Fondations'
  | 'Soubassement'
  | 'Élévation des murs'
  | 'Poteaux et poutres'
  | 'Dalles'
  | 'Toiture'
  | 'Électricité'
  | 'Plomberie'
  | 'Carrelage'
  | 'Peinture'
  | 'Menuiserie'
  | 'Finitions';

export type QualityCheckStatus = 'conforme' | 'non_conforme' | 'a_verifier';

export interface QualityChecklistItem {
  id: string;
  label: string;
  result: QualityCheckStatus;
  comment: string;
}

export interface QualityValidationEntry {
  id: string;
  date: string;
  actorName: string;
  status: QualityCheckStatus;
  note: string;
}

export interface QualityCheckRecord {
  id: string;
  organizationId: string;
  projectId: string;
  partId?: string;
  phaseId?: string;
  taskId?: string;
  lot: QualityLotType;
  date: string;
  inspectorName: string;
  overallStatus: QualityCheckStatus;
  items: QualityChecklistItem[];
  reserves: string;
  correctiveAction: string;
  structuralRequiresEngineer: boolean;
  engineerValidatedBy?: string;
  photoUrls?: string[];
  validationHistory: QualityValidationEntry[];
}

export interface SafetyIncidentRecord {
  id: string;
  organizationId: string;
  projectId: string;
  partId?: string;
  date: string;
  location: string;
  type: 'incident' | 'accident' | 'risque_signale' | 'controle_securite';
  severity: 'mineur' | 'modere' | 'grave';
  status: 'ouvert' | 'en_cours' | 'cloture';
  description: string;
  personsInvolved: string;
  correctiveAction: string;
  reportedBy: string;
  photoUrls?: string[];
}

export interface PpeAssignmentRecord {
  id: string;
  organizationId: string;
  projectId?: string;
  workerId: string;
  workerName: string;
  equipmentName: string;
  quantity: number;
  assignedDate: string;
  renewalDate: string;
  condition: 'bon' | 'a_remplacer' | 'perdu';
}

export interface ClientPortalConfig {
  id: string;
  organizationId: string;
  projectId: string;
  clientName: string;
  clientEmail: string;
  enabled: boolean;
  allowProgress: boolean;
  allowMedia: boolean;
  allowDailyReports: boolean;
  allowSchedule: boolean;
  allowAuthorizedExpenses: boolean;
  allowDocuments: boolean;
  allowObservations: boolean;
  updatedAt: string;
}

export interface ClientObservation {
  id: string;
  organizationId: string;
  projectId: string;
  authorName: string;
  authorRole: UserRole;
  category: 'question' | 'observation' | 'validation';
  message: string;
  createdAt: string;
}

export interface MaintenanceEquipment {
  id: string;
  organizationId: string;
  projectId: string;
  partId?: string;
  name: string;
  category: string;
  brandModel: string;
  installedAt: string;
  warrantyEndDate: string;
  nextMaintenanceDate: string;
  maintenanceFrequencyMonths: number;
  providerName: string;
  providerPhone: string;
  status: 'actif' | 'a_reviser' | 'hors_service';
  notes: string;
  photoUrls?: string[];
}

export interface MaintenanceIntervention {
  id: string;
  organizationId: string;
  projectId: string;
  equipmentId?: string;
  title: string;
  type: 'preventif' | 'reparation' | 'garantie';
  date: string;
  providerName: string;
  costXOF: number;
  status: 'planifiee' | 'realisee';
  notes: string;
}

export type AppTab =
  | 'dashboard'
  | 'projects'
  | 'architect'
  | 'planning'
  | 'simulator'
  | 'materials'
  | 'finances'
  | 'suppliers'
  | 'personnel'
  | 'quality_safety'
  | 'reports'
  | 'documents'
  | 'geolocation'
  | 'maintenance'
  | 'client_portal'
  | 'nia'
  | 'notifications'
  | 'admin'
  | 'profile';

export interface OrgSubscription {
  id: string;
  organizationId: string;
  planId: string;
  status: 'active' | 'trialing' | 'past_due' | 'suspended';
  billingCycle: 'monthly' | 'annual';
  customMaxProjects?: number;
  customMaxSites?: number;
  customMaxUsers?: number;
  customMaxStorageMB?: number;
  customMaxNiaMessages?: number;
  niaMessagesUsed: number;
  storageUsedMB: number;
  periodStart: string;
  periodEnd: string;
  updatedAt: string;
}

export interface ProjectMember {
  id: string;
  organizationId: string;
  projectId: string;
  userId: string;
  roleOverride?: UserRole;
  canViewFinances?: boolean;
  canEdit?: boolean;
  createdAt: string;
}

export interface OrgInvitation {
  id: string;
  organizationId: string;
  email: string;
  fullName?: string;
  role: Exclude<UserRole, 'super_admin'>;
  projectIds: string[];
  invitedBy: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  acceptedAt?: string;
  revokedAt?: string;
  createdAt: string;
}

export interface BtpAppState {
  organizations: Organization[];
  users: UserAccount[];
  plans: SaasPlan[];
  subscriptions: OrgSubscription[];
  projectMembers: ProjectMember[];
  invitations: OrgInvitation[];
  projects: Project[];
  parts: ConstructionPart[];
  phases: Phase[];
  tasks: Task[];
  materialsCatalog: MaterialCatalogItem[];
  depots: Depot[];
  requirements: PartMaterialRequirement[];
  stockMovements: StockMovement[];
  expenses: Expense[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  workers: Worker[];
  attendances: AttendanceRecord[];
  dailyReports: DailyReport[];
  mediaCategories: MediaCategoryItem[];
  projectMedia: ProjectMediaItem[];
  documents: DocumentItem[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  changeRequests: ProjectChangeRequest[];
  architecturalDesigns: ArchitecturalDesignRecord[];
  budgetSimulations: BudgetSimulationRecord[];
  qualityChecks: QualityCheckRecord[];
  safetyIncidents: SafetyIncidentRecord[];
  ppeAssignments: PpeAssignmentRecord[];
  clientPortalConfigs: ClientPortalConfig[];
  clientObservations: ClientObservation[];
  maintenanceEquipments: MaintenanceEquipment[];
  maintenanceInterventions: MaintenanceIntervention[];
}
