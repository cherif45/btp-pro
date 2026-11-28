/**
 * Mapping des 35 tables PostgreSQL + 2 buckets Storage implémentés dans
 * `supabase/migrations/202611280001..0004.sql` (RLS multi-tenant + RPC atomiques + collaborations & quotas).
 * La connexion en ligne s'active automatiquement dès configuration de VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY.
 */
export const SUPABASE_TABLES_MAPPING = [
  { table: 'organizations', description: 'Tenants (Particuliers & Entreprises BTP), plan_id, statut' },
  { table: 'profiles', description: 'Utilisateurs liés à auth.users, organization_id, role RBAC' },
  { table: 'saas_plans', description: 'Plans tarifaires configurables (quotas projets, chantiers, stockage, NIA)' },
  { table: 'subscriptions', description: 'Abonnements actifs par organisation, usage NIA/stockage et surcharges quotas' },
  { table: 'project_members', description: 'Affectations explicites collaborateurs/clients par projet' },
  { table: 'invitations', description: 'Invitations collaborateurs/clients avec jeton SHA-256 à usage unique et expiration' },
  { table: 'projects', description: 'Projets immobiliers et chantiers BTP (budget initial, surfaces, dates)' },
  { table: 'construction_parts', description: 'Parties libres et personnalisables d’un projet avec pondération explicite' },
  { table: 'phases', description: 'Phases de construction rattachées à une partie' },
  { table: 'tasks', description: 'Tâches quantifiables (quantité prévue/réalisée, statut, priorité)' },
  { table: 'materials_catalog', description: 'Catalogue matériaux standard et personnalisés par organisation' },
  { table: 'depots', description: 'Dépôts et magasins multi-sites' },
  { table: 'part_material_requirements', description: 'Besoins en matériaux par partie' },
  { table: 'stock_movements', description: 'Journal immuable des mouvements (entrée, sortie, utilisation, transfert, perte)' },
  { table: 'expenses', description: 'Dépenses, engagements, factures et paiements avec traçabilité anti-doublon' },
  { table: 'suppliers', description: 'Fournisseurs et historique' },
  { table: 'purchase_orders', description: 'Commandes fournisseurs et statuts de livraison' },
  { table: 'workers', description: 'Personnel chantier, taux journaliers, avances' },
  { table: 'attendances', description: 'Pointages journaliers des présences' },
  { table: 'daily_reports', description: 'Rapports journaliers de chantier' },
  { table: 'media_categories', description: 'Catégories de suivi photo (organization_id, stage_order, is_system)' },
  { table: 'project_media', description: 'Galerie & journal photo/vidéo (organization_id, project_id, part_id, phase_id, task_id, category_id, is_private, bucket btp-site-photos)' },
  { table: 'project_documents', description: 'Espace documentaire complet (plans, devis, factures, reçus, PDF, Word, Excel, vidéos) rattaché à organization_id/project_id/part_id/phase_id/task_id' },
  { table: 'notifications', description: 'Centre d’alertes métier' },
  { table: 'audit_logs', description: 'Journal d’audit multi-tenant' },
  { table: 'project_change_requests', description: 'Demandes de modifications/variantes de chantier, impacts budget/délais et historique immuable des versions' },
  { table: 'architectural_designs', description: 'Briefs terrain, besoins pièces et propositions architecturales 2D NIA Architecte par organisation' },
  { table: 'budget_simulations', description: 'Simulations budgétaires avant construction (3 scénarios, hypothèses et conversion projet)' },
  { table: 'quality_checks', description: 'Contrôles qualité par lot technique avec réserves, photos justificatives et validation ingénieur' },
  { table: 'safety_incidents', description: 'Registre sécurité chantier (incidents, accidents, risques, actions correctives)' },
  { table: 'ppe_assignments', description: 'Suivi et attribution des Équipements de Protection Individuelle (EPI) aux travailleurs' },
  { table: 'client_portal_configs', description: 'Permissions granulaires d’accès à distance client par projet (RLS strict)' },
  { table: 'client_observations', description: 'Observations, questions et validations horodatées du client sur les chantiers partagés' },
  { table: 'maintenance_equipments', description: 'Fiches équipements post-livraison, garanties et échéances d’entretien préventif' },
  { table: 'maintenance_interventions', description: 'Historique des interventions, réparations et coûts de maintenance après construction' },
] as const;

export const SUPABASE_STORAGE_BUCKETS = [
  {
    name: 'btp-documents',
    visibility: 'private (RLS strict par organization_id & rôle, URLs signées)',
    purpose: 'Plans architecturaux (PDF/DWG/DXF), devis, factures, reçus, Word, Excel, contrats',
  },
  {
    name: 'btp-site-photos',
    visibility: 'private (RLS par organization_id, is_private, URLs signées à durée limitée)',
    purpose: 'Galerie photographique chantier, journal chronologique, avant/après et vidéos terrain',
  },
] as const;
