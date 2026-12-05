-- Allow both anon and authenticated shoppers to insert items for public web / table QR orders
DROP POLICY IF EXISTS "Insert items for web orders" ON public.open_order_items;

CREATE POLICY "Insert items for web orders"
ON public.open_order_items
FOR INSERT
TO anon, authenticated
WITH CHECK (
  public.is_public_web_order(order_id)
);
