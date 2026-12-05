import { useMutation, useQueryClient } from '@tanstack/react-query';
import { publicAnonSupabase } from '@/integrations/supabase/shopperClient';

interface StoreOrderItem {
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  tax_percentage: number;
  tax_amount: number;
  subtotal: number;
  total: number;
}

interface CreateStoreOrderData {
  store_id: string;
  customer_name: string;
  customer_phone?: string;
  customer_email?: string;
  customer_address?: string;
  payment_method: string;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  total: number;
  notes?: string;
  order_status?: 'pending' | 'confirmed' | 'preparing' | 'shipped' | 'completed';
  items: StoreOrderItem[];
}

const round2 = (value: number): number => Math.round((Number(value) || 0) * 100) / 100;

// Works in both secure contexts (HTTPS/localhost) and non-HTTPS LAN IPs (e.g. http://192.168.x.x)
const generateClientUUID = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

const generateFallbackOrderNumber = (): string => {
  const ts = Date.now().toString().slice(-6);
  const rand = Math.floor(Math.random() * 90 + 10);
  return `WEB-${ts}${rand}`;
};

export const useCreateStoreOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CreateStoreOrderData) => {
      // 1. Generate order number with 'web' prefix (with safe fallback)
      let orderNumber: string;
      try {
        const { data: rpcNumber, error: orderNumberError } = await publicAnonSupabase
          .rpc('generate_order_number', { order_source: 'web' });
        if (orderNumberError || !rpcNumber) {
          console.warn('generate_order_number fallback triggered:', orderNumberError);
          orderNumber = generateFallbackOrderNumber();
        } else {
          orderNumber = String(rpcNumber);
        }
      } catch (rpcErr) {
        console.warn('generate_order_number exception, using fallback:', rpcErr);
        orderNumber = generateFallbackOrderNumber();
      }

      // IMPORTANT: For public (anon) checkout, RLS blocks SELECT/RETURNING on open_orders.
      // We generate the UUID client-side so we don't need to read back the inserted row.
      const orderId = generateClientUUID();

      const buildOrderPayload = (num: string) => ({
        id: orderId,
        order_number: num,
        store_id: data.store_id,
        customer_name: data.customer_name,
        customer_phone: data.customer_phone || null,
        customer_email: data.customer_email || null,
        customer_address: data.customer_address || null,
        payment_method: data.payment_method || 'pending',
        subtotal: round2(data.subtotal),
        discount_total: round2(data.discount_total),
        tax_total: round2(data.tax_total),
        total: round2(data.total),
        notes: data.notes || null,
        source: 'web',
        order_status: data.order_status || 'pending',
        payment_status: 'pending',
        profile_id: null, // Public web / table QR order
      });

      // 2. Insert open order as pure anon (always matches "Public can create web orders")
      let { error: orderError } = await publicAnonSupabase
        .from('open_orders')
        .insert(buildOrderPayload(orderNumber));

      // Retry once with a unique fallback number if there was an order_number collision
      if (orderError && orderError.code === '23505') {
        orderNumber = generateFallbackOrderNumber();
        const retry = await publicAnonSupabase
          .from('open_orders')
          .insert(buildOrderPayload(orderNumber));
        orderError = retry.error;
      }

      if (orderError) throw orderError;

      // 3. Insert order items as pure anon (always matches "Insert items for web orders" TO anon)
      const orderItems = data.items.map((item) => ({
        order_id: orderId,
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: item.quantity,
        unit_price: round2(item.unit_price),
        tax_percentage: round2(item.tax_percentage),
        tax_amount: round2(item.tax_amount),
        subtotal: round2(item.subtotal),
        total: round2(item.total),
      }));

      const { error: itemsError } = await publicAnonSupabase
        .from('open_order_items')
        .insert(orderItems);

      if (itemsError) throw itemsError;

      return { id: orderId, order_number: orderNumber };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['open-orders'] });
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
      queryClient.invalidateQueries({ queryKey: ['web-orders'] });
      queryClient.invalidateQueries({ queryKey: ['shopper-orders'] });
    },
  });
};
