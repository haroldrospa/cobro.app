import React, { useState, useMemo } from 'react';
import { formatSafe } from '@/lib/dateUtils';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Store,
  ShoppingCart,
  Check,
  XCircle,
  Printer,
  MessageCircle,
  Search,
  ChevronDown,
  ChevronUp,
  ChefHat,
  Truck,
  Phone,
  AlertTriangle,
  MoreHorizontal,
  Utensils,
  QrCode,
  Tablet
} from 'lucide-react';
import OrderChatPanel from './OrderChatPanel';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { CartItem } from '@/types/pos';
import { useIsMobile } from '@/hooks/use-mobile';
import { Card, CardContent } from '@/components/ui/card';
import { useUserStore } from '@/hooks/useUserStore';
import { useBusinessType } from '@/hooks/useBusinessType';
import { generatePreCheckPDF } from '@/utils/invoicePdfGenerator';
import { usePrintSettings } from '@/hooks/usePrintSettings';
import { useUnreadCounts } from '@/hooks/useUnreadCounts';
import { extractTableFromNotes, isTableQrOrder, isTableTabletOrder, stripOrderTechnicalTags } from '@/utils/tableUtils';

interface WebSalesDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadToCart?: (items: CartItem[], orderId: string, customerName: string, orderNumber: string, source: 'pos' | 'web' | 'pedidosya', notes?: string) => void;
  currentLoadedOrderId?: string | null;
}

const QUICK_REJECTION_REASONS = [
  'Producto sin stock / agotado',
  'Dirección fuera de la zona de cobertura',
  'Comprobante de pago inválido o no recibido',
  'Negocio cerrado temporalmente',
  'No fue posible contactar al cliente'
];

