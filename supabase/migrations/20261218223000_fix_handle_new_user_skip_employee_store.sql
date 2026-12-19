-- ============================================================
-- FIX: Prevent handle_new_user from creating phantom dummy stores
-- when an employee is created via manage-employees (is_employee = true)
-- ============================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_store_id      UUID;
  new_user_number   TEXT;
  new_store_code    TEXT;
  new_slug          TEXT;
  company_name_val  TEXT;
  v_plan_id         TEXT;
  v_is_employee     BOOLEAN;
  v_target_store_id UUID;
  v_target_role     TEXT;
  counter           INTEGER;
BEGIN
  -- ── A. Número de usuario único ────────────────────────────────────────────
  SELECT COALESCE(MAX(CAST(SUBSTRING(user_number FROM 5) AS INTEGER)), 0) + 1
    INTO counter
    FROM public.profiles
   WHERE user_number LIKE 'USR-%';

  new_user_number := 'USR-' || LPAD(counter::TEXT, 6, '0');

  -- ── A2. Si es empleado creado por un comercio, NO crear tienda fantasma ───
  v_is_employee := COALESCE((NEW.raw_user_meta_data ->> 'is_employee')::boolean, false);
  IF v_is_employee AND NULLIF(TRIM(NEW.raw_user_meta_data ->> 'store_id'), '') IS NOT NULL THEN
    BEGIN
      v_target_store_id := (NEW.raw_user_meta_data ->> 'store_id')::uuid;
      v_target_role := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data ->> 'role'), ''), 'staff');

      INSERT INTO public.profiles (id, email, full_name, user_number, store_id, role, is_active)
      VALUES (
        NEW.id,
        LOWER(NEW.email),
        COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''), 'Empleado'),
        new_user_number,
        v_target_store_id,
        v_target_role,
        true
      )
      ON CONFLICT (id) DO UPDATE
        SET store_id  = EXCLUDED.store_id,
            role      = EXCLUDED.role,
            full_name = EXCLUDED.full_name,
            email     = EXCLUDED.email,
            is_active = true;

      RAISE LOG 'handle_new_user: employee profile created for user % in store %', NEW.id, v_target_store_id;
      RETURN NEW;
    EXCEPTION WHEN OTHERS THEN
      RAISE LOG 'handle_new_user employee branch FAILED for user %: SQLSTATE=% MSG=%', NEW.id, SQLSTATE, SQLERRM;
      RETURN NEW;
    END;
  END IF;

  -- ── B. Datos del registro (nuevo comercio) ────────────────────────────────
  company_name_val := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'company_name'), ''),
    'Mi Comercio ' || new_user_number
  );

  -- Validate plan_id: only accept known IDs, otherwise fall back to 'basic'
  v_plan_id := COALESCE(NEW.raw_user_meta_data ->> 'plan_id', 'basic');
  IF NOT EXISTS (SELECT 1 FROM public.subscription_plans WHERE id = v_plan_id) THEN
    RAISE LOG 'handle_new_user: unknown plan_id %, falling back to basic', v_plan_id;
    v_plan_id := 'basic';
  END IF;

  -- ── C. Códigos de tienda ──────────────────────────────────────────────────
  new_store_code := public.generate_store_code();
  new_slug       := public.generate_store_slug(company_name_val, new_store_code);

  IF EXISTS (SELECT 1 FROM public.stores WHERE slug = new_slug) THEN
    new_store_code := public.generate_store_code();
    new_slug       := public.generate_store_slug(company_name_val, new_store_code);
  END IF;

  -- ── D. Tienda ─────────────────────────────────────────────────────────────
  INSERT INTO public.stores (store_name, store_code, slug, owner_id, is_active)
  VALUES (company_name_val, new_store_code, new_slug, NEW.id, true)
  RETURNING id INTO new_store_id;

  -- ── E. Perfil ─────────────────────────────────────────────────────────────
  INSERT INTO public.profiles (id, email, full_name, user_number, store_id, role, is_active)
  VALUES (
    NEW.id,
    LOWER(NEW.email),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''), 'Usuario'),
    new_user_number,
    new_store_id,
    'admin',
    true
  );

  -- ── F. Rol ────────────────────────────────────────────────────────────────
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'admin')
  ON CONFLICT DO NOTHING;

  -- ── G. Suscripción ────────────────────────────────────────────────────────
  INSERT INTO public.company_subscriptions (
    company_id, plan_id, status, start_date, end_date, payment_method
  )
  VALUES (
    new_store_id, v_plan_id, 'active',
    now(), now() + INTERVAL '15 days',
    'trial'
  );

  -- ── H. Configuraciones ────────────────────────────────────────────────────
  INSERT INTO public.company_settings (store_id, company_name)
  VALUES (new_store_id, company_name_val)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.store_settings (store_id, shop_type)
  VALUES (new_store_id, COALESCE(NEW.raw_user_meta_data ->> 'shop_type', 'store'))
  ON CONFLICT (store_id) DO UPDATE
    SET shop_type = EXCLUDED.shop_type;

  -- ── I. Categorías por defecto ─────────────────────────────────────────────
  INSERT INTO public.categories (name, description, store_id) VALUES
    ('General',  'Productos generales',   new_store_id),
    ('Bebidas',  'Bebidas y líquidos',    new_store_id),
    ('Comida',   'Alimentos preparados',  new_store_id),
    ('Snacks',   'Bocadillos',            new_store_id)
  ON CONFLICT DO NOTHING;

  -- ── J. Secuencias de facturación ──────────────────────────────────────────
  INSERT INTO public.invoice_sequences (invoice_type_id, current_number, store_id)
  VALUES
    ('B01', 0, new_store_id),
    ('B02', 0, new_store_id),
    ('B03', 0, new_store_id),
    ('B14', 0, new_store_id),
    ('B15', 0, new_store_id),
    ('B16', 0, new_store_id)
  ON CONFLICT DO NOTHING;

  RAISE LOG 'handle_new_user: profile created successfully for user % (store %)', NEW.id, new_store_id;
  RETURN NEW;

EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'handle_new_user FAILED for user %: SQLSTATE=% MSG=%', NEW.id, SQLSTATE, SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
