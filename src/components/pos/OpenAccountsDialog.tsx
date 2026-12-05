import React, { useState } from 'react';
import { formatSafe, formatDistanceToNowSafe } from '@/lib/dateUtils';
import { format, formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { ClipboardList, ShoppingCart, FileText, Check, Trash2, Calendar, User, Package, Printer, Merge, X, ArrowRight, Utensils, Clock, LayoutGrid, Search, Settings2, Pencil, QrCode, Tablet } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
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
import { cn } from '@/lib/utils';
import { extractTableFromNotes, formatTableCustomerName, extractPersonFromCustomerName, isTableQrOrder, isTableTabletOrder, stripOrderTechnicalTags } from '@/utils/tableUtils';
import { useTableConfig } from '@/hooks/useTableConfig';
import { TableConfigDialog } from './TableConfigDialog';
import { TableQRDialog } from './TableQRDialog';
import { TableSection } from '@/types/tableConfig';
export { extractTableFromNotes };
export const getQuoteValidityInfo = (order: any) => {
  const match = (order.notes || '').match(/\[VALIDA_DIAS:\s*(\d+)\]/i);
  const totalDays = match ? parseInt(match[1], 10) : 30;
  const createdMs = new Date(order.created_at).getTime();
  const elapsedDays = Math.max(0, Math.floor((Date.now() - createdMs) / (1000 * 60 * 60 * 24)));
  const remainingDays = Math.max(0, totalDays - elapsedDays);
  const isExpired = elapsedDays > totalDays;
  return { totalDays, elapsedDays, remainingDays, isExpired };
};


// Al guardar un pedido (SaveOrderDialog) se le agrega al final de las notas
// una etiqueta técnica entre corchetes (ej. "[COMPRA AQUÍ]") para que otras
// pantallas (Cocina, Delivery) sepan el tipo de pedido sin una columna
// dedicada. Acá solo mostramos la nota al cajero -- si se muestra tal cual,
// una nota vacía se ve como el puro tag técnico "[COMPRA AQUÍ]" suelto.
const displayNotes = (notes?: string | null) => stripOrderTechnicalTags(notes);

interface OpenAccountsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadToCart?: (items: CartItem[], orderId: string, customerName: string, orderNumber: string, source: 'pos' | 'web', notes?: string, customerId?: string) => void;
  currentLoadedOrderId?: string | null;
  onSelectTable?: (tableName: string) => void;
  initialTab?: 'orders' | 'quotes' | 'tables';
}

