-- ============================================================================
-- BTP PRO — Migration 004 : Durcissement Sécurité, Collaborateurs, Quotas & Auth
-- Idempotente : peut être rejouée sans erreur.
-- ============================================================================

-- 1. Tables manquantes : subscriptions, project_members, invitations
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id text PRIMARY KEY,
  organization_id text NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES public.saas_plans(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trialing', 'past_due', 'suspended')),
  billing_cycle text NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'annual')),
  custom_max_projects integer CHECK (custom_max_projects IS NULL OR custom_max_projects >= 1),
  custom_max_sites integer CHECK (custom_max_sites IS NULL OR custom_max_sites >= 1),
  custom_max_users integer CHECK (custom_max_users IS NULL OR custom_max_users >= 1),
  custom_max_storage_mb integer CHECK (custom_max_storage_mb IS NULL OR custom_max_storage_mb >= 50),
  custom_max_nia_messages integer CHECK (custom_max_nia_messages IS NULL OR custom_max_nia_messages >= 0),
  nia_messages_used integer NOT NULL DEFAULT 0 CHECK (nia_messages_used >= 0),
  storage_used_mb numeric(14, 2) NOT NULL DEFAULT 0 CHECK (storage_used_mb >= 0),
  period_start text NOT NULL DEFAULT to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD'),
  period_end text NOT NULL DEFAULT to_char(timezone('Africa/Dakar', now() + interval '30 days'), 'YYYY-MM-DD'),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_org ON public.subscriptions(organization_id, status);

