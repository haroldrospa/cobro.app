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
      const normalizedItems = data.items.map((item) => ({
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: item.quantity,
        unit_price: round2(item.unit_price),
        tax_percentage: round2(item.tax_percentage),
        tax_amount: round2(item.tax_amount),
        subtotal: round2(item.subtotal),
        total: round2(item.total),
      }));

      // 1. Prefer atomic SECURITY DEFINER RPC (creates order + items in one transaction,
      //    preventing orphan empty orders and RLS rejections on open_order_items).
      const { data: rpcResult, error: rpcError } = await (publicAnonSupabase as any).rpc(
        'create_public_store_order',
        {
          p_store_id: data.store_id,
          p_customer_name: data.customer_name,
          p_customer_phone: data.customer_phone || null,
          p_customer_email: data.customer_email || null,
          p_customer_address: data.customer_address || null,
          p_payment_method: data.payment_method || 'pending',
          p_subtotal: round2(data.subtotal),
          p_discount_total: round2(data.discount_total),
          p_tax_total: round2(data.tax_total),
          p_total: round2(data.total),
          p_notes: data.notes || null,
          p_order_status: data.order_status || 'pending',
          p_items: normalizedItems,
        }
      );

      if (!rpcError && rpcResult?.id) {
        return {
          id: String(rpcResult.id),
          order_number: String(rpcResult.order_number || ''),
        };
      }

      // If RPC exists and returned a real business error (not "function not found"), rethrow
      const isMissingRpc =
        rpcError?.code === 'PGRST202' ||
        rpcError?.code === '42883' ||
        rpcError?.message?.toLowerCase().includes('could not find the function');

      if (rpcError && !isMissingRpc) {
        throw rpcError;
      }

      // 2. Fallback to direct table inserts (requires open_order_items anon INSERT policy)
      let orderNumber: string;
      try {
        const { data: rpcNumber, error: orderNumberError } = await publicAnonSupabase.rpc(
          'generate_order_number',
          { order_source: 'web' }
        );
        if (orderNumberError || !rpcNumber) {
          orderNumber = generateFallbackOrderNumber();
        } else {
          orderNumber = String(rpcNumber);
        }
      } catch {
        orderNumber = generateFallbackOrderNumber();
      }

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
        profile_id: null,
      });

      let { error: orderError } = await publicAnonSupabase
        .from('open_orders')
        .insert(buildOrderPayload(orderNumber));

      if (orderError && orderError.code === '23505') {
        orderNumber = generateFallbackOrderNumber();
        const retry = await publicAnonSupabase
          .from('open_orders')
          .insert(buildOrderPayload(orderNumber));
        orderError = retry.error;
      }

      if (orderError) throw orderError;

      const orderItems = normalizedItems.map((item) => ({
        order_id: orderId,
        ...item,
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
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders-tables'] });
      queryClient.invalidateQueries({ queryKey: ['web-orders'] });
      queryClient.invalidateQueries({ queryKey: ['shopper-orders'] });
    },
  });
};
