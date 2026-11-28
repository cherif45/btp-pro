-- ============================================================================
-- BTP PRO — Migration 002 : Sécurité RLS Multi-Tenant, RBAC & Supabase Storage
-- Règle d'or : L'utilisateur client ne peut JAMAIS s'auto-promouvoir,
-- ni lire une autre organisation, ni accéder aux médias privés ou salaires.
-- ============================================================================

-- Fonctions de contexte sécurisées (SECURITY DEFINER + search_path verrouillé)
CREATE OR REPLACE FUNCTION public.btp_current_org_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.organization_id
  FROM public.profiles p
  WHERE p.auth_user_id = auth.uid()
    AND p.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.btp_current_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.role
  FROM public.profiles p
  WHERE p.auth_user_id = auth.uid()
    AND p.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.btp_is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.btp_current_role() = 'super_admin', false);
$$;

CREATE OR REPLACE FUNCTION public.btp_is_org_active_member(p_org_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.organizations o ON o.id = p.organization_id
    WHERE p.auth_user_id = auth.uid()
      AND p.status = 'active'
      AND o.status = 'active'
      AND p.organization_id = p_org_id
  );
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
    WHEN public.btp_current_role() <> 'client' THEN true
    WHEN p_project_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.client_portal_configs c
      WHERE c.organization_id = p_org_id
        AND c.project_id = p_project_id
        AND c.enabled = true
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

-- Verrou anti-escalade de privilèges sur public.profiles
CREATE OR REPLACE FUNCTION public.btp_prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_org text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  v_role := public.btp_current_role();
  v_org := public.btp_current_org_id();

  IF v_role = 'super_admin' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Un utilisateur non-super-admin ne peut changer ni son organization_id ni son propre rôle
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
      RAISE EXCEPTION 'Changement d''organisation interdit';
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
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.btp_prevent_profile_privilege_escalation();

-- Activation RLS sur les 32 tables
ALTER TABLE public.saas_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.construction_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.phases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materials_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.depots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.part_material_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.architectural_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_simulations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quality_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safety_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ppe_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_portal_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_equipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_interventions ENABLE ROW LEVEL SECURITY;

-- 1. saas_plans : lecture authentifiée, écriture super_admin
DROP POLICY IF EXISTS saas_plans_select ON public.saas_plans;
CREATE POLICY saas_plans_select ON public.saas_plans FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS saas_plans_admin_all ON public.saas_plans;
CREATE POLICY saas_plans_admin_all ON public.saas_plans FOR ALL TO authenticated
  USING (public.btp_is_super_admin()) WITH CHECK (public.btp_is_super_admin());

-- 2. organizations : isolation stricte + super_admin
DROP POLICY IF EXISTS org_select ON public.organizations;
CREATE POLICY org_select ON public.organizations FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR id = public.btp_current_org_id());
DROP POLICY IF EXISTS org_admin_manage ON public.organizations;
CREATE POLICY org_admin_manage ON public.organizations FOR ALL TO authenticated
  USING (public.btp_is_super_admin()) WITH CHECK (public.btp_is_super_admin());

-- 3. profiles : lecture dans son org (ou super_admin), mise à jour contrôlée
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
  USING (
    public.btp_is_super_admin()
    OR auth_user_id = auth.uid()
    OR (organization_id = public.btp_current_org_id() AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier'))
  );
DROP POLICY IF EXISTS profiles_update_self_or_admin ON public.profiles;
CREATE POLICY profiles_update_self_or_admin ON public.profiles FOR UPDATE TO authenticated
  USING (
    public.btp_is_super_admin()
    OR auth_user_id = auth.uid()
    OR (organization_id = public.btp_current_org_id() AND public.btp_current_role() = 'admin')
  )
  WITH CHECK (
    public.btp_is_super_admin()
    OR organization_id = public.btp_current_org_id()
  );

-- 4. projects : client limité aux projets autorisés
DROP POLICY IF EXISTS projects_select ON public.projects;
CREATE POLICY projects_select ON public.projects FOR SELECT TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (public.btp_is_org_active_member(organization_id) AND public.btp_client_project_allowed(organization_id, id, 'enabled'))
  );
DROP POLICY IF EXISTS projects_write ON public.projects;
CREATE POLICY projects_write ON public.projects FOR ALL TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier'))
  )
  WITH CHECK (
    public.btp_is_super_admin()
    OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier'))
  );