const OpenAccountsDialog: React.FC<OpenAccountsDialogProps> = ({ isOpen, onClose, onLoadToCart, currentLoadedOrderId, onSelectTable, initialTab }) => {
  const [activeMainTab, setActiveMainTab] = useState<'orders' | 'quotes' | 'tables'>(initialTab || 'orders');
  React.useEffect(() => {
    if (isOpen && initialTab) setActiveMainTab(initialTab);
  }, [isOpen, initialTab]);
  const [selectedZone, setSelectedZone] = useState<string>('all');
  const [tableSearchQuery, setTableSearchQuery] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [orderToDelete, setOrderToDelete] = useState<string | null>(null);
  const [showConfigTables, setShowConfigTables] = useState(false);
  const [qrDialogTable, setQrDialogTable] = useState<{ open: boolean; tableName?: string | null }>({ open: false });
  const { sections: configuredSections } = useTableConfig();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const { data: userStore } = useUserStore();
  const { isServices, isRestaurant } = useBusinessType();
  const { companyInfo, printSettings } = usePrintSettings();

  React.useEffect(() => {
    if (!isRestaurant && activeMainTab === 'tables') {
      setActiveMainTab('orders');
    }
  }, [isRestaurant, activeMainTab]);

  // ─── Merge mode state ───
  const [mergeMode, setMergeMode] = useState(false);
  const [mergeTarget, setMergeTarget] = useState<string | null>(null);   // destination order
  const [mergeSources, setMergeSources] = useState<string[]>([]);         // orders to absorb
  const [confirmMerge, setConfirmMerge] = useState(false);

  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [accountFilter, setAccountFilter] = useState<'all' | 'orders' | 'quotes'>('all');
  const [editingQuoteValidity, setEditingQuoteValidity] = useState<{
    orderId: string;
    orderNumber: string;
    validityDays: number;
  } | null>(null);

  const updateQuoteValidityMutation = useMutation({
    mutationFn: async ({ orderId, newDays }: { orderId: string; newDays: number }) => {
      const target = (orders as any[]).find((o: any) => o.id === orderId);
      let baseNotes = (target?.notes || '').replace(/\[VALIDA_DIAS:\s*\d+\]/gi, '').trim();
      const updatedNotes = `${baseNotes} [VALIDA_DIAS: ${newDays}]`.trim();
      const { error } = await supabase
        .from('open_orders')
        .update({ notes: updatedNotes, updated_at: new Date().toISOString() })
        .eq('id', orderId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
      toast({ title: "Vigencia actualizada", description: "Los días de vigencia de la cotización fueron actualizados." });
      setEditingQuoteValidity(null);
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Error", description: err?.message || "No se pudo actualizar la vigencia" });
    }
  });

  const [editingNameOrder, setEditingNameOrder] = useState<{
    orderId: string;
    orderNumber: string;
    tableName: string;
    personName: string;
  } | null>(null);

  const { data: orders = [], isLoading, refetch: refetchOpenOrders } = useQuery({
    queryKey: ['pos-open-orders', userStore?.id],
    queryFn: async () => {
      if (!userStore?.id) return [];

      let query = supabase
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
        .eq('payment_status', 'pending')
        .neq('order_status', 'cancelled');

      if (isRestaurant) {
        query = query.or('source.eq.pos,and(source.eq.web,notes.ilike.%[MESA:%)');
      } else {
        query = query.eq('source', 'pos');
      }

      const { data, error } = await query
        .order('created_at', { ascending: false })
        .limit(80);

      if (error) throw error;
      // Excluir los tickets delta de cocina (notas que empiezan con [ACTUALIZADO])
      return (data || []).filter((order: any) => !order.notes?.startsWith('[ACTUALIZADO]'));
    },
    enabled: !!userStore?.id,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  // Refetch explicitly whenever the dialog opens
  React.useEffect(() => {
    if (isOpen && userStore?.id) {
      refetchOpenOrders();
    }
  }, [isOpen, userStore?.id, refetchOpenOrders]);

  // Safety cleanup: prevent Radix Dialog/AlertDialog from leaving body pointer-events locked
  React.useEffect(() => {
    if (!isOpen || !orderToDelete) {
      const timer = setTimeout(() => {
        if (document.body.style.pointerEvents === 'none' && !isOpen) {
          document.body.style.pointerEvents = '';
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, orderToDelete, confirmDeleteAll, confirmMerge, editingNameOrder]);

  React.useEffect(() => {
    return () => {
      document.body.style.pointerEvents = '';
    };
  }, []);

  // Filter out the currently loaded order
  const filteredOrders = orders.filter((order: any) => String(order.id) !== String(currentLoadedOrderId));

  // ─── Realtime Subscription (always active for the store) ───
  React.useEffect(() => {
    if (!userStore?.id) return;

    const channel = supabase
      .channel(`pos-open-orders-realtime-${userStore.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'open_orders',
          filter: `store_id=eq.${userStore.id}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'open_order_items',
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userStore?.id, queryClient]);

  // ─── Delete mutation ───
  const deleteOrderMutation = useMutation({
    onMutate: async (orderId: string) => {
      setOrderToDelete(null);
      setSelectedOrderId(prev => (prev === orderId ? null : prev));
      await queryClient.cancelQueries({ queryKey: ['pos-open-orders', userStore?.id] });
      const previousOrders = queryClient.getQueryData(['pos-open-orders', userStore?.id]);
      queryClient.setQueryData(['pos-open-orders', userStore?.id], (old: any[] | undefined) =>
        (old || []).filter((o: any) => o.id !== orderId)
      );
      return { previousOrders };
    },
    mutationFn: async (orderId: string) => {
      const { error: itemsError } = await supabase
        .from('open_order_items')
        .delete()
        .eq('order_id', orderId);
      if (itemsError) throw itemsError;

      const { error: orderError } = await supabase
        .from('open_orders')
        .delete()
        .eq('id', orderId);
      if (orderError) throw orderError;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders-tables'] });
      toast({ title: "Pedido eliminado", description: "El pedido ha sido eliminado correctamente" });
      setOrderToDelete(null);
      setSelectedOrderId(null);
    },
    onError: (error) => {
      toast({ variant: "destructive", title: "Error", description: "No se pudo eliminar el pedido" });
      console.error('Error deleting order:', error);
    }
  });

  // ─── Delete All mutation ───
  const deleteAllMutation = useMutation({
    mutationFn: async () => {
      if (!userStore?.id) return;
      const { data: storeOrders } = await supabase
        .from('open_orders')
        .select('id')
        .eq('store_id', userStore.id)
        .eq('source', 'pos')
        .eq('payment_status', 'pending');

      if (storeOrders && storeOrders.length > 0) {
        const ids = storeOrders.map((o: any) => o.id);
        const { error: itemsError } = await supabase
          .from('open_order_items')
          .delete()
          .in('order_id', ids);
        if (itemsError) throw itemsError;

        const { error: ordersError } = await supabase
          .from('open_orders')
          .delete()
          .in('id', ids);
        if (ordersError) throw ordersError;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
      toast({ title: "Pedidos eliminados", description: "Se han eliminado todos los pedidos guardados correctamente" });
      setConfirmDeleteAll(false);
      setSelectedOrderId(null);
    },
    onError: (error: any) => {
      toast({ variant: "destructive", title: "Error", description: error?.message || "No se pudieron eliminar los pedidos" });
      console.error('Error deleting all orders:', error);
    }
  });

  // ─── Merge mutation ───
  const mergeOrdersMutation = useMutation({
    mutationFn: async ({ targetId, sourceIds }: { targetId: string; sourceIds: string[] }) => {
      // 1. Collect all items from source orders
      const sourceOrders = filteredOrders.filter((o: any) => sourceIds.includes(o.id));
      const targetOrder = filteredOrders.find((o: any) => o.id === targetId);
      if (!targetOrder) throw new Error('Cuenta destino no encontrada');

      // 2. Move all items to the target order
      for (const sourceOrder of sourceOrders) {
        for (const item of (sourceOrder.open_order_items || [])) {
          const { error } = await supabase
            .from('open_order_items')
            .update({ order_id: targetId })
            .eq('id', item.id);
          if (error) throw error;
        }
      }

      // 3. Calculate new total for target order
      const allItems = [
        ...(targetOrder.open_order_items || []),
        ...sourceOrders.flatMap((o: any) => o.open_order_items || [])
      ];
      const newTotal = allItems.reduce((sum: number, item: any) => sum + (item.total || 0), 0);

      const { error: updateError } = await supabase
        .from('open_orders')
        .update({ total: newTotal, updated_at: new Date().toISOString() })
        .eq('id', targetId);
      if (updateError) throw updateError;

      // 4. Delete source orders (items already moved)
      for (const sourceId of sourceIds) {
        const { error } = await supabase
          .from('open_orders')
          .delete()
          .eq('id', sourceId);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
      toast({
        title: "✅ Cuentas unidas",
        description: `${mergeSources.length} cuenta(s) fusionadas correctamente`
      });
      setMergeMode(false);
      setMergeTarget(null);
      setMergeSources([]);
      setConfirmMerge(false);
      setSelectedOrderId(null);
    },
    onError: (error) => {
      toast({ variant: "destructive", title: "Error al unir cuentas", description: "No se pudieron unir las cuentas. Intenta de nuevo." });
      console.error('Merge error:', error);
      setConfirmMerge(false);
    }
  });

  // ─── Update customer name mutation ───
  const updateCustomerNameMutation = useMutation({
    mutationFn: async ({ orderId, tableName, personName }: { orderId: string; tableName: string; personName: string }) => {
      const finalName = tableName
        ? formatTableCustomerName(tableName, personName)
        : (personName.trim() || 'Cliente');

      const { error } = await supabase
        .from('open_orders')
        .update({
          customer_name: finalName,
          updated_at: new Date().toISOString()
        })
        .eq('id', orderId);

      if (error) throw error;
      return finalName;
    },
    onSuccess: (finalName) => {
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders-tables'] });
      toast({
        title: "Nombre asignado",
        description: `La comanda ahora está a nombre de: ${finalName}`,
      });
      setEditingNameOrder(null);
    },
    onError: (err: any) => {
      toast({
        variant: "destructive",
        title: "Error al actualizar",
        description: err?.message || "No se pudo actualizar el nombre",
      });
    }
  });

  const handleOpenEditNameModal = (order: any, tbl?: string | null) => {
    const table = tbl || extractTableFromNotes(order.notes, order.customer_name) || '';
    const person = extractPersonFromCustomerName(order.customer_name, table);
    setEditingNameOrder({
      orderId: order.id,
      orderNumber: order.order_number,
      tableName: table,
      personName: person,
    });
  };

  const handleLoadToCart = (order?: any) => {
    const orderToLoad = order || filteredOrders.find((o: any) => o.id === selectedOrderId);
    if (!orderToLoad) {
      toast({ variant: "destructive", title: "Error", description: "Selecciona un pedido para cargar" });
      return;
    }
    const cartItems: CartItem[] = orderToLoad.open_order_items.map((item: any) => {
      let name = item.product_name;
      let comment = '';
      const match = name.match(/^(.*) \((.*)\)$/);
      if (match) { name = match[1]; comment = match[2]; }
      return {
        id: item.product_id, name, price: item.unit_price, quantity: item.quantity,
        tax: (item.tax_percentage || 18) / 100,
        cost_includes_tax: item.products?.cost_includes_tax || false,
        comment: comment || undefined
      };
    });
    if (onLoadToCart) {
      const resolvedSource: 'pos' | 'web' = orderToLoad.source === 'web' ? 'web' : 'pos';
      onLoadToCart(cartItems, orderToLoad.id, orderToLoad.customer_name, orderToLoad.order_number, resolvedSource, orderToLoad.notes, orderToLoad.customer_id);
    }
    setSelectedOrderId(null);
    onClose();
  };

  const handleRowDoubleClick = (order: any) => handleLoadToCart(order);

  const handleDeleteClick = (e: React.MouseEvent, orderId: string) => {
    e.stopPropagation();
    setOrderToDelete(orderId);
  };

  const handlePrint = async (e: React.MouseEvent, order: any) => {
    e.stopPropagation();
    try {
      const doc = await generatePreCheckPDF(companyInfo, order, printSettings.paperSize);
      const pdfBlob = doc.output('blob');
      window.open(URL.createObjectURL(pdfBlob), '_blank');
    } catch (error) {
      console.error("Error printing:", error);
      toast({ variant: "destructive", title: "Error", description: "No se pudo generar la pre-cuenta" });
    }
  };

  // ─── Merge mode click handler ───
  const handleMergeClick = (e: React.MouseEvent, orderId: string) => {
    e.stopPropagation();
    if (!mergeMode) return;

    if (!mergeTarget) {
      // First click = set as destination
      setMergeTarget(orderId);
      toast({ title: "🎯 Cuenta destino seleccionada", description: "Ahora selecciona las cuentas a fusionar en ella." });
    } else if (orderId === mergeTarget) {
      // Click on target = deselect
      setMergeTarget(null);
      setMergeSources([]);
    } else {
      // Toggle source
      setMergeSources(prev =>
        prev.includes(orderId) ? prev.filter(id => id !== orderId) : [...prev, orderId]
      );
    }
  };

  const resetMergeMode = () => {
    setMergeMode(false);
    setMergeTarget(null);
    setMergeSources([]);
    setConfirmMerge(false);
  };

  const targetOrder = filteredOrders.find((o: any) => o.id === mergeTarget);
  const sourceOrders = filteredOrders.filter((o: any) => mergeSources.includes(o.id));
  const selectedOrder = filteredOrders.find((o: any) => o.id === selectedOrderId);
  
  const quoteOrders = React.useMemo(() => {
    return filteredOrders.filter((o: any) => o.order_status === 'quote' || o.order_number?.startsWith('COT'));
  }, [filteredOrders]);

  const regularOrders = React.useMemo(() => {
    return filteredOrders.filter((o: any) => !(o.order_status === 'quote' || o.order_number?.startsWith('COT')));
  }, [filteredOrders]);

  const quotesTotalAmount = React.useMemo(() => {
    return quoteOrders.reduce((sum: number, o: any) => sum + (o.total || 0), 0);
  }, [quoteOrders]);

  const regularOrdersTotalAmount = React.useMemo(() => {
    return regularOrders.reduce((sum: number, o: any) => sum + (o.total || 0), 0);
  }, [regularOrders]);

  const totalAmount = filteredOrders.reduce((sum: number, order: any) => sum + (order.total || 0), 0);

  // ─── Tables State & Computations ───
  const tableToOrdersMap = React.useMemo(() => {
    const map = new Map<string, any[]>();
    filteredOrders.forEach((order: any) => {
      const tbl = extractTableFromNotes(order.notes, order.customer_name);
      if (tbl) {
        const key = tbl.toLowerCase().trim();
        const existing = map.get(key) || [];
        existing.push(order);
        map.set(key, existing);
      }
    });
    return map;
  }, [filteredOrders]);

  const tableToOrderMap = React.useMemo(() => {
    const map = new Map<string, any>();
    tableToOrdersMap.forEach((list, key) => {
      if (list.length > 0) map.set(key, list[0]);
    });
    return map;
  }, [tableToOrdersMap]);

  // Merge all active orders on a table into one and load directly into POS cart
  const handleLoadAllTableOrders = async (tableOrders: any[]) => {
    if (!tableOrders || tableOrders.length === 0) return;
    if (tableOrders.length === 1) {
      handleLoadToCart(tableOrders[0]);
      return;
    }

    try {
      const sorted = [...tableOrders].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
      const primary = sorted[0];
      const extras = sorted.slice(1);

      for (const extra of extras) {
        const { error: moveErr } = await supabase
          .from('open_order_items')
          .update({ order_id: primary.id })
          .eq('order_id', extra.id);
        if (moveErr) throw moveErr;
      }

      const combinedItemsRaw = sorted.flatMap((o) => o.open_order_items || []);
      const combinedSubtotal = sorted.reduce((sum, o) => sum + (o.subtotal || 0), 0);
      const combinedTax = sorted.reduce((sum, o) => sum + (o.tax_total || 0), 0);
      const combinedTotal = sorted.reduce((sum, o) => sum + (o.total || 0), 0);

      const { error: updErr } = await supabase
        .from('open_orders')
        .update({
          subtotal: combinedSubtotal,
          tax_total: combinedTax,
          total: combinedTotal,
          updated_at: new Date().toISOString(),
        })
        .eq('id', primary.id);
      if (updErr) throw updErr;

      for (const extra of extras) {
        await supabase.from('open_orders').delete().eq('id', extra.id);
      }

      queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders-tables'] });
      queryClient.invalidateQueries({ queryKey: ['web-orders'] });
      queryClient.invalidateQueries({ queryKey: ['web-orders-count'] });

      handleLoadToCart({
        ...primary,
        total: combinedTotal,
        subtotal: combinedSubtotal,
        tax_total: combinedTax,
        open_order_items: combinedItemsRaw,
      });

      toast({
        title: 'Pedidos de mesa unificados',
        description: `Se unieron ${sorted.length} pedidos en una sola cuenta lista para cobrar.`,
      });
    } catch (err) {
      console.error('Error merging table orders:', err);
      handleLoadToCart(tableOrders[0]);
    }
  };

  const allConfiguredTablesLower = React.useMemo(() => {
    const set = new Set<string>();
    configuredSections.forEach(sec => sec.tables.forEach(t => set.add(t.toLowerCase().trim())));
    return set;
  }, [configuredSections]);

  const customOccupiedTables = React.useMemo(() => {
    const custom: string[] = [];
    filteredOrders.forEach((order: any) => {
      const tbl = extractTableFromNotes(order.notes);
      if (tbl && !allConfiguredTablesLower.has(tbl.toLowerCase().trim()) && !custom.includes(tbl)) {
        custom.push(tbl);
      }
    });
    return custom;
  }, [filteredOrders, allConfiguredTablesLower]);

  const allSections = React.useMemo(() => {
    const list = [...configuredSections];
    if (customOccupiedTables.length > 0) {
      list.push({ id: 'otras', name: 'Otras / Personalizadas', tables: customOccupiedTables });
    }
    return list;
  }, [configuredSections, customOccupiedTables]);

  const allTablesList = React.useMemo(() => {
    return allSections.flatMap(s => s.tables);
  }, [allSections]);

  const occupiedTablesCount = React.useMemo(() => {
    return allTablesList.filter(t => tableToOrderMap.has(t.toLowerCase().trim())).length;
  }, [allTablesList, tableToOrderMap]);

  const freeTablesCount = Math.max(0, allTablesList.length - occupiedTablesCount);

  const tablesTotalAmount = React.useMemo(() => {
    let sum = 0;
    allTablesList.forEach(t => {
      const ords = tableToOrdersMap.get(t.toLowerCase().trim()) || [];
      ords.forEach((ord: any) => { sum += (ord.total || 0); });
    });
    return sum;
  }, [allTablesList, tableToOrdersMap]);

  const handleSelectFreeTable = (tableName: string) => {
    if (onSelectTable) {
      onSelectTable(tableName);
      toast({
        title: "Mesa asignada",
        description: `Se asignó ${tableName} al carrito actual`,
      });
      onClose();
    }
  };

  const getTimeElapsed = (createdAt: string) => {
    try {
      return formatDistanceToNow(new Date(createdAt), { addSuffix: true, locale: es });
    } catch {
      return '';
    }
  };

  // ─── Merge badge for an order ───
  const getMergeLabel = (orderId: string) => {
    if (!mergeMode) return null;
    if (orderId === mergeTarget) return <Badge className="bg-primary text-primary-foreground text-[10px] px-2 py-0.5 shadow-sm">Destino</Badge>;
    if (mergeSources.includes(orderId)) return <Badge className="text-[10px] px-2 py-0.5 bg-orange-500 text-white shadow-sm">Fusionar</Badge>;
    if (mergeTarget) return <Badge variant="outline" className="text-[10px] px-2 py-0.5 text-muted-foreground border-dashed">+ Unir</Badge>;
    return <Badge variant="outline" className="text-[10px] px-2 py-0.5 text-muted-foreground border-dashed">Elegir destino</Badge>;
  };

  const renderOrderRow = (order: any) => {
    const isTarget = order.id === mergeTarget;
    const isSource = mergeSources.includes(order.id);
    const isSelected = selectedOrderId === order.id;

    let borderClass = 'border-border/50 hover:border-border hover:bg-muted/30 bg-card';
    if (mergeMode) {
      if (isTarget) borderClass = 'border-primary ring-2 ring-primary/30 bg-primary/5';
      else if (isSource) borderClass = 'border-orange-500 ring-2 ring-orange-500/30 bg-orange-500/5';
    } else if (isSelected) {
      borderClass = 'border-primary ring-2 ring-primary/20 bg-primary/[0.04] shadow-sm';
    }

    const itemCount = order.open_order_items?.length || 0;
    const notesText = displayNotes(order.notes);
    const tableName = extractTableFromNotes(order.notes);
    const isQuote = order.order_status === 'quote' || order.order_number?.startsWith('COT');
    const validityInfo = isQuote ? getQuoteValidityInfo(order) : null;


    return (
      <div
        key={order.id}
        onClick={mergeMode ? (e) => handleMergeClick(e, order.id) : () => setSelectedOrderId(order.id)}
        onDoubleClick={!mergeMode ? () => handleRowDoubleClick(order) : undefined}
        className={cn(
          "group relative flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-xl border transition-all duration-150 cursor-pointer gap-3",
          borderClass
        )}
      >
        {/* Left / Main Info */}
        <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
          {/* Status / Selection Indicator */}
          <div className="flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
            {mergeMode ? (
              getMergeLabel(order.id)
            ) : (
              <div className={cn(
                "w-5 h-5 rounded-full flex items-center justify-center transition-colors border text-xs",
                isSelected 
                  ? "bg-primary border-primary text-primary-foreground font-bold shadow-sm" 
                  : "border-border/60 group-hover:border-primary/50 text-transparent"
              )}>
                <Check className="h-3 w-3 stroke-[3]" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-secondary/80 text-foreground border border-border/40">
                {order.order_number}
              </span>
              {isQuote && validityInfo && (
                <div className="flex items-center gap-1">
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px] px-2 py-0.5 font-bold flex items-center gap-1 shadow-xs",
                      validityInfo.isExpired
                        ? "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30"
                        : "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
                    )}
                  >
                    <Clock className="h-3 w-3" />
                    {validityInfo.isExpired
                      ? `Cotización Vencida (${validityInfo.elapsedDays}d / ${validityInfo.totalDays}d)`
                      : `Cotización • ${validityInfo.remainingDays}d restantes (de ${validityInfo.totalDays}d)`}
                  </Badge>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingQuoteValidity({
                        orderId: order.id,
                        orderNumber: order.order_number,
                        validityDays: validityInfo.totalDays,
                      });
                    }}
                    className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-amber-500 transition-colors cursor-pointer"
                    title="Editar días de vigencia de la cotización"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                  </button>
                </div>
              )}

              {tableName && (
                <span className="text-xs font-black px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 flex items-center gap-1 shadow-xs">
                  <Utensils className="h-3 w-3" />
                  {tableName}
                </span>
              )}

              {isRestaurant && isTableQrOrder(order.notes) && (
                <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                  {isTableTabletOrder(order.notes) ? (
                    <>
                      <Tablet className="h-3 w-3" />
                      Tablet
                    </>
                  ) : (
                    <>
                      <QrCode className="h-3 w-3" />
                      QR
                    </>
                  )}
                </span>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenEditNameModal(order, tableName);
                }}
                className="font-semibold text-sm text-foreground hover:text-amber-600 dark:hover:text-amber-400 truncate max-w-[240px] flex items-center gap-1.5 group/name transition-colors px-1.5 py-0.5 rounded-md hover:bg-muted/80 cursor-pointer"
                title="Haz clic para asignar o cambiar el nombre a la mesa"
              >
                <User className="h-3.5 w-3.5 text-muted-foreground shrink-0 group-hover/name:text-amber-500" />
                <span className="truncate">{order.customer_name || 'Cliente sin nombre'}</span>
                <Pencil className="h-3 w-3 text-muted-foreground/60 opacity-60 group-hover/name:opacity-100 group-hover/name:text-amber-500 transition-opacity shrink-0 ml-0.5" />
              </button>

              {notesText && (
                <span className="text-[11px] text-muted-foreground/90 bg-muted/60 px-2 py-0.5 rounded truncate max-w-[180px]">
                  {notesText}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1.5">
              <span className="flex items-center gap-1">
                <Calendar className="h-3 w-3 opacity-70" />
                {formatSafe(order.created_at, 'dd/MM/yyyy • HH:mm', { fallback: '--/--/----' })}
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Package className="h-3 w-3 opacity-70" />
                {itemCount} {itemCount === 1 ? 'producto' : 'productos'}
              </span>
            </div>
          </div>
        </div>

        {/* Right / Total & Quick Actions */}
        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-border/40">
          <div className="text-left sm:text-right">
            <div className="text-xs text-muted-foreground font-medium hidden sm:block">Total</div>
            <div className="text-base sm:text-lg font-bold text-primary tabular-nums">
              ${(order.total || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          {!mergeMode && (
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg"
                onClick={(e) => handlePrint(e, order)}
                title="Imprimir Pre-cuenta"
              >
                <Printer className="h-4 w-4" />
              </Button>

              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                onClick={(e) => handleDeleteClick(e, order.id)}
                title="Eliminar pedido"
              >
                <Trash2 className="h-4 w-4" />
              </Button>

              <Button
                size="sm"
                variant={isQuote ? "default" : (isSelected ? "default" : "secondary")}
                className={cn(
                  "h-8 px-3 text-xs font-semibold gap-1.5 rounded-lg ml-1 shadow-none hidden sm:inline-flex",
                  isQuote && "bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs"
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  handleLoadToCart(order);
                }}
                title={isQuote ? "Cargar cotización al POS para facturarla" : "Cargar pedido al carrito"}
              >
                {isQuote ? (
                  <>
                    <FileText className="h-3.5 w-3.5" />
                    Facturar
                  </>
                ) : (
                  <>
                    <ShoppingCart className="h-3.5 w-3.5" />
                    Cargar
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderTableCard = (tableName: string) => {
    const tableOrders = tableToOrdersMap.get(tableName.toLowerCase().trim()) || [];
    const order = tableOrders[0];
    const isOccupied = tableOrders.length > 0;
    const isSelected = order && selectedOrderId === order.id;

    if (isOccupied && order) {
      const itemCount = tableOrders.reduce((sum, o) => sum + (o.open_order_items?.length || 0), 0);
      const combinedTotal = tableOrders.reduce((sum, o) => sum + (o.total || 0), 0);
      const hasQrOrder = tableOrders.some((o) => isTableQrOrder(o.notes));
      const hasTabletOrder = tableOrders.some((o) => isTableTabletOrder(o.notes));
      const timeElapsed = getTimeElapsed(order.created_at);

      return (
        <div
          key={tableName}
          onClick={() => setSelectedOrderId(order.id)}
          onDoubleClick={() => handleLoadAllTableOrders(tableOrders)}
          className={cn(
            "group relative flex flex-col justify-between p-3.5 rounded-2xl border transition-all duration-150 cursor-pointer gap-2.5",
            isSelected
              ? "border-amber-500 ring-2 ring-amber-500/30 bg-amber-500/10 shadow-md"
              : "border-amber-500/30 bg-card hover:border-amber-500/60 hover:bg-amber-500/[0.04] shadow-xs"
          )}
        >
          {/* Top Bar of Card */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-400 flex items-center justify-center font-bold text-xs shrink-0">
                <Utensils className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h4 className="font-bold text-sm text-foreground truncate">{tableName}</h4>
                  {hasQrOrder && (
                    <span className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                      {hasTabletOrder ? <Tablet className="h-2.5 w-2.5" /> : <QrCode className="h-2.5 w-2.5" />}
                      {hasTabletOrder ? 'Tablet' : 'QR'}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenEditNameModal(order, tableName);
                  }}
                  className="flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-amber-600 dark:hover:text-amber-400 mt-0.5 group/mname transition-colors px-1 py-0.5 -ml-1 rounded hover:bg-muted/80 cursor-pointer"
                  title="Haz clic para asignar o cambiar el nombre a la mesa"
                >
                  <User className="h-3 w-3 shrink-0 opacity-70 group-hover/mname:text-amber-500" />
                  <span className="truncate max-w-[130px] font-semibold">{order.customer_name || 'Sin nombre'}</span>
                  <Pencil className="h-2.5 w-2.5 opacity-60 group-hover/mname:opacity-100 group-hover/mname:text-amber-500 transition-opacity shrink-0" />
                </button>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1 shrink-0">
              <Badge className="bg-amber-500 hover:bg-amber-600 text-white text-[10px] px-2 py-0.5 font-semibold shadow-xs">
                {tableOrders.length > 1 ? `${tableOrders.length} pedidos` : 'Ocupada'}
              </Badge>
            </div>
          </div>

          {/* Details & Total */}
          <div className="bg-muted/40 rounded-xl p-2.5 border border-border/40 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground text-[11px] font-medium flex items-center gap-1">
                <Package className="h-3 w-3 opacity-70" />
                {itemCount} {itemCount === 1 ? 'producto' : 'productos'}
              </span>
              <span className="text-base font-extrabold text-amber-700 dark:text-amber-400 tabular-nums">
                ${combinedTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/30">
              <span className="font-mono text-[10px] text-muted-foreground/80">
                {tableOrders.length > 1 ? `${order.order_number} +${tableOrders.length - 1}` : order.order_number}
              </span>
              {timeElapsed && (
                <span className="flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-300 font-medium">
                  <Clock className="h-3 w-3 opacity-80" />
                  {timeElapsed}
                </span>
              )}
            </div>
          </div>

          {/* Card Actions */}
          <div className="flex items-center justify-between gap-1.5 pt-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded-lg shrink-0"
              onClick={(e) => {
                e.stopPropagation();
                setQrDialogTable({ open: true, tableName });
              }}
              title={`Código QR / Tablet de ${tableName}`}
            >
              <QrCode className="h-4 w-4" />
            </Button>

            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg gap-1"
                onClick={(e) => handlePrint(e, order)}
                title="Imprimir Pre-cuenta"
              >
                <Printer className="h-3.5 w-3.5" />
                <span className="text-[11px]">Pre-cuenta</span>
              </Button>

              <Button
                size="sm"
                className="h-8 px-3 text-xs font-semibold gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white shadow-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  handleLoadAllTableOrders(tableOrders);
                }}
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                <span>{tableOrders.length > 1 ? 'Cargar Todo' : 'Cargar'}</span>
              </Button>
            </div>
          </div>
        </div>
      );
    }

    // Mesa Libre
    return (
      <div
        key={tableName}
        onClick={() => onSelectTable && handleSelectFreeTable(tableName)}
        className={cn(
          "group relative flex flex-col justify-between p-3.5 rounded-2xl border transition-all duration-150 gap-3",
          onSelectTable ? "cursor-pointer hover:border-emerald-500/60 hover:bg-emerald-500/[0.04]" : "",
          "border-border/60 bg-card/60 hover:shadow-xs"
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-xs shrink-0">
              <Utensils className="h-4 w-4" />
            </div>
            <div>
              <h4 className="font-bold text-sm text-foreground">{tableName}</h4>
              <span className="text-[11px] text-muted-foreground">Mesa disponible</span>
            </div>
          </div>

          <Badge variant="outline" className="text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10 text-[10px] px-2 py-0.5 font-semibold">
            Libre
          </Badge>
        </div>

        <div className="pt-2 border-t border-border/30 flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setQrDialogTable({ open: true, tableName });
            }}
            className="h-7 px-2 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 gap-1 rounded-lg -ml-1"
            title={`Ver QR y enlace Tablet de ${tableName}`}
          >
            <QrCode className="h-3.5 w-3.5" />
            <span>QR / Tablet</span>
          </Button>
          {onSelectTable && (
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 group-hover:underline flex items-center gap-1">
              Asignar al POS
              <ArrowRight className="h-3 w-3" />
            </span>
          )}
        </div>
      </div>
    );
  };

  // Filtrar mesas según la zona y búsqueda
  const filteredTablesToDisplay = React.useMemo(() => {
    let list: string[] = [];
    if (selectedZone === 'all') {
      list = allTablesList;
    } else {
      const sec = allSections.find(s => s.id === selectedZone);
      list = sec ? sec.tables : [];
    }

    if (tableSearchQuery.trim()) {
      const q = tableSearchQuery.toLowerCase().trim();
      list = list.filter(t => {
        const order = tableToOrderMap.get(t.toLowerCase().trim());
        const customerName = (order?.customer_name || '').toLowerCase();
        const orderNumber = (order?.order_number || '').toLowerCase();
        return t.toLowerCase().includes(q) || customerName.includes(q) || orderNumber.includes(q);
      });
    }

    return list;
  }, [selectedZone, allTablesList, allSections, tableSearchQuery, tableToOrderMap]);

  
  return (
    <>
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="max-w-[95vw] sm:max-w-3xl lg:max-w-4xl w-full h-[88vh] sm:h-[82vh] flex flex-col p-0 overflow-hidden rounded-2xl border-border/60 shadow-2xl">
          {/* Top Header & Tab Switcher */}
          <DialogHeader className="px-5 py-3.5 border-b border-border/40 bg-card/60">
            <DialogTitle className="sr-only">Cuentas y Pedidos Abiertos</DialogTitle>
            <DialogDescription className="sr-only">Gestión de comandas, cuentas guardadas y cotizaciones</DialogDescription>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {/* Navigation Tabs Pill */}
              <div className="flex items-center gap-2">
                <div className="flex items-center p-1 bg-muted/60 rounded-xl border border-border/40">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMainTab('orders');
                    }}
                    className={cn(
                      "flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                      activeMainTab === 'orders'
                        ? "bg-background text-foreground shadow-xs border border-border/60"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    <span>Cuentas Guardadas</span>
                    {regularOrders.length > 0 && (
                      <span className={cn(
                        "px-1.5 py-0.2 rounded-full text-[10px] font-extrabold",
                        activeMainTab === 'orders' ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                      )}>
                        {regularOrders.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (mergeMode) resetMergeMode();
                      setActiveMainTab('quotes');
                    }}
                    className={cn(
                      "flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                      activeMainTab === 'quotes'
                        ? "bg-amber-600 text-white shadow-xs border border-amber-600"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Cotizaciones</span>
                    <span className={cn(
                      "px-1.5 py-0.2 rounded-full text-[10px] font-extrabold",
                      activeMainTab === 'quotes'
                        ? "bg-white/20 text-white"
                        : (quoteOrders.length > 0 ? "bg-amber-500/20 text-amber-700 dark:text-amber-400" : "bg-muted text-muted-foreground")
                    )}>
                      {quoteOrders.length}
                    </span>
                  </button>

                  {isRestaurant && (
                    <button
                      type="button"
                      onClick={() => {
                        if (mergeMode) resetMergeMode();
                        setActiveMainTab('tables');
                      }}
                      className={cn(
                        "flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                        activeMainTab === 'tables'
                          ? "bg-background text-foreground shadow-xs border border-border/60"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Utensils className="h-3.5 w-3.5" />
                      <span>Mesas</span>
                      <span className={cn(
                        "px-1.5 py-0.2 rounded-full text-[10px] font-extrabold",
                        occupiedTablesCount > 0
                          ? "bg-amber-500 text-white"
                          : "bg-muted text-muted-foreground"
                      )}>
                        {occupiedTablesCount}/{allTablesList.length}
                      </span>
                    </button>
                  )}
                </div>

                {mergeMode && (
                  <Badge className="bg-orange-500 text-white text-[10px] ml-1">Modo Unir</Badge>
                )}
              </div>

              {/* Actions & Summary Right */}
              <div className="flex items-center gap-2 self-end sm:self-auto sm:pr-8">
                {activeMainTab === 'orders' && regularOrders.length > 0 && !mergeMode && (
                  <>
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-secondary/60 border border-border/40 text-xs">
                      <span className="text-muted-foreground font-medium">Total Cuentas:</span>
                      <span className="font-bold text-primary">
                        ${regularOrdersTotalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>

                    {regularOrders.length > 1 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs font-medium gap-1.5 border-border/60 hover:bg-secondary rounded-lg"
                        onClick={() => setMergeMode(true)}
                        title="Unir Cuentas"
                      >
                        <Merge className="h-3.5 w-3.5 text-orange-500" />
                        <span className="hidden sm:inline">Unir</span>
                      </Button>
                    )}

                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg px-2"
                      onClick={() => setConfirmDeleteAll(true)}
                      title="Eliminar todos los pedidos"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )}

                {activeMainTab === 'quotes' && quoteOrders.length > 0 && (
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs">
                    <span className="text-amber-700 dark:text-amber-400 font-medium">Total Cotizado:</span>
                    <span className="font-bold text-amber-700 dark:text-amber-400">
                      ${quotesTotalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                )}

                {activeMainTab === 'tables' && (
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs">
                    <span className="text-muted-foreground font-medium">Consumo Mesas:</span>
                    <span className="font-bold text-amber-700 dark:text-amber-400">
                      ${tablesTotalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                )}

                {mergeMode && (
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className="h-8 text-xs text-muted-foreground hover:bg-secondary rounded-lg gap-1"
                    onClick={resetMergeMode}
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancelar unión
                  </Button>
                )}
              </div>
            </div>

            {/* Sub-description */}
            <DialogDescription className="text-xs text-muted-foreground mt-1">
              {activeMainTab === 'orders' ? (
                mergeMode
                  ? mergeTarget
                    ? `Destino: ${targetOrder?.customer_name || '...'} — Selecciona cuentas a fusionar`
                    : 'Toca la cuenta DESTINO (que recibirá los productos)'
                  : 'Cuentas en espera. Toca para seleccionar o doble clic para cargar directo al POS'
              ) : activeMainTab === 'quotes' ? (
                'Cotizaciones vigentes guardadas en el POS (30 días). Haz clic en "Facturar" para cargar los servicios al POS y cobrar.'
              ) : (
                'Visualiza el estado de las mesas en tiempo real. Toca una mesa libre para asignarla o una ocupada para ver su cuenta.'
              )}
            </DialogDescription>
          </DialogHeader>

          {/* Content Area */}
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col p-4 sm:p-5 bg-background/50">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center flex-1 py-12 text-muted-foreground gap-2">
                <div className="h-6 w-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                <span className="text-xs">Cargando pedidos guardados...</span>
              </div>
            ) : activeMainTab === 'orders' ? (
              /* TAB 1: CUENTAS GUARDADAS */
              regularOrders.length === 0 ? (
                <div className="flex flex-col items-center justify-center flex-1 py-16 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-muted/50 flex items-center justify-center mb-3 text-muted-foreground">
                    <ClipboardList className="h-7 w-7 stroke-[1.5]" />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground mb-1">No hay cuentas guardadas</h3>
                  <p className="text-xs text-muted-foreground max-w-[280px]">
                    Cuando pongas ventas en espera o comensales desde el POS, aparecerán listadas aquí.
                  </p>
                </div>
              ) : (
                <ScrollArea className="flex-1 -mr-2 pr-3">
                  <div className="space-y-2.5 pb-2">
                    {regularOrders.map((order: any) => renderOrderRow(order))}
                  </div>
                </ScrollArea>
              )
            ) : activeMainTab === 'quotes' ? (
              /* TAB 2: COTIZACIONES */
              quoteOrders.length === 0 ? (
                <div className="flex flex-col items-center justify-center flex-1 py-16 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-3">
                    <FileText className="h-7 w-7 stroke-[1.5]" />
                  </div>
                  <h3 className="text-sm font-bold text-foreground mb-1">No hay cotizaciones guardadas</h3>
                  <p className="text-xs text-muted-foreground max-w-[340px] leading-relaxed">
                    Para guardar una cotización, selecciona tipo <strong>COT - Cotización</strong> en el POS o Facturador de Servicios y presiona <strong>"Guardar Cotización"</strong>. Se conservará aquí por hasta 30 días para facturarla luego.
                  </p>
                </div>
              ) : (
                <ScrollArea className="flex-1 -mr-2 pr-3">
                  <div className="space-y-2.5 pb-2">
                    {quoteOrders.map((order: any) => renderOrderRow(order))}
                  </div>
                </ScrollArea>
              )
            ) : (
              /* TAB 3: MESAS */
              <div className="flex flex-col flex-1 min-h-0 gap-3.5">
                {/* Metrics and Filters Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                  {/* Zone Filters */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
                    <button
                      type="button"
                      onClick={() => setSelectedZone('all')}
                      className={cn(
                        "px-3 py-1 rounded-lg text-xs font-bold transition-all border whitespace-nowrap",
                        selectedZone === 'all'
                          ? "bg-primary text-primary-foreground border-primary shadow-xs"
                          : "bg-card border-border/60 hover:bg-muted text-muted-foreground"
                      )}
                    >
                      Todas ({allTablesList.length})
                    </button>
                    {allSections.map(sec => {
                      const secOccupied = sec.tables.filter(t => tableToOrderMap.has(t.toLowerCase().trim())).length;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => setSelectedZone(sec.id)}
                          className={cn(
                            "px-3 py-1 rounded-lg text-xs font-bold transition-all border whitespace-nowrap flex items-center gap-1.5",
                            selectedZone === sec.id
                              ? "bg-primary text-primary-foreground border-primary shadow-xs"
                              : "bg-card border-border/60 hover:bg-muted text-muted-foreground"
                          )}
                        >
                          <span>{sec.name}</span>
                          <span className={cn(
                            "px-1 py-0.2 rounded-full text-[10px] font-extrabold",
                            secOccupied > 0 ? "bg-amber-500/20 text-amber-700 dark:text-amber-400" : "bg-muted text-muted-foreground"
                          )}>
                            {secOccupied}/{sec.tables.length}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Search Input & Config Button */}
                  <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                    <div className="relative flex-1 sm:w-56 shrink-0">
                      <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground opacity-60" />
                      <Input
                        placeholder="Buscar mesa o cliente..."
                        value={tableSearchQuery}
                        onChange={(e) => setTableSearchQuery(e.target.value)}
                        className="pl-8 h-8 text-xs bg-card border-border/60 rounded-xl"
                      />
                      {tableSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setTableSearchQuery('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setQrDialogTable({ open: true, tableName: null })}
                      className="h-8 text-xs font-bold gap-1.5 border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 rounded-xl shrink-0"
                      title="Ver e imprimir Códigos QR y enlaces Tablet de las Mesas"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Códigos QR</span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowConfigTables(true)}
                      className="h-8 text-xs font-bold gap-1.5 border-border/60 hover:bg-muted rounded-xl shrink-0"
                      title="Configurar Mesas y Zonas"
                    >
                      <Settings2 className="h-3.5 w-3.5 text-amber-500" />
                      <span className="hidden sm:inline">Configurar Mesas</span>
                    </Button>
                  </div>
                </div>

                {/* Status Bar */}
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 shrink-0">
                  <div className="p-2.5 rounded-xl border border-border/40 bg-card/60 flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground font-medium">Total Mesas</span>
                    <span className="text-xs font-bold text-foreground">{allTablesList.length}</span>
                  </div>
                  <div className="p-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 flex items-center justify-between">
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">Libres</span>
                    <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">{freeTablesCount}</span>
                  </div>
                  <div className="p-2.5 rounded-xl border border-amber-500/20 bg-amber-500/5 flex items-center justify-between">
                    <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">Ocupadas</span>
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-400">{occupiedTablesCount}</span>
                  </div>
                  <div className="p-2.5 rounded-xl border border-border/40 bg-card/60 hidden sm:flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground font-medium">En Cuentas</span>
                    <span className="text-xs font-bold text-primary">
                      ${tablesTotalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                {/* Tables Grid */}
                <ScrollArea className="flex-1 -mr-2 pr-3">
                  {filteredTablesToDisplay.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
                      <Utensils className="h-8 w-8 stroke-[1.5] mb-2 opacity-40" />
                      <p className="text-xs font-medium">No se encontraron mesas para el filtro actual</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pb-3">
                      {filteredTablesToDisplay.map((tbl) => renderTableCard(tbl))}
                    </div>
                  )}
                </ScrollArea>
              </div>
            )}

            {/* ─── Merge summary bar (solo si está en orders) ─── */}
            {activeMainTab === 'orders' && mergeMode && mergeTarget && mergeSources.length > 0 && (
              <div className="mt-3 p-3 rounded-xl border border-orange-500/30 bg-orange-500/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="text-xs text-foreground flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-orange-500">{sourceOrders.length} cuenta(s)</span>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-semibold text-primary">{targetOrder?.customer_name}</span>
                  <span className="text-muted-foreground">
                    (Nuevo total: ${(
                      (targetOrder?.total || 0) +
                      sourceOrders.reduce((s: number, o: any) => s + (o.total || 0), 0)
                    ).toFixed(2)})
                  </span>
                </div>
                <Button
                  size="sm"
                  className="h-8 bg-orange-500 hover:bg-orange-600 text-white text-xs gap-1.5 rounded-lg shrink-0"
                  onClick={() => setConfirmMerge(true)}
                  disabled={mergeOrdersMutation.isPending}
                >
                  <Merge className="h-3.5 w-3.5" />
                  Confirmar Unión
                </Button>
              </div>
            )}
          </div>

          {/* Inline Overlays (inside DialogContent to prevent Radix multi-modal focus-trap deadlock) */}
          {orderToDelete && (
            <div
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4 animate-in fade-in duration-150"
              onClick={() => setOrderToDelete(null)}
            >
              <div
                className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                    <Trash2 className="h-5 w-5 text-destructive" />
                    ¿Eliminar pedido?
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Esta acción no se puede deshacer. El pedido será eliminado permanentemente.
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setOrderToDelete(null)}
                    className="rounded-xl"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={deleteOrderMutation.isPending}
                    onClick={() => {
                      const idToRemove = orderToDelete;
                      if (idToRemove) {
                        deleteOrderMutation.mutate(idToRemove);
                      }
                    }}
                    className="rounded-xl font-bold"
                  >
                    {deleteOrderMutation.isPending ? 'Eliminando...' : 'Eliminar'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {confirmDeleteAll && (
            <div
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4 animate-in fade-in duration-150"
              onClick={() => setConfirmDeleteAll(false)}
            >
              <div
                className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-destructive flex items-center gap-2">
                    <Trash2 className="h-5 w-5" />
                    ¿Eliminar todos los pedidos guardados?
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Esta acción no se puede deshacer. Se eliminarán permanentemente <strong>{filteredOrders.length} pedido(s)</strong> guardado(s).
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmDeleteAll(false)}
                    className="rounded-xl"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={deleteAllMutation.isPending}
                    onClick={() => deleteAllMutation.mutate()}
                    className="rounded-xl font-bold"
                  >
                    {deleteAllMutation.isPending ? 'Eliminando...' : 'Sí, eliminar todos'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {confirmMerge && (
            <div
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4 animate-in fade-in duration-150"
              onClick={() => setConfirmMerge(false)}
            >
              <div
                className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-2">
                  <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                    <Merge className="h-5 w-5 text-orange-500" />
                    ¿Unir cuentas?
                  </h3>
                  <div className="space-y-2.5 text-xs text-muted-foreground">
                    <p>Se moverán todos los ítems de las siguientes cuentas a <strong className="text-foreground">{targetOrder?.customer_name}</strong>:</p>
                    <ul className="space-y-1 max-h-40 overflow-y-auto">
                      {sourceOrders.map((o: any) => (
                        <li key={o.id} className="flex justify-between bg-muted/50 rounded px-3 py-1.5">
                          <span className="font-medium text-foreground">{o.customer_name}</span>
                          <span>{o.open_order_items?.length || 0} ítems — ${(o.total || 0).toFixed(2)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-destructive font-medium">Las cuentas fusionadas serán eliminadas. Esta acción no se puede deshacer.</p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmMerge(false)}
                    className="rounded-xl"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={mergeOrdersMutation.isPending}
                    onClick={() => mergeTarget && mergeOrdersMutation.mutate({ targetId: mergeTarget, sourceIds: mergeSources })}
                    className="rounded-xl font-bold bg-orange-500 text-white hover:bg-orange-600"
                  >
                    {mergeOrdersMutation.isPending ? 'Uniendo...' : 'Unir Cuentas'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {editingNameOrder && (
            <div
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4 animate-in fade-in duration-150"
              onClick={() => setEditingNameOrder(null)}
            >
              <div
                className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                    <User className="h-5 w-5 text-amber-500" />
                    Asignar nombre a {editingNameOrder.tableName || editingNameOrder.orderNumber}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Introduce el nombre de la persona o comensal para identificar esta cuenta.
                  </p>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    updateCustomerNameMutation.mutate({
                      orderId: editingNameOrder.orderId,
                      tableName: editingNameOrder.tableName,
                      personName: editingNameOrder.personName,
                    });
                  }}
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <Label className="text-xs font-semibold">Nombre de la persona</Label>
                    <Input
                      placeholder="Ej: Harold, Juan, Familia Gómez..."
                      value={editingNameOrder.personName || ''}
                      onChange={(e) => setEditingNameOrder(prev => prev ? { ...prev, personName: e.target.value } : null)}
                      className="h-10 rounded-xl bg-background border-border text-sm"
                      autoFocus
                    />
                    {editingNameOrder.tableName && (
                      <p className="text-[11px] text-muted-foreground">
                        Se mostrará como: <strong className="text-foreground">{formatTableCustomerName(editingNameOrder.tableName, editingNameOrder.personName)}</strong>
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setEditingNameOrder(null)}
                      className="rounded-xl"
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={updateCustomerNameMutation.isPending}
                      className="rounded-xl font-bold bg-amber-600 hover:bg-amber-500 text-white"
                    >
                      {updateCustomerNameMutation.isPending ? 'Guardando...' : 'Guardar Nombre'}
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Minimalist Bottom Footer */}
          {!mergeMode && (
            <div className="px-5 py-3.5 border-t border-border/40 bg-card/80 flex items-center justify-between gap-3">
              <div className="text-xs text-muted-foreground truncate">
                {activeMainTab === 'orders' ? (
                  selectedOrder ? (
                    <span>
                      Seleccionado: <strong className="text-foreground">{selectedOrder.order_number}</strong> ({selectedOrder.customer_name})
                    </span>
                  ) : (
                    <span>Selecciona un pedido para cargarlo</span>
                  )
                ) : (
                  <span>
                    {selectedOrder ? (
                      <span>
                        Comanda seleccionada: <strong className="text-foreground">{selectedOrder.order_number}</strong> ({selectedOrder.customer_name})
                      </span>
                    ) : (
                      <span>Toca una mesa ocupada para cargarla o una mesa libre para asignarla</span>
                    )}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button variant="ghost" size="sm" onClick={onClose} className="h-9 px-3 text-xs rounded-lg">
                  Cerrar
                </Button>
                {activeMainTab === 'orders' ? (
                  <Button
                    onClick={() => handleLoadToCart()}
                    disabled={!selectedOrder}
                    size="sm"
                    className="h-9 px-4 text-xs font-semibold gap-1.5 rounded-lg shadow-sm"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" />
                    Cargar al POS
                  </Button>
                ) : selectedOrder ? (
                  <Button
                    onClick={() => handleLoadToCart(selectedOrder)}
                    size="sm"
                    className="h-9 px-4 text-xs font-semibold gap-1.5 rounded-lg shadow-sm bg-amber-600 hover:bg-amber-700 text-white"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" />
                    Cargar Comanda
                  </Button>
                ) : null}
              </div>
            </div>
          )}
        
          {editingQuoteValidity && (
            <div
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4 animate-in fade-in duration-150"
              onClick={() => setEditingQuoteValidity(null)}
            >
              <div
                className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-500" />
                    Vigencia de Cotización {editingQuoteValidity.orderNumber}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Define cuántos días será válida esta cotización antes de vencer:
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-4 gap-1.5">
                    {[15, 30, 45, 60].map(d => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setEditingQuoteValidity(prev => prev ? { ...prev, validityDays: d } : null)}
                        className={cn(
                          "py-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer",
                          editingQuoteValidity.validityDays === d
                            ? "bg-amber-600 text-white border-amber-600 shadow-xs"
                            : "bg-background border-border/60 hover:bg-muted text-muted-foreground"
                        )}
                      >
                        {d} días
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-xs text-muted-foreground font-medium">Personalizado:</span>
                    <Input
                      type="number"
                      min={1}
                      max={365}
                      value={editingQuoteValidity.validityDays}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(365, parseInt(e.target.value, 10) || 1));
                        setEditingQuoteValidity(prev => prev ? { ...prev, validityDays: val } : null);
                      }}
                      className="h-8 text-xs w-24 text-center font-bold bg-background"
                    />
                    <span className="text-xs text-muted-foreground">días</span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/40">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingQuoteValidity(null)}
                    className="rounded-xl h-8 text-xs"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={updateQuoteValidityMutation.isPending}
                    onClick={() => {
                      if (editingQuoteValidity) {
                        updateQuoteValidityMutation.mutate({
                          orderId: editingQuoteValidity.orderId,
                          newDays: editingQuoteValidity.validityDays,
                        });
                      }
                    }}
                    className="rounded-xl h-8 text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white shadow-xs"
                  >
                    {updateQuoteValidityMutation.isPending ? 'Guardando...' : 'Guardar Vigencia'}
                  </Button>
                </div>
              </div>
            </div>
          )}
          
        </DialogContent>
      </Dialog>

      {/* ─── Delete confirmation ─── */}
      <AlertDialog open={false} onOpenChange={() => setOrderToDelete(null)}>
        {orderToDelete && null}
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar pedido?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. El pedido será eliminado permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => orderToDelete && deleteOrderMutation.mutate(orderToDelete)}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ─── Merge confirmation ─── */}
      <AlertDialog open={false} onOpenChange={setConfirmMerge}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Merge className="h-5 w-5 text-orange-500" />
              ¿Unir cuentas?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <p>Se moverán todos los ítems de las siguientes cuentas a <strong>{targetOrder?.customer_name}</strong>:</p>
                <ul className="space-y-1">
                  {sourceOrders.map((o: any) => (
                    <li key={o.id} className="flex justify-between bg-muted/50 rounded px-3 py-1.5">
                      <span className="font-medium">{o.customer_name}</span>
                      <span className="text-muted-foreground">{o.open_order_items?.length || 0} ítems — ${(o.total || 0).toFixed(2)}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-destructive font-medium">Las cuentas fusionadas serán eliminadas. Esta acción no se puede deshacer.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmMerge(false)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-orange-500 text-white hover:bg-orange-600"
              onClick={() => mergeTarget && mergeOrdersMutation.mutate({ targetId: mergeTarget, sourceIds: mergeSources })}
            >
              {mergeOrdersMutation.isPending ? 'Uniendo...' : 'Unir Cuentas'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* ─── Delete ALL confirmation ─── */}
      <AlertDialog open={false} onOpenChange={setConfirmDeleteAll}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="h-5 w-5" />
              ¿Eliminar todos los pedidos guardados?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. Se eliminarán permanentemente <strong>{filteredOrders.length} pedido(s)</strong> guardado(s).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmDeleteAll(false)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteAllMutation.mutate()}
              disabled={deleteAllMutation.isPending}
            >
              {deleteAllMutation.isPending ? 'Eliminando...' : 'Sí, eliminar todos'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ─── Dialog para editar / poner nombre a la mesa ─── */}
      <Dialog open={false} onOpenChange={(open) => !open && setEditingNameOrder(null)}>
        <DialogContent className="max-w-[95vw] sm:max-w-md bg-background border-border rounded-2xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
              <User className="h-5 w-5 text-amber-500" />
              Asignar nombre a {editingNameOrder?.tableName || editingNameOrder?.orderNumber}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Introduce el nombre de la persona o comensal para identificar esta mesa.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editingNameOrder) return;
              updateCustomerNameMutation.mutate({
                orderId: editingNameOrder.orderId,
                tableName: editingNameOrder.tableName,
                personName: editingNameOrder.personName,
              });
            }}
            className="space-y-4 pt-2"
          >
            <div className="space-y-2">
              <Label className="text-xs font-semibold">Nombre de la persona</Label>
              <Input
                placeholder="Ej: Harold, Juan, Familia Gómez..."
                value={editingNameOrder?.personName || ''}
                onChange={(e) => setEditingNameOrder(prev => prev ? { ...prev, personName: e.target.value } : null)}
                className="h-10 rounded-xl bg-background border-border text-sm"
                autoFocus
              />
              {editingNameOrder?.tableName && (
                <p className="text-[11px] text-muted-foreground">
                  Se mostrará como: <strong className="text-foreground">{formatTableCustomerName(editingNameOrder.tableName, editingNameOrder.personName)}</strong>
                </p>
              )}
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingNameOrder(null)}
                className="rounded-xl"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={updateCustomerNameMutation.isPending}
                className="rounded-xl font-bold bg-amber-600 hover:bg-amber-500 text-white"
              >
                {updateCustomerNameMutation.isPending ? 'Guardando...' : 'Guardar Nombre'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ─── Configurar Mesas Modal ─── */}
      {showConfigTables && (
        <TableConfigDialog
          isOpen={showConfigTables}
          onClose={() => setShowConfigTables(false)}
        />
      )}

      {/* ─── Códigos QR y Tablets de Mesas Modal (solo restaurante) ─── */}
      {isRestaurant && qrDialogTable.open && (
        <TableQRDialog
          isOpen={qrDialogTable.open}
          onClose={() => setQrDialogTable({ open: false })}
          initialTableName={qrDialogTable.tableName}
        />
      )}
    </>
  );
};

export default OpenAccountsDialog;