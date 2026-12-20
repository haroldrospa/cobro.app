-- ============================================================================
-- MÓDULO DE ASISTENCIA DE EMPLEADOS (Caja + Reconocimiento Facial + Kiosko Móvil)
-- ============================================================================

-- 1. Tabla principal de marcajes de asistencia
CREATE TABLE IF NOT EXISTS public.employee_attendance (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id        UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  profile_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  clock_in        TIMESTAMPTZ NOT NULL DEFAULT now(),
  clock_out       TIMESTAMPTZ NULL,
  duration_minutes INTEGER NULL,
  source          TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('cash_session', 'face_kiosk', 'manual')),
  cash_session_id UUID NULL REFERENCES public.cash_sessions(id) ON DELETE SET NULL,
  confidence      NUMERIC(5,4) NULL,
  notes           TEXT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_employee_attendance_store_clock_in
  ON public.employee_attendance (store_id, clock_in DESC);

CREATE INDEX IF NOT EXISTS idx_employee_attendance_profile_open
  ON public.employee_attendance (profile_id)
  WHERE clock_out IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_attendance_cash_session_unique
  ON public.employee_attendance (cash_session_id)
  WHERE cash_session_id IS NOT NULL;

-- 2. Perfiles biométricos faciales (embeddings 128D generados en el navegador)
CREATE TABLE IF NOT EXISTS public.employee_face_profiles (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id        UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  profile_id      UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  descriptors     JSONB NOT NULL,
  avatar_preview  TEXT NULL,
  enrolled_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_employee_face_profiles_store
  ON public.employee_face_profiles (store_id);

-- 3. Tokens de vinculación para dispositivo móvil con cámara (Kiosko de Asistencia)
CREATE TABLE IF NOT EXISTS public.attendance_kiosk_tokens (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      UUID NOT NULL UNIQUE REFERENCES public.stores(id) ON DELETE CASCADE,
  token         TEXT NOT NULL UNIQUE,
  device_name   TEXT NOT NULL DEFAULT 'Cámara de Asistencia',
  is_active     BOOLEAN NOT NULL DEFAULT true,
  last_seen_at  TIMESTAMPTZ NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Habilitar RLS
ALTER TABLE public.employee_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_face_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_kiosk_tokens ENABLE ROW LEVEL SECURITY;

-- Helper seguro para obtener store_id del usuario actual
CREATE OR REPLACE FUNCTION public.get_my_attendance_store_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT store_id FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

-- Políticas RLS: employee_attendance
DROP POLICY IF EXISTS "Store members view attendance" ON public.employee_attendance;
CREATE POLICY "Store members view attendance"
  ON public.employee_attendance FOR SELECT
  TO authenticated
  USING (store_id = public.get_my_attendance_store_id());

DROP POLICY IF EXISTS "Store members insert attendance" ON public.employee_attendance;
CREATE POLICY "Store members insert attendance"
  ON public.employee_attendance FOR INSERT
  TO authenticated
  WITH CHECK (store_id = public.get_my_attendance_store_id());

DROP POLICY IF EXISTS "Store members update attendance" ON public.employee_attendance;
CREATE POLICY "Store members update attendance"
  ON public.employee_attendance FOR UPDATE
  TO authenticated
  USING (store_id = public.get_my_attendance_store_id())
  WITH CHECK (store_id = public.get_my_attendance_store_id());

DROP POLICY IF EXISTS "Store members delete attendance" ON public.employee_attendance;
CREATE POLICY "Store members delete attendance"
  ON public.employee_attendance FOR DELETE
  TO authenticated
  USING (store_id = public.get_my_attendance_store_id());

-- Políticas RLS: employee_face_profiles
DROP POLICY IF EXISTS "Store members manage face profiles" ON public.employee_face_profiles;
CREATE POLICY "Store members manage face profiles"
  ON public.employee_face_profiles FOR ALL
  TO authenticated
  USING (store_id = public.get_my_attendance_store_id())
  WITH CHECK (store_id = public.get_my_attendance_store_id());

-- Políticas RLS: attendance_kiosk_tokens
DROP POLICY IF EXISTS "Store members manage kiosk tokens" ON public.attendance_kiosk_tokens;
CREATE POLICY "Store members manage kiosk tokens"
  ON public.attendance_kiosk_tokens FOR ALL
  TO authenticated
  USING (store_id = public.get_my_attendance_store_id())
  WITH CHECK (store_id = public.get_my_attendance_store_id());

-- 5. Trigger automático: calcular duration_minutes y updated_at
CREATE OR REPLACE FUNCTION public.compute_attendance_duration()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.clock_out IS NOT NULL AND NEW.clock_in IS NOT NULL THEN
    NEW.duration_minutes := GREATEST(0, ROUND(EXTRACT(EPOCH FROM (NEW.clock_out - NEW.clock_in)) / 60.0)::INTEGER);
  ELSE
    NEW.duration_minutes := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compute_attendance_duration ON public.employee_attendance;
CREATE TRIGGER trg_compute_attendance_duration
  BEFORE INSERT OR UPDATE ON public.employee_attendance
  FOR EACH ROW EXECUTE FUNCTION public.compute_attendance_duration();

-- 6. Trigger automático: sincronizar apertura y cierre de caja con asistencia
CREATE OR REPLACE FUNCTION public.sync_cash_session_to_attendance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_open_shift BOOLEAN;
  v_end_time       TIMESTAMPTZ;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.opened_by IS NOT NULL AND NEW.store_id IS NOT NULL THEN
      -- Si el empleado no tiene ya un turno abierto (ej. marcado con cámara facial), registrar entrada por caja
      SELECT EXISTS (
        SELECT 1
          FROM public.employee_attendance
         WHERE store_id = NEW.store_id
           AND profile_id = NEW.opened_by
           AND clock_out IS NULL
      ) INTO v_has_open_shift;

      IF NOT v_has_open_shift THEN
        INSERT INTO public.employee_attendance (
          store_id, profile_id, clock_in, source, cash_session_id, notes
        )
        VALUES (
          NEW.store_id,
          NEW.opened_by,
          COALESCE(NEW.opened_at, now()),
          'cash_session',
          NEW.id,
          'Entrada automática al abrir caja'
        )
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;
    RETURN NEW;

  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'closed' AND COALESCE(OLD.status, '') <> 'closed' THEN
      v_end_time := COALESCE(NEW.closed_at, now());
      UPDATE public.employee_attendance
         SET clock_out = v_end_time,
             notes = COALESCE(notes, 'Turno de caja') || ' · Salida automática al cerrar caja'
       WHERE cash_session_id = NEW.id
         AND clock_out IS NULL;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Nunca bloquear la apertura/cierre de caja por un error de asistencia
  RAISE LOG 'sync_cash_session_to_attendance error: %', SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_cash_session_attendance ON public.cash_sessions;
CREATE TRIGGER trg_sync_cash_session_attendance
  AFTER INSERT OR UPDATE ON public.cash_sessions
  FOR EACH ROW EXECUTE FUNCTION public.sync_cash_session_to_attendance();

-- 7. RPC para Kiosko Móvil: obtener tienda, empleados con rostro y estado actual
CREATE OR REPLACE FUNCTION public.get_kiosk_attendance_bundle(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_store_id    UUID;
  v_device_name TEXT;
  v_store_name  TEXT;
  v_employees   JSONB;
  v_recent_logs JSONB;
BEGIN
  SELECT store_id, device_name
    INTO v_store_id, v_device_name
    FROM public.attendance_kiosk_tokens
   WHERE token = p_token
     AND is_active = true
   LIMIT 1;

  IF v_store_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Enlace de kiosko inválido o desactivado.');
  END IF;

  UPDATE public.attendance_kiosk_tokens
     SET last_seen_at = now()
   WHERE token = p_token;

  SELECT COALESCE(cs.company_name, s.store_name, 'Mi Comercio')
    INTO v_store_name
    FROM public.stores s
    LEFT JOIN public.company_settings cs ON cs.store_id = s.id
   WHERE s.id = v_store_id
   LIMIT 1;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'full_name', p.full_name,
      'role', p.role,
      'has_face', (fp.id IS NOT NULL),
      'descriptors', fp.descriptors,
      'avatar_preview', fp.avatar_preview,
      'open_attendance_id', oa.id,
      'open_clock_in', oa.clock_in
    ) ORDER BY p.full_name
  ), '[]'::jsonb)
    INTO v_employees
    FROM public.profiles p
    LEFT JOIN public.employee_face_profiles fp
      ON fp.profile_id = p.id AND fp.store_id = v_store_id
    LEFT JOIN LATERAL (
      SELECT id, clock_in
        FROM public.employee_attendance ea
       WHERE ea.profile_id = p.id
         AND ea.store_id = v_store_id
         AND ea.clock_out IS NULL
       ORDER BY ea.clock_in DESC
       LIMIT 1
    ) oa ON true
   WHERE p.store_id = v_store_id
     AND COALESCE(p.is_active, true) = true;

  SELECT COALESCE(jsonb_agg(row_data), '[]'::jsonb)
    INTO v_recent_logs
    FROM (
      SELECT jsonb_build_object(
        'id', ea.id,
        'profile_id', ea.profile_id,
        'employee_name', p.full_name,
        'clock_in', ea.clock_in,
        'clock_out', ea.clock_out,
        'duration_minutes', ea.duration_minutes,
        'source', ea.source
      ) AS row_data
        FROM public.employee_attendance ea
        JOIN public.profiles p ON p.id = ea.profile_id
       WHERE ea.store_id = v_store_id
         AND ea.clock_in >= date_trunc('day', now())
       ORDER BY COALESCE(ea.clock_out, ea.clock_in) DESC
       LIMIT 15
    ) sub;

  RETURN jsonb_build_object(
    'store_id', v_store_id,
    'store_name', v_store_name,
    'device_name', v_device_name,
    'employees', v_employees,
    'recent_logs', v_recent_logs
  );