-- Macro pattern pour tables projet standard (parts, phases, requirements, quality, safety, maintenance)
-- construction_parts
DROP POLICY IF EXISTS parts_select ON public.construction_parts;
CREATE POLICY parts_select ON public.construction_parts FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_client_project_allowed(organization_id, project_id, 'enabled')));
DROP POLICY IF EXISTS parts_write ON public.construction_parts;
CREATE POLICY parts_write ON public.construction_parts FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')));

-- phases
DROP POLICY IF EXISTS phases_select ON public.phases;
CREATE POLICY phases_select ON public.phases FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_client_project_allowed(organization_id, project_id, 'schedule')));
DROP POLICY IF EXISTS phases_write ON public.phases;
CREATE POLICY phases_write ON public.phases FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')));

-- tasks
DROP POLICY IF EXISTS tasks_select ON public.tasks;
CREATE POLICY tasks_select ON public.tasks FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_client_project_allowed(organization_id, project_id, 'schedule')));
DROP POLICY IF EXISTS tasks_write ON public.tasks;
CREATE POLICY tasks_write ON public.tasks FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')));

-- materials_catalog, depots, part_material_requirements, stock_movements
DROP POLICY IF EXISTS materials_org_select ON public.materials_catalog;
CREATE POLICY materials_org_select ON public.materials_catalog FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'));
DROP POLICY IF EXISTS materials_org_write ON public.materials_catalog;
CREATE POLICY materials_org_write ON public.materials_catalog FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'magasinier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'magasinier')));

DROP POLICY IF EXISTS depots_org_select ON public.depots;
CREATE POLICY depots_org_select ON public.depots FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'));
DROP POLICY IF EXISTS depots_org_write ON public.depots;
CREATE POLICY depots_org_write ON public.depots FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'magasinier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'magasinier')));

DROP POLICY IF EXISTS reqs_org_select ON public.part_material_requirements;
CREATE POLICY reqs_org_select ON public.part_material_requirements FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'));
DROP POLICY IF EXISTS reqs_org_write ON public.part_material_requirements;
CREATE POLICY reqs_org_write ON public.part_material_requirements FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'magasinier', 'chef_chantier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'magasinier', 'chef_chantier')));

DROP POLICY IF EXISTS movements_org_select ON public.stock_movements;
CREATE POLICY movements_org_select ON public.stock_movements FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'));
DROP POLICY IF EXISTS movements_org_write ON public.stock_movements;
CREATE POLICY movements_org_write ON public.stock_movements FOR INSERT TO authenticated
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'magasinier', 'chef_chantier')));

-- expenses : strict RBAC finances (ouvrier & magasinier refusés, client limité aux autorisées non annulées)
DROP POLICY IF EXISTS expenses_select ON public.expenses;
CREATE POLICY expenses_select ON public.expenses FOR SELECT TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (
      public.btp_is_org_active_member(organization_id)
      AND public.btp_current_role() NOT IN ('ouvrier', 'magasinier')
      AND (
        public.btp_current_role() <> 'client'
        OR (status <> 'annulee' AND public.btp_client_project_allowed(organization_id, project_id, 'expenses'))
      )
    )
  );
DROP POLICY IF EXISTS expenses_write ON public.expenses;
CREATE POLICY expenses_write ON public.expenses FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'comptable')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'comptable')));

-- suppliers & purchase_orders : masqués pour client et ouvrier
DROP POLICY IF EXISTS suppliers_select ON public.suppliers;
CREATE POLICY suppliers_select ON public.suppliers FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() NOT IN ('client', 'ouvrier')));
DROP POLICY IF EXISTS suppliers_write ON public.suppliers;
CREATE POLICY suppliers_write ON public.suppliers FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'comptable', 'magasinier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'comptable', 'magasinier')));

DROP POLICY IF EXISTS orders_select ON public.purchase_orders;
CREATE POLICY orders_select ON public.purchase_orders FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() NOT IN ('client', 'ouvrier')));
DROP POLICY IF EXISTS orders_write ON public.purchase_orders;
CREATE POLICY orders_write ON public.purchase_orders FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'comptable', 'magasinier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'comptable', 'magasinier')));

-- workers & attendances : salaires/RH strictement protégés
DROP POLICY IF EXISTS workers_select ON public.workers;
CREATE POLICY workers_select ON public.workers FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier', 'comptable')));
DROP POLICY IF EXISTS workers_write ON public.workers;
CREATE POLICY workers_write ON public.workers FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier', 'comptable')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier', 'comptable')));

