-- ============================================================================
-- BTP PRO — Migration 003 : RPC Transactionnelles Atomiques & Migration Locale
-- Garantit l'atomicité des réceptions de commandes, variantes et imports locaux.
-- ============================================================================

-- 1. Réception atomique d'une commande fournisseur (Commande + Stock + Besoins + Dépense optionnelle + Audit)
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
  v_order public.purchase_orders%ROWTYPE;
  v_item jsonb;
  v_new_items jsonb := '[]'::jsonb;
  v_delta numeric;
  v_prev_deliv numeric;
  v_req_qty numeric;
  v_all_delivered boolean := true;
  v_any_delivered boolean := false;
  v_total_received_value numeric := 0;
  v_today text := to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD');
BEGIN
  IF v_role NOT IN ('super_admin', 'admin', 'gestionnaire', 'particulier', 'magasinier', 'comptable') THEN
    RAISE EXCEPTION 'Rôle non autorisé à réceptionner une commande';
  END IF;

  SELECT * INTO v_order FROM public.purchase_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable: %', p_order_id;
  END IF;

  IF v_role <> 'super_admin' AND v_order.organization_id <> v_org_id THEN
    RAISE EXCEPTION 'Isolation multi-tenant: commande hors organisation';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_order.items)
  LOOP
    v_prev_deliv := COALESCE((v_item->>'deliveredQty')::numeric, 0);
    v_req_qty := COALESCE((v_item->>'quantity')::numeric, 0);
    v_delta := GREATEST(
      0,
      LEAST(
        v_req_qty - v_prev_deliv,
        COALESCE((p_delivered_qtys->>(v_item->>'materialId'))::numeric, 0)
      )
    );

    IF v_delta > 0 THEN
      v_any_delivered := true;
      v_total_received_value := v_total_received_value + (v_delta * COALESCE((v_item->>'unitPrice')::numeric, 0));

      INSERT INTO public.stock_movements (
        id, organization_id, project_id, part_id, depot_id, material_id, type, quantity, date, user_name, reason, reference
      ) VALUES (
        'mov-' || replace(gen_random_uuid()::text, '-', ''),
        v_order.organization_id,
        v_order.project_id,
        NULLIF(v_order.part_id, ''),
        p_depot_id,
        v_item->>'materialId',
        'entree',
        v_delta,
        v_today,
        COALESCE((SELECT name FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1), 'Système'),
        'Réception commande ' || v_order.reference,
        v_order.reference
      );

      INSERT INTO public.part_material_requirements (
        id, organization_id, project_id, part_id, material_id, depot_id,
        planned_qty, ordered_qty, received_qty, used_qty, lost_qty, estimated_unit_price, actual_total_cost
      ) VALUES (
        'req-' || replace(gen_random_uuid()::text, '-', ''),
        v_order.organization_id,
        v_order.project_id,
        v_order.part_id,
        v_item->>'materialId',
        p_depot_id,
        0,
        v_req_qty,
        v_delta,
        0,
        0,
        COALESCE((v_item->>'unitPrice')::numeric, 0),
        v_delta * COALESCE((v_item->>'unitPrice')::numeric, 0)
      )
      ON CONFLICT (organization_id, project_id, part_id, material_id, depot_id)
      DO UPDATE SET
        received_qty = public.part_material_requirements.received_qty + EXCLUDED.received_qty,
        actual_total_cost = public.part_material_requirements.actual_total_cost + EXCLUDED.actual_total_cost;
    END IF;

    IF (v_prev_deliv + v_delta) < v_req_qty THEN
      v_all_delivered := false;
    END IF;

    v_new_items := v_new_items || jsonb_build_array(
      jsonb_set(v_item, '{deliveredQty}', to_jsonb(v_prev_deliv + v_delta))
    );
  END LOOP;

  UPDATE public.purchase_orders
  SET
    items = v_new_items,
    status = CASE
      WHEN v_all_delivered THEN 'livree'
      WHEN v_any_delivered THEN 'livraison_partielle'
      ELSE v_order.status
    END
  WHERE id = v_order.id;

  IF p_record_expense AND v_total_received_value > 0 THEN
    INSERT INTO public.expenses (
      id, organization_id, project_id, part_id, supplier_id, label, category, stage,
      amount, paid_amount, date, payment_method, receipt_ref, author_name, status
    ) VALUES (
      'exp-' || replace(gen_random_uuid()::text, '-', ''),
      v_order.organization_id,
      v_order.project_id,
      v_order.part_id,
      v_order.supplier_id,
      'Réception commande ' || v_order.reference,
      'Matériaux',
      'facture_recue',
      v_total_received_value,
      0,
      v_today,
      p_payment_method,
      v_order.reference || '-REC',
      COALESCE((SELECT name FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1), 'Système'),
      'validee'
    );
  END IF;

  INSERT INTO public.audit_logs (id, organization_id, actor_name, action, entity, details, timestamp)
  VALUES (
    'aud-' || replace(gen_random_uuid()::text, '-', ''),
    v_order.organization_id,
    COALESCE((SELECT name FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1), 'Système'),
    'RECEPTION_COMMANDE_ATOMIQUE',
    'PurchaseOrder',
    'Commande ' || v_order.reference || ' réceptionnée sur dépôt ' || p_depot_id,
    to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD HH24:MI')
  );

  RETURN jsonb_build_object('ok', true, 'order_id', v_order.id, 'total_received_value', v_total_received_value);
END;
$$;

-- 2. Application atomique d'une demande de modification/variante approuvée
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
  v_req public.project_change_requests%ROWTYPE;
BEGIN
  IF v_role NOT IN ('super_admin', 'admin', 'gestionnaire', 'particulier') THEN
    RAISE EXCEPTION 'Permissions insuffisantes pour approuver ou appliquer une modification';
  END IF;

  SELECT * INTO v_req FROM public.project_change_requests WHERE id = p_change_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variante introuvable: %', p_change_id;
  END IF;

  IF v_role <> 'super_admin' AND v_req.organization_id <> v_org_id THEN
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
    COALESCE((SELECT name FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1), 'Système'),
    'APPLICATION_VARIANTE_PROJET',
    'ProjectChangeRequest',
    'Variante "' || v_req.title || '" appliquée au budget (delta ' || v_req.estimated_cost_delta || ' XOF)',
    to_char(timezone('Africa/Dakar', now()), 'YYYY-MM-DD HH24:MI')
  );

  RETURN jsonb_build_object('ok', true, 'applied_delta_xof', v_req.estimated_cost_delta);
END;
$$;