END;
$$;

-- 8. RPC para Kiosko Móvil: marcar entrada o salida por reconocimiento facial
CREATE OR REPLACE FUNCTION public.kiosk_punch_attendance(
  p_token      TEXT,
  p_profile_id UUID,
  p_confidence NUMERIC DEFAULT NULL,
  p_mode       TEXT DEFAULT 'auto'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_store_id       UUID;
  v_employee_name  TEXT;
  v_open_record    RECORD;
  v_last_event_at  TIMESTAMPTZ;
  v_new_id         UUID;
  v_now            TIMESTAMPTZ := now();
  v_duration_min   INTEGER;
BEGIN
  SELECT store_id
    INTO v_store_id
    FROM public.attendance_kiosk_tokens
   WHERE token = p_token
     AND is_active = true
   LIMIT 1;

  IF v_store_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Token de kiosko inválido o revocado.');
  END IF;

  SELECT full_name
    INTO v_employee_name
    FROM public.profiles
   WHERE id = p_profile_id
     AND store_id = v_store_id
     AND COALESCE(is_active, true) = true
   LIMIT 1;

  IF v_employee_name IS NULL THEN
    RETURN jsonb_build_object('error', 'Empleado no encontrado o inactivo en este comercio.');
  END IF;

  -- Protección anti-doble marcaje (cooldown mínimo de 10 minutos = 600 segundos)
  SELECT MAX(COALESCE(clock_out, clock_in))
    INTO v_last_event_at
    FROM public.employee_attendance
   WHERE store_id = v_store_id
     AND profile_id = p_profile_id;

  IF v_last_event_at IS NOT NULL AND EXTRACT(EPOCH FROM (v_now - v_last_event_at)) < 600 THEN
    RETURN jsonb_build_object(
      'cooldown', true,
      'employee_name', v_employee_name,
      'minutes_remaining', GREATEST(1, CEIL((600 - EXTRACT(EPOCH FROM (v_now - v_last_event_at))) / 60.0)::INTEGER),
      'message', v_employee_name || ' ya ponchó recientemente. Espera ' ||
        GREATEST(1, CEIL((600 - EXTRACT(EPOCH FROM (v_now - v_last_event_at))) / 60.0)::INTEGER) ||
        ' min para volver a marcar.'
    );
  END IF;

  -- Buscar turno abierto actual
  SELECT id, clock_in
    INTO v_open_record
    FROM public.employee_attendance
   WHERE store_id = v_store_id
     AND profile_id = p_profile_id
     AND clock_out IS NULL
   ORDER BY clock_in DESC
   LIMIT 1;

  IF v_open_record.id IS NOT NULL THEN
    IF p_mode = 'clock_in' THEN
      RETURN jsonb_build_object(
        'already_in', true,
        'employee_name', v_employee_name,
        'clock_in', v_open_record.clock_in,
        'message', v_employee_name || ' ya tiene una entrada abierta.'
      );
    END IF;

    -- Marcar SALIDA
    v_duration_min := GREATEST(0, ROUND(EXTRACT(EPOCH FROM (v_now - v_open_record.clock_in)) / 60.0)::INTEGER);

    UPDATE public.employee_attendance
       SET clock_out = v_now,
           duration_minutes = v_duration_min,
           confidence = COALESCE(p_confidence, confidence)
     WHERE id = v_open_record.id;

    RETURN jsonb_build_object(
      'success', true,
      'action', 'clock_out',
      'record_id', v_open_record.id,
      'employee_name', v_employee_name,
      'clock_in', v_open_record.clock_in,
      'clock_out', v_now,
      'duration_minutes', v_duration_min
    );
  ELSE
    IF p_mode = 'clock_out' THEN
      RETURN jsonb_build_object(
        'not_clocked_in', true,
        'employee_name', v_employee_name,
        'message', v_employee_name || ' no tiene una entrada abierta para marcar salida.'
      );
    END IF;

    -- Marcar ENTRADA
    INSERT INTO public.employee_attendance (
      store_id, profile_id, clock_in, source, confidence, notes
    )
    VALUES (
      v_store_id, p_profile_id, v_now, 'face_kiosk', p_confidence, 'Marcado con reconocimiento facial'
    )
    RETURNING id INTO v_new_id;

    RETURN jsonb_build_object(
      'success', true,
      'action', 'clock_in',
      'record_id', v_new_id,
      'employee_name', v_employee_name,
      'clock_in', v_now
    );
  END IF;
END;
$$;

-- 9. RPC para registrar rostro directamente desde el dispositivo móvil vinculado
CREATE OR REPLACE FUNCTION public.kiosk_enroll_face(
  p_token          TEXT,
  p_profile_id     UUID,
  p_descriptors    JSONB,
  p_avatar_preview TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_store_id      UUID;
  v_employee_name TEXT;
BEGIN
  SELECT store_id
    INTO v_store_id
    FROM public.attendance_kiosk_tokens
   WHERE token = p_token
     AND is_active = true
   LIMIT 1;

  IF v_store_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Token de kiosko inválido o revocado.');
  END IF;

  SELECT full_name
    INTO v_employee_name
    FROM public.profiles
   WHERE id = p_profile_id
     AND store_id = v_store_id
   LIMIT 1;

  IF v_employee_name IS NULL THEN
    RETURN jsonb_build_object('error', 'Empleado no pertenece a este comercio.');
  END IF;

  INSERT INTO public.employee_face_profiles (store_id, profile_id, descriptors, avatar_preview, enrolled_at, updated_at)
  VALUES (v_store_id, p_profile_id, p_descriptors, p_avatar_preview, now(), now())
  ON CONFLICT (profile_id) DO UPDATE
    SET descriptors    = EXCLUDED.descriptors,
        avatar_preview = COALESCE(EXCLUDED.avatar_preview, employee_face_profiles.avatar_preview),
        updated_at     = now();

  RETURN jsonb_build_object(
    'success', true,
    'employee_name', v_employee_name
  );
END;
$$;

-- Permisos de ejecución para el Kiosko (público autenticado por token)
GRANT EXECUTE ON FUNCTION public.get_kiosk_attendance_bundle(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kiosk_punch_attendance(TEXT, UUID, NUMERIC, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kiosk_enroll_face(TEXT, UUID, JSONB, TEXT) TO anon, authenticated;

-- 10. Habilitar Realtime para sincronización instantánea entre móvil y panel
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.employee_attendance;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.employee_face_profiles;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
