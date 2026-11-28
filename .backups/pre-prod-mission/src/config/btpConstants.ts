import type {
  AppTab,
  ConstructionType,
  DocumentCategory,
  ExpenseCategory,
  MaterialCategory,
  PartCategory,
  QualityLotType,
  UserRole,
  WorkspaceSpace,
} from '../types/btp';

export const PHASE_TEMPLATES: string[] = [
  'Préparation du terrain',
  'Terrassement',
  'Fondations',
  'Soubassement',
  'Élévation des murs',
  'Poteaux et chaînages',
  'Dalle',
  'Toiture',
  'Électricité',
  'Plomberie',
  'Enduits',
  'Carrelage',
  'Peinture',
  'Menuiserie',
  'Finitions',
  'Réception des travaux',
];

export const CONSTRUCTION_TYPES: ConstructionType[] = [
  'Villa basse',
  'Villa R+1',
  'Villa R+2',
  'Immeuble',
  'Maison individuelle',
  'Bâtiment commercial',
  'Entrepôt',
  'Extension',
  'Autre',
];

export const PART_CATEGORIES: PartCategory[] = [
  'Bâtiment principal',
  'Extérieur & Aménagement',
  'Ouvrage hydraulique',
  'Clôture & Sécurité',
  'Annexe & Dépendance',
  'Structure & Circulation',
  'Autre',
];

export const MATERIAL_CATEGORIES: MaterialCategory[] = [
  'Ciment',
  'Fer à béton',
  'Sable',
  'Gravier',
  'Parpaings',
  'Briques',
  'Carrelage',
  'Peinture',
  'Bois',
  'Tuyaux',
  'Câbles',
  'Matériel électrique',
  'Matériel de plomberie',
  'Autres',
];

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Matériaux',
  'Main-d’œuvre',
  'Transport',
  'Location matériel',
  'Sous-traitance',
  'Études & Plans',
  'Autres',
];

export const DOCUMENT_CATEGORIES: DocumentCategory[] = [
  'Plans',
  'Devis',
  'Factures',
  'Reçus',
  'Contrats',
  'Photos',
  'Vidéos',
  'Documents Word',
  'Fichiers Excel',
  'Documents administratifs',
  'Rapports',
  'Autres',
];

export const DEFAULT_MEDIA_CATEGORIES: Array<{
  slug: string;
  name: string;
  stageOrder: number;
  description: string;
}> = [
  { slug: 'avant-travaux', name: 'Avant travaux', stageOrder: 1, description: 'État initial du terrain ou du bâtiment avant démarrage' },
  { slug: 'terrassement-fondations', name: 'Terrassement & Fondations', stageOrder: 2, description: 'Fouilles, ferraillage semelles, longrines et soubassement' },
  { slug: 'gros-oeuvre', name: 'Gros œuvre', stageOrder: 3, description: 'Élévation des murs, poteaux, poutres et dalles' },
  { slug: 'second-oeuvre', name: 'Second œuvre', stageOrder: 4, description: 'Électricité, plomberie, menuiserie et enduits' },
  { slug: 'finitions', name: 'Finitions', stageOrder: 5, description: 'Carrelage, peinture, aménagements extérieurs' },
  { slug: 'anomalie', name: 'Anomalie / Réserve', stageOrder: 6, description: 'Constats techniques, infiltrations ou points à corriger' },
  { slug: 'reception', name: 'Livraison & Réception', stageOrder: 7, description: 'État final livré et levée de réserves' },
  { slug: 'vue-generale', name: 'Vue générale', stageOrder: 8, description: 'Vues d’ensemble du chantier' },
];

export const SENEGAL_REGIONS: string[] = [
  'Dakar',
  'Thiès',
  'Diourbel',
  'Saint-Louis',
  'Kaolack',
  'Ziguinchor',
  'Louga',
  'Fatick',
  'Kolda',
  'Matam',
  'Tambacounda',
  'Kaffrine',
  'Kédougou',
  'Sédhiou',
];

export interface SpaceDefinition {
  id: WorkspaceSpace;
  label: string;
  shortLabel: string;
  description: string;
  defaultRole: UserRole;
  allowedTabs: AppTab[];
}