DROP POLICY IF EXISTS attendances_select ON public.attendances;
CREATE POLICY attendances_select ON public.attendances FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier', 'comptable')));
DROP POLICY IF EXISTS attendances_write ON public.attendances;
CREATE POLICY attendances_write ON public.attendances FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')));

-- daily_reports
DROP POLICY IF EXISTS reports_select ON public.daily_reports;
CREATE POLICY reports_select ON public.daily_reports FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_client_project_allowed(organization_id, project_id, 'daily_reports')));
DROP POLICY IF EXISTS reports_write ON public.daily_reports;
CREATE POLICY reports_write ON public.daily_reports FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')));

-- media_categories, project_media, project_documents (contrôle strict is_private + portail client)
DROP POLICY IF EXISTS media_cats_select ON public.media_categories;
CREATE POLICY media_cats_select ON public.media_categories FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR public.btp_is_org_active_member(organization_id));
DROP POLICY IF EXISTS media_cats_write ON public.media_categories;
CREATE POLICY media_cats_write ON public.media_categories FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')));

DROP POLICY IF EXISTS project_media_select ON public.project_media;
CREATE POLICY project_media_select ON public.project_media FOR SELECT TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (
      public.btp_is_org_active_member(organization_id)
      AND (NOT is_private OR public.btp_current_role() IN ('super_admin', 'admin', 'particulier', 'gestionnaire', 'chef_chantier', 'comptable'))
      AND public.btp_client_project_allowed(organization_id, project_id, 'media')
    )
  );
DROP POLICY IF EXISTS project_media_insert ON public.project_media;
CREATE POLICY project_media_insert ON public.project_media FOR INSERT TO authenticated
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'));
DROP POLICY IF EXISTS project_media_update_delete ON public.project_media;
CREATE POLICY project_media_update_delete ON public.project_media FOR DELETE TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier')));

DROP POLICY IF EXISTS project_docs_select ON public.project_documents;
CREATE POLICY project_docs_select ON public.project_documents FOR SELECT TO authenticated
  USING (
    public.btp_is_super_admin()
    OR (
      public.btp_is_org_active_member(organization_id)
      AND (NOT is_private OR public.btp_current_role() IN ('super_admin', 'admin', 'particulier', 'gestionnaire', 'chef_chantier', 'comptable'))
      AND (public.btp_current_role() <> 'client' OR public.btp_client_project_allowed(organization_id, project_id, 'documents'))
    )
  );
DROP POLICY IF EXISTS project_docs_insert ON public.project_documents;
CREATE POLICY project_docs_insert ON public.project_documents FOR INSERT TO authenticated
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'));
DROP POLICY IF EXISTS project_docs_delete ON public.project_documents;
CREATE POLICY project_docs_delete ON public.project_documents FOR DELETE TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier')));

-- notifications
DROP POLICY IF EXISTS notifications_org_select ON public.notifications;
CREATE POLICY notifications_org_select ON public.notifications FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR public.btp_is_org_active_member(organization_id));
DROP POLICY IF EXISTS notifications_org_write ON public.notifications;
CREATE POLICY notifications_org_write ON public.notifications FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR public.btp_is_org_active_member(organization_id))
  WITH CHECK (public.btp_is_super_admin() OR public.btp_is_org_active_member(organization_id));

-- audit_logs : append-only (pas d'UPDATE ni DELETE)
DROP POLICY IF EXISTS audit_select ON public.audit_logs;
CREATE POLICY audit_select ON public.audit_logs FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'comptable')));
DROP POLICY IF EXISTS audit_insert ON public.audit_logs;
CREATE POLICY audit_insert ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.btp_is_super_admin() OR organization_id = public.btp_current_org_id());

-- project_change_requests (approbation réservée admin/particulier/gestionnaire/super_admin)
DROP POLICY IF EXISTS changes_select ON public.project_change_requests;
CREATE POLICY changes_select ON public.project_change_requests FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_client_project_allowed(organization_id, project_id, 'enabled')));
DROP POLICY IF EXISTS changes_insert ON public.project_change_requests;
CREATE POLICY changes_insert ON public.project_change_requests FOR INSERT TO authenticated
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'ouvrier'));
DROP POLICY IF EXISTS changes_update ON public.project_change_requests;
CREATE POLICY changes_update ON public.project_change_requests FOR UPDATE TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier')));