CREATE TABLE IF NOT EXISTS public.project_members (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_override text CHECK (
    role_override IS NULL OR role_override IN (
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
  can_view_finances boolean NOT NULL DEFAULT false,
  can_edit boolean NOT NULL DEFAULT true,
  created_at text NOT NULL DEFAULT to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD'),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_project_members_org_proj_user UNIQUE (organization_id, project_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON public.project_members(organization_id, user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_proj ON public.project_members(organization_id, project_id);

CREATE TABLE IF NOT EXISTS public.invitations (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (
    role IN ('admin', 'gestionnaire', 'chef_chantier', 'comptable', 'magasinier', 'ouvrier', 'client')
  ),
  project_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  token_hash text NOT NULL UNIQUE,
  invited_by text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS idx_invitations_org_status ON public.invitations(organization_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_invitations_email ON public.invitations(lower(email), status);

-- 2. FK manquante sur audit_logs.organization_id
DO $$
BEGIN
  DELETE FROM public.audit_logs al
  WHERE NOT EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = al.organization_id);

  ALTER TABLE public.audit_logs
    ADD CONSTRAINT fk_audit_logs_organization
    FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 3. Unicité composite (organization_id, id) sur les tables parentes et FK composites anti-fuite cross-tenant
DO $$
BEGIN
  ALTER TABLE public.profiles ADD CONSTRAINT uq_profiles_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.projects ADD CONSTRAINT uq_projects_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.construction_parts ADD CONSTRAINT uq_parts_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.phases ADD CONSTRAINT uq_phases_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.tasks ADD CONSTRAINT uq_tasks_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.materials_catalog ADD CONSTRAINT uq_materials_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.depots ADD CONSTRAINT uq_depots_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.suppliers ADD CONSTRAINT uq_suppliers_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.expenses ADD CONSTRAINT uq_expenses_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.workers ADD CONSTRAINT uq_workers_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.media_categories ADD CONSTRAINT uq_media_cats_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.maintenance_equipments ADD CONSTRAINT uq_maint_eq_org_id UNIQUE (organization_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- FK composites sur relations obligatoires (sans conflit ON DELETE SET NULL sur colonne organization_id NOT NULL)
DO $$
BEGIN
  ALTER TABLE public.project_members
    ADD CONSTRAINT fk_project_members_same_org_proj FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_project_members_same_org_user FOREIGN KEY (organization_id, user_id) REFERENCES public.profiles(organization_id, id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.construction_parts
    ADD CONSTRAINT fk_parts_same_org_proj FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.phases
    ADD CONSTRAINT fk_phases_same_org_proj FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_phases_same_org_part FOREIGN KEY (organization_id, part_id) REFERENCES public.construction_parts(organization_id, id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.tasks
    ADD CONSTRAINT fk_tasks_same_org_proj FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_tasks_same_org_part FOREIGN KEY (organization_id, part_id) REFERENCES public.construction_parts(organization_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_tasks_same_org_phase FOREIGN KEY (organization_id, phase_id) REFERENCES public.phases(organization_id, id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.part_material_requirements
    ADD CONSTRAINT fk_req_same_org_proj FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_req_same_org_part FOREIGN KEY (organization_id, part_id) REFERENCES public.construction_parts(organization_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_req_same_org_mat FOREIGN KEY (organization_id, material_id) REFERENCES public.materials_catalog(organization_id, id) ON DELETE RESTRICT,
    ADD CONSTRAINT fk_req_same_org_depot FOREIGN KEY (organization_id, depot_id) REFERENCES public.depots(organization_id, id) ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.purchase_orders
    ADD CONSTRAINT fk_po_same_org_proj FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_po_same_org_supplier FOREIGN KEY (organization_id, supplier_id) REFERENCES public.suppliers(organization_id, id) ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.attendances
    ADD CONSTRAINT fk_att_same_org_worker FOREIGN KEY (organization_id, worker_id) REFERENCES public.workers(organization_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_att_same_org_proj FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.project_media
    ADD CONSTRAINT fk_media_same_org_proj FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_media_same_org_cat FOREIGN KEY (organization_id, category_id) REFERENCES public.media_categories(organization_id, id) ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.client_portal_configs
    ADD CONSTRAINT fk_portal_same_org_proj FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Trigger de cohérence d'organisation pour les références parentales optionnelles/nullables
CREATE OR REPLACE FUNCTION public.btp_enforce_same_organization_fk()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb := to_jsonb(NEW);
  v_org_id text := v_row->>'organization_id';
  v_val text;
BEGIN
  v_val := NULLIF(v_row->>'project_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.projects p WHERE p.id = v_val AND p.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (project_id=%)', v_val;
  END IF;

  v_val := NULLIF(v_row->>'part_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.construction_parts cp WHERE cp.id = v_val AND cp.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (part_id=%)', v_val;
  END IF;

  v_val := NULLIF(v_row->>'phase_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.phases ph WHERE ph.id = v_val AND ph.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (phase_id=%)', v_val;
  END IF;

  v_val := NULLIF(v_row->>'task_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tasks t WHERE t.id = v_val AND t.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (task_id=%)', v_val;
  END IF;

  v_val := NULLIF(v_row->>'supplier_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.suppliers s WHERE s.id = v_val AND s.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (supplier_id=%)', v_val;
  END IF;

  v_val := NULLIF(v_row->>'depot_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.depots d WHERE d.id = v_val AND d.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (depot_id=%)', v_val;
  END IF;

  v_val := NULLIF(v_row->>'target_depot_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.depots d WHERE d.id = v_val AND d.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (target_depot_id=%)', v_val;
  END IF;

  v_val := NULLIF(v_row->>'material_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.materials_catalog m WHERE m.id = v_val AND m.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (material_id=%)', v_val;
  END IF;

  v_val := NULLIF(v_row->>'expense_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.expenses e WHERE e.id = v_val AND e.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (expense_id=%)', v_val;
  END IF;

  v_val := NULLIF(v_row->>'equipment_id', '');
  IF v_val IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.maintenance_equipments eq WHERE eq.id = v_val AND eq.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'Référence cross-tenant interdite (equipment_id=%)', v_val;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'stock_movements',
    'expenses',
    'purchase_orders',
    'daily_reports',
    'project_media',
    'project_documents',
    'notifications',
    'project_change_requests',
    'quality_checks',
    'safety_incidents',
    'ppe_assignments',
    'client_observations',
    'maintenance_equipments',
    'maintenance_interventions'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_same_org_fk ON public.%I;', v_tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_same_org_fk BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.btp_enforce_same_organization_fk();',
      v_tbl
    );
  END LOOP;
END $$;

-- 4. Isolation portail client par email ou project_members (plus de fuite intra-organisation)
CREATE OR REPLACE FUNCTION public.btp_current_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT lower(p.email)
  FROM public.profiles p
  WHERE p.auth_user_id = auth.uid()
    AND p.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.btp_client_project_allowed(
  p_org_id text,
  p_project_id text,
  p_flag text DEFAULT 'enabled'
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR public.btp_current_role() IS NULL THEN false
    WHEN public.btp_current_role() = 'super_admin' THEN true
    WHEN public.btp_current_role() <> 'client' THEN true
    WHEN p_project_id IS NULL OR NULLIF(trim(p_project_id), '') IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.client_portal_configs c
      WHERE c.organization_id = p_org_id
        AND c.project_id = p_project_id
        AND c.enabled = true
        AND (
          lower(c.client_email) = public.btp_current_email()
          OR EXISTS (
            SELECT 1
            FROM public.project_members pm
            JOIN public.profiles pr ON pr.id = pm.user_id
            WHERE pm.organization_id = p_org_id
              AND pm.project_id = p_project_id
              AND pr.auth_user_id = auth.uid()
              AND pr.status = 'active'
          )
        )
        AND (
          p_flag = 'enabled'
          OR (p_flag = 'progress' AND c.allow_progress = true)
          OR (p_flag = 'media' AND c.allow_media = true)
          OR (p_flag = 'daily_reports' AND c.allow_daily_reports = true)
          OR (p_flag = 'schedule' AND c.allow_schedule = true)
          OR (p_flag = 'expenses' AND c.allow_authorized_expenses = true)
          OR (p_flag = 'documents' AND c.allow_documents = true)
          OR (p_flag = 'observations' AND c.allow_observations = true)
        )
    )
  END;
$$;

DROP POLICY IF EXISTS portal_cfg_select ON public.client_portal_configs;
CREATE POLICY portal_cfg_select ON public.client_portal_configs FOR SELECT TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (
      public.btp_is_org_active_member(organization_id)
      AND (
        public.btp_current_role() <> 'client'
        OR public.btp_client_project_allowed(organization_id, project_id, 'enabled')
      )
    )
  );

-- 5. RLS sur subscriptions, project_members, invitations
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subs_select ON public.subscriptions;
CREATE POLICY subs_select ON public.subscriptions FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR public.btp_is_org_active_member(organization_id));

DROP POLICY IF EXISTS subs_admin_write ON public.subscriptions;
CREATE POLICY subs_admin_write ON public.subscriptions FOR ALL TO authenticated
  USING (public.btp_is_super_admin())
  WITH CHECK (public.btp_is_super_admin());

DROP POLICY IF EXISTS pm_select ON public.project_members;
CREATE POLICY pm_select ON public.project_members FOR SELECT TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (
      public.btp_is_org_active_member(organization_id)
      AND (
        public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')
        OR user_id = (SELECT p.id FROM public.profiles p WHERE p.auth_user_id = auth.uid() LIMIT 1)
      )
    )
  );

DROP POLICY IF EXISTS pm_write ON public.project_members;
CREATE POLICY pm_write ON public.project_members FOR ALL TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier'))
  )
  WITH CHECK (
    public.btp_is_super_admin()
    OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier'))
  );

DROP POLICY IF EXISTS inv_select ON public.invitations;
CREATE POLICY inv_select ON public.invitations FOR SELECT TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'particulier'))
    OR lower(email) = public.btp_current_email()
  );

DROP POLICY IF EXISTS inv_write ON public.invitations;
CREATE POLICY inv_write ON public.invitations FOR ALL TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'particulier'))
  )
  WITH CHECK (
    public.btp_is_super_admin()
    OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'particulier'))
    AND role <> 'super_admin'
  );

-- 6. Durcissement anti-escalade sur public.profiles (BEFORE INSERT OR UPDATE + blocage NULL)
CREATE OR REPLACE FUNCTION public.btp_prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_org text;
  v_internal text := current_setting('app.btp_internal_provisioning', true);
BEGIN
  IF v_internal = '1' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  v_role := public.btp_current_role();
  v_org := public.btp_current_org_id();

  IF v_role = 'super_admin' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Création directe de profil interdite hors procédure sécurisée';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF v_role IS NULL OR v_org IS NULL THEN
      RAISE EXCEPTION 'Profil acteur introuvable ou inactif';
    END IF;
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
      RAISE EXCEPTION 'Changement d''organisation interdit';
    END IF;
    IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
      RAISE EXCEPTION 'Réassignation auth_user_id interdite';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      IF v_role <> 'admin' OR NEW.organization_id <> v_org OR NEW.role = 'super_admin' THEN
        RAISE EXCEPTION 'Escalade de privilèges RBAC refusée';
      END IF;
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND v_role <> 'admin' THEN
      RAISE EXCEPTION 'Modification du statut compte refusée';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_prevent_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_escalation
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.btp_prevent_profile_privilege_escalation();

-- 7. Provisioning automatique à l'inscription Supabase Auth (Nouveau tenant ou acceptation invitation)
CREATE OR REPLACE FUNCTION public.btp_handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  v_invite_token text := NULLIF(trim(COALESCE(v_meta->>'invite_token', '')), '');
  v_token_hash text;
  v_inv public.invitations%ROWTYPE;
  v_org_id text;
  v_profile_id text;
  v_full_name text;
  v_account_type text;
  v_org_name text;
  v_plan_id text;
  v_proj_id text;
BEGIN
  PERFORM set_config('app.btp_internal_provisioning', '1', true);

  IF EXISTS (SELECT 1 FROM public.profiles WHERE auth_user_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  v_full_name := COALESCE(
    NULLIF(trim(COALESCE(v_meta->>'full_name', '')), ''),
    split_part(COALESCE(NEW.email, 'utilisateur'), '@', 1),
    'Utilisateur BTP PRO'
  );

  IF v_invite_token IS NOT NULL THEN
    v_token_hash := encode(digest(v_invite_token, 'sha256'), 'hex');
    SELECT * INTO v_inv
    FROM public.invitations
    WHERE token_hash = v_token_hash
      AND status = 'pending'
      AND expires_at > timezone('utc', now())
    FOR UPDATE;

    IF FOUND AND lower(v_inv.email) = lower(COALESCE(NEW.email, '')) THEN
      v_profile_id := 'usr-' || replace(gen_random_uuid()::text, '-', '');
      INSERT INTO public.profiles (id, auth_user_id, organization_id, name, email, phone, role, status)
      VALUES (
        v_profile_id,
        NEW.id,
        v_inv.organization_id,
        v_full_name,
        lower(NEW.email),
        COALESCE(v_meta->>'phone', ''),
        v_inv.role,
        'active'
      );

      IF jsonb_typeof(v_inv.project_ids) = 'array' THEN
        FOR v_proj_id IN SELECT jsonb_array_elements_text(v_inv.project_ids)
        LOOP
          INSERT INTO public.project_members (id, organization_id, project_id, user_id, role_override, can_view_finances, can_edit)
          SELECT
            'pm-' || replace(gen_random_uuid()::text, '-', ''),
            v_inv.organization_id,
            p.id,
            v_profile_id,
            v_inv.role,
            v_inv.role IN ('admin', 'gestionnaire', 'comptable', 'particulier'),
            v_inv.role <> 'client'
          FROM public.projects p
          WHERE p.id = v_proj_id AND p.organization_id = v_inv.organization_id
          ON CONFLICT (organization_id, project_id, user_id) DO NOTHING;
        END LOOP;
      END IF;

      UPDATE public.invitations
      SET status = 'accepted', accepted_at = timezone('utc', now())
      WHERE id = v_inv.id;

      RETURN NEW;
    END IF;
  END IF;

  -- Création d'une organisation isolée par défaut (jamais super_admin)
  v_account_type := CASE WHEN v_meta->>'account_type' = 'entreprise' THEN 'entreprise' ELSE 'particulier' END;
  v_org_name := COALESCE(NULLIF(trim(COALESCE(v_meta->>'organization_name', '')), ''), 'Organisation ' || v_full_name);
  v_org_id := 'org-' || replace(gen_random_uuid()::text, '-', '');
  v_profile_id := 'usr-' || replace(gen_random_uuid()::text, '-', '');
  v_plan_id := CASE WHEN v_account_type = 'entreprise' THEN 'plan-pro' ELSE 'plan-starter' END;

  -- Fallback si saas_plans n'est pas encore amorcé
  IF NOT EXISTS (SELECT 1 FROM public.saas_plans WHERE id = v_plan_id) THEN
    INSERT INTO public.saas_plans (id, name, target_audience, monthly_price_xof, max_projects, max_sites, max_users, max_storage_mb, max_nia_messages)
    VALUES
      ('plan-starter', 'Starter', 'Particuliers & maîtres d’ouvrage', 19000, 3, 3, 6, 2048, 250),
      ('plan-pro', 'Professionnel', 'Entreprises BTP', 59000, 15, 20, 25, 15360, 1500)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO public.organizations (id, name, type, plan_id, status, country, currency, timezone)
  VALUES (v_org_id, v_org_name, v_account_type, v_plan_id, 'active', 'Sénégal', 'XOF', 'Africa/Dakar');

  INSERT INTO public.subscriptions (id, organization_id, plan_id, status, billing_cycle)
  VALUES ('sub-' || replace(gen_random_uuid()::text, '-', ''), v_org_id, v_plan_id, 'active', 'monthly');

  INSERT INTO public.profiles (id, auth_user_id, organization_id, name, email, phone, role, status)
  VALUES (
    v_profile_id,
    NEW.id,
    v_org_id,
    v_full_name,
    lower(COALESCE(NEW.email, v_profile_id || '@local.btppro')),
    COALESCE(v_meta->>'phone', ''),
    CASE WHEN v_account_type = 'entreprise' THEN 'admin' ELSE 'particulier' END,
    'active'
  );

  INSERT INTO public.depots (id, organization_id, name, location, manager_name)
  VALUES ('dep-' || replace(gen_random_uuid()::text, '-', ''), v_org_id, 'Dépôt principal', 'Site principal', v_full_name);

  INSERT INTO public.media_categories (id, organization_id, name, stage_order, description, is_system)
  VALUES
    ('mcat-' || replace(gen_random_uuid()::text, '-', ''), v_org_id, 'Terrain & Implantation', 1, 'Bornage, terrassement initial et implantation', true),
    ('mcat-' || replace(gen_random_uuid()::text, '-', ''), v_org_id, 'Fondations & Gros Œuvre', 2, 'Semelles, longrines, dallages et élévations', true),
    ('mcat-' || replace(gen_random_uuid()::text, '-', ''), v_org_id, 'Charpente & Couverture', 3, 'Toiture, étanchéité et structures', true),
    ('mcat-' || replace(gen_random_uuid()::text, '-', ''), v_org_id, 'Second Œuvre & Réseaux', 4, 'Plomberie, électricité, menuiseries', true),
    ('mcat-' || replace(gen_random_uuid()::text, '-', ''), v_org_id, 'Finitions & Réception', 5, 'Peinture, revêtements et livraison', true),
    ('mcat-' || replace(gen_random_uuid()::text, '-', ''), v_org_id, 'Anomalies & Sécurité', 6, 'Réserves qualité, incidents et EPI', true),
    ('mcat-' || replace(gen_random_uuid()::text, '-', ''), v_org_id, 'Matériaux & Livraisons', 7, 'Réceptions fournisseurs et stockage', true);

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  DROP TRIGGER IF EXISTS on_auth_user_created_btp_pro ON auth.users;
  CREATE TRIGGER on_auth_user_created_btp_pro
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.btp_handle_new_auth_user();
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

-- 8. Remplacement sécurisé des RPC transactionnelles (échec fermé sur NULL, validation dépôt, anti-doublon facture)
CREATE OR REPLACE FUNCTION public.btp_receive_purchase_order(
  p_order_id text,
  p_depot_id text,
  p_delivered_qtys jsonb,
  p_record_expense boolean DEFAULT false,
  p_payment_method text DEFAULT 'Virement bancaire'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id text := public.btp_current_org_id();
  v_role text := public.btp_current_role();
  v_actor text := COALESCE((SELECT name FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1), 'Système');
  v_order public.purchase_orders%ROWTYPE;
  v_depot_org text;
  v_item jsonb;
  v_new_items jsonb := '[]'::jsonb;
  v_delta numeric;
  v_req_input numeric;
  v_prev_deliv numeric;
  v_req_qty numeric;
  v_all_delivered boolean := true;
  v_any_delivered boolean := false;
  v_total_received_value numeric := 0;
  v_today text := to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD');
  v_valid_part_id text;
  v_receipt_ref text;
BEGIN
  IF auth.uid() IS NULL OR v_role IS NULL OR v_org_id IS NULL THEN
    RAISE EXCEPTION 'Authentification active et profil organisationnel requis';
  END IF;

  IF v_role NOT IN ('super_admin', 'admin', 'gestionnaire', 'particulier', 'magasinier', 'comptable') THEN
    RAISE EXCEPTION 'Rôle non autorisé à réceptionner une commande';
  END IF;

  SELECT * INTO v_order FROM public.purchase_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable: %', p_order_id;
  END IF;

  IF v_role <> 'super_admin' AND v_order.organization_id IS DISTINCT FROM v_org_id THEN
    RAISE EXCEPTION 'Isolation multi-tenant: commande hors organisation';
  END IF;

  IF v_order.status IN ('annulee', 'brouillon', 'livree') THEN
    RAISE EXCEPTION 'Statut de commande incompatible avec une réception: %', v_order.status;
  END IF;

  SELECT organization_id INTO v_depot_org FROM public.depots WHERE id = p_depot_id;
  IF NOT FOUND OR v_depot_org IS DISTINCT FROM v_order.organization_id THEN
    RAISE EXCEPTION 'Dépôt invalide ou hors organisation: %', p_depot_id;
  END IF;

  v_valid_part_id := NULLIF(trim(COALESCE(v_order.part_id, '')), '');

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_order.items)
  LOOP
    v_prev_deliv := GREATEST(0, COALESCE((v_item->>'deliveredQty')::numeric, 0));
    v_req_qty := GREATEST(0, COALESCE((v_item->>'quantity')::numeric, 0));
    v_req_input := COALESCE((p_delivered_qtys->>(v_item->>'materialId'))::numeric, 0);

    IF v_req_input < 0 THEN
      RAISE EXCEPTION 'Quantité livrée négative interdite';
    END IF;

    v_delta := GREATEST(0, LEAST(v_req_qty - v_prev_deliv, v_req_input));

    IF v_delta > 0 THEN
      v_any_delivered := true;
      v_total_received_value := v_total_received_value + (v_delta * GREATEST(0, COALESCE((v_item->>'unitPrice')::numeric, 0)));

      INSERT INTO public.stock_movements (
        id, organization_id, project_id, part_id, depot_id, material_id, type, quantity, date, user_name, reason, reference
      ) VALUES (
        'mov-' || replace(gen_random_uuid()::text, '-', ''),
        v_order.organization_id,
        v_order.project_id,
        v_valid_part_id,
        p_depot_id,
        v_item->>'materialId',
        'entree',
        v_delta,
        v_today,
        v_actor,
        'Réception commande ' || v_order.reference,
        v_order.reference
      );

      IF v_valid_part_id IS NOT NULL THEN
        INSERT INTO public.part_material_requirements (
          id, organization_id, project_id, part_id, material_id, depot_id,
          planned_qty, ordered_qty, received_qty, used_qty, lost_qty, estimated_unit_price, actual_total_cost
        ) VALUES (
          'req-' || replace(gen_random_uuid()::text, '-', ''),
          v_order.organization_id,
          v_order.project_id,
          v_valid_part_id,
          v_item->>'materialId',
          p_depot_id,
          0,
          v_req_qty,
          v_delta,
          0,
          0,
          GREATEST(0, COALESCE((v_item->>'unitPrice')::numeric, 0)),
          v_delta * GREATEST(0, COALESCE((v_item->>'unitPrice')::numeric, 0))
        )
        ON CONFLICT (organization_id, project_id, part_id, material_id, depot_id)
        DO UPDATE SET
          received_qty = public.part_material_requirements.received_qty + EXCLUDED.received_qty,
          actual_total_cost = public.part_material_requirements.actual_total_cost + EXCLUDED.actual_total_cost;
      END IF;
    END IF;

    IF (v_prev_deliv + v_delta) < v_req_qty THEN
      v_all_delivered := false;
    END IF;

    v_new_items := v_new_items || jsonb_build_array(
      jsonb_set(v_item, '{deliveredQty}', to_jsonb(v_prev_deliv + v_delta))
    );
  END LOOP;

  IF NOT v_any_delivered THEN
    RETURN jsonb_build_object('ok', true, 'order_id', v_order.id, 'total_received_value', 0, 'no_changes', true);
  END IF;

  UPDATE public.purchase_orders
  SET
    items = v_new_items,
    status = CASE
      WHEN v_all_delivered THEN 'livree'
      ELSE 'livraison_partielle'
    END
  WHERE id = v_order.id;

  v_receipt_ref := v_order.reference || '-REC';
  IF p_record_expense AND v_total_received_value > 0 THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.expenses
      WHERE organization_id = v_order.organization_id
        AND receipt_ref = v_receipt_ref
        AND status <> 'annulee'
    ) THEN
      INSERT INTO public.expenses (
        id, organization_id, project_id, part_id, supplier_id, label, category, stage,
        amount, paid_amount, date, payment_method, receipt_ref, author_name, status
      ) VALUES (
        'exp-' || replace(gen_random_uuid()::text, '-', ''),
        v_order.organization_id,
        v_order.project_id,
        COALESCE(v_valid_part_id, ''),
        v_order.supplier_id,
        'Réception commande ' || v_order.reference,
        'Matériaux',
        'facture_recue',
        v_total_received_value,
        0,
        v_today,
        p_payment_method,
        v_receipt_ref,
        v_actor,
        'validee'
      );
    END IF;
  END IF;

  INSERT INTO public.audit_logs (id, organization_id, actor_name, action, entity, details, timestamp)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    v_order.organization_id,
    v_actor,
    'RECEPTION_COMMANDE_ATOMIQUE',
    'PurchaseOrder',
    'Commande ' || v_order.reference || ' réceptionnée sur dépôt ' || p_depot_id,
    to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD HH24:MI')
  );

  RETURN jsonb_build_object('ok', true, 'order_id', v_order.id, 'total_received_value', v_total_received_value);
END;
$$;

CREATE OR REPLACE FUNCTION public.btp_apply_change_request(
  p_change_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id text := public.btp_current_org_id();
  v_role text := public.btp_current_role();
  v_actor text := COALESCE((SELECT name FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1), 'Système');
  v_req public.project_change_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR v_role IS NULL OR v_org_id IS NULL THEN
    RAISE EXCEPTION 'Authentification active et profil organisationnel requis';
  END IF;

  IF v_role NOT IN ('super_admin', 'admin', 'gestionnaire', 'particulier') THEN
    RAISE EXCEPTION 'Permissions insuffisantes pour approuver ou appliquer une modification';
  END IF;

  SELECT * INTO v_req FROM public.project_change_requests WHERE id = p_change_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variante introuvable: %', p_change_id;
  END IF;

  IF v_role <> 'super_admin' AND v_req.organization_id IS DISTINCT FROM v_org_id THEN
    RAISE EXCEPTION 'Isolation multi-tenant: variante hors organisation';
  END IF;

  IF v_req.applied_to_project THEN
    RETURN jsonb_build_object('ok', true, 'already_applied', true);
  END IF;

  UPDATE public.project_change_requests
  SET status = 'approuvee', applied_to_project = true
  WHERE id = v_req.id;

  IF v_req.part_id IS NOT NULL THEN
    UPDATE public.construction_parts
    SET planned_budget = GREATEST(0, planned_budget + v_req.estimated_cost_delta)
    WHERE id = v_req.part_id AND organization_id = v_req.organization_id;
  END IF;

  UPDATE public.projects
  SET initial_budget = GREATEST(0, initial_budget + v_req.estimated_cost_delta)
  WHERE id = v_req.project_id AND organization_id = v_req.organization_id;

  INSERT INTO public.audit_logs (id, organization_id, actor_name, action, entity, details, timestamp)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    v_req.organization_id,
    v_actor,
    'APPLICATION_VARIANTE_PROJET',
    'ProjectChangeRequest',
    'Variante "' || v_req.title || '" appliquée au budget (delta ' || v_req.estimated_cost_delta || ' XOF)',
    to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD HH24:MI')
  );

  RETURN jsonb_build_object('ok', true, 'applied_delta_xof', v_req.estimated_cost_delta);
END;
$$;

-- 9. RPC Collaboration & Quotas : btp_check_org_quota, btp_create_invitation, btp_accept_invitation
CREATE OR REPLACE FUNCTION public.btp_check_org_quota(
  p_org_id text,
  p_resource text,
  p_additional integer DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := public.btp_current_role();
  v_org_id text := public.btp_current_org_id();
  v_plan public.saas_plans%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_has_sub boolean := false;
  v_limit numeric := 0;
  v_used numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR v_role IS NULL OR v_org_id IS NULL THEN
    RAISE EXCEPTION 'Authentification requise';
  END IF;
  IF v_role <> 'super_admin' AND v_org_id IS DISTINCT FROM p_org_id THEN
    RAISE EXCEPTION 'Accès quota hors organisation refusé';
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE organization_id = p_org_id;
  v_has_sub := FOUND;

  SELECT sp.* INTO v_plan
  FROM public.organizations o
  JOIN public.saas_plans sp ON sp.id = COALESCE(CASE WHEN v_has_sub THEN v_sub.plan_id ELSE NULL END, o.plan_id)
  WHERE o.id = p_org_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'Plan introuvable');
  END IF;

  IF p_resource = 'projects' THEN
    v_limit := COALESCE(CASE WHEN v_has_sub THEN v_sub.custom_max_projects ELSE NULL END, v_plan.max_projects);
    SELECT count(*) INTO v_used FROM public.projects WHERE organization_id = p_org_id;
  ELSIF p_resource = 'users' THEN
    v_limit := COALESCE(CASE WHEN v_has_sub THEN v_sub.custom_max_users ELSE NULL END, v_plan.max_users);
    SELECT (
      (SELECT count(*) FROM public.profiles WHERE organization_id = p_org_id AND status = 'active') +
      (SELECT count(*) FROM public.invitations WHERE organization_id = p_org_id AND status = 'pending' AND expires_at > timezone('utc', now()))
    ) INTO v_used;
  ELSIF p_resource = 'storage_mb' THEN
    v_limit := COALESCE(CASE WHEN v_has_sub THEN v_sub.custom_max_storage_mb ELSE NULL END, v_plan.max_storage_mb);
    SELECT COALESCE(
      (SELECT sum(file_size_kb) / 1024.0 FROM public.project_documents WHERE organization_id = p_org_id), 0
    ) + COALESCE(
      (SELECT sum(file_size_kb) / 1024.0 FROM public.project_media WHERE organization_id = p_org_id), 0
    ) INTO v_used;
  ELSIF p_resource = 'nia_messages' THEN
    v_limit := COALESCE(CASE WHEN v_has_sub THEN v_sub.custom_max_nia_messages ELSE NULL END, v_plan.max_nia_messages);
    v_used := COALESCE(CASE WHEN v_has_sub THEN v_sub.nia_messages_used ELSE 0 END, 0);
  ELSE
    RAISE EXCEPTION 'Ressource quota inconnue: %', p_resource;
  END IF;

  RETURN jsonb_build_object(
    'allowed', (v_used + GREATEST(0, p_additional)) <= v_limit,
    'used', v_used,
    'limit', v_limit,
    'resource', p_resource
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.btp_create_invitation(
  p_email text,
  p_full_name text DEFAULT '',
  p_role text DEFAULT 'ouvrier',
  p_project_ids jsonb DEFAULT '[]'::jsonb,
  p_ttl_days integer DEFAULT 7
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id text := public.btp_current_org_id();
  v_role text := public.btp_current_role();
  v_actor text := COALESCE((SELECT name FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1), 'Système');
  v_quota jsonb;
  v_raw_token text;
  v_token_hash text;
  v_inv_id text;
  v_expires_at timestamptz;
BEGIN
  IF auth.uid() IS NULL OR v_role IS NULL OR v_org_id IS NULL THEN
    RAISE EXCEPTION 'Authentification requise';
  END IF;
  IF v_role NOT IN ('super_admin', 'admin', 'particulier') THEN
    RAISE EXCEPTION 'Seul un administrateur d''organisation peut inviter des collaborateurs';
  END IF;
  IF p_role NOT IN ('admin', 'gestionnaire', 'chef_chantier', 'comptable', 'magasinier', 'ouvrier', 'client') THEN
    RAISE EXCEPTION 'Rôle invité non valide ou interdit: %', p_role;
  END IF;

  v_quota := public.btp_check_org_quota(v_org_id, 'users', 1);
  IF NOT COALESCE((v_quota->>'allowed')::boolean, false) THEN
    RAISE EXCEPTION 'Quota utilisateurs du plan atteint (% / %)', v_quota->>'used', v_quota->>'limit';
  END IF;

  v_raw_token := encode(gen_random_bytes(24), 'hex');
  v_token_hash := encode(digest(v_raw_token, 'sha256'), 'hex');
  v_inv_id := 'inv-' || replace(gen_random_uuid()::text, '-', '');
  v_expires_at := timezone('utc', now()) + make_interval(days => GREATEST(1, LEAST(30, p_ttl_days)));

  INSERT INTO public.invitations (
    id, organization_id, email, full_name, role, project_ids, token_hash, invited_by, status, expires_at
  ) VALUES (
    v_inv_id, v_org_id, lower(trim(p_email)), COALESCE(trim(p_full_name), ''), p_role,
    COALESCE(p_project_ids, '[]'::jsonb), v_token_hash, v_actor, 'pending', v_expires_at
  );

  INSERT INTO public.audit_logs (id, organization_id, actor_name, action, entity, details, timestamp)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    v_org_id,
    v_actor,
    'INVITATION_COLLABORATEUR',
    'Invitation',
    'Invitation envoyée à ' || lower(trim(p_email)) || ' (rôle ' || p_role || ')',
    to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD HH24:MI')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'invitation_id', v_inv_id,
    'token', v_raw_token,
    'expires_at', v_expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.btp_accept_invitation(
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_token_hash text;
  v_inv public.invitations%ROWTYPE;
  v_user_email text;
  v_profile_id text;
  v_proj_id text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Session authentifiée requise pour accepter une invitation';
  END IF;

  PERFORM set_config('app.btp_internal_provisioning', '1', true);

  SELECT lower(email) INTO v_user_email FROM auth.users WHERE id = auth.uid();
  IF v_user_email IS NULL THEN
    RAISE EXCEPTION 'Email utilisateur authentifié introuvable';
  END IF;

  v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');
  SELECT * INTO v_inv
  FROM public.invitations
  WHERE token_hash = v_token_hash
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jeton d''invitation introuvable ou déjà utilisé';
  END IF;

  IF v_inv.expires_at <= timezone('utc', now()) THEN
    UPDATE public.invitations SET status = 'expired' WHERE id = v_inv.id;
    RAISE EXCEPTION 'Invitation expirée';
  END IF;

  IF lower(v_inv.email) <> v_user_email THEN
    RAISE EXCEPTION 'Cette invitation est destinée à un autre email';
  END IF;

  SELECT id INTO v_profile_id FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1;
  IF v_profile_id IS NULL THEN
    v_profile_id := 'usr-' || replace(gen_random_uuid()::text, '-', '');
    INSERT INTO public.profiles (id, auth_user_id, organization_id, name, email, phone, role, status)
    VALUES (
      v_profile_id,
      auth.uid(),
      v_inv.organization_id,
      COALESCE(NULLIF(v_inv.full_name, ''), split_part(v_user_email, '@', 1)),
      v_user_email,
      '',
      v_inv.role,
      'active'
    );
  ELSE
    UPDATE public.profiles
    SET organization_id = v_inv.organization_id, role = v_inv.role, status = 'active'
    WHERE id = v_profile_id;
  END IF;

  IF jsonb_typeof(v_inv.project_ids) = 'array' THEN
    FOR v_proj_id IN SELECT jsonb_array_elements_text(v_inv.project_ids)
    LOOP
      INSERT INTO public.project_members (id, organization_id, project_id, user_id, role_override, can_view_finances, can_edit)
      SELECT
        'pm-' || replace(gen_random_uuid()::text, '-', ''),
        v_inv.organization_id,
        p.id,
        v_profile_id,
        v_inv.role,
        v_inv.role IN ('admin', 'gestionnaire', 'comptable', 'particulier'),
        v_inv.role <> 'client'
      FROM public.projects p
      WHERE p.id = v_proj_id AND p.organization_id = v_inv.organization_id
      ON CONFLICT (organization_id, project_id, user_id) DO NOTHING;
    END LOOP;
  END IF;

  UPDATE public.invitations
  SET status = 'accepted', accepted_at = timezone('utc', now())
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'ok', true,
    'organization_id', v_inv.organization_id,
    'role', v_inv.role,
    'profile_id', v_profile_id
  );
END;
$$;

-- 10. Révocation stricte des privilèges PUBLIC/anon sur toutes les fonctions SECURITY DEFINER
REVOKE ALL ON FUNCTION public.btp_current_org_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_current_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_current_email() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_is_super_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_is_org_active_member(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_client_project_allowed(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_prevent_profile_privilege_escalation() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_enforce_same_organization_fk() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_handle_new_auth_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_receive_purchase_order(text, text, jsonb, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_apply_change_request(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_check_org_quota(text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_create_invitation(text, text, text, jsonb, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.btp_accept_invitation(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.btp_current_org_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_current_email() TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_is_org_active_member(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_client_project_allowed(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_receive_purchase_order(text, text, jsonb, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_apply_change_request(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_check_org_quota(text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_create_invitation(text, text, text, jsonb, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.btp_accept_invitation(text) TO authenticated;