const WebSalesDialog: React.FC<WebSalesDialogProps> = ({ isOpen, onClose, onLoadToCart, currentLoadedOrderId }) => {
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [activeChatOrderId, setActiveChatOrderId] = useState<string | null>(null);
  const [orderToReject, setOrderToReject] = useState<any | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const { data: userStore } = useUserStore();
  const { isStore, isSupermarket, isRestaurant } = useBusinessType();
  const { companyInfo, printSettings } = usePrintSettings();
  const isMarket = isStore || isSupermarket;

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ['web-orders', userStore?.id],
    queryFn: async () => {
      if (!userStore?.id) return [];

      const { data, error } = await supabase
        .from('open_orders')
        .select(`
          *,
          open_order_items(
            id,
            quantity,
            unit_price,
            total,
            product_name,
            product_id,
            tax_percentage,
            tax_amount,
            subtotal,
            products(cost_includes_tax)
          )
        `)
        .eq('store_id', userStore.id)
        .in('source', ['web', 'pedidosya'])
        .in('order_status', ['pending', 'confirmed', 'preparing', 'shipped', 'completed'])
        .order('created_at', { ascending: false })
        .limit(30);

      if (error) throw error;
      return data || [];
    },
    enabled: isOpen && !!userStore?.id,
    staleTime: 10000,
    gcTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: true,
  });

  // Filter out the currently loaded order
  const validOrders = useMemo(() => {
    return orders.filter((order: any) => String(order.id) !== String(currentLoadedOrderId));
  }, [orders, currentLoadedOrderId]);

  // Search filtering
  const filteredOrders = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return validOrders;

    return validOrders.filter((order: any) => {
      return (
        order.order_number?.toLowerCase().includes(query) ||
        order.customer_name?.toLowerCase().includes(query) ||
        order.customer_phone?.toLowerCase().includes(query) ||
        order.customer_address?.toLowerCase().includes(query)
      );
    });
  }, [validOrders, searchQuery]);

  const { data: unreadCounts = {} } = useUnreadCounts(
    validOrders.map((o: any) => o.id),
    'store'
  );

  // Escuchador Realtime dedicado para WebSalesDialog
  React.useEffect(() => {
    if (!isOpen || !userStore?.id) return;

    const channel = supabase
      .channel(`web-sales-dialog-realtime-${userStore.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'open_orders',
          filter: `store_id=eq.${userStore.id}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const deletedId = payload.old?.id;
            if (deletedId) {
              queryClient.setQueryData(['web-orders', userStore.id], (old: any[] | undefined) =>
                (old || []).filter((o: any) => String(o.id) !== String(deletedId))
              );
            }
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as any;
            if (updated?.id) {
              queryClient.setQueryData(['web-orders', userStore.id], (old: any[] | undefined) =>
                (old || []).map((o: any) => String(o.id) === String(updated.id) ? { ...o, ...updated } : o)
              );
            }
          }
          queryClient.invalidateQueries({ queryKey: ['web-orders'] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isOpen, userStore?.id, queryClient]);

  const rejectOrderMutation = useMutation({
    mutationFn: async ({ order, reason }: { order: any; reason: string }) => {
      const cleanReason = reason.trim();

      // 1. Actualizar estado del pedido a cancelado y guardar motivo en notes
      const { error: orderError } = await supabase
        .from('open_orders')
        .update({
          order_status: 'cancelled',
          notes: cleanReason
        })
        .eq('id', order.id);

      if (orderError) throw orderError;

      // 2. Enviar mensaje al chat del pedido informando al cliente
      try {
        await supabase.from('chat_messages').insert({
          order_id: order.id,
          store_id: order.store_id,
          sender_role: 'store',
          sender_name: userStore?.store_name || 'Negocio',
          message: `❌ Pedido rechazado. Motivo: ${cleanReason}`,
        });
      } catch (chatErr) {
        console.warn('No se pudo insertar mensaje automático en chat:', chatErr);
      }
    },
    onMutate: async ({ order, reason }) => {
      await queryClient.cancelQueries({ queryKey: ['web-orders', userStore?.id] });
      const previousOrders = queryClient.getQueryData(['web-orders', userStore?.id]);

      queryClient.setQueryData(['web-orders', userStore?.id], (old: any[] | undefined) => {
        if (!old) return [];
        return old.filter((o: any) => String(o.id) !== String(order.id));
      });

      return { previousOrders };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['web-orders'] });
      queryClient.refetchQueries({ queryKey: ['web-orders'] });
      queryClient.invalidateQueries({ queryKey: ['web-orders-count'] });
      queryClient.invalidateQueries({ queryKey: ['shopper-orders'] });
      toast({
        title: "Pedido rechazado",
        description: "El cliente podrá ver el motivo del rechazo en el seguimiento de su pedido."
      });
      setOrderToReject(null);
      setRejectionReason('');
      setSelectedOrderId(null);
    },
    onError: (error: any, _vars, context: any) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(['web-orders', userStore?.id], context.previousOrders);
      }
      toast({
        variant: "destructive",
        title: "Error al rechazar",
        description: "No se pudo actualizar el estado del pedido"
      });
      console.error('Error rejecting order:', error);
    }
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ orderId, status }: { orderId: string, status: string }) => {
      const { error } = await supabase
        .from('open_orders')
        .update({ order_status: status })
        .eq('id', orderId);
      if (error) throw error;
    },
    onMutate: async ({ orderId, status }: { orderId: string, status: string }) => {
      await queryClient.cancelQueries({ queryKey: ['web-orders', userStore?.id] });
      const previousOrders = queryClient.getQueryData(['web-orders', userStore?.id]);

      queryClient.setQueryData(['web-orders', userStore?.id], (old: any[] | undefined) => {
        if (!old) return [];
        return old.map((o: any) => String(o.id) === String(orderId) ? { ...o, order_status: status } : o);
      });

      return { previousOrders };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['web-orders'] });
      queryClient.refetchQueries({ queryKey: ['web-orders'] });
      toast({
        title: "Estado actualizado",
        description: "El estado del pedido ha sido actualizado"
      });
    },
    onError: (error: any, _vars, context: any) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(['web-orders', userStore?.id], context.previousOrders);
      }
      toast({
        variant: "destructive",
        title: "Error",
        description: "No se pudo actualizar el estado del pedido"
      });
      console.error('Error updating status:', error);
    }
  });

  const handleLoadToCart = (order?: any) => {
    const orderToLoad = order || validOrders.find((o: any) => o.id === selectedOrderId);

    if (!orderToLoad) {
      toast({
        variant: "destructive",
        title: "Selecciona un pedido",
        description: "Haz clic en un pedido para cargarlo al POS"
      });
      return;
    }

    const cartItems: CartItem[] = (orderToLoad.open_order_items || []).map((item: any) => ({
      id: item.product_id,
      name: item.product_name,
      price: item.unit_price,
      quantity: item.quantity,
      tax: (item.tax_percentage || 18) / 100,
      cost_includes_tax: item.products?.cost_includes_tax || false
    }));

    if (onLoadToCart) {
      onLoadToCart(cartItems, orderToLoad.id, orderToLoad.customer_name, orderToLoad.order_number, 'web', orderToLoad.notes);
    }

    setSelectedOrderId(null);
    onClose();
  };

  const handleRowDoubleClick = (order: any) => {
    handleLoadToCart(order);
  };

  const handleRejectClick = (e: React.MouseEvent, order: any) => {
    e.stopPropagation();
    setOrderToReject(order);
    setRejectionReason('');
  };

  const handleConfirmReject = () => {
    if (!orderToReject) return;
    if (!rejectionReason.trim()) {
      toast({
        variant: "destructive",
        title: "Motivo requerido",
        description: "Por favor indica el motivo del rechazo para informar al cliente."
      });
      return;
    }
    rejectOrderMutation.mutate({ order: orderToReject, reason: rejectionReason.trim() });
  };

  const handlePrint = async (e: React.MouseEvent, order: any) => {
    e.stopPropagation();
    try {
      const doc = await generatePreCheckPDF(companyInfo, order, printSettings.paperSize);
      const pdfBlob = doc.output('blob');
      window.open(URL.createObjectURL(pdfBlob), '_blank');
    } catch (error) {
      console.error("Error printing:", error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "No se pudo generar la pre-cuenta"
      });
    }
  };

  const getOrderStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 whitespace-nowrap">
            Completado
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-500 border border-amber-500/30 whitespace-nowrap">
            Esperando
          </span>
        );
      case 'confirmed':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/15 text-blue-400 border border-blue-500/30 whitespace-nowrap">
            Confirmado
          </span>
        );
      case 'preparing':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-500/15 text-orange-400 border border-orange-500/30 whitespace-nowrap">
            {isMarket ? 'Preparando' : 'En cocina'}
          </span>
        );
      case 'shipped':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/15 text-sky-400 border border-sky-500/30 whitespace-nowrap">
            En camino
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-muted text-muted-foreground border border-border/40 whitespace-nowrap">
            {status}
          </span>
        );
    }
  };

  const getSourceBadge = (source?: string, orderNumber?: string, notes?: string | null) => {
    if (source === 'pedidosya' || orderNumber?.toUpperCase().startsWith('PY-')) {
      return (
        <span className="inline-flex items-center gap-1 bg-red-500/15 text-red-500 dark:text-red-400 border border-red-500/30 px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap tracking-wide">
          <span>🛵</span> PedidosYa
        </span>
      );
    }
    if (isRestaurant && isTableTabletOrder(notes)) {
      return (
        <span className="inline-flex items-center gap-1 bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap">
          <Tablet className="h-3 w-3" /> Tablet Mesa
        </span>
      );
    }
    if (isRestaurant && isTableQrOrder(notes)) {
      return (
        <span className="inline-flex items-center gap-1 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap">
          <QrCode className="h-3 w-3" /> QR Mesa
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 bg-blue-500/10 text-blue-500 dark:text-blue-400 border border-blue-500/20 px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap">
        <span>🌐</span> Web
      </span>
    );
  };

  const selectedOrder = validOrders.find((o: any) => o.id === selectedOrderId);

  const openWhatsApp = (e: React.MouseEvent, phone: string, orderNumber: string) => {
    e.stopPropagation();
    const cleanPhone = phone.replace(/\D/g, '');
    const phoneWithCode = cleanPhone.length === 10 ? `1${cleanPhone}` : cleanPhone;
    const message = encodeURIComponent(`¡Hola! Te contactamos respecto a tu pedido #${orderNumber}.`);
    const nativeUrl = `whatsapp://send?phone=${phoneWithCode}&text=${message}`;
    try {
      const link = document.createElement('a');
      link.href = nativeUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      window.open(`https://wa.me/${phoneWithCode}?text=${message}`, '_blank');
    }
  };

  const renderOrderItemsPreview = (order: any) => {
    const items = order.open_order_items || [];
    return (
      <div className="bg-muted/30 p-3 rounded-lg text-xs space-y-1.5 my-2 border border-border/40">
        <div className="font-medium text-muted-foreground pb-1 border-b border-border/30 flex justify-between">
          <span>Productos ({items.length})</span>
          <span>Importe</span>
        </div>
        {items.map((item: any, idx: number) => (
          <div key={idx} className="flex justify-between items-center py-0.5">
            <span>
              <strong className="text-foreground font-semibold">{item.quantity}x</strong> {item.product_name}
            </span>
            <span className="text-muted-foreground font-mono">
              ${Number(item.total || item.unit_price * item.quantity).toFixed(2)}
            </span>
          </div>
        ))}
        {stripOrderTechnicalTags(order.notes) && (
          <div className="pt-1.5 text-muted-foreground border-t border-border/30">
            <span className="font-semibold text-foreground">Nota:</span> {stripOrderTechnicalTags(order.notes)}
          </div>
        )}
      </div>
    );
  };

  const renderMobileCard = (order: any) => {
    const isSelected = selectedOrderId === order.id;
    const isExpanded = expandedOrderId === order.id;
    const tableName = isRestaurant ? extractTableFromNotes(order.notes, order.customer_name) : null;
    const isTableOrder = isRestaurant && (isTableQrOrder(order.notes) || !!tableName);

    return (
      <Card
        key={order.id}
        className={`cursor-pointer transition-all border ${
          isSelected ? 'border-primary bg-primary/5' : 'hover:bg-muted/30'
        }`}
        onClick={() => setSelectedOrderId(order.id)}
      >
        <CardContent className="p-3.5 space-y-2.5">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-xs text-foreground">#{order.order_number}</span>
              {getSourceBadge(order.source, order.order_number, order.notes)}
              {tableName && (
                <span className="inline-flex items-center gap-1 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full text-[10px] font-black whitespace-nowrap">
                  <Utensils className="h-3 w-3" /> {tableName}
                </span>
              )}
              {getOrderStatusBadge(order.order_status)}
            </div>
            <span className="font-bold text-sm text-foreground">
              ${Number(order.total || 0).toFixed(2)}
            </span>
          </div>

          <div className="text-xs space-y-1 text-muted-foreground">
            <div className="font-medium text-foreground">{order.customer_name}</div>
            <div className="flex justify-between items-center">
              <span>{order.customer_phone || formatSafe(order.created_at, 'dd/MM HH:mm', { fallback: '--/-- --:--' })}</span>
              <button
                type="button"
                className="text-primary text-xs hover:underline flex items-center gap-1"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedOrderId(isExpanded ? null : order.id);
                }}
              >
                {order.open_order_items?.length || 0} items
                {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            </div>
          </div>

          {isExpanded && renderOrderItemsPreview(order)}

          <div className="flex items-center justify-between pt-2 border-t border-border/40 gap-2">
            {order.order_status === 'pending' && (
              <Button
                size="sm"
                className="h-7 text-xs flex-1 bg-amber-600 hover:bg-amber-700 text-white"
                onClick={(e) => {
                  e.stopPropagation();
                  updateStatusMutation.mutate({ orderId: order.id, status: 'preparing' });
                }}
              >
                Aceptar
              </Button>
            )}
            {order.order_status === 'preparing' && (
              <Button
                size="sm"
                className="h-7 text-xs flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                onClick={(e) => {
                  e.stopPropagation();
                  updateStatusMutation.mutate({ orderId: order.id, status: isTableOrder ? 'completed' : 'shipped' });
                }}
              >
                {isTableOrder ? 'Servido' : 'Despachar'}
              </Button>
            )}
            <Button
              size="sm"
              variant={order.order_status === 'pending' || order.order_status === 'preparing' ? 'outline' : 'default'}
              className="h-7 text-xs flex-1"
              onClick={(e) => {
                e.stopPropagation();
                handleLoadToCart(order);
              }}
            >
              Cargar al POS
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground"
              onClick={(e) => handlePrint(e, order)}
              title="Imprimir"
            >
              <Printer className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground relative"
              onClick={(e) => { e.stopPropagation(); setActiveChatOrderId(order.id); }}
              title="Chat"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {unreadCounts[order.id] > 0 && (
                <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-red-500" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive hover:bg-destructive/10"
              onClick={(e) => handleRejectClick(e, order)}
              title="Rechazar pedido"
            >
              <XCircle className="h-3.5 w-3.5" />
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  };

  const renderDesktopTable = () => (
    <div className="rounded-xl border border-border/50 overflow-hidden bg-card shadow-sm">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40 text-xs">
            <TableHead className="w-[38px] text-center"></TableHead>
            <TableHead className="font-semibold text-foreground whitespace-nowrap">Pedido</TableHead>
            <TableHead className="font-semibold text-foreground whitespace-nowrap">Fecha</TableHead>
            <TableHead className="font-semibold text-foreground min-w-[140px]">Cliente</TableHead>
            <TableHead className="font-semibold text-foreground whitespace-nowrap">Productos</TableHead>
            <TableHead className="font-semibold text-foreground whitespace-nowrap">Estado</TableHead>
            <TableHead className="text-right font-semibold text-foreground whitespace-nowrap">Total</TableHead>
            <TableHead className="w-[140px] text-right font-semibold text-foreground pr-4 whitespace-nowrap">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filteredOrders.map((order: any) => {
            const isSelected = selectedOrderId === order.id;
            const isExpanded = expandedOrderId === order.id;
            const tableName = isRestaurant ? extractTableFromNotes(order.notes, order.customer_name) : null;
            const isTableOrder = isRestaurant && (isTableQrOrder(order.notes) || !!tableName);

            return (
              <React.Fragment key={order.id}>
                <TableRow
                  className={`cursor-pointer transition-colors text-xs ${
                    isSelected ? 'bg-primary/5 hover:bg-primary/10' : 'hover:bg-muted/30'
                  }`}
                  onClick={() => setSelectedOrderId(order.id)}
                  onDoubleClick={() => handleRowDoubleClick(order)}
                >
                  <TableCell className="py-3 px-2 text-center">
                    {isSelected ? (
                      <Check className="h-4 w-4 text-primary mx-auto" />
                    ) : (
                      <span className="h-2 w-2 rounded-full bg-muted-foreground/30 inline-block" />
                    )}
                  </TableCell>
                  <TableCell className="py-3 font-medium text-foreground whitespace-nowrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-xs text-foreground">#{order.order_number}</span>
                      {getSourceBadge(order.source, order.order_number, order.notes)}
                    </div>
                  </TableCell>
                  <TableCell className="py-3 text-muted-foreground whitespace-nowrap">
                    <div className="font-medium text-foreground">{formatSafe(order.created_at, 'dd/MM/yy', { fallback: '--/--/--' })}</div>
                    <div className="text-[11px] text-muted-foreground font-mono">{formatSafe(order.created_at, 'HH:mm', { fallback: '--:--' })}</div>
                  </TableCell>
                  <TableCell className="py-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {tableName && (
                        <span className="inline-flex items-center gap-1 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-md text-[10px] font-black whitespace-nowrap">
                          <Utensils className="h-3 w-3" /> {tableName}
                        </span>
                      )}
                      <span className="font-semibold text-foreground leading-snug">{order.customer_name}</span>
                    </div>
                    {order.customer_phone && (
                      <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
                        {order.customer_phone}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="py-3 whitespace-nowrap">
                    <button
                      type="button"
                      className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted/50 hover:bg-muted transition-colors border border-border/40 font-medium"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedOrderId(isExpanded ? null : order.id);
                      }}
                    >
                      <span>{order.open_order_items?.length || 0} ítems</span>
                      {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </button>
                  </TableCell>
                  <TableCell className="py-3 whitespace-nowrap">
                    {getOrderStatusBadge(order.order_status)}
                  </TableCell>
                  <TableCell className="py-3 text-right font-bold text-sm text-foreground font-mono whitespace-nowrap">
                    ${Number(order.total || 0).toFixed(2)}
                  </TableCell>
                  <TableCell className="py-3 pr-3">
                    <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                      {order.order_status === 'pending' && (
                        <Button
                          size="sm"
                          className="h-7 px-3 text-xs bg-amber-600 hover:bg-amber-500 text-white font-semibold rounded-lg shadow-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateStatusMutation.mutate({ orderId: order.id, status: 'preparing' });
                          }}
                        >
                          Aceptar
                        </Button>
                      )}
                      {order.order_status === 'preparing' && (
                        <Button
                          size="sm"
                          className="h-7 px-3 text-xs bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-lg shadow-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateStatusMutation.mutate({ orderId: order.id, status: isTableOrder ? 'completed' : 'shipped' });
                          }}
                        >
                          {isTableOrder ? 'Servido' : 'Despachar'}
                        </Button>
                      )}

                      {/* Botón directo de imprimir */}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground rounded-lg"
                        onClick={(e) => handlePrint(e, order)}
                        title="Imprimir Pre-cuenta"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </Button>

                      {/* Menú de opciones adicionales (limpio y compacto) */}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground rounded-lg relative"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                            {unreadCounts[order.id] > 0 && (
                              <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                            )}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 rounded-xl shadow-xl z-50">
                          <DropdownMenuItem
                            className="gap-2 text-xs font-medium cursor-pointer"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleLoadToCart(order);
                            }}
                          >
                            <ShoppingCart className="h-3.5 w-3.5 text-primary" />
                            Cargar al POS
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="gap-2 text-xs font-medium cursor-pointer"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveChatOrderId(order.id);
                            }}
                          >
                            <MessageCircle className="h-3.5 w-3.5 text-blue-500" />
                            Chat con cliente
                            {unreadCounts[order.id] > 0 && (
                              <Badge className="ml-auto text-[9px] px-1 py-0 bg-red-500">Nuevo</Badge>
                            )}
                          </DropdownMenuItem>
                          {order.customer_phone && (
                            <DropdownMenuItem
                              className="gap-2 text-xs font-medium cursor-pointer text-emerald-600 dark:text-emerald-400"
                              onClick={(e) => {
                                e.stopPropagation();
                                openWhatsApp(e, order.customer_phone, order.order_number);
                              }}
                            >
                              <Phone className="h-3.5 w-3.5" />
                              Enviar WhatsApp
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="gap-2 text-xs font-medium cursor-pointer text-destructive focus:text-destructive focus:bg-destructive/10"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRejectClick(e, order);
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Rechazar pedido
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
                {isExpanded && (
                  <TableRow className="bg-muted/15 hover:bg-muted/15">
                    <TableCell colSpan={8} className="p-3">
                      {renderOrderItemsPreview(order)}
                    </TableCell>
                  </TableRow>
                )}
              </React.Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );

  return (
    <>
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent
          className="max-w-[95vw] sm:max-w-4xl lg:max-w-5xl xl:max-w-6xl w-full max-h-[88vh] flex flex-col p-6 rounded-2xl border bg-background shadow-2xl"
        >
          {/* Header */}
          <DialogHeader className="pb-3 border-b flex-shrink-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Store className="h-5 w-5 text-muted-foreground" />
                <DialogTitle className="text-lg font-semibold">
                  Pedidos Web
                </DialogTitle>
                {validOrders.length > 0 && (
                  <Badge variant="secondary" className="text-xs font-normal">
                    {validOrders.length}
                  </Badge>
                )}
              </div>

              {!activeChatOrderId && validOrders.length > 2 && (
                <div className="relative w-48 hidden sm:block mr-8">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Buscar..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-7 pl-8 text-xs bg-muted/40"
                  />
                </div>
              )}
            </div>
            <DialogDescription className="text-xs text-muted-foreground mt-1">
              {activeChatOrderId
                ? 'Conversación con el cliente'
                : 'Selecciona un pedido para cargarlo al POS o gestiona su estado.'}
            </DialogDescription>
          </DialogHeader>

          {/* Content */}
          <div className="py-3 flex-1 min-h-0 overflow-hidden flex flex-col">
            {activeChatOrderId ? (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="mb-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setActiveChatOrderId(null)}
                    className="gap-1 px-0 text-xs text-muted-foreground hover:bg-transparent"
                  >
                    ← Volver a la lista
                  </Button>
                </div>
                <div className="flex-1 min-h-0 border rounded-lg overflow-hidden">
                  {(() => {
                    const order = orders.find((o: any) => o.id === activeChatOrderId);
                    if (!order) return null;
                    return (
                      <OrderChatPanel
                        orderId={order.id}
                        storeId={order.store_id}
                        customerName={order.customer_name}
                        storeName={userStore?.store_name || 'Negocio'}
                      />
                    );
                  })()}
                </div>
              </div>
            ) : isLoading ? (
              <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
                Cargando pedidos...
              </div>
            ) : validOrders.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
                <Store className="h-8 w-8 mb-2 opacity-50" />
                <p className="text-sm font-medium">No hay pedidos web registrados</p>
                <p className="text-xs opacity-75 mt-0.5">Los nuevos pedidos aparecerán aquí automáticamente.</p>
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground">
                <p className="text-xs">No se encontraron pedidos con "{searchQuery}"</p>
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => setSearchQuery('')}
                  className="text-xs mt-1"
                >
                  Limpiar búsqueda
                </Button>
              </div>
            ) : (
              <ScrollArea className="flex-1 min-h-0">
                {isMobile ? (
                  <div className="space-y-2.5 pb-2">
                    {filteredOrders.map((order: any) => renderMobileCard(order))}
                  </div>
                ) : (
                  renderDesktopTable()
                )}
              </ScrollArea>
            )}
          </div>

          {/* Footer */}
          {!activeChatOrderId && (
            <div className="pt-3 border-t flex justify-end gap-2 flex-shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={onClose}
                className="text-xs h-8"
              >
                Cerrar
              </Button>
              <Button
                size="sm"
                onClick={() => handleLoadToCart()}
                disabled={!selectedOrder}
                className="text-xs h-8 gap-1.5 font-medium"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                Cargar al POS
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal para Rechazar Pedido con Motivo */}
      <Dialog
        open={!!orderToReject}
        onOpenChange={(open) => {
          if (!open) {
            setOrderToReject(null);
            setRejectionReason('');
          }
        }}
      >
        <DialogContent className="max-w-md w-full rounded-2xl p-5 sm:p-6">
          <DialogHeader className="space-y-2">
            <div className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              <DialogTitle className="text-base font-semibold">
                Rechazar Pedido #{orderToReject?.order_number}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
              Indica el motivo por el cual no se puede procesar este pedido. El cliente podrá ver esta explicación al consultar el estado de su orden.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            {/* Quick chips */}
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground block mb-1.5">
                Motivos frecuentes (haz clic para seleccionar):
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REJECTION_REASONS.map((reason, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setRejectionReason(reason)}
                    className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all text-left ${
                      rejectionReason === reason
                        ? 'bg-destructive/15 border-destructive text-destructive font-medium'
                        : 'bg-muted/40 border-border/50 text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {reason}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Reason Textarea */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground">
                Explicación para el cliente:
              </label>
              <Textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Escribe aquí el motivo detallado del rechazo..."
                rows={3}
                className="text-xs resize-none"
              />
            </div>
          </div>

          <DialogFooter className="flex flex-row justify-end gap-2 pt-2 border-t mt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setOrderToReject(null);
                setRejectionReason('');
              }}
              className="text-xs h-8"
              disabled={rejectOrderMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleConfirmReject}
              disabled={!rejectionReason.trim() || rejectOrderMutation.isPending}
              className="text-xs h-8 gap-1.5 font-medium"
            >
              {rejectOrderMutation.isPending ? 'Rechazando...' : 'Rechazar Pedido'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default WebSalesDialog;