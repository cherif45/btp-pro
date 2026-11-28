-- ============================================================================
-- BTP PRO — Migration 001 : Schéma PostgreSQL complet (32 tables métier + FK + Index)
-- Devise cible : XOF (FCFA) | Fuseau : Africa/Dakar
-- Idempotent : peut être rejoué sans casser les tables existantes.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Fonction utilitaire générique de mise à jour de timestamp
CREATE OR REPLACE FUNCTION public.btp_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

-- 1. Plans tarifaires SaaS
CREATE TABLE IF NOT EXISTS public.saas_plans (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE CHECK (name IN ('Gratuit', 'Starter', 'Professionnel', 'Entreprise')),
  target_audience text NOT NULL DEFAULT '',
  monthly_price_xof numeric(14, 2) NOT NULL DEFAULT 0 CHECK (monthly_price_xof >= 0),
  max_projects integer NOT NULL DEFAULT 1 CHECK (max_projects >= 1),
  max_sites integer NOT NULL DEFAULT 1 CHECK (max_sites >= 1),
  max_users integer NOT NULL DEFAULT 2 CHECK (max_users >= 1),
  max_storage_mb integer NOT NULL DEFAULT 250 CHECK (max_storage_mb >= 50),
  max_nia_messages integer NOT NULL DEFAULT 30 CHECK (max_nia_messages >= 0),
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- 2. Organisations / Tenants
CREATE TABLE IF NOT EXISTS public.organizations (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  type text NOT NULL CHECK (type IN ('particulier', 'entreprise')),
  plan_id text NOT NULL REFERENCES public.saas_plans(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  country text NOT NULL DEFAULT 'Sénégal',
  currency text NOT NULL DEFAULT 'XOF' CHECK (currency = 'XOF'),
  timezone text NOT NULL DEFAULT 'Africa/Dakar',
  created_at text NOT NULL DEFAULT to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD'),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_organizations_plan ON public.organizations(plan_id);
CREATE INDEX IF NOT EXISTS idx_organizations_status ON public.organizations(status);

-- 3. Profils utilisateurs liés à auth.users + organisation + rôle RBAC
CREATE TABLE IF NOT EXISTS public.profiles (
  id text PRIMARY KEY,
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON UPDATE CASCADE ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  email text NOT NULL UNIQUE,
  phone text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (
    role IN (
      'super_admin',
      'admin',
      'gestionnaire',
      'chef_chantier',
      'comptable',
      'magasinier',
      'ouvrier',
      'particulier',
      'client'
    )
  ),
  avatar_url text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_profiles_org_role ON public.profiles(organization_id, role);
CREATE INDEX IF NOT EXISTS idx_profiles_auth_user ON public.profiles(auth_user_id);

-- 4. Projets & Chantiers
CREATE TABLE IF NOT EXISTS public.projects (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  type text NOT NULL,
  description text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  region text NOT NULL DEFAULT 'Dakar',
  city text NOT NULL DEFAULT 'Dakar',
  district text NOT NULL DEFAULT '',
  land_area numeric(12, 2) NOT NULL DEFAULT 0 CHECK (land_area >= 0),
  built_area numeric(12, 2) NOT NULL DEFAULT 0 CHECK (built_area >= 0),
  floors integer NOT NULL DEFAULT 1 CHECK (floors >= 1),
  rooms integer NOT NULL DEFAULT 1 CHECK (rooms >= 0),
  initial_budget numeric(16, 2) NOT NULL DEFAULT 0 CHECK (initial_budget >= 0),
  start_date text NOT NULL,
  expected_end_date text NOT NULL,
  manager_name text NOT NULL DEFAULT '',
  photo_url text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('en_cours', 'termine', 'en_retard', 'planifie')),
  geo jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_projects_org_status ON public.projects(organization_id, status);

-- 5. Parties de construction
CREATE TABLE IF NOT EXISTS public.construction_parts (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL,
  description text NOT NULL DEFAULT '',
  dimensions text,
  planned_budget numeric(16, 2) NOT NULL DEFAULT 0 CHECK (planned_budget >= 0),
  weight numeric(6, 2) NOT NULL DEFAULT 1 CHECK (weight >= 0),
  start_date text NOT NULL,
  end_date text NOT NULL,
  manager_name text NOT NULL DEFAULT '',
  photo_url text,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_parts_org_project ON public.construction_parts(organization_id, project_id, archived);

-- 6. Phases de construction
CREATE TABLE IF NOT EXISTS public.phases (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text NOT NULL REFERENCES public.construction_parts(id) ON DELETE CASCADE,
  name text NOT NULL,
  phase_order integer NOT NULL DEFAULT 1,
  planned_budget numeric(16, 2) NOT NULL DEFAULT 0 CHECK (planned_budget >= 0),
  start_date text NOT NULL,
  end_date text NOT NULL,
  is_template boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_phases_org_part ON public.phases(organization_id, project_id, part_id, phase_order);

-- 7. Tâches quantifiables
CREATE TABLE IF NOT EXISTS public.tasks (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text NOT NULL REFERENCES public.construction_parts(id) ON DELETE CASCADE,
  phase_id text NOT NULL REFERENCES public.phases(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  planned_qty numeric(14, 2) NOT NULL DEFAULT 0 CHECK (planned_qty >= 0),
  realized_qty numeric(14, 2) NOT NULL DEFAULT 0 CHECK (realized_qty >= 0),
  unit text NOT NULL DEFAULT 'u',
  planned_budget numeric(16, 2) NOT NULL DEFAULT 0 CHECK (planned_budget >= 0),
  actual_cost numeric(16, 2) NOT NULL DEFAULT 0 CHECK (actual_cost >= 0),
  start_date text NOT NULL,
  end_date text NOT NULL,
  actual_start_date text,
  actual_end_date text,
  depends_on_task_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  assignee_name text NOT NULL DEFAULT '',
  priority text NOT NULL CHECK (priority IN ('basse', 'normale', 'haute', 'urgente')),
  status text NOT NULL CHECK (status IN ('a_faire', 'en_cours', 'en_attente', 'bloque', 'termine')),
  photo_url text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_tasks_org_project_status ON public.tasks(organization_id, project_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_org_part ON public.tasks(organization_id, part_id);

-- 8. Catalogue matériaux
CREATE TABLE IF NOT EXISTS public.materials_catalog (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL,
  unit text NOT NULL,
  description text NOT NULL DEFAULT '',
  estimated_unit_price numeric(14, 2) NOT NULL DEFAULT 0 CHECK (estimated_unit_price >= 0),
  min_stock_threshold numeric(12, 2) NOT NULL DEFAULT 0 CHECK (min_stock_threshold >= 0),
  is_custom boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_materials_org_cat ON public.materials_catalog(organization_id, category);

-- 9. Dépôts et magasins
CREATE TABLE IF NOT EXISTS public.depots (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  location text NOT NULL DEFAULT '',
  manager_name text NOT NULL DEFAULT '',
  geo jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_depots_org ON public.depots(organization_id);

-- 10. Besoins matériaux par partie (unicité anti-doublon stricte)
CREATE TABLE IF NOT EXISTS public.part_material_requirements (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text NOT NULL REFERENCES public.construction_parts(id) ON DELETE CASCADE,
  material_id text NOT NULL REFERENCES public.materials_catalog(id) ON DELETE RESTRICT,
  depot_id text NOT NULL REFERENCES public.depots(id) ON DELETE RESTRICT,
  planned_qty numeric(14, 2) NOT NULL DEFAULT 0 CHECK (planned_qty >= 0),
  ordered_qty numeric(14, 2) NOT NULL DEFAULT 0 CHECK (ordered_qty >= 0),
  received_qty numeric(14, 2) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  used_qty numeric(14, 2) NOT NULL DEFAULT 0 CHECK (used_qty >= 0),
  lost_qty numeric(14, 2) NOT NULL DEFAULT 0 CHECK (lost_qty >= 0),
  estimated_unit_price numeric(14, 2) NOT NULL DEFAULT 0 CHECK (estimated_unit_price >= 0),
  actual_total_cost numeric(16, 2) NOT NULL DEFAULT 0 CHECK (actual_total_cost >= 0),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_req_org_proj_part_mat_depot UNIQUE (organization_id, project_id, part_id, material_id, depot_id)
);
CREATE INDEX IF NOT EXISTS idx_requirements_org_project ON public.part_material_requirements(organization_id, project_id, material_id);

-- 11. Mouvements de stock (journal d'audit stock)
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text REFERENCES public.construction_parts(id) ON DELETE SET NULL,
  depot_id text NOT NULL REFERENCES public.depots(id) ON DELETE RESTRICT,
  target_depot_id text REFERENCES public.depots(id) ON DELETE RESTRICT,
  material_id text NOT NULL REFERENCES public.materials_catalog(id) ON DELETE RESTRICT,
  type text NOT NULL CHECK (type IN ('entree', 'sortie', 'utilisation', 'retour', 'perte', 'transfert', 'correction')),
  quantity numeric(14, 2) NOT NULL CHECK (quantity <> 0),
  date text NOT NULL,
  user_name text NOT NULL,
  reason text NOT NULL DEFAULT '',
  reference text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_movements_org_mat_date ON public.stock_movements(organization_id, material_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_movements_org_depot ON public.stock_movements(organization_id, depot_id, target_depot_id);

-- 12. Fournisseurs
CREATE TABLE IF NOT EXISTS public.suppliers (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  products jsonb NOT NULL DEFAULT '[]'::jsonb,
  rating numeric(3, 1) NOT NULL DEFAULT 5 CHECK (rating >= 0 AND rating <= 5),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_suppliers_org ON public.suppliers(organization_id);

-- 13. Dépenses & Paiements
CREATE TABLE IF NOT EXISTS public.expenses (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text NOT NULL DEFAULT '',
  phase_id text,
  supplier_id text REFERENCES public.suppliers(id) ON DELETE SET NULL,
  label text NOT NULL,
  category text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('previsionnel', 'engagement', 'facture_recue', 'paiement_effectue')),
  amount numeric(16, 2) NOT NULL CHECK (amount >= 0),
  paid_amount numeric(16, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  date text NOT NULL,
  payment_method text NOT NULL,
  receipt_ref text NOT NULL DEFAULT '',
  author_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('en_attente', 'validee', 'payee', 'annulee')),
  cancelled_reason text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_expenses_org_proj_date ON public.expenses(organization_id, project_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_org_status_stage ON public.expenses(organization_id, status, stage);

-- 14. Commandes fournisseurs
CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text NOT NULL DEFAULT '',
  supplier_id text NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  reference text NOT NULL,
  date text NOT NULL,
  expected_delivery_date text NOT NULL,
  status text NOT NULL CHECK (status IN ('brouillon', 'validee', 'envoyee', 'livraison_partielle', 'livree', 'annulee')),
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_amount numeric(16, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_order_org_ref UNIQUE (organization_id, reference)
);
CREATE INDEX IF NOT EXISTS idx_orders_org_proj_status ON public.purchase_orders(organization_id, project_id, status);

-- 15. Personnel chantier
CREATE TABLE IF NOT EXISTS public.workers (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  role text NOT NULL,
  phone text NOT NULL DEFAULT '',
  daily_rate numeric(12, 2) NOT NULL DEFAULT 0 CHECK (daily_rate >= 0),
  assigned_part_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  advances_total numeric(14, 2) NOT NULL DEFAULT 0 CHECK (advances_total >= 0),
  paid_total numeric(14, 2) NOT NULL DEFAULT 0 CHECK (paid_total >= 0),
  status text NOT NULL CHECK (status IN ('actif', 'inactif')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_workers_org_status ON public.workers(organization_id, status);

-- 16. Pointages journaliers
CREATE TABLE IF NOT EXISTS public.attendances (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  worker_id text NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text NOT NULL DEFAULT '',
  date text NOT NULL,
  status text NOT NULL CHECK (status IN ('present', 'absent', 'demi_journee')),
  note text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_attendance_worker_proj_date UNIQUE (organization_id, worker_id, project_id, date)
);
CREATE INDEX IF NOT EXISTS idx_attendances_org_date ON public.attendances(organization_id, date DESC);

-- 17. Rapports journaliers
CREATE TABLE IF NOT EXISTS public.daily_reports (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text NOT NULL DEFAULT '',
  date text NOT NULL,
  author_name text NOT NULL,
  work_done text NOT NULL DEFAULT '',
  quantities_summary text NOT NULL DEFAULT '',
  materials_used_summary text NOT NULL DEFAULT '',
  workers_count integer NOT NULL DEFAULT 0 CHECK (workers_count >= 0),
  issues text NOT NULL DEFAULT '',
  delays text NOT NULL DEFAULT '',
  observations text NOT NULL DEFAULT '',
  photo_url text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_daily_reports_org_proj_date ON public.daily_reports(organization_id, project_id, date DESC);

-- 18. Catégories de médias chantier
CREATE TABLE IF NOT EXISTS public.media_categories (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  stage_order integer NOT NULL DEFAULT 1,
  description text NOT NULL DEFAULT '',
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_media_cats_org ON public.media_categories(organization_id, stage_order);

-- 19. Galerie & journal photo/vidéo chantier
CREATE TABLE IF NOT EXISTS public.project_media (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text REFERENCES public.construction_parts(id) ON DELETE SET NULL,
  phase_id text REFERENCES public.phases(id) ON DELETE SET NULL,
  task_id text REFERENCES public.tasks(id) ON DELETE SET NULL,
  category_id text NOT NULL REFERENCES public.media_categories(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  work_done_summary text,
  captured_at text NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('photo', 'video')),
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size_kb integer NOT NULL CHECK (file_size_kb >= 0),
  storage_bucket text NOT NULL DEFAULT 'btp-site-photos' CHECK (storage_bucket = 'btp-site-photos'),
  storage_path text NOT NULL,
  prototype_file_id text,
  preview_url text,
  is_private boolean NOT NULL DEFAULT false,
  uploaded_by text NOT NULL,
  uploaded_by_role text NOT NULL,
  created_at text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_project_media_org_proj ON public.project_media(organization_id, project_id, captured_at DESC);

-- 20. Documents chantier
CREATE TABLE IF NOT EXISTS public.project_documents (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text REFERENCES public.construction_parts(id) ON DELETE SET NULL,
  phase_id text REFERENCES public.phases(id) ON DELETE SET NULL,
  task_id text REFERENCES public.tasks(id) ON DELETE SET NULL,
  expense_id text REFERENCES public.expenses(id) ON DELETE SET NULL,
  supplier_id text REFERENCES public.suppliers(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text,
  category text NOT NULL,
  document_kind text,
  file_name text NOT NULL,
  mime_type text,
  file_size_kb integer NOT NULL DEFAULT 1 CHECK (file_size_kb >= 0),
  uploaded_at text NOT NULL,
  uploaded_by text NOT NULL,
  uploaded_by_role text,
  storage_bucket text DEFAULT 'btp-documents' CHECK (storage_bucket IN ('btp-documents', 'btp-site-photos')),
  storage_path text NOT NULL,
  prototype_file_id text,
  preview_url text,
  is_private boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_project_docs_org_proj ON public.project_documents(organization_id, project_id, uploaded_at DESC);

-- 21. Notifications métier
CREATE TABLE IF NOT EXISTS public.notifications (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  type text NOT NULL,
  level text NOT NULL CHECK (level IN ('info', 'attention', 'urgent')),
  title text NOT NULL,
  message text NOT NULL,
  date text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  link_tab text,
  project_id text REFERENCES public.projects(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_notifications_org_read ON public.notifications(organization_id, read, date DESC);

-- 22. Journal d'audit multi-tenant (append-only)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  organization_id text NOT NULL,
  actor_name text NOT NULL,
  action text NOT NULL,
  entity text NOT NULL,
  details text NOT NULL,
  timestamp text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_ts ON public.audit_logs(organization_id, timestamp DESC);

-- 23. Demandes de modifications / variantes
CREATE TABLE IF NOT EXISTS public.project_change_requests (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text REFERENCES public.construction_parts(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL,
  request_date text NOT NULL,
  author_name text NOT NULL,
  justification text NOT NULL DEFAULT '',
  initial_part_budget numeric(16, 2) NOT NULL DEFAULT 0,
  estimated_cost_delta numeric(16, 2) NOT NULL DEFAULT 0,
  estimated_days_delta integer NOT NULL DEFAULT 0,
  materials_impact_summary text NOT NULL DEFAULT '',
  related_document_ids jsonb DEFAULT '[]'::jsonb,
  related_media_ids jsonb DEFAULT '[]'::jsonb,
  status text NOT NULL CHECK (status IN ('proposee', 'en_etude', 'approuvee', 'refusee', 'realisee')),
  version_number integer NOT NULL DEFAULT 1,
  version_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  nia_impact_note text,
  applied_to_project boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_change_reqs_org_proj ON public.project_change_requests(organization_id, project_id, status);

-- 24. Conceptions NIA Architecte
CREATE TABLE IF NOT EXISTS public.architectural_designs (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  author_name text NOT NULL,
  brief jsonb NOT NULL,
  proposals jsonb NOT NULL,
  selected_concept text NOT NULL,
  ai_architectural_notes text,
  converted_project_id text REFERENCES public.projects(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_arch_designs_org ON public.architectural_designs(organization_id);

-- 25. Simulations budgétaires
CREATE TABLE IF NOT EXISTS public.budget_simulations (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  title text NOT NULL,
  created_at text NOT NULL,
  land_area_sqm numeric(12, 2) NOT NULL DEFAULT 0,
  built_area_sqm numeric(12, 2) NOT NULL DEFAULT 0,
  floors integer NOT NULL DEFAULT 1,
  building_type text NOT NULL,
  rooms_count integer NOT NULL DEFAULT 1,
  region text NOT NULL,
  max_budget_xof numeric(16, 2) NOT NULL DEFAULT 0,
  selected_tier text NOT NULL CHECK (selected_tier IN ('economique', 'standard', 'haut_de_gamme')),
  total_estimated_xof numeric(16, 2) NOT NULL DEFAULT 0,
  converted_project_id text REFERENCES public.projects(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_budget_sims_org ON public.budget_simulations(organization_id);

-- 26. Contrôles qualité
CREATE TABLE IF NOT EXISTS public.quality_checks (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text REFERENCES public.construction_parts(id) ON DELETE SET NULL,
  phase_id text REFERENCES public.phases(id) ON DELETE SET NULL,
  task_id text REFERENCES public.tasks(id) ON DELETE SET NULL,
  lot text NOT NULL,
  date text NOT NULL,
  inspector_name text NOT NULL,
  overall_status text NOT NULL CHECK (overall_status IN ('conforme', 'non_conforme', 'a_verifier')),
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  reserves text NOT NULL DEFAULT '',
  corrective_action text NOT NULL DEFAULT '',
  structural_requires_engineer boolean NOT NULL DEFAULT false,
  engineer_validated_by text,
  photo_urls jsonb DEFAULT '[]'::jsonb,
  validation_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_quality_org_proj ON public.quality_checks(organization_id, project_id, overall_status);

-- 27. Incidents sécurité chantier
CREATE TABLE IF NOT EXISTS public.safety_incidents (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text REFERENCES public.construction_parts(id) ON DELETE SET NULL,
  date text NOT NULL,
  location text NOT NULL DEFAULT '',
  type text NOT NULL CHECK (type IN ('incident', 'accident', 'risque_signale', 'controle_securite')),
  severity text NOT NULL CHECK (severity IN ('mineur', 'modere', 'grave')),
  status text NOT NULL CHECK (status IN ('ouvert', 'en_cours', 'cloture')),
  description text NOT NULL,
  persons_involved text NOT NULL DEFAULT '',
  corrective_action text NOT NULL DEFAULT '',
  reported_by text NOT NULL,
  photo_urls jsonb DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_safety_org_proj ON public.safety_incidents(organization_id, project_id, status);

-- 28. Attributions EPI
CREATE TABLE IF NOT EXISTS public.ppe_assignments (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text REFERENCES public.projects(id) ON DELETE SET NULL,
  worker_id text NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  worker_name text NOT NULL,
  equipment_name text NOT NULL,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  assigned_date text NOT NULL,
  renewal_date text NOT NULL,
  condition text NOT NULL CHECK (condition IN ('bon', 'a_remplacer', 'perdu')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_ppe_org_worker ON public.ppe_assignments(organization_id, worker_id);

-- 29. Configuration Portail Client par projet
CREATE TABLE IF NOT EXISTS public.client_portal_configs (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  client_name text NOT NULL,
  client_email text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  allow_progress boolean NOT NULL DEFAULT true,
  allow_media boolean NOT NULL DEFAULT true,
  allow_daily_reports boolean NOT NULL DEFAULT true,
  allow_schedule boolean NOT NULL DEFAULT false,
  allow_authorized_expenses boolean NOT NULL DEFAULT false,
  allow_documents boolean NOT NULL DEFAULT true,
  allow_observations boolean NOT NULL DEFAULT true,
  updated_at text NOT NULL,
  CONSTRAINT uq_client_portal_org_proj UNIQUE (organization_id, project_id)
);
CREATE INDEX IF NOT EXISTS idx_client_portal_org ON public.client_portal_configs(organization_id, project_id, enabled);

-- 30. Observations client
CREATE TABLE IF NOT EXISTS public.client_observations (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  author_name text NOT NULL,
  author_role text NOT NULL,
  category text NOT NULL CHECK (category IN ('question', 'observation', 'validation')),
  message text NOT NULL,
  created_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_obs_org_proj ON public.client_observations(organization_id, project_id);

-- 31. Équipements Maintenance / SAV
CREATE TABLE IF NOT EXISTS public.maintenance_equipments (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  part_id text REFERENCES public.construction_parts(id) ON DELETE SET NULL,
  name text NOT NULL,
  category text NOT NULL,
  brand_model text NOT NULL DEFAULT '',
  installed_at text NOT NULL,
  warranty_end_date text NOT NULL,
  next_maintenance_date text NOT NULL,
  maintenance_frequency_months integer NOT NULL DEFAULT 6 CHECK (maintenance_frequency_months >= 1),
  provider_name text NOT NULL DEFAULT '',
  provider_phone text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('actif', 'a_reviser', 'hors_service')),
  notes text NOT NULL DEFAULT '',
  photo_urls jsonb DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_maint_eq_org_proj ON public.maintenance_equipments(organization_id, project_id, next_maintenance_date);

-- 32. Interventions Maintenance / SAV
CREATE TABLE IF NOT EXISTS public.maintenance_interventions (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  equipment_id text REFERENCES public.maintenance_equipments(id) ON DELETE SET NULL,
  title text NOT NULL,
  type text NOT NULL CHECK (type IN ('preventif', 'reparation', 'garantie')),
  date text NOT NULL,
  provider_name text NOT NULL DEFAULT '',
  cost_xof numeric(14, 2) NOT NULL DEFAULT 0 CHECK (cost_xof >= 0),
  status text NOT NULL CHECK (status IN ('planifiee', 'realisee')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_maint_int_org_proj ON public.maintenance_interventions(organization_id, project_id, date DESC);