export const WORKSPACE_SPACES: SpaceDefinition[] = [
  {
    id: 'particulier',
    label: 'Espace Particulier',
    shortLabel: 'Particulier',
    description: 'Concevez votre maison, simulez le budget et suivez vos parties et dépenses.',
    defaultRole: 'particulier',
    allowedTabs: [
      'dashboard',
      'projects',
      'architect',
      'simulator',
      'planning',
      'materials',
      'finances',
      'suppliers',
      'quality_safety',
      'reports',
      'documents',
      'geolocation',
      'maintenance',
      'nia',
      'notifications',
      'profile',
    ],
  },
  {
    id: 'entreprise',
    label: 'Espace Entreprise BTP',
    shortLabel: 'Entreprise',
    description: 'Pilotez plusieurs chantiers, plannings, qualité/sécurité, portail client et SAV.',
    defaultRole: 'admin',
    allowedTabs: [
      'dashboard',
      'projects',
      'architect',
      'simulator',
      'planning',
      'materials',
      'finances',
      'suppliers',
      'personnel',
      'quality_safety',
      'reports',
      'documents',
      'geolocation',
      'maintenance',
      'client_portal',
      'nia',
      'notifications',
      'profile',
    ],
  },
  {
    id: 'chantier',
    label: 'Gestionnaire & Chef de chantier',
    shortLabel: 'Chef de chantier',
    description: 'Planning Gantt, tâches, présences, qualité/sécurité, cartes et rapports journaliers.',
    defaultRole: 'chef_chantier',
    allowedTabs: [
      'dashboard',
      'projects',
      'planning',
      'materials',
      'personnel',
      'quality_safety',
      'reports',
      'documents',
      'geolocation',
      'maintenance',
      'nia',
      'notifications',
      'profile',
    ],
  },
  {
    id: 'comptabilite',
    label: 'Espace Comptable',
    shortLabel: 'Comptable',
    description: 'Budgets, engagements, simulateur financier, factures fournisseurs et exports.',
    defaultRole: 'comptable',
    allowedTabs: [
      'dashboard',
      'simulator',
      'finances',
      'suppliers',
      'personnel',
      'reports',
      'documents',
      'maintenance',
      'nia',
      'notifications',
      'profile',
    ],
  },
  {
    id: 'magasin',
    label: 'Espace Magasinier',
    shortLabel: 'Magasinier',
    description: 'Catalogue matériaux, calculateur de besoins, réceptions, transferts et EPI.',
    defaultRole: 'magasinier',
    allowedTabs: [
      'dashboard',
      'materials',
      'suppliers',
      'projects',
      'quality_safety',
      'geolocation',
      'reports',
      'notifications',
      'profile',
    ],
  },
  {
    id: 'client',
    label: 'Espace Client (Suivi à distance)',
    shortLabel: 'Client',
    description: 'Portail sécurisé : uniquement vos chantiers partagés, photos, rapports et paiements autorisés.',
    defaultRole: 'client',
    allowedTabs: ['client_portal', 'notifications', 'profile'],
  },
  {
    id: 'super_admin',
    label: 'Administration SaaS',
    shortLabel: 'Super Admin',
    description: 'Organisations, abonnements configurables, quotas, utilisateurs et journal d’audit.',
    defaultRole: 'super_admin',
    allowedTabs: [
      'admin',
      'dashboard',
      'projects',
      'planning',
      'finances',
      'quality_safety',
      'client_portal',
      'geolocation',
      'maintenance',
      'notifications',
      'nia',
      'profile',
    ],
  },
];

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super administrateur',
  admin: 'Administrateur',
  gestionnaire: 'Gestionnaire',
  chef_chantier: 'Chef de chantier',
  comptable: 'Comptable',
  magasinier: 'Magasinier',
  ouvrier: 'Ouvrier',
  particulier: 'Particulier propriétaire',
  client: 'Client maître d’ouvrage',
};

export function getMediaPermissions(role: UserRole): {
  canUpload: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canViewPrivate: boolean;
} {
  switch (role) {
    case 'super_admin':
    case 'admin':
    case 'particulier':
    case 'gestionnaire':
      return { canUpload: true, canEdit: true, canDelete: true, canViewPrivate: true };
    case 'chef_chantier':
      return { canUpload: true, canEdit: true, canDelete: false, canViewPrivate: true };
    case 'comptable':
      return { canUpload: true, canEdit: false, canDelete: false, canViewPrivate: true };
    case 'magasinier':
    case 'ouvrier':
      return { canUpload: true, canEdit: false, canDelete: false, canViewPrivate: false };
    case 'client':
      return { canUpload: false, canEdit: false, canDelete: false, canViewPrivate: false };
  }
}

export function canApproveProjectChanges(role: UserRole): boolean {
  return (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'particulier' ||
    role === 'gestionnaire'
  );
}

export const QUALITY_LOT_TEMPLATES: Record<
  QualityLotType,
  { structuralRequiresEngineer: boolean; checks: string[] }