-- architectural_designs & budget_simulations
DROP POLICY IF EXISTS arch_org_all ON public.architectural_designs;
CREATE POLICY arch_org_all ON public.architectural_designs FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')));

DROP POLICY IF EXISTS sims_org_all ON public.budget_simulations;
CREATE POLICY sims_org_all ON public.budget_simulations FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'comptable')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'comptable')));

-- quality_checks, safety_incidents, ppe_assignments
DROP POLICY IF EXISTS quality_org_all ON public.quality_checks;
CREATE POLICY quality_org_all ON public.quality_checks FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier')));

DROP POLICY IF EXISTS safety_org_all ON public.safety_incidents;
CREATE POLICY safety_org_all ON public.safety_incidents FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier', 'magasinier')));

DROP POLICY IF EXISTS ppe_org_all ON public.ppe_assignments;
CREATE POLICY ppe_org_all ON public.ppe_assignments FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier', 'magasinier')));

-- client_portal_configs & client_observations
DROP POLICY IF EXISTS portal_cfg_select ON public.client_portal_configs;
CREATE POLICY portal_cfg_select ON public.client_portal_configs FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR public.btp_is_org_active_member(organization_id));
DROP POLICY IF EXISTS portal_cfg_write ON public.client_portal_configs;
CREATE POLICY portal_cfg_write ON public.client_portal_configs FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier')))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier')));

DROP POLICY IF EXISTS client_obs_select ON public.client_observations;
CREATE POLICY client_obs_select ON public.client_observations FOR SELECT TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_client_project_allowed(organization_id, project_id, 'observations')));
DROP POLICY IF EXISTS client_obs_insert ON public.client_observations;
CREATE POLICY client_obs_insert ON public.client_observations FOR INSERT TO authenticated
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_client_project_allowed(organization_id, project_id, 'observations')));

-- maintenance_equipments & maintenance_interventions
DROP POLICY IF EXISTS maint_eq_org ON public.maintenance_equipments;
CREATE POLICY maint_eq_org ON public.maintenance_equipments FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier', 'comptable')));

DROP POLICY IF EXISTS maint_int_org ON public.maintenance_interventions;
CREATE POLICY maint_int_org ON public.maintenance_interventions FOR ALL TO authenticated
  USING (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() <> 'client'))
  WITH CHECK (public.btp_is_super_admin() OR (public.btp_is_org_active_member(organization_id) AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier', 'chef_chantier', 'comptable')));

-- ============================================================================
-- BUCKETS SUPABASE STORAGE PRIVÉS & POLITIQUES storage.objects
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'btp-documents',
    'btp-documents',
    false,
    26214400, -- 25 Mo
    ARRAY[
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
      'text/plain',
      'application/acad',
      'image/vnd.dwg',
      'application/dxf'
    ]
  ),
  (
    'btp-site-photos',
    'btp-site-photos',
    false,
    52428800, -- 50 Mo
    ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic', 'video/mp4', 'video/webm', 'video/quicktime']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Convention chemin objet : <organization_id>/<project_id|general>/<filename>
DROP POLICY IF EXISTS btp_storage_select ON storage.objects;
CREATE POLICY btp_storage_select ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id IN ('btp-documents', 'btp-site-photos')
    AND (
      public.btp_is_super_admin()
      OR (
        (storage.foldername(name))[1] = public.btp_current_org_id()
        AND (
          public.btp_current_role() <> 'client'
          OR public.btp_client_project_allowed(
            public.btp_current_org_id(),
            (storage.foldername(name))[2],
            CASE WHEN bucket_id = 'btp-site-photos' THEN 'media' ELSE 'documents' END
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS btp_storage_insert ON storage.objects;
CREATE POLICY btp_storage_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('btp-documents', 'btp-site-photos')
    AND (
      public.btp_is_super_admin()
      OR (
        (storage.foldername(name))[1] = public.btp_current_org_id()
        AND public.btp_current_role() <> 'client'
      )
    )
  );

DROP POLICY IF EXISTS btp_storage_delete ON storage.objects;
CREATE POLICY btp_storage_delete ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id IN ('btp-documents', 'btp-site-photos')
    AND (
      public.btp_is_super_admin()
      OR (
        (storage.foldername(name))[1] = public.btp_current_org_id()
        AND public.btp_current_role() IN ('admin', 'gestionnaire', 'particulier')
      )
    )
  );
