-- RPC pública (solo lectura de ítems y totales) para mostrar "Mi Cuenta" en el menú QR/Tablet de la mesa
-- No expone teléfono, correo ni datos sensibles; al cobrarse la mesa en el POS, devuelve [] automáticamente.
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
