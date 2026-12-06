-- ==============================================================================
-- RPC: AUTO-ELIMINACIÓN DE CUENTA POR EL PROPIO USUARIO (App Store & Google Play)
-- Permite que cualquier usuario autenticado elimine su propia cuenta (y su tienda
-- si es propietario) de forma permanente y segura usando auth.uid().
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.delete_own_account()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_store_id UUID;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Debes iniciar sesión para eliminar tu cuenta.');
  END IF;

  -- Buscar si este usuario es propietario de alguna tienda
  FOR v_store_id IN
    SELECT id FROM public.stores WHERE owner_id = v_user_id
  LOOP
    -- Nómina y Personal
    BEGIN
      DELETE FROM public.payroll_items WHERE payroll_id IN (SELECT id FROM public.payrolls WHERE store_id = v_store_id);
      DELETE FROM public.payrolls WHERE store_id = v_store_id;
      DELETE FROM public.employees WHERE store_id = v_store_id;
    EXCEPTION WHEN undefined_table THEN NULL;
    END;

    -- Facturación, Ventas y Pedidos abiertos
    BEGIN
      DELETE FROM public.open_order_items WHERE order_id IN (SELECT id FROM public.open_orders WHERE store_id = v_store_id);
      DELETE FROM public.open_orders WHERE store_id = v_store_id;
      DELETE FROM public.sale_items WHERE sale_id IN (SELECT id FROM public.sales WHERE store_id = v_store_id);
      DELETE FROM public.sales WHERE store_id = v_store_id;
      DELETE FROM public.invoice_sequences WHERE store_id = v_store_id;
    EXCEPTION WHEN undefined_table THEN NULL;
    END;

    -- Finanzas, Cajas y Movimientos
    BEGIN
      DELETE FROM public.cash_movements WHERE store_id = v_store_id;
      DELETE FROM public.cash_sessions WHERE store_id = v_store_id;
      DELETE FROM public.daily_closings WHERE store_id = v_store_id;
      DELETE FROM public.payment_reports WHERE company_id = v_store_id;
    EXCEPTION WHEN undefined_table THEN NULL;
    END;

    -- Compras, Proveedores y Gastos
    BEGIN
      DELETE FROM public.supplier_debts WHERE store_id = v_store_id;
      DELETE FROM public.suppliers WHERE store_id = v_store_id;
      DELETE FROM public.fixed_expenses WHERE store_id = v_store_id;
      DELETE FROM public.expenses WHERE store_id = v_store_id;
    EXCEPTION WHEN undefined_table THEN NULL;
    END;

    -- Clientes y Ofertas
    BEGIN
      DELETE FROM public.customers WHERE store_id = v_store_id;
      DELETE FROM public.product_offers WHERE store_id = v_store_id;
    EXCEPTION WHEN undefined_table THEN NULL;
    END;

    -- Inventario y Productos
    BEGIN
      DELETE FROM public.inventory_movements WHERE store_id = v_store_id;
      DELETE FROM public.saved_carts WHERE store_id = v_store_id;
      DELETE FROM public.pos_quick_notes WHERE store_id = v_store_id;
      DELETE FROM public.products WHERE store_id = v_store_id;
      DELETE FROM public.categories WHERE store_id = v_store_id;
    EXCEPTION WHEN undefined_table THEN NULL;
    END;

    -- Configuración y Suscripciones
    BEGIN
      DELETE FROM public.chat_messages WHERE store_id = v_store_id;
      DELETE FROM public.alanube_config WHERE store_id = v_store_id;
      DELETE FROM public.store_settings WHERE store_id = v_store_id;
      DELETE FROM public.company_settings WHERE store_id = v_store_id;
      DELETE FROM public.company_subscriptions WHERE company_id = v_store_id;
    EXCEPTION WHEN undefined_table THEN NULL;
    END;

    -- Eliminar la tienda
    DELETE FROM public.stores WHERE id = v_store_id;
  END LOOP;

  -- Si el usuario era empleado en otra tienda, desvincular su registro
  BEGIN
    DELETE FROM public.employees WHERE user_id = v_user_id;
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    DELETE FROM public.user_roles WHERE user_id = v_user_id;
  EXCEPTION WHEN undefined_table THEN NULL;
  END;

  BEGIN
    DELETE FROM public.profiles WHERE id = v_user_id;
  EXCEPTION WHEN undefined_table THEN NULL;
  END;

  -- Eliminar cuenta de autenticación de Supabase
  DELETE FROM auth.users WHERE id = v_user_id;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Tu cuenta y todos los datos asociados han sido eliminados permanentemente.'
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object(
    'success', false,
    'message', 'No se pudo eliminar la cuenta: ' || SQLERRM
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated;