> = {
  Terrassement: {
    structuralRequiresEngineer: true,
    checks: [
      'Implantation conforme aux bornes et reculs réglementaires',
      'Absence d’eau stagnante ou purge réalisée en fond de fouille',
      'Cotes d’excavation et compactage vérifiés',
    ],
  },
  Fondations: {
    structuralRequiresEngineer: true,
    checks: [
      'Béton de propreté coulé sur fond sain (épaisseur >= 5 cm)',
      'Section, enrobage et ligatures des aciers conformes au plan',
      'Dosage béton et vibration maîtrisés au coulage',
    ],
  },
  Soubassement: {
    structuralRequiresEngineer: true,
    checks: [
      'Chaînage bas et longrines conformes',
      'Arase étanche / film anti-remontées capillaires posé',
      'Remblaiement compacté par couches successives',
    ],
  },
  'Élévation des murs': {
    structuralRequiresEngineer: false,
    checks: [
      'Aplomb, alignement et horizontalité des assises contrôlés',
      'Joints verticaux et horizontaux correctement garnis au mortier',
      'Harpage d’angle et réservations ouvertures respectés',
    ],
  },
  'Poteaux et poutres': {
    structuralRequiresEngineer: true,
    checks: [
      'Étaiement et verticalité des coffrages vérifiés avant coulage',
      'Recouvrements et cadres d’armatures conformes',
      'Cale à béton assurant l’enrobage réglementaire',
    ],
  },
  Dalles: {
    structuralRequiresEngineer: true,
    checks: [
      'Étaiement homogène avec contre-flèche éventuelle',
      'Nappes de treillis / aciers négatifs et réservations vérifiés',
      'Cure du béton (arrosage) planifiée après coulage',
    ],
  },
  Toiture: {
    structuralRequiresEngineer: false,
    checks: [
      'Pente d’écoulement et étanchéité des points singuliers',
      'Fixation charpente / couverture résistante au vent',
      'Évacuation des eaux pluviales (gouttières / descentes) testée',
    ],
  },
  Électricité: {
    structuralRequiresEngineer: false,
    checks: [
      'Mise à la terre mesurée et disjoncteur différentiel 30 mA installé',
      'Section des câbles adaptée et repérage des circuits au tableau',
      'Test de continuité et d’isolement avant fermeture des saignées',
    ],
  },
  Plomberie: {
    structuralRequiresEngineer: false,
    checks: [
      'Test de mise en pression des conduites sans fuite avant rebouchage',
      'Pentes d’évacuation EU/EV respectées avec regards de visite',
      'Vannes d’arrêt accessibles et repérées par zone',
    ],
  },
  Carrelage: {
    structuralRequiresEngineer: false,
    checks: [
      'Planéité du support / chape et double encollage grand format',
      'Alignement des joints et pente vers siphons dans pièces humides',
      'Absence de son creux après prise',
    ],
  },
  Peinture: {
    structuralRequiresEngineer: false,
    checks: [
      'Préparation support (ponçage, enduit, impression) achevée',
      'Uniformité des couches sans coulures ni reprises visibles',
      'Protection des menuiseries et appareillages respectée',
    ],
  },
  Menuiserie: {
    structuralRequiresEngineer: false,
    checks: [
      'Équerrage, aplomb et étanchéité périphérique des dormants',
      'Fermeture fluide des ouvrants, serrures et quincaillerie',
      'Vitrerie conforme et joints silicone propres',
    ],
  },
  Finitions: {
    structuralRequiresEngineer: false,
    checks: [
      'Nettoyage complet de fin de chantier effectué',
      'Test final des équipements (éclairage, eau, climatisation)',
      'Liste des réserves levée avec le maître d’ouvrage',
    ],
  },
};

export const SENEGAL_REGION_COEFFICIENTS: Record<
  string,
  { factor: number; transportHint: string }
> = {
  Dakar: { factor: 1.0, transportHint: 'Proximité cimenteries & dépôts centraux (base 1,00)' },
  Thiès: { factor: 1.02, transportHint: 'Axe Dakar-Thiès fluide, léger surcoût transport second œuvre (+2%)' },
  Diourbel: { factor: 1.05, transportHint: 'Acheminement matériaux spécifiques (+5%)' },
  'Saint-Louis': { factor: 1.08, transportHint: 'Distance nord et granulats (+8%)' },
  Kaolack: { factor: 1.07, transportHint: 'Logistique centre (+7%)' },
  Louga: { factor: 1.07, transportHint: 'Logistique nord-centre (+7%)' },
  Fatick: { factor: 1.06, transportHint: 'Logistique centre-ouest (+6%)' },
  Ziguinchor: { factor: 1.14, transportHint: 'Fret Casamance / traversée (+14%)' },
  Kolda: { factor: 1.15, transportHint: 'Distance sud-est (+15%)' },
  Sédhiou: { factor: 1.15, transportHint: 'Fret Casamance (+15%)' },
  Tambacounda: { factor: 1.16, transportHint: 'Longue distance Sénégal oriental (+16%)' },
  Matam: { factor: 1.16, transportHint: 'Longue distance vallée (+16%)' },
  Kaffrine: { factor: 1.09, transportHint: 'Logistique centre-est (+9%)' },
  Kédougou: { factor: 1.2, transportHint: 'Distance extrême sud-est & acheminement (+20%)' },
};
