-- ============================================================================
-- FIX DEFINITIVO: Pedidos públicos de Tienda Online y QR / Tablet de Mesas
-- Ejecutar una sola vez en Supabase -> SQL Editor
-- ============================================================================

-- 1. Asegurar función helper SECURITY DEFINER para validar órdenes web públicas
CREATE OR REPLACE FUNCTION public.is_public_web_order(_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.open_orders o
    WHERE o.id = _order_id
      AND o.source = 'web'
      AND o.profile_id IS NULL
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_public_web_order(uuid) TO anon, authenticated;

-- 2. Reemplazar política INSERT en open_order_items para anon y authenticated
DROP POLICY IF EXISTS "Insert items for web orders" ON public.open_order_items;
DROP POLICY IF EXISTS "Insert items for own order or web checkout" ON public.open_order_items;
DROP POLICY IF EXISTS "Public can insert order items" ON public.open_order_items;

CREATE POLICY "Insert items for web orders"
ON public.open_order_items
FOR INSERT
TO anon, authenticated
WITH CHECK (
  public.is_public_web_order(order_id)
);

-- 3. RPC atómica para crear orden pública + ítems en una sola transacción
CREATE OR REPLACE FUNCTION public.create_public_store_order(
  p_store_id uuid,
  p_customer_name text,
  p_customer_phone text DEFAULT NULL,
  p_customer_email text DEFAULT NULL,
  p_customer_address text DEFAULT NULL,
  p_payment_method text DEFAULT 'pending',
  p_subtotal numeric DEFAULT 0,
  p_discount_total numeric DEFAULT 0,
  p_tax_total numeric DEFAULT 0,
  p_total numeric DEFAULT 0,
  p_notes text DEFAULT NULL,
  p_order_status text DEFAULT 'pending',
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id uuid := gen_random_uuid();
  v_order_number text;
  v_safe_status text;
  v_item jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.stores s WHERE s.id = p_store_id AND s.is_active = true
  ) THEN
    RAISE EXCEPTION 'Tienda no encontrada o inactiva';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'El pedido debe contener al menos un producto';
  END IF;

  v_safe_status := CASE
    WHEN p_order_status IN ('pending', 'preparing') THEN p_order_status
    ELSE 'pending'
  END;

  v_order_number := public.generate_order_number('web');

  INSERT INTO public.open_orders (
    id,
    order_number,
    store_id,
    customer_name,
    customer_phone,
    customer_email,
    customer_address,
    payment_method,
    subtotal,
    discount_total,
    tax_total,
    total,
    notes,
    source,
    order_status,
    payment_status,
    profile_id
  ) VALUES (
    v_order_id,
    v_order_number,
    p_store_id,
    COALESCE(NULLIF(trim(p_customer_name), ''), 'Cliente'),
    NULLIF(trim(COALESCE(p_customer_phone, '')), ''),
    NULLIF(trim(COALESCE(p_customer_email, '')), ''),
    NULLIF(trim(COALESCE(p_customer_address, '')), ''),
    COALESCE(NULLIF(trim(p_payment_method), ''), 'pending'),
    ROUND(COALESCE(p_subtotal, 0)::numeric, 2),
    ROUND(COALESCE(p_discount_total, 0)::numeric, 2),
    ROUND(COALESCE(p_tax_total, 0)::numeric, 2),
    ROUND(COALESCE(p_total, 0)::numeric, 2),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    'web',
    v_safe_status,
    'pending',
    NULL
  );

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.open_order_items (
      order_id,
      product_id,
      product_name,
      quantity,
      unit_price,
      tax_percentage,
      tax_amount,
      subtotal,
      total
    ) VALUES (
      v_order_id,
      NULLIF(v_item->>'product_id', '')::uuid,
      COALESCE(v_item->>'product_name', 'Producto'),
      COALESCE((v_item->>'quantity')::numeric, 1),
      ROUND(COALESCE((v_item->>'unit_price')::numeric, 0), 2),
      ROUND(COALESCE((v_item->>'tax_percentage')::numeric, 0), 2),
      ROUND(COALESCE((v_item->>'tax_amount')::numeric, 0), 2),
      ROUND(COALESCE((v_item->>'subtotal')::numeric, 0), 2),
      ROUND(COALESCE((v_item->>'total')::numeric, 0), 2)
    );
  END LOOP;

  RETURN jsonb_build_object(
    'id', v_order_id,
    'order_number', v_order_number
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_public_store_order(
  uuid, text, text, text, text, text, numeric, numeric, numeric, numeric, text, text, jsonb
) TO anon, authenticated;

-- 4. Limpiar órdenes web huérfanas sin productos creadas por el fallo previo de RLS
DELETE FROM public.open_orders o
WHERE o.source = 'web'
  AND o.profile_id IS NULL
  AND o.payment_status = 'pending'
  AND NOT EXISTS (
    SELECT 1 FROM public.open_order_items i WHERE i.order_id = o.id
  );

-- 5. RPC pública para mostrar "Cuenta de la Mesa" en vivo (y limpiarla al cobrar en POS)
CREATE OR REPLACE FUNCTION public.get_public_table_account(
  p_store_id uuid,
  p_table_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_table text := lower(trim(COALESCE(p_table_name, '')));
  v_result jsonb;
BEGIN
  IF p_store_id IS NULL OR v_clean_table = '' THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'order_number', o.order_number,
        'total', o.total,
        'order_status', o.order_status,
        'created_at', o.created_at,
        'items', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'product_name', i.product_name,
              'quantity', i.quantity,
              'total', i.total
            )
            ORDER BY i.created_at ASC
          )
          FROM public.open_order_items i
          WHERE i.order_id = o.id
        ), '[]'::jsonb)
      )
      ORDER BY o.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.open_orders o
  WHERE o.store_id = p_store_id
    AND o.payment_status = 'pending'
    AND o.order_status <> 'cancelled'
    AND COALESCE(o.notes, '') NOT LIKE '[ACTUALIZADO]%'
    AND EXISTS (SELECT 1 FROM public.open_order_items i WHERE i.order_id = o.id)
    AND (
      lower(trim(COALESCE((regexp_match(COALESCE(o.notes, ''), '\[MESA:\s*([^\]]+)\]', 'i'))[1], ''))) = v_clean_table
      OR lower(trim(o.customer_name)) = v_clean_table
      OR lower(trim(o.customer_name)) LIKE v_clean_table || ' - %'
    );

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_table_account(uuid, text) TO anon, authenticated;
