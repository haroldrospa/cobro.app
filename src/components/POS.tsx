import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { POSSearchProvider, usePOSSearch } from '@/contexts/POSSearchContext';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CartItem, GlobalDiscount } from '@/types/pos';
import { calculateItemTotal, calculateTotals } from '@/utils/posCalculations';
import { useMasterData } from '@/providers/MasterDataProvider';
import { Customer, useUpdateCustomer } from '@/hooks/useCustomers';
import { useCustomerBalance, useAllCustomersBalances } from '@/hooks/useCustomerBalance';
import { useInvoiceTypes } from '@/hooks/useInvoiceTypes';
import { useCreateSaleOffline } from '@/hooks/useSalesOffline';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import {
  Maximize, Minimize, Menu, Home, Package, Users, FileText, BarChart,
  Settings as SettingsIcon, Store, LogOut, Save, ClipboardList, Receipt,
  RefreshCcw, HandCoins, Lock, Unlock, AlertCircle, Crown, DollarSign, ChefHat, Bike,
  Menu as MenuIcon, User, Info, HelpCircle, Search, Briefcase, Utensils, X, Clock, CheckCircle2, Smartphone, Tv, ChevronRight
} from 'lucide-react';
import CustomerDisplayDialog from './pos/CustomerDisplayDialog';
import {
  broadcastCustomerDisplay,
  getStoredRegisterId,
  getStoredRegisterName,
} from '@/services/customerDisplayService';
import { DisplayCartItem, LastScannedItem } from '@/types/customerDisplay';
import { LoadingLogo } from '@/components/ui/loading-logo';

import { useNavigate } from 'react-router-dom';
import { useAllActiveOffers, calculateBestOffer } from '@/hooks/useProductOffers';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { startOfMonth, endOfMonth } from 'date-fns';
import { usePlanFeatures } from '@/hooks/usePlanFeatures';
import { cn } from '@/lib/utils';

import CartSummary from './pos/CartSummary';
import PaymentSummary from './pos/PaymentSummary';
import PaymentDialog from './pos/PaymentDialog';
import { validateFiscalCustomer } from '@/utils/fiscalValidation';
// Lazy: arrastra jsPDF + html2canvas, y solo hace falta al terminar una venta
const PrintOptionsDialog = lazy(() => import('./pos/PrintOptionsDialog'));
import ProductSearchList from './pos/ProductSearchList';
// Lazy: dialogos de uso ocasional (no de la operacion normal de vender) que
// antes se cargaban de entrada en CADA carga de POS.tsx aunque el cajero
// nunca los abriera en la sesion -- inflaban el chunk inicial que hay que
// bajar y parsear/ejecutar antes de poder vender nada, algo que se nota
// mucho mas en el CPU de un celular que en una compu de escritorio.
const WebSalesDialog = lazy(() => import('./pos/WebSalesDialog'));
const OpenAccountsDialog = lazy(() => import('./pos/OpenAccountsDialog'));
const SaveOrderDialog = lazy(() => import('./pos/SaveOrderDialog'));
const TableSelectorDialog = lazy(() => import('./pos/TableSelectorDialog'));
const DailySalesDialog = lazy(() => import('./pos/DailySalesDialog'));
const PendingInvoicesDialog = lazy(() => import('./pos/PendingInvoicesDialog'));
const RefundDialog = lazy(() => import('./pos/RefundDialog'));
const CashMovementsDialog = lazy(() => import('./pos/CashMovementsDialog'));
const CloseDayDialog = lazy(() => import('./pos/CloseDayDialog'));
const DigitalServicesPOSDialog = lazy(() => import('./pos/DigitalServicesPOSDialog').then(m => ({ default: m.DigitalServicesPOSDialog })));
import { extractTableFromNotes, formatTableCustomerName, extractPersonFromCustomerName, isTableQrOrder } from '@/utils/tableUtils';
// OpenRegisterDialog se queda eager: su apertura depende de una condicion
// automatica (!activeSession) que puede dispararse casi de inmediato al
// entrar a POS, no de un click explicito -- no vale la pena el riesgo de
// diferirlo.
import OpenRegisterDialog from './pos/OpenRegisterDialog';
import { useActiveSession } from '@/hooks/useCashSession';
import { useUserProfile } from '@/hooks/useUserProfile';
// Lazy: arrastra jsPDF, y solo hace falta al abrir un estado de cuenta a crédito
const CustomerCreditDialog = lazy(() => import('./customers/CustomerCreditDialog'));
import { LimitReachedDialog } from './subscription/PlanRestrictions';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

import { useUserStore } from '@/hooks/useUserStore';
import { useAlanubeConfig } from '@/hooks/useAlanubeConfig';
import { useWebOrdersCount } from '@/hooks/useWebOrdersCount';
import { useStoreSettings } from '@/hooks/useStoreSettings';
import { useSavedCart, useAutoSaveCart } from '@/hooks/useSavedCart';
import { useIsMobile } from '@/hooks/use-mobile';
import { useWebOrderNotifications } from '@/hooks/useWebOrderNotifications';
import { useChatNotifications } from '@/hooks/useChatNotifications';
import { Sheet, SheetContent, SheetTrigger, SheetTitle, SheetClose } from '@/components/ui/sheet';
import MobilePOSLayout from './pos/MobilePOSLayout';
import MobileProductSearch from './pos/MobileProductSearch';
import MobileCartView from './pos/MobileCartView';
import MobilePaymentView from './pos/MobilePaymentView';
import POSResizableSplitter from './pos/POSResizableSplitter';
import { useIsLandscape, useIsMobilePortrait } from '@/hooks/use-mobile';
import { useBusinessType } from '@/hooks/useBusinessType';
import { useRecipeAvailability } from '@/hooks/useRecipeAvailability';
import { useAwardLoyaltyPoints, calculatePointsValue } from '@/hooks/useLoyaltyPoints';
import { usePrintSettings } from '@/hooks/usePrintSettings';
import { sendEvolutionWhatsAppMessage } from '@/utils/evolutionApi';
import { GenerateServiceInvoiceDialog } from './pos/GenerateServiceInvoiceDialog';
import { ServicePOSWorkspace } from './pos/ServicePOSWorkspace';
import { SubscriptionWarningBanner } from '@/components/SubscriptionWarningBanner';

class SimpleErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean, error: Error | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("POS Error:", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-screen p-6 text-center bg-background">
          <div className="p-6 max-w-md w-full bg-destructive/10 border border-destructive/20 rounded-lg">
            <h2 className="text-xl font-bold text-destructive mb-2">Ha ocurrido un error</h2>
            <p className="text-sm text-muted-foreground mb-4">
              El sistema ha encontrado un error inesperado.
            </p>
            <div className="bg-card p-3 rounded text-xs font-mono text-left overflow-auto max-h-40 mb-4 border">
              {this.state.error?.message || 'Error desconocido'}
            </div>
            <Button onClick={() => window.location.reload()}>
              <RefreshCcw className="mr-2 h-4 w-4" />
              Recargar Página
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const isUuid = (str?: string) => Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));

const POSContent: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscape();
  const isMobilePortrait = isMobile && !isLandscape;
  const { skipKitchenStep, isStore, isSupermarket, isServices, isRestaurant, hasKitchenDisplay, hasDigitalServices, orderTypeLabels, orderTypeTags } = useBusinessType();
  const recipeAvailability = useRecipeAvailability();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [selectedInvoiceType, setSelectedInvoiceType] = useState('B02');
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [showServiceInvoiceDialog, setShowServiceInvoiceDialog] = useState(false);
  const [showPendingInvoicesDialog, setShowPendingInvoicesDialog] = useState(false);
  const [servicesViewMode, setServicesViewMode] = useState<'services' | 'catalog'>('services');
  const [isEmittingServiceInvoice, setIsEmittingServiceInvoice] = useState(false);
  const [isServicePendingPayment, setIsServicePendingPayment] = useState(false);
  const [userClosedRegisterDialog, setUserClosedRegisterDialog] = useState(false);
  const [showOpenRegisterDialog, setShowOpenRegisterDialog] = useState(false);
  const [showPrintOptionsDialog, setShowPrintOptionsDialog] = useState(false);
  const [showDigitalServicesDialog, setShowDigitalServicesDialog] = useState(false);
  const [saleData, setSaleData] = useState<any>(null);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [amountReceived, setAmountReceived] = useState('');
  const [creditDays, setCreditDays] = useState(15);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mobileViewMode, setMobileViewMode] = useState<'grid' | 'list'>(() => {
    const saved = localStorage.getItem('pos_mobile_view_mode');
    return (saved as 'grid' | 'list') || 'list';
  });

  const handleMobileViewModeChange = useCallback((mode: 'grid' | 'list') => {
    setMobileViewMode(mode);
    localStorage.setItem('pos_mobile_view_mode', mode);
  }, []);

  // Ancho ajustable del panel derecho (persistente y fluido para landscape móvil y desktop)
  const [rightPanelWidth, setRightPanelWidth] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('pos_right_panel_width');
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 240 && parsed <= 700) {
          return parsed;
        }
      }
      return window.innerWidth < 900 ? Math.max(280, Math.min(320, Math.round(window.innerWidth * 0.35))) : (window.innerWidth < 1100 ? 330 : 410);
    }
    return 410;
  });
  const [isDraggingSplitter, setIsDraggingSplitter] = useState(false);

  const handleSplitterResize = useCallback((width: number) => {
    const maxWidth = Math.min(650, window.innerWidth - 260);
    const minWidth = 240;
    const clamped = Math.max(minWidth, Math.min(maxWidth, width));
    setRightPanelWidth(clamped);
    try {
      localStorage.setItem('pos_right_panel_width', clamped.toString());
    } catch {}
  }, []);

  const handleSplitterReset = useCallback(() => {
    const defaultWidth = window.innerWidth < 900 ? Math.max(280, Math.min(320, Math.round(window.innerWidth * 0.35))) : (window.innerWidth < 1100 ? 330 : 410);
    setRightPanelWidth(defaultWidth);
    try {
      localStorage.setItem('pos_right_panel_width', defaultWidth.toString());
    } catch {}
  }, []);

  const [globalDiscount, setGlobalDiscount] = useState<GlobalDiscount>({ value: 0, type: 'percentage' });
  const { data: userStore } = useUserStore();
  const [isWebSalesDialogOpen, setIsWebSalesDialogOpen] = useState(false);

  // Real-time web order notifications
  useWebOrderNotifications({
    storeId: userStore?.id,
    enabled: true,
  });

  // Real-time chat notifications
  useChatNotifications({
    storeId: userStore?.id,
    role: 'store',
    enabled: true,
  });
  const [showWebSalesDialog, setShowWebSalesDialog] = useState(false);
  const [showOpenAccountsDialog, setShowOpenAccountsDialog] = useState(false);
  const [openAccountsInitialTab, setOpenAccountsInitialTab] = useState<'orders' | 'quotes' | 'tables'>('orders');
  const [showSaveOrderDialog, setShowSaveOrderDialog] = useState(false);
  const [currentWebOrderId, setCurrentWebOrderId] = useState<string | null>(null);
  const [currentOrderInfo, setCurrentOrderInfo] = useState<{ orderNumber: string; customerName: string; notes?: string } | null>(null);
  const [currentOrderSource, setCurrentOrderSource] = useState<'pos' | 'web' | 'pedidosya'>('pos');
  const [posOrderType, setPosOrderType] = useState<'dine-in' | 'takeout'>('dine-in');
  const [applyLegalTip, setApplyLegalTip] = useState<boolean>(false);
  const applyLegalTipRef = useRef(applyLegalTip);
  applyLegalTipRef.current = applyLegalTip;

  const [showDailySalesDialog, setShowDailySalesDialog] = useState(false);
  const [showRefundDialog, setShowRefundDialog] = useState(false);
  const [showCashMovementsDialog, setShowCashMovementsDialog] = useState(false);
  const [showCloseDayDialog, setShowCloseDayDialog] = useState(false);
  const [showDebtSelectDialog, setShowDebtSelectDialog] = useState(false);
  const [selectedCustomerForDebt, setSelectedCustomerForDebt] = useState<any | null>(null);
  const [showLimitDialog, setShowLimitDialog] = useState(false);

  // Phone warning dialog state
  const [showNoPhoneDialog, setShowNoPhoneDialog] = useState(false);
  const [noPhoneCustomer, setNoPhoneCustomer] = useState<Customer | null>(null);
  const [quickPhoneInput, setQuickPhoneInput] = useState('');
  const [isSavingPhone, setIsSavingPhone] = useState(false);


  // Loyalty Points state
  const [loyaltyCustomerId, setLoyaltyCustomerId] = useState<string>('');
  const [loyaltyRedeemedPoints, setLoyaltyRedeemedPoints] = useState(0);
  const [loyaltyDiscountAmount, setLoyaltyDiscountAmount] = useState(0);
  const [loyaltyCurrentPoints, setLoyaltyCurrentPoints] = useState<number | undefined>(undefined);
  const awardLoyaltyPoints = useAwardLoyaltyPoints();
  const { companyInfo } = usePrintSettings();
  const isProcessingRef = React.useRef(false);
  const searchInputRef = React.useRef<any>(null);
  const mobileSearchRef = React.useRef<any>(null);
  const handleSaveOrderRef = React.useRef<() => void>(() => {});

  // Focus search input when PrintOptionsDialog is closed (only on non-touch desktop to prevent mobile keyboard from opening)
  useEffect(() => {
    const isTouchOrMobile = isMobile || (typeof window !== 'undefined' && (
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
    ));
    if (!showPrintOptionsDialog && !isTouchOrMobile) {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [showPrintOptionsDialog, isMobile]);

  // Precargar el módulo pesado de impresión (jsPDF, html2canvas) mientras el cajero completa el cobro
  useEffect(() => {
    if (showPaymentDialog) {
      import('./pos/PrintOptionsDialog');
    }
  }, [showPaymentDialog]);

  // When a customer is found via RNC in the loyalty panel, also select them
  // as the invoice customer so credit payment works without manual re-selection.
  const handleLoyaltyCustomerFound = useCallback((customerId: string) => {
    setLoyaltyCustomerId(customerId);
    setSelectedCustomer(customerId); // Sync with invoice customer field
  }, []);

  const handleLoyaltyPointsRedeemed = useCallback((discountAmount: number, pointsUsed: number) => {
    setLoyaltyRedeemedPoints(pointsUsed);
    setLoyaltyDiscountAmount(discountAmount);
    // Apply as a fixed discount
    setGlobalDiscount({ value: discountAmount, type: 'amount' });
  }, []);

  const handleLoyaltyClearRedemption = useCallback(() => {
    setLoyaltyRedeemedPoints(0);
    setLoyaltyDiscountAmount(0);
    setGlobalDiscount({ value: 0, type: 'percentage' });
  }, []);

  const handleLoyaltyPointsBalance = useCallback((currentPoints: number) => {
    setLoyaltyCurrentPoints(currentPoints);
  }, []);

  const { data: activeSession, isLoading: isLoadingSession, isFetching: isFetchingSession } = useActiveSession();

  const handleOpenRegister = useCallback(() => {
    setUserClosedRegisterDialog(false);
    setShowOpenRegisterDialog(true);
  }, []);

  const handleSearchFocus = useCallback(() => {
    if (!activeSession) {
      setUserClosedRegisterDialog(false);
    }
  }, [activeSession]);
  const { profile: rawProfile, isLoading: isLoadingProfile, isPending: isPendingProfile } = useUserProfile();
  const profile = rawProfile || {
    id: '00000000-0000-0000-0000-000000000000',
    full_name: 'Usuario',
    email: '',
    user_number: '',
    store_id: '00000000-0000-0000-0000-000000000000',
    role: 'admin',
    is_active: true,
  };

  const { data: rawStore, isLoading: isLoadingStore, isPending: isPendingStore } = useUserStore();
  const store = rawStore || {
    id: profile?.store_id || '00000000-0000-0000-0000-000000000000',
    store_code: 'STORE',
    store_name: 'Mi Tienda',
    slug: 'mi-tienda',
    is_active: true,
  };

  const isWaiter = profile?.role === 'waiter' || profile?.role === 'mesero';
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [showTableSelectorDialog, setShowTableSelectorDialog] = useState(false);

  // Consulta de mesas ocupadas (solo cuando el selector de mesas está abierto para optimizar ancho de banda)
  const { data: openOrdersForTables = [] } = useQuery({
    queryKey: ['pos-open-orders-tables', userStore?.id],
    queryFn: async () => {
      if (!userStore?.id) return [];
      const { data, error } = await supabase
        .from('open_orders')
        .select('id, order_number, customer_name, total, notes, created_at, source, open_order_items(id)')
        .eq('store_id', userStore.id)
        .in('source', isRestaurant ? ['pos', 'web'] : ['pos'])
        .eq('payment_status', 'pending')
        .neq('order_status', 'cancelled')
        .order('created_at', { ascending: false })
        .limit(80);
      if (error) {
        console.error('Error fetching open orders for tables:', error);
        return [];
      }
      return (data || []).filter((o: any) => {
        if (!o || o.notes?.startsWith('[ACTUALIZADO]')) return false;
        const itemCount = o.open_order_items?.length || 0;
        if (o.source === 'web') {
          return itemCount > 0 && (Boolean(extractTableFromNotes(o.notes, o.customer_name)) || isTableQrOrder(o.notes));
        }
        return itemCount > 0;
      });
    },
    enabled: !!userStore?.id && isRestaurant && showTableSelectorDialog,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const occupiedTablesList = useMemo(() => {
    if (!Array.isArray(openOrdersForTables)) return [];
    const byTable = new Map<string, any>();
    openOrdersForTables.forEach((o: any) => {
      if (!o || o.notes?.startsWith('[ACTUALIZADO]')) return;
      const tName = extractTableFromNotes(o.notes, o.customer_name);
      if (!tName) return;
      const key = tName.trim().toLowerCase();
      const itemCount = o.open_order_items?.length || 0;
      const existing = byTable.get(key);
      if (existing) {
        existing.total = (existing.total || 0) + (o.total || 0);
        existing.itemCount = (existing.itemCount || 0) + itemCount;
      } else {
        byTable.set(key, {
          tableName: tName,
          orderId: o.id,
          orderNumber: o.order_number,
          customerName: o.customer_name,
          total: o.total || 0,
          createdAt: o.created_at,
          itemCount,
        });
      }
    });
    return Array.from(byTable.values());
  }, [openOrdersForTables]);

  const effectiveSelectedTable = useMemo(() => {
    if (selectedTable) return selectedTable;
    return extractTableFromNotes(currentOrderInfo?.notes, currentOrderInfo?.customerName);
  }, [selectedTable, currentOrderInfo]);

  const handleClearTable = useCallback(() => {
    setSelectedTable(null);
    setCurrentWebOrderId(null);
    setCurrentOrderInfo(null);
    setCart([]);
    setGlobalDiscount({ value: 0, type: 'percentage' });
    setSelectedCustomer('');
  }, []);

  const currentPersonOnTable = useMemo(() => {
    return extractPersonFromCustomerName(currentOrderInfo?.customerName, effectiveSelectedTable);
  }, [currentOrderInfo?.customerName, effectiveSelectedTable]);

  const displayTableLabel = useMemo(() => {
    if (!effectiveSelectedTable) return null;
    return currentPersonOnTable ? `${effectiveSelectedTable} - ${currentPersonOnTable}` : effectiveSelectedTable;
  }, [effectiveSelectedTable, currentPersonOnTable]);

  const hasExistingOrder = useMemo(() => {
    if (currentWebOrderId || currentOrderInfo?.orderNumber) return true;
    if (!effectiveSelectedTable || !occupiedTablesList?.length) return false;
    return occupiedTablesList.some((t: any) => t.tableName?.toLowerCase() === effectiveSelectedTable.toLowerCase());
  }, [currentWebOrderId, currentOrderInfo?.orderNumber, effectiveSelectedTable, occupiedTablesList]);

  const handleSelectTableWithPerson = useCallback(async (tableName: string, personName?: string) => {
    setSelectedTable(tableName);
    const finalCustomerName = formatTableCustomerName(tableName, personName);
    setCurrentOrderInfo(prev => ({
      orderNumber: prev?.orderNumber || '',
      customerName: finalCustomerName,
      notes: prev?.notes || ''
    }));

    if (currentWebOrderId) {
      supabase
        .from('open_orders')
        .update({
          customer_name: finalCustomerName,
          updated_at: new Date().toISOString()
        })
        .eq('id', currentWebOrderId)
        .then(() => {
          queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
          queryClient.invalidateQueries({ queryKey: ['pos-open-orders-tables'] });
        });

      toast({
        title: "Mesa asignada",
        description: personName ? `${tableName} asignada a ${personName}` : `${tableName} asignada`,
      });
      return;
    }

    // Si el carrito está vacío y no hay una orden cargada, buscar automáticamente si esta mesa
    // ya tiene pedidos pendientes (por QR, Tablet o guardados en POS) y cargarlos al instante.
    if (cart.length === 0 && userStore?.id && isRestaurant) {
      try {
        const { data: pendingOrders } = await supabase
          .from('open_orders')
          .select(`
            *,
            open_order_items(
              id, quantity, unit_price, total, product_name, product_id,
              tax_percentage, tax_amount, subtotal,
              products(cost_includes_tax)
            )
          `)
          .eq('store_id', userStore.id)
          .in('source', ['pos', 'web'])
          .eq('payment_status', 'pending')
          .neq('order_status', 'cancelled')
          .order('created_at', { ascending: true })
          .limit(60);

        const targetLower = tableName.trim().toLowerCase();
        const matchingOrders = (pendingOrders || []).filter((o: any) => {
          if (!o || o.notes?.startsWith('[ACTUALIZADO]')) return false;
          if (!Array.isArray(o.open_order_items) || o.open_order_items.length === 0) return false;
          const extracted = extractTableFromNotes(o.notes, o.customer_name);
          return extracted?.trim().toLowerCase() === targetLower;
        });

        if (matchingOrders.length > 0) {
          let primary = matchingOrders[0];
          let allRawItems = matchingOrders.flatMap((o: any) => o.open_order_items || []);

          // Si hay varios pedidos abiertos en la misma mesa (ej. varias rondas por QR), unificarlos en una sola cuenta
          if (matchingOrders.length > 1) {
            const extras = matchingOrders.slice(1);
            try {
              for (const extra of extras) {
                await supabase
                  .from('open_order_items')
                  .update({ order_id: primary.id })
                  .eq('order_id', extra.id);
              }
              const combinedSubtotal = matchingOrders.reduce((s: number, o: any) => s + (o.subtotal || 0), 0);
              const combinedTax = matchingOrders.reduce((s: number, o: any) => s + (o.tax_total || 0), 0);
              const combinedTotal = matchingOrders.reduce((s: number, o: any) => s + (o.total || 0), 0);
              await supabase
                .from('open_orders')
                .update({
                  subtotal: combinedSubtotal,
                  tax_total: combinedTax,
                  total: combinedTotal,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', primary.id);
              for (const extra of extras) {
                await supabase.from('open_orders').delete().eq('id', extra.id);
              }
              queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
              queryClient.invalidateQueries({ queryKey: ['pos-open-orders-tables'] });
              queryClient.invalidateQueries({ queryKey: ['web-orders'] });
              queryClient.invalidateQueries({ queryKey: ['web-orders-count'] });
            } catch (mergeErr) {
              console.warn('No se pudieron fusionar pedidos múltiples de mesa, cargando todos al carrito:', mergeErr);
            }
          }

          const loadedItems: CartItem[] = allRawItems.map((item: any) => {
            let name = item.product_name;
            let comment = '';
            const match = name?.match(/^(.*) \((.*)\)$/);
            if (match) { name = match[1]; comment = match[2]; }
            return {
              id: item.product_id,
              name,
              price: item.unit_price,
              quantity: item.quantity,
              tax: (item.tax_percentage || 18) / 100,
              cost_includes_tax: item.products?.cost_includes_tax || false,
              comment: comment || undefined,
            };
          });

          setCart(loadedItems);
          setCurrentWebOrderId(primary.id);
          setCurrentOrderInfo({
            orderNumber: primary.order_number,
            customerName: personName ? formatTableCustomerName(tableName, personName) : primary.customer_name,
            notes: primary.notes || '',
          });
          setCurrentOrderSource(primary.source === 'web' ? 'web' : 'pos');

          toast({
            title: `Pedido cargado (${tableName})`,
            description: `Se cargaron ${loadedItems.length} ${loadedItems.length === 1 ? 'producto' : 'productos'} pedidos en ${tableName}.`,
          });
          return;
        }
      } catch (err) {
        console.warn('Error buscando pedidos pendientes de la mesa:', err);
      }
    }

    toast({
      title: "Mesa asignada",
      description: personName ? `${tableName} asignada a ${personName}` : `${tableName} asignada`,
    });
  }, [currentWebOrderId, cart.length, userStore?.id, isRestaurant, queryClient, toast]);

  const storeId = (profile?.store_id && profile.store_id !== '00000000-0000-0000-0000-000000000000') ? profile.store_id : store?.id;

  const { products: allProducts, customers = [], refreshMasterData, isLoading: isMasterDataLoading } = useMasterData();
  const updateCustomerMutation = useUpdateCustomer();
  const loadingProducts = isMasterDataLoading && allProducts.length === 0;
  const products = React.useMemo(() => allProducts.filter(p => p.status !== 'inactive'), [allProducts]);
  const { data: customerBalance } = useCustomerBalance(selectedCustomer);
  // Deuda real por cliente (en vivo, sumando ventas a credito sin pagar) --
  // el selector de "Cobro de Deuda" mas abajo NO puede usar customer.credit_used
  // porque esa columna queda desactualizada; esta es la misma fuente que ya
  // usa el Dashboard para "Cuentas por Cobrar".
  const { data: allBalancesData } = useAllCustomersBalances();
  const customerBalances = allBalancesData?.balances || {};
  const { data: invoiceTypes = [] } = useInvoiceTypes();
  const createSale = useCreateSaleOffline();

  // Contador en vivo de facturas pendientes de pago
  const { data: pendingSalesCount = 0 } = useQuery({
    queryKey: ['pending-sales-count', storeId || store?.id],
    queryFn: async () => {
      const effectiveStoreId = storeId || store?.id;
      let query = supabase
        .from('sales')
        .select('id, total, amount_paid, payment_status, payment_method, status, store_id')
        .neq('status', 'cancelled');

      if (effectiveStoreId && effectiveStoreId !== '00000000-0000-0000-0000-000000000000') {
        query = query.or(`store_id.eq.${effectiveStoreId},store_id.is.null`);
      }

      const { data, error } = await query.order('created_at', { ascending: false }).limit(200);
      if (error || !data) return 0;

      const pending = data.filter((s: any) => {
        if (s.status === 'cancelled') return false;
        if (s.payment_status === 'paid') return false;
        const total = Number(s.total) || 0;
        const paid = Number(s.amount_paid) || 0;
        const remaining = total - paid;
        return (
          s.payment_status === 'pending' ||
          s.payment_status === 'partial' ||
          s.payment_method === 'credit' ||
          s.payment_method === 'pending' ||
          remaining > 0.01
        );
      });

      return pending.length;
    },
    staleTime: 1000 * 20,
    refetchInterval: 1000 * 30,
  });

  // Detect when a customer without phone is selected
  useEffect(() => {
    if (!selectedCustomer) {
      setShowNoPhoneDialog(false);
      setNoPhoneCustomer(null);
      return;
    }
    const found = customers.find(c => c.id === selectedCustomer);
    if (found && !found.phone) {
      setNoPhoneCustomer(found);
      setQuickPhoneInput('');
      setShowNoPhoneDialog(true);
    } else {
      setShowNoPhoneDialog(false);
      setNoPhoneCustomer(null);
    }
  }, [selectedCustomer, customers]);
  const { settings: rawStoreSettings, loadingSettings, updateSettings } = useStoreSettings();
  const storeSettings = {
    invoice_prefix: 'FAC-',
    auto_increment: true,
    show_tax: true,
    default_tax_rate: 18,
    currency: 'DOP',
    payment_terms: 15,
    invoice_footer_text: 'Gracias por su preferencia',
    payment_methods: [
      { id: 'cash', name: 'Efectivo', enabled: true },
      { id: 'card', name: 'Tarjeta', enabled: true, surcharge_percentage: 0 },
      { id: 'transfer', name: 'Transferencia', enabled: true },
      { id: 'check', name: 'Cheque', enabled: true },
      { id: 'credit', name: 'Crédito', enabled: true }
    ],
    low_stock_alert: true,
    low_stock_threshold: 10,
    notifications_enabled: true,
    auto_backup: false,
    theme: 'light',
    language: 'es',
    timezone: 'America/Santo_Domingo',
    paper_size: 'carta',
    use_thermal_printer: false,
    thermal_printer_name: null,
    show_barcode: false,
    invoice_font_size: 12,
    web_order_sound_enabled: true,
    web_order_sound_type: 'chime',
    web_order_sound_volume: 0.7,
    afp_rate: 2.87,
    sfs_rate: 3.04,
    isr_rate: 0,
    infotep_rate: 1.0,
    enable_afp: true,
    enable_sfs: true,
    enable_isr: false,
    enable_infotep: false,
    afp_type: 'percentage',
    sfs_type: 'percentage',
    isr_type: 'percentage',
    infotep_type: 'percentage',
    pos_view_mode: 'grid',
    pos_layout_mode: 'catalog',
    ...rawStoreSettings
  } as any;
  const { config: alanubeConfig } = useAlanubeConfig();
  const isElectronicActive = alanubeConfig ? Boolean(alanubeConfig.is_active) : (typeof window !== 'undefined' && localStorage.getItem('alanube_billing_mode') === 'e-ncf');

  // Cuando la facturación electrónica está activa, seleccionar "Factura Interna" (FAC) por defecto
  useEffect(() => {
    if (isElectronicActive) {
      setSelectedInvoiceType('FAC');
    } else {
      setSelectedInvoiceType(prev => (prev === 'FAC' || !prev ? 'B02' : prev));
    }
  }, [isElectronicActive]);

  useEffect(() => {
    if (storeSettings?.payment_terms != null && Number(storeSettings.payment_terms) > 0) {
      setCreditDays(Number(storeSettings.payment_terms));
    }
  }, [storeSettings?.payment_terms]);

  useEffect(() => {
    if (!isServices && storeSettings?.apply_legal_tip_default !== undefined) {
      setApplyLegalTip(storeSettings.apply_legal_tip_default === true);
    }
  }, [storeSettings?.apply_legal_tip_default, isServices]);

  const selectedInvoiceTypeData = invoiceTypes.find(t => t.id === selectedInvoiceType);
  const mappedInvoiceTypeCode = React.useMemo(() => {
    if (selectedInvoiceType === 'COT') return 'COT';
    if (selectedInvoiceType === 'FAC') return 'FAC';
    if (!selectedInvoiceTypeData?.code) return selectedInvoiceTypeData?.code;
    if (!isElectronicActive) return selectedInvoiceTypeData.code;
    
    const code = selectedInvoiceTypeData.code;
    if (code === 'B01') return 'E31';
    if (code === 'B02') return 'E32';
    if (code === 'B03') return 'E33';
    if (code === 'B04') return 'E34';
    if (code === 'B11') return 'E41';
    if (code === 'B12') return 'E43';
    if (code === 'B13') return 'E44';
    if (code === 'B14') return 'E45';
    if (code === 'B15') return 'E46';
    if (code === 'B16') return 'E47';
    
    if (code.startsWith('B')) {
      return 'E' + code.substring(1);
    }
    return code;
  }, [selectedInvoiceType, selectedInvoiceTypeData, isElectronicActive]);

  const getE32InvoiceTypeId = useCallback(() => {
    const directE32 = invoiceTypes.find(t => t.code === 'E32' || t.id === 'E32');
    if (directE32) return directE32.id;
    const b02Type = invoiceTypes.find(t => t.code === 'B02' || t.id === 'B02');
    if (b02Type) return b02Type.id;
    return 'E32';
  }, [invoiceTypes]);

  const handlePaymentMethodChange = useCallback((method: string) => {
    setPaymentMethod(method);
    if (method === 'card') {
      const isInternal = selectedInvoiceType === 'FAC' || mappedInvoiceTypeCode === 'FAC';
      if (isInternal) {
        const targetId = getE32InvoiceTypeId();
        setSelectedInvoiceType(targetId);
        toast({
          title: "Comprobante cambiado a E32",
          description: "Los cobros con tarjeta se facturan automáticamente como Consumidor Final Electrónico (E32).",
        });
      }
    }
  }, [selectedInvoiceType, mappedInvoiceTypeCode, getE32InvoiceTypeId, toast]);



  // Notificaciones manejadas globalmente en OfflineIndicator



  const { data: webOrdersCount = 0 } = useWebOrdersCount();
  const { data: activeOffers = [] } = useAllActiveOffers();

  // Check Plan Limits
  const { hasReachedLimit, features } = usePlanFeatures();
  const currentMonth = new Date();
  // Only fetch if we need to check limits (not enterprise)
  const shouldCheckLimits = features.maxInvoicesPerMonth !== Infinity;

  // Check invoice count for plan limits — fetch only IDs (count), not full sales with items
  const { data: monthlySalesCount = 0 } = useQuery({
    queryKey: ['monthly-sales-count', startOfMonth(currentMonth).toISOString()],
    queryFn: async () => {
      const authRes = await supabase.auth.getUser();
      const user = authRes?.data?.user;
      if (!user) return 0;
      const { data: profile } = await supabase.from('profiles').select('store_id').eq('id', user.id).maybeSingle();
      if (!profile?.store_id) return 0;
      const { count, error } = await supabase
        .from('sales')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', profile.store_id)
        .gte('created_at', startOfMonth(currentMonth).toISOString())
        .lte('created_at', endOfMonth(currentMonth).toISOString());
      if (error) return 0;
      return count ?? 0;
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
    refetchOnWindowFocus: false,
    enabled: shouldCheckLimits, // Only run if the plan has a limit
  });

  const isInvoiceLimitReached = hasReachedLimit('invoices', monthlySalesCount);

  // Map de ofertas por producto O(1) para evitar filtrado O(N) en cada render del carrito
  const offersByProductId = React.useMemo(() => {
    const map = new Map<string, typeof activeOffers>();
    for (let i = 0; i < activeOffers.length; i++) {
      const o = activeOffers[i];
      if (!o.product_id) continue;
      const existing = map.get(o.product_id) || [];
      existing.push(o);
      map.set(o.product_id, existing);
    }
    return map;
  }, [activeOffers]);

  // Calcular ofertas automáticamente
  const cartWithOffers = React.useMemo(() => {
    if (!cart.length) return [];
    return cart.map(item => {
      // Buscar ofertas para este producto en O(1)
      const productOffers = offersByProductId.get(item.id);

      // Si hay ofertas, calcular el mejor precio
      if (productOffers && productOffers.length > 0) {
        // Usamos item.originalPrice si existe (para no aplicar oferta sobre oferta), o item.price
        const basePrice = item.originalPrice || item.price;
        const { appliedOffer, finalPrice, pricePerUnit, savings } = calculateBestOffer(item.quantity, basePrice, productOffers);

        if (appliedOffer) {
          return {
            ...item,
            price: pricePerUnit, // Precio efectivo por unidad
            originalPrice: basePrice, // Guardar precio base real
            offerApplied: {
              id: appliedOffer.id,
              name: `${appliedOffer.quantity}x$${appliedOffer.offer_price}`,
              quantity: appliedOffer.quantity,
              price: appliedOffer.offer_price,
              savings: savings
            }
          };
        }

        // Si no aplica oferta pero tenía originalPrice, restaurar (por si bajó la cantidad y ya no aplica)
        if (item.originalPrice) {
          return {
            ...item,
            price: item.originalPrice,
            originalPrice: undefined,
            offerApplied: undefined
          };
        }
      }
      return item;
    });
  }, [cart, offersByProductId]);

  const totals = React.useMemo(
    () => calculateTotals(cartWithOffers, globalDiscount, !isServices && applyLegalTip),
    [cartWithOffers, globalDiscount, applyLegalTip, isServices]
  );

  const requiresCustomer = React.useMemo(() => {
    if (!mappedInvoiceTypeCode) return false;
    const code = mappedInvoiceTypeCode.toUpperCase().trim();
    if (code === 'FAC' || code === 'COT') return false;
    if (code === 'B02' || code === 'E32') {
      const numTotal = typeof totals.total === 'string' ? parseFloat(totals.total.replace(/[^0-9.-]+/g, '')) || 0 : totals.total;
      return numTotal >= 250000;
    }
    if (['B12', 'E43', 'B13'].includes(code)) return false;
    return true;
  }, [mappedInvoiceTypeCode, totals.total]);

  const { savedCartData, isLoading: isLoadingSavedCart } = useSavedCart();

  // Memoize auto-save data to prevent unnecessary re-renders
  const autoSaveData = React.useMemo(() => ({
    items: cart,
    orderMetadata: currentWebOrderId ? {
      orderId: currentWebOrderId,
      orderNumber: currentOrderInfo?.orderNumber || '',
      customerName: currentOrderInfo?.customerName || '',
      notes: currentOrderInfo?.notes,
      source: currentOrderSource
    } : undefined,
    globalDiscount,
    selectedCustomer,
    applyLegalTip: !isServices && applyLegalTip
  }), [cart, currentWebOrderId, currentOrderInfo, currentOrderSource, globalDiscount, selectedCustomer, isServices, applyLegalTip]);

  // Auto-save cart with complete metadata (only when loading has completed)
  useAutoSaveCart(autoSaveData, cartLoaded);

  // Load saved cart on mount with full metadata restoration
  useEffect(() => {
    if (!cartLoaded && savedCartData) {
      // Restore cart items
      if (savedCartData.items && savedCartData.items.length > 0) {
        setCart(savedCartData.items);

        // Restore order metadata if it exists
        if (savedCartData.orderMetadata) {
          setCurrentWebOrderId(savedCartData.orderMetadata.orderId);
          setCurrentOrderInfo({
            orderNumber: savedCartData.orderMetadata.orderNumber,
            customerName: savedCartData.orderMetadata.customerName,
            notes: savedCartData.orderMetadata.notes
          });
          setCurrentOrderSource(savedCartData.orderMetadata.source);
        }

        // Restore global discount
        if (savedCartData.globalDiscount) {
          setGlobalDiscount(savedCartData.globalDiscount);
        }

        // Restore selected customer
        if (savedCartData.selectedCustomer) {
          setSelectedCustomer(savedCartData.selectedCustomer);
        }

        // Restore applyLegalTip
        if (savedCartData.applyLegalTip !== undefined) {
          setApplyLegalTip(!isServices && savedCartData.applyLegalTip === true);
        }

        setCartLoaded(true);
      } else {
        setCartLoaded(true);
      }
    } else if (!isLoadingSavedCart && !cartLoaded) {
      setCartLoaded(true);
    }
  }, [savedCartData, cartLoaded, isLoadingSavedCart]);

  // Automatically clear active order reference if the cart becomes empty
  useEffect(() => {
    if (cartLoaded && cart.length === 0 && currentWebOrderId !== null) {
      setCurrentWebOrderId(null);
      setCurrentOrderInfo(null);
    }
  }, [cart.length, currentWebOrderId, cartLoaded]);

  // ── Sincronización en Tiempo Real con el Visor de Clientes (Customer Display) ──
  const [showCustomerDisplayDialog, setShowCustomerDisplayDialog] = useState(false);
  const [lastScannedItem, setLastScannedItem] = useState<LastScannedItem | undefined>(undefined);

  // Sincronizar el último producto escaneado si el carrito se vacía o se remueven items
  useEffect(() => {
    if (cart.length === 0) {
      setLastScannedItem(undefined);
      return;
    }
    // En nuestro POS, el item más reciente siempre está en cart[0]
    setLastScannedItem(prev => {
      if (!prev || !cart.some(item => item.id === prev.id || (item.cartItemId && item.cartItemId === prev.id))) {
        const newest = cart[0];
        if (newest) {
          return {
            id: newest.id,
            name: newest.name,
            price: newest.price,
            quantity: newest.quantity,
            total: calculateItemTotal(newest),
            image_url: newest.image_url,
            timestamp: Date.now(),
          };
        }
      }
      return prev;
    });
  }, [cart]);

  // Transmitir estado del carrito al Visor de Clientes (100% público, sin requerir sesión)
  useEffect(() => {
    const currentStoreId = (storeId && storeId !== '00000000-0000-0000-0000-000000000000')
      ? storeId
      : (profile?.store_id && profile.store_id !== '00000000-0000-0000-0000-000000000000'
          ? profile.store_id
          : (storeSettings as any)?.store_id || 'default');

    const regId = getStoredRegisterId();
    const regName = getStoredRegisterName();

    const displayCart: DisplayCartItem[] = cartWithOffers.map(item => ({
      id: item.id,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      total: calculateItemTotal(item),
      image_url: item.image_url,
      extras: item.selectedExtras?.map(e => ({ name: e.name, price: e.price, quantity: e.quantity })),
      discount: item.discount,
    }));

    if (cartWithOffers.length === 0 && !showPaymentDialog && !saleData) {
      // Estado de espera (Idle)
      broadcastCustomerDisplay({
        status: 'idle',
        storeId: currentStoreId,
        storeName: storeSettings?.name || companyInfo?.name || 'Supermercado',
        storeLogo: (storeSettings as any)?.logo_url || companyInfo?.logo,
        registerId: regId,
        registerName: regName,
        cart: [],
        subtotal: 0,
        tax: 0,
        discount: 0,
        total: 0,
        itemsCount: 0,
        updatedAt: Date.now(),
      });
      return;
    }

    if (cartWithOffers.length > 0) {
      // Sincronizar lastScannedItem con posibles ofertas aplicadas o tomar el primer item (el más reciente)
      let currentLastItem = lastScannedItem;
      if (currentLastItem) {
        const foundInOffers = cartWithOffers.find(
          item => item.id === currentLastItem?.id || (item.cartItemId && item.cartItemId === currentLastItem?.id)
        );
        if (foundInOffers) {
          currentLastItem = {
            ...currentLastItem,
            price: foundInOffers.price,
            quantity: foundInOffers.quantity,
            total: calculateItemTotal(foundInOffers),
            image_url: foundInOffers.image_url || currentLastItem.image_url,
          };
        }
      }

      if (!currentLastItem && cartWithOffers[0]) {
        const newest = cartWithOffers[0];
        currentLastItem = {
          id: newest.id,
          name: newest.name,
          price: newest.price,
          quantity: newest.quantity,
          total: calculateItemTotal(newest),
          image_url: newest.image_url,
          timestamp: Date.now(),
        };
      }

      broadcastCustomerDisplay({
        status: showPaymentDialog ? 'payment' : 'scanning',
        storeId: currentStoreId,
        storeName: storeSettings?.name || companyInfo?.name || 'Supermercado',
        storeLogo: (storeSettings as any)?.logo_url || companyInfo?.logo,
        registerId: regId,
        registerName: regName,
        cart: displayCart,
        lastItem: currentLastItem,
        subtotal: Number(totals.subtotal) || 0,
        tax: Number(totals.tax) || 0,
        discount: Number(totals.discount) || 0,
        legalTip: Number(totals.legalTip) || 0,
        total: Number(totals.total) || 0,
        itemsCount: cartWithOffers.reduce((sum, item) => sum + (item.quantity || 1), 0),
        payment: showPaymentDialog ? {
          paymentMethod,
          total: totals.total,
          amountPaid: parseFloat(amountReceived) || undefined,
          change: (parseFloat(amountReceived) || 0) > totals.total ? (parseFloat(amountReceived) || 0) - totals.total : 0,
        } : undefined,
        updatedAt: Date.now(),
      });
    }
  }, [
    cartWithOffers,
    totals,
    showPaymentDialog,
    paymentMethod,
    amountReceived,
    lastScannedItem,
    profile?.store_id,
    storeSettings,
    companyInfo,
    saleData
  ]);

  // Transmitir venta finalizada con QR al Visor
  useEffect(() => {
    if (saleData && showPrintOptionsDialog) {
      const currentStoreId = (storeId && storeId !== '00000000-0000-0000-0000-000000000000')
        ? storeId
        : (profile?.store_id && profile.store_id !== '00000000-0000-0000-0000-000000000000'
            ? profile.store_id
            : (storeSettings as any)?.store_id || 'default');

      const regId = getStoredRegisterId();
      const regName = getStoredRegisterName();

      broadcastCustomerDisplay({
        status: 'completed',
        storeId: currentStoreId,
        storeName: storeSettings?.name || companyInfo?.name || 'Supermercado',
        storeLogo: (storeSettings as any)?.logo_url || companyInfo?.logo,
        registerId: regId,
        registerName: regName,
        cart: [],
        subtotal: saleData.subtotal || saleData.total,
        tax: saleData.tax || 0,
        discount: saleData.discount || 0,
        total: saleData.total,
        itemsCount: saleData.items?.length || 0,
        completed: {
          invoiceNumber: saleData.invoiceNumber || saleData.invoice_number || '',
          total: saleData.total,
          amountPaid: saleData.amountReceived || saleData.amount_paid,
          change: saleData.change,
          qrCodeUrl: saleData.qrcode_url,
          customerName: saleData.customer?.name,
        },
        updatedAt: Date.now(),
      });
    }
  }, [saleData, showPrintOptionsDialog, profile?.store_id, storeSettings, companyInfo]);

  // Set default invoice type
  useEffect(() => {
    if (invoiceTypes.length > 0 && !selectedInvoiceType) {
      const b02 = invoiceTypes.find(t => t.code === 'B02');
      if (b02) {
        setSelectedInvoiceType(b02.id);
      }
    }
  }, [invoiceTypes, selectedInvoiceType]);

  const addToCart = useCallback((product: any, quantity: number = 1, forcedPrice?: number) => {
    if (!isWaiter && !activeSession) {
      setUserClosedRegisterDialog(false);
      toast({
        title: "Sesión requerida",
        description: "Debe abrir un turno de caja para poder agregar productos.",
        variant: "destructive"
      });
      return;
    }

    const priceToUse = forcedPrice !== undefined ? forcedPrice : product.price;
    const isAdicional = product.name.toLowerCase().includes('adicional') || product.name.toLowerCase().includes('extra');

    setCart(prevCart => {
      // Buscar un item que coincida con ID Y PRECIO para evitar mezclar precios de bundle con normales
      // Pero si es un adicional/extra, no lo agrupamos para que aparezcan en líneas separadas con notas independientes.
      const existingItem = isAdicional
        ? null
        : prevCart.find(item => item.id === product.id && item.price === priceToUse);

      let nextCart: CartItem[];
      let activeItem: CartItem;

      if (existingItem) {
        // Mover el item existente al principio y actualizar cantidad
        const updatedItem = {
          ...existingItem,
          quantity: existingItem.quantity + quantity
        };
        activeItem = updatedItem;
        nextCart = [updatedItem, ...prevCart.filter(item => {
          if (existingItem.cartItemId && item.cartItemId) {
            return item.cartItemId !== existingItem.cartItemId;
          }
          return !(item.id === product.id && item.price === priceToUse);
        })];
      } else {
        // Agregar nuevo item al principio con un ID de carrito único
        const cartItemId = `${product.id}-${Date.now()}-${Math.random()}`;
        const newItem = {
          id: product.id,
          cartItemId,
          name: product.name,
          price: priceToUse,
          quantity: quantity,
          tax: (product.tax_percentage !== undefined ? product.tax_percentage : 18) / 100,
          cost_includes_tax: product.cost_includes_tax || false,
          image_url: product.image_url
        };
        activeItem = newItem;
        nextCart = [newItem, ...prevCart];
      }

      // Actualizar inmediatamente el último producto para el Visor de Clientes
      setTimeout(() => {
        setLastScannedItem({
          id: activeItem.id,
          name: activeItem.name,
          price: activeItem.price,
          quantity: activeItem.quantity,
          total: calculateItemTotal(activeItem),
          image_url: activeItem.image_url,
          timestamp: Date.now(),
        });
      }, 0);

      return nextCart;
    });
    // Search is cleared by the individual search components after selection
  }, [activeSession, toast, isWaiter]);

  const updateQuantity = useCallback((id: string, quantity: number) => {
    setCart(prevCart => {
      if (quantity <= 0) {
        return prevCart.filter(item => item.cartItemId !== id && item.id !== id);
      }
      const updated = prevCart.map(item => (item.cartItemId === id || item.id === id) ? { ...item, quantity } : item);
      const changedItem = updated.find(item => item.cartItemId === id || item.id === id);
      if (changedItem) {
        setTimeout(() => {
          setLastScannedItem({
            id: changedItem.id,
            name: changedItem.name,
            price: changedItem.price,
            quantity: changedItem.quantity,
            total: calculateItemTotal(changedItem),
            image_url: changedItem.image_url,
            timestamp: Date.now(),
          });
        }, 0);
      }
      return updated;
    });
  }, []);

  const updateComment = useCallback((id: string, comment: string) => {
    setCart(prevCart => prevCart.map(item => (item.cartItemId === id || item.id === id) ? { ...item, comment } : item));
  }, []);

  const updateDiscount = useCallback((id: string, value: number, type: 'percentage' | 'amount') => {
    setCart(prevCart => prevCart.map(item =>
      (item.cartItemId === id || item.id === id)
        ? { ...item, discount: value > 0 ? { value, type } : undefined }
        : item
    ));
  }, []);

  const removeFromCart = useCallback((id: string) => {
    setCart(prevCart => prevCart.filter(item => item.cartItemId !== id && item.id !== id));
  }, []);

  const addExtraToCartItem = useCallback((cartItemId: string, extra: any) => {
    setCart(prevCart => prevCart.map(item => {
      const match = (item.cartItemId && item.cartItemId === cartItemId) || item.id === cartItemId || (item.cartItemId || item.id) === cartItemId;
      if (match) {
        const currentExtras = item.selectedExtras || [];
        return {
          ...item,
          selectedExtras: [...currentExtras, extra]
        };
      }
      return item;
    }));
  }, []);

  const removeExtraFromCartItem = useCallback((cartItemId: string, extraId: string) => {
    setCart(prevCart => prevCart.map(item => {
      const match = (item.cartItemId && item.cartItemId === cartItemId) || item.id === cartItemId || (item.cartItemId || item.id) === cartItemId;
      if (match) {
        const currentExtras = item.selectedExtras || [];
        return {
          ...item,
          selectedExtras: currentExtras.filter(e => e.id !== extraId)
        };
      }
      return item;
    }));
  }, []);

  const handleCheckout = useCallback(() => {
    if (cart.length === 0) return;

    if (selectedInvoiceType === 'COT') {
      const quoteDays = parseInt(localStorage.getItem('cobro_quote_validity_days') || '30', 10) || 30;
      handleDirectEmitServiceInvoice({
        customerId: selectedCustomer,
        invoiceTypeId: 'COT',
        items: cartWithOffers,
        paymentMethod: 'cash',
        creditDays: quoteDays,
        notes: currentOrderInfo?.notes || '',
        currency: storeSettings?.currency === 'USD' ? 'USD' : 'DOP',
      });
      setCart([]);
      setGlobalDiscount({ value: 0, type: 'percentage' });
      return;
    }
    // Mesero/a: Solo toma comandas y las asigna a mesas. Bloqueado de cobro/facturación.
    if (isWaiter) {
      if (selectedTable) {
        handleSaveOrderRef.current();
      } else {
        setShowTableSelectorDialog(true);
      }
      return;
    }

    if (!activeSession) {
      handleOpenRegister();
      toast({
        title: "Sesión requerida",
        description: "Debe abrir un turno de caja para poder facturar.",
        variant: "destructive"
      });
      return;
    }

    if (isInvoiceLimitReached) {
      setShowLimitDialog(true);
      return;
    }

    // Auto-fill amount received if web order has change info
    if (currentOrderSource === 'web' && currentOrderInfo?.notes) {
      const changeMatch = currentOrderInfo.notes.match(/\[CAMBIO DE: ([\d.]+)\]/);
      if (changeMatch && changeMatch[1]) {
        setAmountReceived(changeMatch[1]);
      } else if (currentOrderInfo.notes.includes('[EFECTIVO EXACTO]')) {
        setAmountReceived(totals.total.replace(/,/g, ''));
      }
    } else {
      // Default to exact amount for faster processing
      setAmountReceived(totals.total.replace(/,/g, ''));
    }

    // Si el cobro está en tarjeta y el comprobante es Interno (FAC), cambiar automáticamente a E32
    if (paymentMethod === 'card' && (selectedInvoiceType === 'FAC' || mappedInvoiceTypeCode === 'FAC')) {
      const targetId = getE32InvoiceTypeId();
      setSelectedInvoiceType(targetId);
      toast({
        title: "Comprobante cambiado a E32",
        description: "Los cobros con tarjeta se facturan automáticamente como Consumidor Final Electrónico (E32).",
      });
    }

    // Validar comprobante fiscal (electrónico o tradicional) y requerimiento de cliente con RNC
    const activeInvoiceCode = (paymentMethod === 'card' && (selectedInvoiceType === 'FAC' || mappedInvoiceTypeCode === 'FAC'))
      ? 'E32'
      : (selectedInvoiceType === 'FAC' ? 'FAC' : (selectedInvoiceTypeData?.code || ''));
    const customerForValidation = customers.find(c => c.id === selectedCustomer);
    const currentTotalAmount = parseFloat(totals.total.replace(/,/g, '')) || 0;

    const fiscalValidation = validateFiscalCustomer(activeInvoiceCode, customerForValidation, currentTotalAmount);
    if (!fiscalValidation.isValid) {
      toast({
        title: "Cliente con RNC Requerido",
        description: fiscalValidation.errorMessage || "Debe seleccionar un cliente con RNC o Cédula válido para este comprobante.",
        variant: "destructive"
      });
      return;
    }

    setShowPaymentDialog(true);
  }, [cart.length, selectedInvoiceType, selectedCustomer, cartWithOffers, storeSettings?.currency, activeSession, isInvoiceLimitReached, currentOrderSource, currentOrderInfo, totals.total, isWaiter, selectedTable, paymentMethod, mappedInvoiceTypeCode, getE32InvoiceTypeId, selectedInvoiceTypeData, customers, toast]);

  const processPayment = async (includePreviousDebt: boolean = false, splitMethodParam?: string) => {
    if (isProcessingRef.current || createSale.isPending) return;

    // Si el cobro es con tarjeta o mixto con tarjeta y el comprobante está en Interno (FAC), forzar a E32
    const isPayingWithCard = paymentMethod === 'card' || (paymentMethod === 'split' && splitMethodParam === 'card');
    let effectiveInvoiceTypeId = selectedInvoiceType;
    if (isPayingWithCard && (effectiveInvoiceTypeId === 'FAC' || mappedInvoiceTypeCode === 'FAC')) {
      effectiveInvoiceTypeId = getE32InvoiceTypeId();
      setSelectedInvoiceType(effectiveInvoiceTypeId);
    }

    const effectiveInvoiceTypeData = invoiceTypes.find(t => t.id === effectiveInvoiceTypeId) || selectedInvoiceTypeData;
    const activeInvoiceCode = effectiveInvoiceTypeId === 'FAC' ? 'FAC' : (effectiveInvoiceTypeData?.code || 'E32');
    const customerPreValidation = customers.find(c => c.id === selectedCustomer);
    const currentTotalsPre = calculateTotals(cartWithOffers, globalDiscount, !isServices && applyLegalTip);
    const totalAmountPre = parseFloat(currentTotalsPre.total) || 0;

    const fiscalValidation = validateFiscalCustomer(activeInvoiceCode, customerPreValidation, totalAmountPre);
    if (!fiscalValidation.isValid) {
      toast({
        title: "Cliente con RNC Requerido",
        description: fiscalValidation.errorMessage || "Debe seleccionar un cliente con RNC o Cédula válido para este comprobante.",
        variant: "destructive"
      });
      return;
    }

    isProcessingRef.current = true;

    try {
      // Generar un ID estable para esta venta para prevenir duplicados en caso de reintentos
      const saleId = crypto.randomUUID();
      // Recalculate totals to ensure freshness
      const currentTotals = calculateTotals(cartWithOffers, globalDiscount, !isServices && applyLegalTip);
      const baseTotal = parseFloat(currentTotals.total) || 0;

      // Validate baseTotal to prevent NaN
      if (isNaN(baseTotal) || baseTotal < 0) {
        console.error('Error: Total inválido', { currentTotals, baseTotal });
        toast({ variant: 'destructive', title: 'Error', description: 'No se pudo calcular el total de la venta' });
        return;
      }

      // Calculate surcharge logic
      const cardMethod = storeSettings?.payment_methods?.find(m => m.id === 'card');
      const surchargePercentage = (paymentMethod === 'card' && cardMethod?.enabled) ? (cardMethod.surcharge_percentage || 0) : 0;
      const surchargeAmount = surchargePercentage > 0 ? (baseTotal * surchargePercentage / 100) : 0;
      const previousDebtAmount = includePreviousDebt ? (customerBalance?.totalDebt || 0) : 0;
      const finalTotal = baseTotal + surchargeAmount + previousDebtAmount;

      // En efectivo, si no se especificó o es <= 0, asumir efectivo exacto
      const parsedReceived = parseFloat(amountReceived);
      const received = (paymentMethod === 'cash' && (!amountReceived || isNaN(parsedReceived) || parsedReceived <= 0))
        ? finalTotal
        : (parsedReceived || 0);
      const change = received - finalTotal;

      let dueDate = null;
      let paymentStatus = 'paid';
      if (paymentMethod === 'credit') {
        const dueDateObj = new Date();
        const days = Number(creditDays) || 15;
        dueDateObj.setDate(dueDateObj.getDate() + days);
        dueDate = isNaN(dueDateObj.getTime()) ? new Date().toISOString() : dueDateObj.toISOString();
        paymentStatus = 'pending';
      }

      // Prepare items including surcharge
      const saleItems = [...cartWithOffers];
      if (surchargeAmount > 0) {
        saleItems.push({
          id: 'surcharge-card',
          name: `Recargo Tarjeta (${surchargePercentage}%)`,
          price: surchargeAmount,
          quantity: 1,
          tax: 0,
          cost_includes_tax: false
        } as CartItem);
      }

      if (includePreviousDebt && previousDebtAmount > 0) {
        saleItems.push({
          id: 'previous-debt-payment',
          name: `Pago de Deuda Anterior`,
          price: previousDebtAmount,
          quantity: 1,
          tax: 0,
          cost_includes_tax: false
        } as CartItem);
      }

      const legalTipAmount = !isServices && applyLegalTip ? (parseFloat(currentTotals.legalTip) || 0) : 0;
      if (legalTipAmount > 0) {
        saleItems.push({
          id: 'legal-tip-10',
          name: `10% de Ley (Propina Legal)`,
          price: legalTipAmount,
          quantity: 1,
          tax: 0,
          cost_includes_tax: false
        } as CartItem);
      }

      const selectedCustomerData = customers.find(c => c.id === selectedCustomer);
      // Create sale and wait for completion to get the real invoice number
      const saleResult = await createSale.mutateAsync({
        id: saleId, // Pasar el ID generado para asegurar idempotencia
        customer_id: selectedCustomer || undefined,
        customer: selectedCustomerData,
        customer_name: selectedCustomerData?.name,
        customer_rnc: selectedCustomerData?.rnc,
        invoice_type_id: effectiveInvoiceTypeId,
        invoice_type_code: effectiveInvoiceTypeId === 'FAC' ? 'FAC' : (effectiveInvoiceTypeData?.code || 'E32'),
        is_electronic: isElectronicActive && effectiveInvoiceTypeId !== 'FAC',
        store_id: store?.id || undefined,
        subtotal: parseFloat(currentTotals.subtotal) + surchargeAmount + (includePreviousDebt ? previousDebtAmount : 0),
        discount_total: parseFloat(currentTotals.discount),
        tax_total: parseFloat(currentTotals.tax),
        total: finalTotal,
        payment_method: paymentMethod,
        amount_received: paymentMethod === 'cash' || paymentMethod === 'split' ? received : finalTotal,
        change_amount: paymentMethod === 'cash' ? (change >= 0 ? change : 0) : 0,
        split_cash: paymentMethod === 'split' ? received : null,
        split_method: paymentMethod === 'split' ? splitMethodParam : null,
        payment_status: paymentStatus,
        due_date: dueDate,
        items: saleItems,
        profile_id: profile?.id
      });

      // Si se incluyó la deuda anterior, marcar las facturas pendientes como pagadas
      if (includePreviousDebt && customerBalance?.pendingSales) {
        await Promise.all(
          customerBalance.pendingSales.map(sale =>
            supabase
              .from('sales')
              .update({ payment_status: 'paid' })
              .eq('id', sale.id)
          )
        );
        // Invalidar balances
        queryClient.invalidateQueries({ queryKey: ['customer-balance', selectedCustomer] });
      }

      // Prepare sale data for immediate display
      const customerForPoints = loyaltyCustomerId || selectedCustomer;
      const loyaltyPointsEarnedNow = customerForPoints ? Math.floor(finalTotal / 100) : undefined;
      // Compute new balance: current points - redeemed + earned
      const loyaltyNewBalance = loyaltyCurrentPoints !== undefined
        ? loyaltyCurrentPoints - loyaltyRedeemedPoints + (loyaltyPointsEarnedNow || 0)
        : undefined;
      const finalSaleData = {
        ...saleResult,
        items: saleItems.map(item => ({
          ...item,
          total: calculateItemTotal(item)
        })),
        customer: selectedCustomerData,
        invoiceType: effectiveInvoiceTypeId === 'FAC' ? 'FAC' : (effectiveInvoiceTypeData?.code || effectiveInvoiceTypeData?.name || 'B01'),
        is_electronic: isElectronicActive && effectiveInvoiceTypeId !== 'FAC',
        encf: saleResult.encf,
        codigo_seguridad: saleResult.codigo_seguridad,
        qrcode_url: saleResult.qrcode_url,
        fecha_firma: saleResult.fecha_firma,
        estado_fiscal: saleResult.estado_fiscal || (isElectronicActive && effectiveInvoiceTypeId !== 'FAC' ? 'ACEPTADO' : null),
        totals: {
          ...currentTotals,
          total: (finalTotal || 0).toFixed(2)
        },
        legalTip: legalTipAmount,
        change: paymentMethod === 'cash' ? change : 0,
        paymentMethod,
        previousDebt: customerBalance?.totalDebt || 0,
        customerDebt: (customerBalance?.totalDebt || 0) + (paymentMethod === 'credit' ? finalTotal : 0),
        pendingInvoicesCount: (customerBalance?.pendingSales?.length || 0) + (paymentMethod === 'credit' ? 1 : 0),
        created_at: saleResult.created_at || new Date().toISOString(),
        loyaltyPointsEarned: loyaltyPointsEarnedNow,
        loyaltyPoints: loyaltyNewBalance,
        profile: profile ? { full_name: profile.full_name } : undefined,
        is_service: isServices,
      };

      // Show success IMMEDIATELY
      setSaleData(finalSaleData);

      // El envío de WhatsApp automático ha sido delegado al componente PrintOptionsDialog
      // para evitar mensajes duplicados y centralizar la lógica de notificaciones.

      // Reset state for next sale
      setCart([]);
      setSelectedCustomer('');
      setSelectedInvoiceType(isElectronicActive ? 'FAC' : 'B02');
      setAmountReceived('');
      setPaymentMethod('cash');
      setGlobalDiscount({ value: 0, type: 'percentage' });
      setApplyLegalTip(!isServices && storeSettings?.apply_legal_tip_default === true);
      setShowPaymentDialog(false);
      setTimeout(() => {
        setShowPrintOptionsDialog(true);
      }, 150);
      setCurrentOrderInfo(null);

      // Award loyalty points if a loyalty customer was identified
      if (customerForPoints && finalTotal > 0) {
        awardLoyaltyPoints.mutate({
          customerId: customerForPoints,
          saleTotal: finalTotal,
          saleId: saleResult?.id
        });
      }
      // Reset loyalty state
      setLoyaltyCustomerId('');
      setLoyaltyRedeemedPoints(0);
      setLoyaltyDiscountAmount(0);
      setLoyaltyCurrentPoints(undefined);

      // Capture values BEFORE state resets (background kitchen block reads these)
      const capturedPaymentMethod = paymentMethod;
      const capturedPosOrderType = posOrderType;
      const capturedCurrentWebOrderId = currentWebOrderId;
      const capturedCurrentOrderSource = currentOrderSource;
      const capturedCustomerName = selectedCustomerData?.name || 'Venta Directa';
      const capturedOrderNumber = currentOrderInfo?.orderNumber;

      // Declare storeId BEFORE the async block so the cache purge can access it
      const capturedStoreId = store?.id;

      // Background: Handle kitchen order and order status updates
      (async () => {
        try {
          // UUID validator helper
          const isUuid = (str: string | null | undefined): boolean => {
            if (!str) return false;
            return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str.trim());
          };

          let targetOrderId: string | null = isUuid(capturedCurrentWebOrderId) ? capturedCurrentWebOrderId!.trim() : null;

          // Fallback: If currentWebOrderId was invalid/corrupted or missing, find order ID by order_number
          if (!targetOrderId && capturedOrderNumber && capturedStoreId) {
            const { data: foundOrder } = await supabase
              .from('open_orders')
              .select('id')
              .eq('order_number', capturedOrderNumber)
              .eq('store_id', capturedStoreId)
              .maybeSingle();

            if (foundOrder?.id) {
              targetOrderId = foundOrder.id;
            }
          }

          if (targetOrderId) {
            // Read current kitchen status BEFORE updating — never regress a completed order
            const { data: existingOrder } = await supabase
              .from('open_orders')
              .select('order_status')
              .eq('id', targetOrderId)
              .maybeSingle();

            // Valid order_status values: 'pending','confirmed','preparing','shipped','completed','paid','ready'
            // 'delivered' is NOT a valid DB value — use 'completed' instead for non-kitchen stores
            const kitchenAlreadyDone = existingOrder?.order_status === 'completed'
              || existingOrder?.order_status === 'shipped'
              || existingOrder?.order_status === 'paid'
              || existingOrder?.order_status === 'ready';

            let nextStatus = existingOrder?.order_status || 'preparing';
            if (skipKitchenStep) {
              // For stores/supermarkets without a kitchen, mark the order as completed
              nextStatus = 'completed';
            } else if (!kitchenAlreadyDone) {
              nextStatus = 'preparing';
            }

            const { error: updateError } = await supabase
              .from('open_orders')
              .update({
                payment_status: 'paid',
                order_status: nextStatus,
                updated_at: new Date().toISOString()
              })
              .eq('id', targetOrderId);

            if (updateError) {
              console.error('❌ Error actualizando open_orders tras el cobro:', updateError);
            } else {
              console.log(`✅ Orden ${targetOrderId} marcada como pagada / estado: ${nextStatus}`);
            }

            // Immediately purge from query cache so it disappears from OpenAccountsDialog
            const removeBilled = (old: any[] | undefined) => {
              if (!old) return [];
              return old.filter((o: any) =>
                String(o.id) !== String(targetOrderId) &&
                String(o.order_number) !== String(capturedOrderNumber)
              );
            };
            if (capturedStoreId) {
              queryClient.setQueryData(['pos-open-orders', capturedStoreId], removeBilled);
            }
            queryClient.setQueryData(['pos-open-orders'], removeBilled);
          } else if (!skipKitchenStep) {
            // For direct sales (no saved order), create a temporary "preparing" order for the kitchen
            const { data: orderNumber } = await supabase.rpc('generate_order_number', { order_source: 'pos' });
            const orderId = crypto.randomUUID();

            await supabase.from('open_orders').insert({
              id: orderId,
              order_number: orderNumber,
              customer_name: capturedCustomerName,
              payment_status: 'paid',
              payment_method: capturedPaymentMethod,
              order_status: 'preparing',
              subtotal: parseFloat(currentTotals.subtotal) + surchargeAmount,
              tax_total: parseFloat(currentTotals.tax),
              total: finalTotal,
              source: 'pos',
              notes: orderTypeTags[capturedPosOrderType],
              store_id: capturedStoreId,
              profile_id: profile?.id
            });

            const orderItems = saleItems.map(item => {
              const taxRate = item.tax || 0.18;
              const itemTotalRaw = item.price * item.quantity;
              let subtotal, taxAmount, total;

              if (item.cost_includes_tax) {
                total = itemTotalRaw;
                subtotal = total / (1 + taxRate);
                taxAmount = total - subtotal;
              } else {
                subtotal = itemTotalRaw;
                taxAmount = subtotal * taxRate;
                total = subtotal + taxAmount;
              }

              return {
                order_id: orderId,
                product_id: item.id,
                product_name: item.comment ? `${item.name} (${item.comment})` : item.name,
                quantity: item.quantity,
                unit_price: item.price,
                tax_percentage: taxRate * 100,
                tax_amount: taxAmount,
                subtotal: subtotal,
                total: total,
                cost_includes_tax: item.cost_includes_tax || false
              };
            });

            await supabase.from('open_order_items').insert(orderItems);
          }

          // Invalidate relevant queries globally
          if (capturedStoreId) {
            queryClient.invalidateQueries({ queryKey: ['web-orders', capturedStoreId] });
            queryClient.invalidateQueries({ queryKey: ['pos-open-orders', capturedStoreId] });
            queryClient.invalidateQueries({ queryKey: ['kitchen-orders', capturedStoreId] });
            queryClient.invalidateQueries({ queryKey: ['web-orders-count', capturedStoreId] });
          }

          // Force global invalidation as fallback
          queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
          queryClient.invalidateQueries({ queryKey: ['web-orders'] });
        } catch (err) {
          console.error("Background order update failed:", err);
        }
      })();

      setCurrentWebOrderId(null);

    } catch (error: any) {
      // This should rarely happen since we handle errors gracefully in the background
      console.error('Error processing sale:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Error al procesar la venta. Inténtalo de nuevo.",
      });
    } finally {
      isProcessingRef.current = false;
    }
  };

  const handleLoadWebOrder = (items: CartItem[], orderId?: string, customerName?: string, orderNumber?: string, source?: 'pos' | 'web' | 'pedidosya', notes?: string) => {
    // If items is an array of CartItem, use directly
    if (Array.isArray(items) && items.length > 0) {
      setCart(items);
      if (orderId) {
        setCurrentWebOrderId(orderId);
      }
      if (orderNumber && customerName) {
        setCurrentOrderInfo({ orderNumber, customerName, notes });
      }
      setCurrentOrderSource(source || 'pos');

      const foundTable = extractTableFromNotes(notes, customerName);
      if (foundTable) {
        setSelectedTable(foundTable);
      }
      if (notes?.includes('[10% LEY]')) {
        setApplyLegalTip(!isServices);
      }
      return;
    }

    // Legacy support: if items is actually an order object
    const order = items as any;
    const cartItems: CartItem[] = order.items?.map((item: any) => ({
      id: item.product_id || item.id,
      name: item.product_name || item.name,
      price: item.unit_price || item.price,
      quantity: item.quantity,
      tax: item.tax_percentage || 0.18,
      cost_includes_tax: item.cost_includes_tax || false
    })) || [];

    setCart(cartItems);
    setCurrentWebOrderId(order.id);
    if (order.order_number && order.customer_name) {
      setCurrentOrderInfo({ orderNumber: order.order_number, customerName: order.customer_name, notes: order.notes });
    }
    setCurrentOrderSource(order.source || 'pos');

    // Set customer if available
    if (order.customer_id) {
      setSelectedCustomer(order.customer_id);
    }

    if (order.notes?.includes('[10% LEY]')) {
      setApplyLegalTip(!isServices);
    }

    const effectiveNotes = notes || (order as any)?.notes;
    const effectiveCustomer = customerName || (order as any)?.customer_name;
    const foundTable = extractTableFromNotes(effectiveNotes, effectiveCustomer);
    if (foundTable) {
      setSelectedTable(foundTable);
    }
  };

  // Save existing order directly without dialog
  const [isSavingOrder, setIsSavingOrder] = useState(false);

  const cartRef = useRef(cart);
  cartRef.current = cart;

  const cartWithOffersRef = useRef(cartWithOffers);
  cartWithOffersRef.current = cartWithOffers;

  const currentWebOrderIdRef = useRef(currentWebOrderId);
  currentWebOrderIdRef.current = currentWebOrderId;

  const currentOrderInfoRef = useRef(currentOrderInfo);
  currentOrderInfoRef.current = currentOrderInfo;

  const currentOrderSourceRef = useRef(currentOrderSource);
  currentOrderSourceRef.current = currentOrderSource;

  const globalDiscountRef = useRef(globalDiscount);
  globalDiscountRef.current = globalDiscount;

  const posOrderTypeRef = useRef(posOrderType);
  posOrderTypeRef.current = posOrderType;

  const saveExistingOrderDirectly = useCallback(async () => {
    let activeOrderId = currentWebOrderIdRef.current || currentWebOrderId;
    const activeCart = (cartWithOffersRef.current && cartWithOffersRef.current.length > 0)
      ? cartWithOffersRef.current
      : ((cartRef.current && cartRef.current.length > 0) ? cartRef.current : cartWithOffers);

    if (activeCart.length === 0) {
      console.warn('saveExistingOrderDirectly: missing cart items');
      return;
    }

    const activeOrderInfo = currentOrderInfoRef.current || currentOrderInfo;
    const targetTable = selectedTable || extractTableFromNotes(activeOrderInfo?.notes, activeOrderInfo?.customerName);

    if (!activeOrderId && !targetTable) {
      console.warn('saveExistingOrderDirectly: missing orderId or table', { activeOrderId, targetTable });
      return;
    }

    setIsSavingOrder(true);
    try {
      const activeDiscount = globalDiscountRef.current || globalDiscount;
      const totals = calculateTotals(activeCart, activeDiscount, !isServices && applyLegalTipRef.current);
      const activeOrderSource = currentOrderSourceRef.current || currentOrderSource || 'pos';
      const activePosOrderType = posOrderTypeRef.current || posOrderType;
      const activeStore = userStore || store;
      const effectiveStoreId = activeStore?.id || localStorage.getItem('cobro_last_store_id') || null;

      let isNewTableOrderWithoutLoadedCart = false;

      // Si no tenemos activeOrderId pero hay una mesa seleccionada, buscamos si ya existe una orden activa para esa mesa
      if (!activeOrderId && targetTable && effectiveStoreId) {
        try {
          const { data: existingTableOrders } = await supabase
            .from('open_orders')
            .select('id, order_number, customer_name, notes, order_status, subtotal, discount_total, tax_total, total')
            .eq('store_id', effectiveStoreId)
            .eq('source', 'pos')
            .eq('payment_status', 'pending')
            .ilike('notes', `%[MESA: ${targetTable.trim()}]%`)
            .order('created_at', { ascending: false })
            .limit(1);

          if (existingTableOrders && existingTableOrders.length > 0) {
            activeOrderId = existingTableOrders[0].id;
            isNewTableOrderWithoutLoadedCart = true;
          }
        } catch (tblErr) {
          console.warn('Error checking existing order for table:', tblErr);
        }
      }

      // Determinar tags de notas
      const orderTypeTag = orderTypeTags[activePosOrderType];
      const tableTag = targetTable ? `[MESA: ${targetTable.trim()}]` : '';
      const legalTipTag = (!isServices && applyLegalTipRef.current) ? '[10% LEY]' : '';
      const rawNotes = (activeOrderInfo?.notes || '');
      const cleanNotes = rawNotes
        .replace(/\[MESA:[^\]]+\]/gi, '')
        .replace(/\[COMER AQUÍ\]/g, '')
        .replace(/\[PARA LLEVAR\]/g, '')
        .replace(/\[COMPRA AQUÍ\]/g, '')
        .replace(/\[DELIVERY\]/g, '')
        .replace(/\[10% LEY\]/g, '')
        .trim();
      const finalNotesParts = [cleanNotes, tableTag, orderTypeTag, legalTipTag].filter(Boolean);
      const finalNotes = finalNotesParts.join('\n');
      const isDelivery = activePosOrderType === 'takeout' && (isStore || isSupermarket);

      // Caso A: Mesa ya ocupada con comanda previa en DB y el usuario agregó más productos sin cargarla previamente
      if (isNewTableOrderWithoutLoadedCart && activeOrderId) {
        const { data: existingOrder } = await supabase
          .from('open_orders')
          .select('id, order_number, customer_name, subtotal, discount_total, tax_total, total, notes')
          .eq('id', activeOrderId)
          .single();

        if (existingOrder) {
          const newSubtotal = (Number(existingOrder.subtotal) || 0) + parseFloat(totals.subtotal);
          const newDiscount = (Number(existingOrder.discount_total) || 0) + parseFloat(totals.discount);
          const newTax = (Number(existingOrder.tax_total) || 0) + parseFloat(totals.tax);
          const newTotal = (Number(existingOrder.total) || 0) + parseFloat(totals.total);

          await supabase
            .from('open_orders')
            .update({
              subtotal: newSubtotal,
              discount_total: newDiscount,
              tax_total: newTax,
              total: newTotal,
              order_status: 'preparing',
              updated_at: new Date().toISOString()
            })
            .eq('id', activeOrderId);

          const newOrderItems = activeCart.map(item => {
            const taxRate = item.tax || 0.18;
            const itemTotalRaw = item.price * item.quantity;
            let subtotal, taxAmount, total;
            if (item.cost_includes_tax) {
              total = itemTotalRaw;
              subtotal = total / (1 + taxRate);
              taxAmount = total - subtotal;
            } else {
              subtotal = itemTotalRaw;
              taxAmount = subtotal * taxRate;
              total = subtotal + taxAmount;
            }
            return {
              order_id: activeOrderId,
              product_id: isUuid(item.id) ? item.id : null,
              product_name: item.comment ? `${item.name} (${item.comment})` : item.name,
              quantity: item.quantity,
              unit_price: item.price,
              tax_percentage: taxRate * 100,
              tax_amount: taxAmount,
              subtotal,
              total,
              cost_includes_tax: item.cost_includes_tax || false
            };
          });

          await supabase.from('open_order_items').insert(newOrderItems);

          if (!skipKitchenStep && !isStore && !isSupermarket) {
            try {
              const authRes = await supabase.auth.getUser();
              const user = authRes?.data?.user;
              const deltaNotes = `[ACTUALIZADO]\nProductos adicionales a: ${existingOrder.customer_name || targetTable} (#${existingOrder.order_number})\n${finalNotes}`;

              const { data: deltaOrder } = await supabase
                .from('open_orders')
                .insert({
                  order_number: String(900000 + (Date.now() % 99999)),
                  customer_name: existingOrder.customer_name || `Mesa: ${targetTable}`,
                  payment_method: 'pending',
                  subtotal: 0,
                  discount_total: 0,
                  tax_total: 0,
                  total: 0,
                  notes: deltaNotes,
                  source: 'pos',
                  order_status: 'preparing',
                  payment_status: 'paid',
                  profile_id: user?.id || null,
                  store_id: effectiveStoreId
                })
                .select()
                .single();

              if (deltaOrder) {
                const deltaOrderItems = activeCart.map(item => ({
                  order_id: deltaOrder.id,
                  product_id: isUuid(item.id) ? item.id : null,
                  product_name: item.comment ? `${item.name} (${item.comment})` : item.name,
                  quantity: item.quantity,
                  unit_price: 0,
                  tax_percentage: (item.tax || 0.18) * 100,
                  tax_amount: 0,
                  subtotal: 0,
                  total: 0,
                  cost_includes_tax: item.cost_includes_tax || false
                }));
                await supabase.from('open_order_items').insert(deltaOrderItems);
              }
            } catch (kErr) {
              console.warn('Error ticket adicional cocina:', kErr);
            }
          }

          queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
          queryClient.refetchQueries({ queryKey: ['pos-open-orders'] });
          queryClient.invalidateQueries({ queryKey: ['pos-open-orders-tables'] });
          queryClient.invalidateQueries({ queryKey: ['web-orders'] });
          queryClient.invalidateQueries({ queryKey: ['kitchen-orders'] });

          toast({
            title: `Guardado en ${targetTable || 'mesa'}`,
            description: `Productos agregados a la orden #${existingOrder.order_number}`
          });

          // Reset state
          setCart([]);
          setSelectedCustomer('');
      setSelectedInvoiceType(isElectronicActive ? 'FAC' : 'B02');
          setAmountReceived('');
          setPaymentMethod('cash');
          setGlobalDiscount({ value: 0, type: 'percentage' });
          setCurrentOrderInfo(null);
          setCurrentOrderSource('pos');
          setCurrentWebOrderId(null);
          setSelectedTable(null);
          return;
        }
      }

      // Caso B: Orden cargada previamente en POS O nueva comanda para la mesa
      let currentOrder: any = null;
      let currentItems: any[] = [];
      let isOrderMissing = true;

      if (activeOrderId) {
        const { data, error: fetchError } = await supabase
          .from('open_orders')
          .select('order_status, notes, order_number, customer_name')
          .eq('id', activeOrderId)
          .single();

        if (!fetchError && data) {
          currentOrder = data;
          isOrderMissing = false;
          const { data: items } = await supabase
            .from('open_order_items')
            .select('product_id, quantity')
            .eq('order_id', activeOrderId);
          currentItems = items || [];
        }
      }

      const isReopened = !!(
        currentOrder &&
        currentOrder.order_status !== 'preparing' &&
        currentOrder.order_status !== 'pending'
      );

      // 2. Calcular ítems delta (nuevos o con cantidad aumentada)
      const deltaItems: typeof activeCart = [];
      let hasNewOrModifiedItems = false;

      activeCart.forEach(item => {
        const matchingOld = currentItems?.find(old => old.product_id === item.id);
        const oldQty = matchingOld ? matchingOld.quantity : 0;
        if (item.quantity > oldQty) {
          hasNewOrModifiedItems = true;
          deltaItems.push({ ...item, quantity: item.quantity - oldQty });
        }
      });

      let orderIdToUse = activeOrderId;
      let orderNumberToUse = currentOrder?.order_number || activeOrderInfo?.orderNumber;

      if (isOrderMissing) {
        // Generar un nuevo número de orden y crearla desde cero
        let generatedOrderNumber = `ORD-${Date.now().toString().slice(-6)}`;
        try {
          const { data: orderNumber, error: orderNumberError } = await supabase
            .rpc('generate_order_number', { order_source: activeOrderSource });
          if (!orderNumberError && orderNumber) {
            generatedOrderNumber = orderNumber;
          }
        } catch (e) {
          console.warn('generate_order_number fallback:', e);
        }

        orderNumberToUse = generatedOrderNumber;
        orderIdToUse = crypto.randomUUID();

        const defaultCustomerName = targetTable 
          ? formatTableCustomerName(targetTable, activeOrderInfo?.customerName)
          : (activeOrderInfo?.customerName || 'Cliente');

        const { error: insertError } = await supabase
          .from('open_orders')
          .insert({
            id: orderIdToUse,
            order_number: orderNumberToUse,
            customer_name: defaultCustomerName,
            payment_method: 'pending',
            subtotal: parseFloat(totals.subtotal),
            discount_total: parseFloat(totals.discount),
            tax_total: parseFloat(totals.tax),
            total: parseFloat(totals.total),
            notes: finalNotes,
            source: activeOrderSource,
            order_status: isDelivery ? 'shipped' : 'preparing',
            payment_status: 'pending',
            profile_id: profile?.id || null,
            store_id: effectiveStoreId
          });

        if (insertError) throw insertError;
      } else {
        const existingCustomer = activeOrderInfo?.customerName || currentOrder?.customer_name;
        const updatePayload: any = {
          customer_name: targetTable
            ? formatTableCustomerName(targetTable, existingCustomer)
            : (existingCustomer || 'Cliente'),
          subtotal: parseFloat(totals.subtotal),
          discount_total: parseFloat(totals.discount),
          tax_total: parseFloat(totals.tax),
          total: parseFloat(totals.total),
          notes: finalNotes,
          updated_at: new Date().toISOString()
        };

        if (isDelivery) {
          updatePayload.order_status = 'shipped';
        } else if (!isReopened) {
          updatePayload.order_status = 'preparing';
          if (hasNewOrModifiedItems) {
            updatePayload.created_at = new Date().toISOString();
          }
        } else {
          updatePayload.order_status = currentOrder.order_status;
        }

        // 5. Actualizar la orden principal
        const { error: orderError } = await supabase
          .from('open_orders')
          .update(updatePayload)
          .eq('id', activeOrderId);

        if (orderError) throw orderError;
      }

      // 6. Reemplazar ítems de la orden principal
      const { error: deleteError } = await supabase
        .from('open_order_items')
        .delete()
        .eq('order_id', orderIdToUse);

      if (deleteError) throw deleteError;

      const orderItems = activeCart.map(item => {
        const taxRate = item.tax || 0.18;
        const itemTotalRaw = item.price * item.quantity;
        let subtotal, taxAmount, total;
        if (item.cost_includes_tax) {
          total = itemTotalRaw;
          subtotal = total / (1 + taxRate);
          taxAmount = total - subtotal;
        } else {
          subtotal = itemTotalRaw;
          taxAmount = subtotal * taxRate;
          total = subtotal + taxAmount;
        }
        return {
          order_id: orderIdToUse,
          product_id: isUuid(item.id) ? item.id : null,
          product_name: item.comment ? `${item.name} (${item.comment})` : item.name,
          quantity: item.quantity,
          unit_price: item.price,
          tax_percentage: taxRate * 100,
          tax_amount: taxAmount,
          subtotal,
          total,
          cost_includes_tax: item.cost_includes_tax || false
        };
      });

      const { error: itemsError } = await supabase
        .from('open_order_items')
        .insert(orderItems);

      if (itemsError) throw itemsError;

      // 7. Crear ticket delta en cocina si hay productos nuevos y el negocio usa cocina
      if (hasNewOrModifiedItems && !isOrderMissing && currentOrder && !skipKitchenStep && !isStore && !isSupermarket) {
        try {
          const authRes = await supabase.auth.getUser();
          const user = authRes?.data?.user;
          const refOrderNumber = currentOrder.order_number;
          const refCustomerName = currentOrder.customer_name || activeOrderInfo?.customerName || 'Cliente';
          const deltaNotes = `[ACTUALIZADO]\nPedido actualizado de: ${refCustomerName} (#${refOrderNumber})\n${finalNotes}`;

          const { data: deltaOrder, error: deltaOrderError } = await supabase
            .from('open_orders')
            .insert({
              order_number: String(900000 + (Date.now() % 99999)),
              customer_name: refCustomerName,
              payment_method: 'pending',
              subtotal: 0,
              discount_total: 0,
              tax_total: 0,
              total: 0,
              notes: deltaNotes,
              source: 'pos',
              order_status: 'preparing',
              payment_status: 'paid',
              profile_id: user?.id || null,
              store_id: activeStore?.id || localStorage.getItem('cobro_last_store_id') || null
            })
            .select()
            .single();

          if (deltaOrder && !deltaOrderError) {
            const deltaOrderItems = deltaItems.map(item => {
              const taxRate = item.tax || 0.18;
              return {
                order_id: deltaOrder.id,
                product_id: isUuid(item.id) ? item.id : null,
                product_name: item.comment ? `${item.name} (${item.comment})` : item.name,
                quantity: item.quantity,
                unit_price: 0,
                tax_percentage: taxRate * 100,
                tax_amount: 0,
                subtotal: 0,
                total: 0,
                cost_includes_tax: item.cost_includes_tax || false
              };
            });
            await supabase.from('open_order_items').insert(deltaOrderItems);
          }
        } catch (kitchenErr) {
          console.warn('Error no crítico creando ticket delta de cocina:', kitchenErr);
        }
      }

      queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
      queryClient.refetchQueries({ queryKey: ['pos-open-orders'] });
      queryClient.invalidateQueries({ queryKey: ['pos-open-orders-tables'] });
      queryClient.invalidateQueries({ queryKey: ['web-orders'] });
      queryClient.invalidateQueries({ queryKey: ['kitchen-orders'] });

      toast({
        title: targetTable ? `Guardado en ${targetTable}` : (isOrderMissing ? "Pedido guardado como nuevo" : "Pedido actualizado"),
        description: `${orderNumberToUse} guardado correctamente${hasNewOrModifiedItems && !isOrderMissing ? ' · Ticket enviado a cocina' : ''}`
      });

      // Reset state
      setCart([]);
      setSelectedCustomer('');
      setSelectedInvoiceType(isElectronicActive ? 'FAC' : 'B02');
      setAmountReceived('');
      setPaymentMethod('cash');
      setGlobalDiscount({ value: 0, type: 'percentage' });
      setCurrentOrderInfo(null);
      setCurrentOrderSource('pos');
      setCurrentWebOrderId(null);
      setSelectedTable(null);
    } catch (error: any) {
      console.error('Error saving order:', error);
      toast({
        variant: "destructive",
        title: "Error al actualizar",
        description: error?.message || "No se pudo actualizar el pedido"
      });
    } finally {
      setIsSavingOrder(false);
    }
  }, [userStore, store, profile, orderTypeTags, isStore, isSupermarket, skipKitchenStep, queryClient, toast, selectedTable]);

  const handleLoadServicesToCart = useCallback((serviceItems: CartItem[], customerId: string, invoiceTypeId: string) => {
    setCart(prev => [...prev, ...serviceItems]);
    if (customerId) setSelectedCustomer(customerId);
    if (invoiceTypeId) setSelectedInvoiceType(invoiceTypeId);
    setServicesViewMode('catalog');
    toast({
      title: "Servicios cargados al carrito",
      description: "Se han agregado los servicios al carrito del POS para cobro.",
    });
  }, [toast]);

  const handleDirectEmitServiceInvoice = useCallback(async (data: {
    customerId: string;
    invoiceTypeId: string;
    items: CartItem[];
    paymentMethod: string;
    creditDays?: number;
    notes?: string;
    currency?: 'DOP' | 'USD';
    exchangeRate?: number;
    isPendingPayment?: boolean;
  }) => {
    try {
      setIsEmittingServiceInvoice(true);
      const isQuote = data.invoiceTypeId === 'COT';

      if (!isQuote && !activeSession) {
        handleOpenRegister();
        toast({
          title: "Sesión requerida",
          description: "Debe abrir un turno de caja para poder facturar.",
          variant: "destructive"
        });
        return;
      }

      const selectedCustomerData = customers.find(c => c.id === data.customerId);
      let subtotal = 0;
      let tax = 0;
      let totalAmount = 0;

      data.items.forEach(it => {
        const itemRate = it.tax || 0;
        const lineGross = it.price * it.quantity;
        if (it.cost_includes_tax && itemRate > 0) {
          const lineSub = lineGross / (1 + itemRate);
          const lineTax = lineGross - lineSub;
          subtotal += lineSub;
          tax += lineTax;
          totalAmount += lineGross;
        } else {
          const lineTax = lineGross * itemRate;
          subtotal += lineGross;
          tax += lineTax;
          totalAmount += lineGross + lineTax;
        }
      });

      if (isQuote) {
        const effectiveStoreId = storeId || store.id;
        const validityDays = data.creditDays || parseInt(localStorage.getItem('cobro_quote_validity_days') || '30', 10) || 30;

        let nextQuoteNum = 1;
        try {
          const { data: seqRow } = await supabase
            .from('invoice_sequences')
            .select('id, current_number')
            .eq('invoice_type_id', 'COT')
            .maybeSingle();

          const { data: existingQuotes } = await supabase
            .from('open_orders')
            .select('order_number')
            .eq('store_id', effectiveStoreId)
            .ilike('order_number', 'COT%')
            .limit(100);

          let maxFound = 0;
          if (seqRow?.current_number && seqRow.current_number < 100000) {
            maxFound = Math.max(maxFound, Number(seqRow.current_number));
          }

          if (existingQuotes && existingQuotes.length > 0) {
            existingQuotes.forEach(q => {
              const m = q.order_number?.match(/COT-?(\d+)/i);
              if (m) {
                const num = parseInt(m[1], 10);
                if (num > 0 && num < 100000 && num > maxFound) {
                  maxFound = num;
                }
              }
            });
          }

          const localSeq = parseInt(localStorage.getItem(`cobro_quote_seq_${effectiveStoreId}`) || '0', 10);
          if (localSeq > 0 && localSeq < 100000 && localSeq > maxFound) {
            maxFound = localSeq;
          }

          nextQuoteNum = maxFound + 1;
          localStorage.setItem(`cobro_quote_seq_${effectiveStoreId}`, String(nextQuoteNum));

          if (seqRow?.id) {
            await supabase
              .from('invoice_sequences')
              .update({ current_number: nextQuoteNum, updated_at: new Date().toISOString() })
              .eq('id', seqRow.id);
          } else {
            await supabase
              .from('invoice_sequences')
              .insert({ store_id: effectiveStoreId, invoice_type_id: 'COT', current_number: nextQuoteNum });
          }
        } catch (seqErr) {
          console.warn('Error al calcular o guardar secuencia de cotización:', seqErr);
          const localSeq = parseInt(localStorage.getItem(`cobro_quote_seq_${effectiveStoreId}`) || '0', 10);
          nextQuoteNum = localSeq + 1;
          localStorage.setItem(`cobro_quote_seq_${effectiveStoreId}`, String(nextQuoteNum));
        }

        const quoteNumber = `COT-${String(nextQuoteNum).padStart(8, '0')}`;
        let quoteOrderId = crypto.randomUUID();

        const baseQuoteNotes = (data.notes || '').replace(/\[VALIDA_DIAS:\s*\d+\]/gi, '').trim();
        const quoteNotesWithValidity = `${baseQuoteNotes} [VALIDA_DIAS: ${validityDays}]`.trim();

        try {
          const { data: openOrder } = await supabase.from('open_orders').insert({
            id: quoteOrderId,
            order_number: quoteNumber,
            order_status: 'quote',
            source: 'pos',
            customer_id: data.customerId || null,
            customer_name: selectedCustomerData?.name || 'Cliente Ocasional',
            customer_phone: selectedCustomerData?.phone || '',
            subtotal,
            tax_total: tax,
            total: totalAmount,
            discount_total: 0,
            notes: quoteNotesWithValidity,
            store_id: effectiveStoreId,
            profile_id: profile?.id || null,
            payment_method: data.paymentMethod,
            payment_status: 'pending',
          }).select().maybeSingle();

          if (openOrder?.id) {
            quoteOrderId = openOrder.id;
            const openOrderItems = data.items.map(it => {
              const itemRate = it.tax || 0;
              const lineGross = it.price * it.quantity;
              let lineSub = lineGross;
              let lineTax = 0;
              let lineUnit = it.price;
              if (it.cost_includes_tax && itemRate > 0) {
                lineSub = lineGross / (1 + itemRate);
                lineTax = lineGross - lineSub;
                lineUnit = it.price / (1 + itemRate);
              } else {
                lineTax = lineGross * itemRate;
              }
              return {
                order_id: openOrder.id,
                product_name: it.name,
                quantity: it.quantity,
                unit_price: lineUnit,
                subtotal: lineSub,
                tax_amount: lineTax,
                tax_percentage: itemRate * 100,
                total: lineSub + lineTax
              };
            });
            await supabase.from('open_order_items').insert(openOrderItems);
          }

          // Inmediatamente refrescar pedidos guardados para que aparezca en Cuentas
          queryClient.invalidateQueries({ queryKey: ['pos-open-orders'] });
          if (effectiveStoreId) {
            queryClient.invalidateQueries({ queryKey: ['pos-open-orders', effectiveStoreId] });
          }
        } catch (quoteErr) {
          console.warn('No se pudo guardar la cotización en open_orders, continuando con impresión:', quoteErr);
        }

        const printSaleData = {
          id: quoteOrderId,
          total: totalAmount,
          subtotal: subtotal,
          tax_total: tax,
          tax: tax,
          taxRate: tax > 0.005 ? (storeSettings?.default_tax_rate || 18) : 0,
          items: data.items.map(it => {
            const itemRate = it.tax || 0;
            const lineGross = it.price * it.quantity;
            let lineSub = lineGross;
            let lineTax = 0;
            let lineUnit = it.price;
            if (it.cost_includes_tax && itemRate > 0) {
              lineSub = lineGross / (1 + itemRate);
              lineTax = lineGross - lineSub;
              lineUnit = it.price / (1 + itemRate);
            } else {
              lineTax = lineGross * itemRate;
            }
            return {
              ...it,
              name: it.name || (it as any).description || 'Servicio / Concepto',
              product_name: it.name || (it as any).description || 'Servicio / Concepto',
              description: (it as any).description || it.name,
              quantity: Number(it.quantity) || 1,
              price: lineUnit,
              unit_price: lineUnit,
              tax_amount: lineTax,
              subtotal: lineSub,
              total: lineSub + lineTax
            };
          }),
          paymentMethod: data.paymentMethod,
          customer: selectedCustomerData,
          invoice_number: quoteNumber,
          invoiceType: 'COT',
          is_quote: true,
          currency: data.currency || (storeSettings?.currency === 'USD' ? 'USD' : 'DOP'),
          notes: quoteNotesWithValidity,
          paymentTerms: validityDays,
          dueDate: new Date(Date.now() + (Number(validityDays) || 30) * 86400000).toISOString(),
          profile: {
            full_name: profile?.full_name || 'Cajero'
          },
          is_service: true,
        };

        setSaleData(printSaleData);
        setShowServiceInvoiceDialog(false);
        setTimeout(() => {
          setShowPrintOptionsDialog(true);
        }, 150);

        toast({
          title: "Cotización generada",
          description: `Cotización ${quoteNumber} generada correctamente (Vigencia: ${validityDays} días).`,
        });
        return;
      }


      let effectiveServiceInvoiceTypeId = data.invoiceTypeId;
      const targetInvoiceType = invoiceTypes.find(t => t.id === effectiveServiceInvoiceTypeId || t.code === effectiveServiceInvoiceTypeId);
      let code = effectiveServiceInvoiceTypeId === 'FAC' ? 'FAC' : (effectiveServiceInvoiceTypeId?.startsWith('E') ? effectiveServiceInvoiceTypeId : (targetInvoiceType?.code || selectedInvoiceTypeData?.code || 'B02'));

      if (data.paymentMethod === 'card' && code === 'FAC') {
        const e32 = invoiceTypes.find(t => t.code === 'E32' || t.id === 'E32') || invoiceTypes.find(t => t.code === 'B02');
        code = 'E32';
        effectiveServiceInvoiceTypeId = e32 ? e32.id : 'E32';
      } else if (code !== 'FAC' && targetInvoiceType?.id) {
        effectiveServiceInvoiceTypeId = targetInvoiceType.id;
      }

      let dueDate = null;
      const isPending = Boolean(data.isPendingPayment || data.paymentMethod === 'credit');
      let paymentStatus = isPending ? 'pending' : 'paid';
      if (isPending) {
        const dueDateObj = new Date();
        const days = Number(data.creditDays || creditDays) || 30;
        dueDateObj.setDate(dueDateObj.getDate() + days);
        dueDate = isNaN(dueDateObj.getTime()) ? new Date().toISOString() : dueDateObj.toISOString();
      }

      const salePayload = {
        id: crypto.randomUUID(),
        store_id: storeId || store.id,
        customer_id: data.customerId || null,
        payment_method: data.paymentMethod,
        subtotal,
        tax_total: tax,
        total: totalAmount,
        discount_total: 0,
        items: data.items,
        status: 'completed',
        payment_status: paymentStatus,
        due_date: dueDate,
        invoice_type_id: code === 'FAC' ? 'FAC' : effectiveServiceInvoiceTypeId,
        invoice_type_code: code,
        is_electronic: isElectronicActive && code !== 'FAC' && code !== 'COT',
        customer_name: selectedCustomerData?.name || 'Cliente Ocasional',
        customer_phone: selectedCustomerData?.phone || '',
        customer_rnc: selectedCustomerData?.rnc || '',
        notes: data.notes || '',
        order_source: 'pos',
        pos_order_type: 'dine-in'
      };

      const result = await createSale.mutateAsync(salePayload as any);

      const printSaleData = {
        id: result?.id || salePayload.id,
        total: totalAmount,
        subtotal: subtotal,
        tax_total: tax,
        tax: tax,
        taxRate: tax > 0.005 ? (storeSettings?.default_tax_rate || 18) : 0,
        items: data.items.map(it => {
          const lineQty = Number(it.quantity) || 1;
          const linePrice = Number(it.price) || 0;
          const lineTaxRate = Number(it.tax) || 0;
          const lineSub = linePrice * lineQty;
          const lineTax = lineSub * lineTaxRate;
          return {
            ...it,
            name: it.name || (it as any).description || 'Servicio / Concepto',
            product_name: it.name || (it as any).description || 'Servicio / Concepto',
            description: (it as any).description || it.name,
            quantity: lineQty,
            price: linePrice,
            unit_price: linePrice,
            tax_amount: lineTax,
            subtotal: lineSub,
            total: lineSub + lineTax
          };
        }),
        paymentMethod: data.paymentMethod,
        payment_status: paymentStatus,
        is_pending_payment: isPending,
        customer: selectedCustomerData,
        invoice_number: result?.encf || result?.invoice_number || (result as any)?.encf || '',
        invoiceType: code,
        currency: data.currency || (storeSettings?.currency === 'USD' ? 'USD' : 'DOP'),
        is_electronic: (isElectronicActive && code !== 'FAC' && code !== 'COT') || Boolean((result as any)?.is_electronic),
        encf: (result as any)?.encf || result?.invoice_number,
        codigo_seguridad: (result as any)?.codigo_seguridad,
        fecha_firma: (result as any)?.fecha_firma,
        qrcode_url: (result as any)?.qrcode_url,
        estado_fiscal: (result as any)?.estado_fiscal || 'ACEPTADO',
        profile: {
          full_name: profile?.full_name || 'Cajero'
        },
        is_service: true,
      };

      setSaleData(printSaleData);
      setShowServiceInvoiceDialog(false);

      // Refrescar contadores y listados de pendientes
      queryClient.invalidateQueries({ queryKey: ['pending-sales-count'] });
      queryClient.invalidateQueries({ queryKey: ['pending-sales-list'] });
      queryClient.invalidateQueries({ queryKey: ['customerBalance'] });
      queryClient.invalidateQueries({ queryKey: ['allCustomersBalances'] });

      setTimeout(() => {
        setShowPrintOptionsDialog(true);
      }, 150);

      toast({
        title: "Factura de servicios emitida",
        description: `Comprobante generado correctamente en formato Carta.`,
      });
    } catch (err: any) {
      console.error('Error emitiendo factura de servicios:', err);
      toast({
        title: "Error al emitir factura",
        description: err?.message || "No se pudo completar la facturación del servicio.",
        variant: "destructive"
      });
    } finally {
      setIsEmittingServiceInvoice(false);
    }
  }, [activeSession, customers, invoiceTypes, selectedInvoiceTypeData, creditDays, storeId, store.id, createSale, profile, handleOpenRegister, toast]);

  const handleSaveOrder = useCallback(() => {
    const currentCart = (cartWithOffersRef.current && cartWithOffersRef.current.length > 0)
      ? cartWithOffersRef.current
      : ((cartRef.current && cartRef.current.length > 0) ? cartRef.current : cart);
    if (!currentCart || currentCart.length === 0) return;

    const targetTable = selectedTable || extractTableFromNotes(currentOrderInfoRef.current?.notes, currentOrderInfoRef.current?.customerName);

    // Si hay una orden cargada O una mesa asignada, guardar directamente
    if (currentWebOrderIdRef.current || targetTable) {
      saveExistingOrderDirectly();
    } else {
      // Pedido general sin mesa asignada: mostrar diálogo
      setShowSaveOrderDialog(true);
    }
  }, [saveExistingOrderDirectly, selectedTable, cart]);
  handleSaveOrderRef.current = handleSaveOrder;

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // F8: Cuentas
      if (e.key === 'F8') {
        e.preventDefault();
        setShowOpenAccountsDialog(true);
      }
      // F9: Guardar Venta
      if (e.key === 'F9') {
        e.preventDefault();
        handleSaveOrder();
      }
      // F10: Procesar Venta
      if (e.key === 'F10') {
        e.preventDefault();
        handleCheckout();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cart, currentWebOrderId]); // Dependencies for handlers

  const toggleFullscreen = () => {
    if (!isFullscreen) {
      document.documentElement.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  React.useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);



  const handleClearOrder = useCallback(() => {
    setCurrentWebOrderId(null);
    setCurrentOrderInfo(null);
    setSelectedTable(null);
    setCart([]);
    setApplyLegalTip(!isServices && storeSettings?.apply_legal_tip_default === true);
  }, [isServices, storeSettings?.apply_legal_tip_default]);

  const handleViewModeChange = useCallback((mode: 'grid' | 'list') => {
    updateSettings({ pos_view_mode: mode });
  }, [updateSettings]);

  const handleGridColsChange = useCallback((cols: number) => {
    updateSettings({ pos_layout_grid_cols: cols });
  }, [updateSettings]);

  const handleLayoutModeChange = useCallback((mode: 'classic' | 'catalog') => {
    updateSettings({
      pos_layout_mode: mode,
      pos_view_mode: mode === 'classic' ? 'list' : 'grid'
    });
  }, [updateSettings]);

  const handleRefreshProducts = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['products'] });
    toast({ title: "Sincronizando", description: "Cargando productos actualizados..." });
  }, [queryClient, toast]);

  const handleRefreshMobile = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['products'] });
    toast({ title: "Sincronizando", description: "Actualizando catálogo móvil..." });
  }, [queryClient, toast]);

  const handleGridColsChangeMobile = useCallback((cols: number) => {
    updateSettings({ pos_layout_grid_cols: cols });
  }, [updateSettings]);

  const handleLayoutModeChangeMobile = useCallback((mode: 'classic' | 'catalog') => {
    updateSettings({ pos_layout_mode: mode });
    handleMobileViewModeChange(mode === 'classic' ? 'list' : 'grid');
  }, [updateSettings, handleMobileViewModeChange]);


  const baseTotal = parseFloat(totals.total) || 0;

  // Calculate surcharge if paying with card
  const cardMethod = storeSettings?.payment_methods?.find(m => m.id === 'card');
  const surchargePercentage = (paymentMethod === 'card' && cardMethod?.enabled) ? (cardMethod.surcharge_percentage || 0) : 0;
  const surchargeAmount = surchargePercentage > 0 ? (baseTotal * surchargePercentage / 100) : 0;
  const total = isNaN(baseTotal) ? 0 : baseTotal + surchargeAmount;

  const received = parseFloat(amountReceived) || 0;
  const change = received - total;

  const navigationItems = React.useMemo(() => {
    if (profile?.role === 'kitchen') {
      return [
        { name: 'Pantalla Cocina', href: '/kitchen', icon: ChefHat },
      ];
    }

    if (profile?.role === 'delivery') {
      return [
        { name: 'Pedidos Delivery', href: '/delivery', icon: Bike },
      ];
    }

    if (profile?.role === 'accountant') {
      return [
        { name: 'Contabilidad', href: '/accounting', icon: FileText },
        { name: 'Reportes', href: '/reports', icon: BarChart },
        { name: 'Facturas', href: '/invoices', icon: FileText },
      ];
    }

    if (profile?.role === 'staff' || profile?.role === 'cashier') {
      return [
        ...(hasDigitalServices ? [{ name: 'Servicios Digitales', href: '/servicios-digitales', icon: Smartphone }] : []),
        { name: 'Clientes', href: '/customers', icon: Users },
      ];
    }

    if (profile?.role === 'waiter' || profile?.role === 'mesero') {
      return hasKitchenDisplay ? [
        { name: 'Pantalla Cocina', href: '/kitchen', icon: ChefHat },
      ] : [];
    }

    return [
      ...(hasDigitalServices ? [{ name: 'Servicios Digitales', href: '/servicios-digitales', icon: Smartphone }] : []),
      { name: 'Administración', href: '/dashboard', icon: Home }
    ];
  }, [profile, hasKitchenDisplay, hasDigitalServices]);

  const handleShowDailySales = useCallback(() => setShowDailySalesDialog(true), []);
  const handleShowRefund = useCallback(() => setShowRefundDialog(true), []);
  const handleShowCashMovements = useCallback(() => setShowCashMovementsDialog(true), []);
  const handleShowCloseDay = useCallback(() => setShowCloseDayDialog(true), []);
  const handleShowDebtSelect = useCallback(() => setShowDebtSelectDialog(true), []);
  const handleOpenDigitalServices = useCallback(() => setShowDigitalServicesDialog(true), []);
  const handleShowOpenAccounts = useCallback(() => { setOpenAccountsInitialTab('orders'); setShowOpenAccountsDialog(true); }, []);
  const { data: posOpenOrdersAll = [] } = useQuery({
    queryKey: ['pos-open-orders-quotes-count', userStore?.id],
    queryFn: async () => {
      if (!userStore?.id) return [];
      const { data } = await supabase
        .from('open_orders')
        .select('id, order_number, order_status')
        .eq('store_id', userStore.id)
        .eq('source', 'pos')
        .eq('payment_status', 'pending')
        .neq('order_status', 'cancelled');
      return data || [];
    },
    enabled: !!userStore?.id,
    staleTime: 5000,
  });

  const liveQuotesCount = useMemo(() => {
    return (posOpenOrdersAll || []).filter((o: any) => o.order_status === 'quote' || o.order_number?.startsWith('COT')).length;
  }, [posOpenOrdersAll]);

  const handleShowQuotes = useCallback(() => {
    setOpenAccountsInitialTab('quotes');
    setShowOpenAccountsDialog(true);
  }, []);

  const handleShowWebSales = useCallback(() => setShowWebSalesDialog(true), []);

  // Load a blocking order from CloseDayDialog into the POS cart
  const handleGoToPOSFromCloseDay = useCallback(async (orderId: string, customerName: string, orderNumber: string) => {
    try {
      const { data, error } = await supabase
        .from('open_orders')
        .select(`
          *,
          open_order_items(
            id, quantity, unit_price, total, product_name, product_id,
            tax_percentage, tax_amount, subtotal,
            products(cost_includes_tax)
          )
        `)
        .eq('id', orderId)
        .single();

      if (error || !data) {
        toast({ variant: 'destructive', title: 'Error', description: 'No se pudo cargar el pedido' });
        return;
      }

      const cartItems: CartItem[] = (data.open_order_items || []).map((item: any) => {
        let name = item.product_name;
        let comment = '';
        const match = name?.match(/^(.*) \((.*)\)$/);
        if (match) { name = match[1]; comment = match[2]; }
        return {
          id: item.product_id,
          name,
          price: item.unit_price,
          quantity: item.quantity,
          tax: (item.tax_percentage || 18) / 100,
          cost_includes_tax: item.products?.cost_includes_tax || false,
          comment: comment || undefined,
        };
      });

      const resolvedSource: 'pos' | 'web' | 'pedidosya' =
        data.source === 'web' || data.source === 'pedidosya' ? data.source : 'pos';
      handleLoadWebOrder(cartItems, orderId, customerName, orderNumber, resolvedSource, data.notes);
    } catch (err) {
      console.error('Error loading order into cart:', err);
      toast({ variant: 'destructive', title: 'Error', description: 'Error al cargar el pedido' });
    }
  }, [toast]);

  const handleToggleFullscreen = useCallback(() => {
    if (!isFullscreen) {
      document.documentElement.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  }, [isFullscreen]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    queryClient.clear(); // Limpiar todo el caché de React Query
    navigate('/');
  };

  // Create totals object for the dialog that includes the surcharge
  const dialogTotals = React.useMemo(() => ({
    ...totals,
    total: (total || 0).toFixed(2)
  }), [totals, total]);

  // --- MEMO CALLBACKS extracted for POSActionButtons ---
  const memoHandleSaveOrder = handleSaveOrder;
  const memoHandleShowOpenAccounts = handleShowOpenAccounts;
  const memoHandleShowWebSales = handleShowWebSales;
  const memoHandleToggleFullscreen = handleToggleFullscreen;

  const menuButton = useMemo(() => {
    if (isMobile) {
      return (
        <POSMenuButton
          isMobile={true}
          navigationItems={navigationItems}
          onNavigate={navigate}
          onDailySales={handleShowDailySales}
          onRefund={handleShowRefund}
          onCashMovements={handleShowCashMovements}
          onCloseDay={handleShowCloseDay}
          onDebtSelect={handleShowDebtSelect}
          onLogout={handleLogout}
          viewMode={storeSettings?.pos_view_mode || 'grid'}
          onViewModeChange={(mode) => updateSettings({ pos_view_mode: mode })}
          layoutMode={storeSettings?.pos_layout_mode || 'catalog'}
          onLayoutModeChange={(mode) => updateSettings({
            pos_layout_mode: mode,
            pos_view_mode: mode === 'classic' ? 'list' : 'grid'
          })}
          userName={profile?.full_name}
          activeSession={activeSession}
          onOpenRegister={handleOpenRegister}
          isWaiter={isWaiter}
          onShowTables={() => setShowTableSelectorDialog(true)}
          onCustomerDisplay={() => setShowCustomerDisplayDialog(true)}
        />
      );
    }
    return (
      <POSMenuButton
        isMobile={false}
        navigationItems={navigationItems}
        onNavigate={navigate}
        onDailySales={handleShowDailySales}
        onRefund={handleShowRefund}
        onCashMovements={handleShowCashMovements}
        onCloseDay={handleShowCloseDay}
        onDebtSelect={handleShowDebtSelect}
        onLogout={handleLogout}
        userName={profile?.full_name}
        activeSession={activeSession}
        onOpenRegister={handleOpenRegister}
        isWaiter={isWaiter}
        onShowTables={() => setShowTableSelectorDialog(true)}
        onCustomerDisplay={() => setShowCustomerDisplayDialog(true)}
      />
    );
  }, [isMobile, navigationItems, handleShowDailySales, handleShowRefund, handleShowCashMovements, handleShowCloseDay, handleShowDebtSelect, handleLogout, navigate, storeSettings, updateSettings, profile, activeSession, handleOpenRegister, isWaiter]);

  const hasCartItems = cart.length > 0;
  // Action buttons as a stable React.memo component reference
  const actionButtons = useMemo(() => (
    <POSActionButtons
      onOpenQuotes={handleShowQuotes}
      quotesCount={liveQuotesCount}
      profileName={profile?.full_name}
      hasItems={hasCartItems}
      isSavingOrder={isSavingOrder}
      currentWebOrderId={currentWebOrderId}
      webOrdersCount={webOrdersCount}
      isFullscreen={isFullscreen}
      isServices={isServices}
      onSaveOrder={memoHandleSaveOrder}
      onOpenAccounts={memoHandleShowOpenAccounts}
      onShowWebSales={memoHandleShowWebSales}
      onToggleFullscreen={memoHandleToggleFullscreen}
      onGenerateServiceInvoice={() => setShowServiceInvoiceDialog(true)}
      selectedTable={displayTableLabel || effectiveSelectedTable}
      onOpenTableSelector={isServices ? undefined : () => setShowTableSelectorDialog(true)}
      onClearTable={handleClearTable}
      onOpenPendingInvoices={() => setShowPendingInvoicesDialog(true)}
      pendingInvoicesCount={pendingSalesCount}
      onOpenDigitalServices={hasDigitalServices ? handleOpenDigitalServices : undefined}
      onOpenCustomerDisplay={() => setShowCustomerDisplayDialog(true)}
    />
  ), [profile?.full_name, hasCartItems, isSavingOrder, currentWebOrderId, webOrdersCount, isFullscreen, isServices, hasDigitalServices, memoHandleSaveOrder, memoHandleShowOpenAccounts, memoHandleShowWebSales, memoHandleToggleFullscreen, displayTableLabel, effectiveSelectedTable, handleClearTable, handleShowQuotes, liveQuotesCount, pendingSalesCount, handleOpenDigitalServices]);

  // Treat as loading if profile/store data is still missing or dummy
  const hasValidProfile = !!(rawProfile && rawProfile.store_id && rawProfile.store_id !== '00000000-0000-0000-0000-000000000000');
  const hasValidStore = !!(rawStore && rawStore.id && rawStore.id !== '00000000-0000-0000-0000-000000000000');
  const hasValidSettings = !!rawStoreSettings;

  const profileLoading = isPendingProfile || isLoadingProfile;
  const storeLoading = isPendingStore || isLoadingStore;
  const settingsLoading = loadingSettings && !hasValidSettings;

  if (loadingProducts || settingsLoading || storeLoading || profileLoading) {
    let loadingText = 'Cargando sistema...';
    if (profileLoading) loadingText = 'Verificando perfil...';
    else if (storeLoading) loadingText = 'Conectando con tienda...';
    else if (settingsLoading) loadingText = 'Cargando configuraciones...';
    else if (loadingProducts) loadingText = 'Sincronizando productos...';

    return (
      <div className="flex h-screen items-center justify-center flex-col gap-6 bg-background">
        <LoadingLogo text={loadingText} size="md" />
      </div>
    );
  }

  // Verificar si hubo un error en la carga de datos críticos
  if ((!storeLoading && !store) || (!profileLoading && !profile)) {
    const handleRetry = () => {
      queryClient.invalidateQueries({ queryKey: ['user-store'] });
      // Forzar recarga de perfil si es necesario (el hook useUserProfile no usa react-query, pero intentamos reload)
      window.location.reload();
    };

    return (
      <div className="flex flex-col h-screen items-center justify-center p-4 bg-background">
        <div className="max-w-md w-full bg-zinc-900/50 border border-zinc-800 rounded-3xl p-8 text-center space-y-6 shadow-xl relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500" />
          
          <div className="w-20 h-20 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto mb-2">
            <Store className="h-10 w-10 text-emerald-500" />
          </div>
          
          <div className="space-y-3">
            <h3 className="text-2xl font-semibold text-zinc-100">¡Casi listos!</h3>
            <p className="text-zinc-400 text-sm leading-relaxed">
              Estamos preparando tu espacio de trabajo. A veces, la conexión necesita un pequeño empujón para sincronizar tus datos.
            </p>
          </div>

          <div className="bg-zinc-950/50 rounded-2xl p-4 border border-zinc-800/50 text-xs text-zinc-500">
            <p>
              Por favor, actualiza la página para intentar de nuevo.
            </p>
            {(!store || !profile) && (
              <p className="mt-1 opacity-60">
                (Falta cargar: {(!store && !profile) ? 'tienda y usuario' : (!store ? 'tienda' : 'usuario')})
              </p>
            )}
          </div>
          
          <div className="flex flex-col gap-3 pt-2">
            <Button 
              onClick={handleRetry} 
              className="w-full h-12 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-base transition-all duration-300 shadow-[0_0_20px_rgba(16,185,129,0.2)] hover:shadow-[0_0_25px_rgba(16,185,129,0.3)]"
            >
              <RefreshCcw className="mr-2 h-5 w-5" />
              Actualizar página
            </Button>
            <Button 
              onClick={handleLogout} 
              variant="ghost" 
              className="w-full h-12 text-zinc-400 hover:text-white rounded-xl"
            >
              <LogOut className="mr-2 h-4 w-4" />
              Cerrar sesión y volver a entrar
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Fallback de seguridad: si store o profile siguen siendo null pero loading es true (caso raro)
  // o si storeSettings está cargando.
  if (!store || !profile || !storeSettings) {
    return (
      <div className="flex h-screen items-center justify-center flex-col gap-4">
        <LoadingLogo text="Finalizando configuración..." size="md" />
        <Button variant="link" size="sm" onClick={() => window.location.reload()} className="text-xs text-muted-foreground">
          ¿Tarda demasiado? Recargar
        </Button>
      </div>
    );
  }





  if (isMobilePortrait) {
    if (isServices && servicesViewMode === 'services') {
      return (
        <div className="h-full flex-1 w-full flex flex-col animate-fade-in overflow-hidden bg-background overscroll-none">
          <SubscriptionWarningBanner />
          <ServicePOSWorkspace
            onOpenQuotes={handleShowQuotes}
            quoteCount={liveQuotesCount}
            customers={customers}
            invoiceTypes={invoiceTypes}
            products={products}
            menuButton={menuButton}
            actionButton={actionButtons}
            onDirectEmit={handleDirectEmitServiceInvoice}
            isElectronic={isElectronicActive}
            isEmitting={isEmittingServiceInvoice}
            onOpenPendingInvoices={() => setShowPendingInvoicesDialog(true)}
            pendingInvoicesCount={pendingSalesCount}
            onLoadToCart={handleLoadServicesToCart}
            onSwitchToCatalog={() => setServicesViewMode('catalog')}
            currencySymbol={storeSettings?.currency_symbol || 'RD$'}
            defaultTaxRate={storeSettings?.default_tax_rate ?? 18}
          />

          {saleData && (
            <Suspense fallback={null}>
              <PrintOptionsDialog
                isOpen={showPrintOptionsDialog}
                onClose={() => {
                  setShowPrintOptionsDialog(false);
                  setSaleData(null);
                }}
                saleData={saleData}
              />
            </Suspense>
          )}

          <CustomerDisplayDialog
            isOpen={showCustomerDisplayDialog}
            onClose={() => setShowCustomerDisplayDialog(false)}
            storeId={(storeId && storeId !== '00000000-0000-0000-0000-000000000000') ? storeId : (profile?.store_id && profile.store_id !== '00000000-0000-0000-0000-000000000000' ? profile.store_id : (storeSettings as any)?.store_id || 'default')}
            storeName={storeSettings?.name || companyInfo?.name || 'Supermercado'}
            storeLogo={(storeSettings as any)?.logo_url || companyInfo?.logo}
          />

          {showPendingInvoicesDialog && (
            <Suspense fallback={null}>
              <PendingInvoicesDialog
                isOpen={showPendingInvoicesDialog}
                onClose={() => setShowPendingInvoicesDialog(false)}
                storeId={storeId || store?.id}
                onSelectSaleForPrint={(sale) => {
                  setSaleData(sale);
                  setShowPendingInvoicesDialog(false);
                  setShowPrintOptionsDialog(true);
                }}
              />
            </Suspense>
          )}

          {showOpenAccountsDialog && (
            <Suspense fallback={null}>
              <OpenAccountsDialog
                isOpen={showOpenAccountsDialog}
                initialTab={openAccountsInitialTab}
                onClose={() => setShowOpenAccountsDialog(false)}
                onLoadToCart={handleLoadWebOrder}
                currentLoadedOrderId={cart.length > 0 ? currentWebOrderId : null}
                onSelectTable={(tbl) => handleSelectTableWithPerson(tbl)}
              />
            </Suspense>
          )}

          {showWebSalesDialog && (
            <Suspense fallback={null}>
              <WebSalesDialog
                isOpen={showWebSalesDialog}
                onClose={() => setShowWebSalesDialog(false)}
                onLoadToCart={handleLoadWebOrder}
                currentLoadedOrderId={currentWebOrderId}
              />
            </Suspense>
          )}

          {showDailySalesDialog && (
            <Suspense fallback={null}>
              <DailySalesDialog
                isOpen={showDailySalesDialog}
                onClose={() => setShowDailySalesDialog(false)}
              />
            </Suspense>
          )}

          {showRefundDialog && (
            <Suspense fallback={null}>
              <RefundDialog
                isOpen={showRefundDialog}
                onClose={() => setShowRefundDialog(false)}
              />
            </Suspense>
          )}

          {showCashMovementsDialog && (
            <Suspense fallback={null}>
              <CashMovementsDialog
                isOpen={showCashMovementsDialog}
                onClose={() => setShowCashMovementsDialog(false)}
              />
            </Suspense>
          )}

          {showCloseDayDialog && (
            <Suspense fallback={null}>
              <CloseDayDialog
                isOpen={showCloseDayDialog}
                onClose={() => setShowCloseDayDialog(false)}
                onGoToPOS={handleGoToPOSFromCloseDay}
              />
            </Suspense>
          )}

          {showOpenRegisterDialog && (
            <Suspense fallback={null}>
              <OpenRegisterDialog
                isOpen={showOpenRegisterDialog}
                onClose={() => setShowOpenRegisterDialog(false)}
                activeSession={activeSession}
                onSessionUpdated={() => {
                  queryClient.invalidateQueries({ queryKey: ['active-cash-session'] });
                }}
              />
            </Suspense>
          )}

          {showDigitalServicesDialog && (
            <Suspense fallback={null}>
              <DigitalServicesPOSDialog
                open={showDigitalServicesDialog}
                onOpenChange={setShowDigitalServicesDialog}
              />
            </Suspense>
          )}
        </div>
      );
    }

    return (
      <div className="h-full flex-1 w-full flex flex-col animate-fade-in overflow-hidden bg-background overscroll-none">
        <MobilePOSLayout
          productSearchComponent={
              <div className="flex flex-col h-full">
                {isServices && (
                  <div className="p-2 bg-emerald-500/10 border-b border-emerald-500/20 flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-400">Modo Catálogo</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setServicesViewMode('services')}
                      className="h-6 px-2 text-[11px] text-emerald-400 hover:bg-emerald-500/20"
                    >
                      ← Volver a Facturar Servicios
                    </Button>
                  </div>
                )}
                <MobileProductSearch
                  ref={mobileSearchRef}
                  products={products}
                  cart={cartWithOffers}
                  onAddToCart={addToCart}
                  onUpdateQuantity={updateQuantity}
                  onRemoveFromCart={removeFromCart}
                  orderType={posOrderType}
                  onOrderTypeChange={setPosOrderType}
                  onSearchFocus={handleSearchFocus}
                  onRefresh={handleRefreshMobile}
                  isLoading={loadingProducts}
                  menuButton={menuButton}
                  actionButton={actionButtons}
                  gridCols={storeSettings?.pos_layout_grid_cols || 4}
                  viewMode={mobileViewMode}
                  onViewModeChange={handleMobileViewModeChange}
                  onGridColsChange={handleGridColsChangeMobile}
                  mode={storeSettings?.pos_layout_mode || 'catalog'}
                  onLayoutModeChange={handleLayoutModeChangeMobile}
                  companyLogo={companyInfo?.logo}
                  userName={profile?.full_name}
                />
              </div>
            }
          cart={cartWithOffers}
          cartComponent={
            <MobileCartView
              cart={cartWithOffers}
              onUpdateQuantity={updateQuantity}
              onUpdateComment={updateComment}
              onUpdateDiscount={updateDiscount}
              onAddExtra={addExtraToCartItem}
              onRemoveExtra={removeExtraFromCartItem}
              onRemoveFromCart={removeFromCart}
              calculateItemTotal={calculateItemTotal}
              currentOrderInfo={currentOrderInfo}
              onClearOrder={handleClearOrder}
              isInvoiceLimitReached={isInvoiceLimitReached}
              orderType={posOrderType}
              onOrderTypeChange={setPosOrderType}
              onSaveOrder={memoHandleSaveOrder}
              selectedTable={displayTableLabel || effectiveSelectedTable}
              onOpenTableSelector={isServices ? undefined : () => setShowTableSelectorDialog(true)}
              onClearTable={handleClearTable}
              hasExistingOrder={hasExistingOrder}
              isSavingOrder={isSavingOrder}
            />
          }
          paymentComponent={
            <MobilePaymentView
              totals={totals}
              selectedCustomer={selectedCustomer}
              selectedInvoiceType={selectedInvoiceType}
              cartLength={cart.length}
              customers={customers}
              invoiceTypes={invoiceTypes}
              globalDiscount={globalDiscount}
              onCustomerChange={setSelectedCustomer}
              onInvoiceTypeChange={setSelectedInvoiceType}
              onDiscountChange={setGlobalDiscount}
              onCheckout={handleCheckout}
              isInvoiceLimitReached={isInvoiceLimitReached}
              isElectronic={isElectronicActive}
              hasActiveSession={!!activeSession}
              onOpenRegister={handleOpenRegister}
              isWaiter={isWaiter}
              onSaveOrder={memoHandleSaveOrder}
              selectedTable={displayTableLabel || effectiveSelectedTable}
              applyLegalTip={!isServices && applyLegalTip}
              onToggleLegalTip={setApplyLegalTip}
            />
          }
          cartTotal={totals.total}
          onCheckout={handleCheckout}
          isWaiter={isWaiter}
          selectedTable={displayTableLabel || effectiveSelectedTable}
          onOpenTableSelector={isServices ? undefined : () => setShowTableSelectorDialog(true)}
          onSaveOrder={memoHandleSaveOrder}
          hasExistingOrder={hasExistingOrder}
          isSavingOrder={isSavingOrder}
        />

        {/* Dialogs - shared between mobile and desktop */}
        <PaymentDialog
          isOpen={showPaymentDialog}
          onClose={() => setShowPaymentDialog(false)}
          totals={dialogTotals}
          paymentMethod={paymentMethod}
          amountReceived={amountReceived}
          change={change}
          received={received}
          total={total}
          surchargeAmount={surchargeAmount}
          selectedCustomer={selectedCustomer}
          creditDays={creditDays}
          onPaymentMethodChange={handlePaymentMethodChange}
          onAmountReceivedChange={setAmountReceived}
          onCreditDaysChange={setCreditDays}
          onProcessPayment={processPayment}
          isProcessing={createSale.isPending}
          availableMethods={storeSettings?.payment_methods}
          webOrderNotes={currentOrderInfo?.notes}
          customers={customers}
          onCustomerChange={setSelectedCustomer}
          requiresCustomer={requiresCustomer}
          selectedInvoiceType={selectedInvoiceType}
          onInvoiceTypeChange={setSelectedInvoiceType}
          invoiceTypes={invoiceTypes}
          applyLegalTip={!isServices && applyLegalTip}
          onToggleLegalTip={setApplyLegalTip}
        />

        {saleData && (
          <Suspense fallback={null}>
            <PrintOptionsDialog
              isOpen={showPrintOptionsDialog}
              onClose={() => {
                setShowPrintOptionsDialog(false);
                setSaleData(null);
              }}
              saleData={saleData}
            />
          </Suspense>
        )}

        <CustomerDisplayDialog
          isOpen={showCustomerDisplayDialog}
          onClose={() => setShowCustomerDisplayDialog(false)}
          storeId={(storeId && storeId !== '00000000-0000-0000-0000-000000000000') ? storeId : (profile?.store_id && profile.store_id !== '00000000-0000-0000-0000-000000000000' ? profile.store_id : (storeSettings as any)?.store_id || 'default')}
          storeName={storeSettings?.name || companyInfo?.name || 'Supermercado'}
          storeLogo={(storeSettings as any)?.logo_url || companyInfo?.logo}
        />

        {showWebSalesDialog && (
          <Suspense fallback={null}>
            <WebSalesDialog
              isOpen={showWebSalesDialog}
              onClose={() => setShowWebSalesDialog(false)}
              onLoadToCart={handleLoadWebOrder}
              currentLoadedOrderId={currentWebOrderId}
            />
          </Suspense>
        )}

        {showOpenAccountsDialog && (
          <Suspense fallback={null}>
            <OpenAccountsDialog
              isOpen={showOpenAccountsDialog}
              initialTab={openAccountsInitialTab}
              onClose={() => setShowOpenAccountsDialog(false)}
              onLoadToCart={handleLoadWebOrder}
              currentLoadedOrderId={cart.length > 0 ? currentWebOrderId : null}
              onSelectTable={(tbl) => handleSelectTableWithPerson(tbl)}
            />
          </Suspense>
        )}

        {showPendingInvoicesDialog && (
          <Suspense fallback={null}>
            <PendingInvoicesDialog
              isOpen={showPendingInvoicesDialog}
              onClose={() => setShowPendingInvoicesDialog(false)}
              storeId={storeId || store?.id}
              onSelectSaleForPrint={(sale) => {
                setSaleData(sale);
                setShowPendingInvoicesDialog(false);
                setShowPrintOptionsDialog(true);
              }}
            />
          </Suspense>
        )}

        {showSaveOrderDialog && (
          <Suspense fallback={null}>
            <SaveOrderDialog
              isOpen={showSaveOrderDialog}
              onClose={() => setShowSaveOrderDialog(false)}
              cart={cart}
              orderSource={currentOrderSource}
              initialCustomerName={currentOrderInfo?.customerName || ''}
              initialNotes={(currentOrderInfo?.notes || '').replace(/\[COMER AQUÍ\]/g, '').replace(/\[PARA LLEVAR\]/g, '').trim()}
              initialTable={effectiveSelectedTable}
              onTableSelected={(tbl) => handleSelectTableWithPerson(tbl)}
              existingOrderId={currentWebOrderId}
              existingOrderNumber={currentOrderInfo?.orderNumber}
              posOrderType={posOrderType}
              customers={customers}
              initialCustomerId={selectedCustomer}
              onSaved={() => {
                setCart([]);
                setGlobalDiscount({ value: 0, type: 'percentage' });
                setCurrentOrderInfo(null);
                setCurrentOrderSource('pos');
                setCurrentWebOrderId(null);
                setSelectedTable(null);
              }}
            />
          </Suspense>
        )}

        {showTableSelectorDialog && (
          <Suspense fallback={null}>
            <TableSelectorDialog
              isOpen={showTableSelectorDialog}
              onClose={() => setShowTableSelectorDialog(false)}
              selectedTable={effectiveSelectedTable}
              initialPersonName={currentPersonOnTable}
              onSelectTable={handleSelectTableWithPerson}
              onClearTable={handleClearTable}
              onLoadTableOrder={(orderId) => {
                const target = openOrdersForTables.find((o: any) => o.id === orderId);
                if (target) {
                  handleGoToPOSFromCloseDay(target.id, target.customer_name, target.order_number);
                }
              }}
              occupiedTables={occupiedTablesList}
            />
          </Suspense>
        )}

        {showDailySalesDialog && (
          <Suspense fallback={null}>
            <DailySalesDialog
              isOpen={showDailySalesDialog}
              onClose={() => setShowDailySalesDialog(false)}
            />
          </Suspense>
        )}

        {showRefundDialog && (
          <Suspense fallback={null}>
            <RefundDialog
              isOpen={showRefundDialog}
              onClose={() => setShowRefundDialog(false)}
            />
          </Suspense>
        )}

        {showCashMovementsDialog && (
          <Suspense fallback={null}>
            <CashMovementsDialog
              isOpen={showCashMovementsDialog}
              onClose={() => setShowCashMovementsDialog(false)}
            />
          </Suspense>
        )}

        {showCloseDayDialog && (
          <Suspense fallback={null}>
            <CloseDayDialog
              isOpen={showCloseDayDialog}
              onClose={() => setShowCloseDayDialog(false)}
              onGoToPOS={handleGoToPOSFromCloseDay}
            />
          </Suspense>
        )}

        {showDigitalServicesDialog && (
          <Suspense fallback={null}>
            <DigitalServicesPOSDialog
              open={showDigitalServicesDialog}
              onOpenChange={setShowDigitalServicesDialog}
            />
          </Suspense>
        )}

        {/* Diálogo de selección de cliente para cobros de deuda */}
        <Dialog open={showDebtSelectDialog} onOpenChange={setShowDebtSelectDialog}>
          <DialogContent
            className="max-w-[95vw] sm:max-w-md w-full p-0 overflow-hidden bg-background border-border rounded-[2rem] shadow-lg"
            centerOnMobile={true}
          >
            <div className="p-6 border-b border-border bg-transparent flex items-center justify-between">
              <DialogHeader className="space-y-0.5">
                <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
                  <Users className="h-5 w-5 text-emerald-500" />
                  Seleccionar Cliente
                </DialogTitle>
                <DialogDescription className="text-muted-foreground text-[10px] font-bold uppercase tracking-wider">
                  Buscar cliente para cobro de deuda
                </DialogDescription>
              </DialogHeader>
            </div>
            <div className="p-4">
              <Command className="bg-transparent border-none [&_[cmdk-input-wrapper]]:border-border [&_[cmdk-input-wrapper]]:bg-muted [&_[cmdk-input-wrapper]]:rounded-xl [&_[cmdk-input-wrapper]]:px-4 [&_[cmdk-input-wrapper]]:h-12 [&_[cmdk-input-wrapper]_svg]:text-emerald-500 [&_[cmdk-input-wrapper]_svg]:h-4 [&_[cmdk-input-wrapper]_svg]:w-4">
                <CommandInput
                  placeholder="Buscar por nombre, cédula o código..."
                  className="h-12 bg-transparent text-foreground placeholder:text-muted-foreground border-none outline-none focus:ring-0 text-sm"
                />
                <CommandList className="max-h-[350px] overflow-y-auto no-scrollbar mt-3 pr-1">
                  <CommandEmpty className="py-8 text-center text-muted-foreground text-sm">No se encontraron clientes.</CommandEmpty>
                  <CommandGroup heading="Clientes con Deuda" className="[&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-black [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:text-red-500/80 [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                    {customers.filter(c => (customerBalances[c.id] || 0) > 0).map(customer => (
                      <CommandItem
                        key={customer.id}
                        value={`${customer.name} ${customer.rnc || ''} ${customer.phone || ''} ${customer.validation_code || ''} ${customer.id}`}
                        onSelect={() => {
                          setSelectedCustomerForDebt(customer);
                          setShowDebtSelectDialog(false);
                        }}
                        className="flex justify-between items-center cursor-pointer p-3 my-1 rounded-xl transition-all duration-200 border border-transparent hover:bg-muted hover:border-border text-foreground data-[selected='true']:bg-emerald-600/10 data-[selected='true']:text-emerald-400 data-[selected='true']:border-emerald-500/20"
                      >
                        <div className="flex flex-col">
                          <span className="font-bold text-sm text-foreground">{customer.name}</span>
                          <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5 items-center">
                            <span className="text-xs text-muted-foreground">{customer.phone || 'Sin teléfono'}</span>
                            {(customer.rnc || customer.validation_code) && (
                              <span className="text-[9px] text-muted-foreground font-bold bg-muted px-1.5 py-0.5 rounded border border-border">
                                {customer.rnc ? `ID: ${customer.rnc}` : ''}
                                {customer.rnc && customer.validation_code ? ' | ' : ''}
                                {customer.validation_code ? `Cód: ${customer.validation_code}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-black text-sm text-red-500">${(customerBalances[customer.id] || 0).toLocaleString()}</span>
                          <span className="text-[8px] font-black text-red-500 bg-red-500/10 border border-red-500/20 px-1 rounded">DEUDA</span>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                  <CommandGroup heading="Otros Clientes" className="[&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-black [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                    {customers.filter(c => !(customerBalances[c.id] || 0)).map(customer => (
                      <CommandItem
                        key={customer.id}
                        value={`${customer.name} ${customer.rnc || ''} ${customer.phone || ''} ${customer.validation_code || ''} ${customer.id}`}
                        onSelect={() => {
                          setSelectedCustomerForDebt(customer);
                          setShowDebtSelectDialog(false);
                        }}
                        className="flex justify-between items-center cursor-pointer p-3 my-1 rounded-xl transition-all duration-200 border border-transparent hover:bg-muted hover:border-border text-foreground data-[selected='true']:bg-emerald-600/10 data-[selected='true']:text-emerald-400 data-[selected='true']:border-emerald-500/20"
                      >
                        <div className="flex flex-col">
                          <span className="font-bold text-sm text-foreground">{customer.name}</span>
                          <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5 items-center">
                            <span className="text-xs text-muted-foreground">{customer.phone || 'Sin teléfono'}</span>
                            {(customer.rnc || customer.validation_code) && (
                              <span className="text-[9px] text-muted-foreground font-bold bg-muted px-1.5 py-0.5 rounded border border-border">
                                {customer.rnc ? `ID: ${customer.rnc}` : ''}
                                {customer.rnc && customer.validation_code ? ' | ' : ''}
                                {customer.validation_code ? `Cód: ${customer.validation_code}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="text-[8px] font-black text-muted-foreground bg-muted px-1.5 py-0.5 rounded border border-border">SIN DEUDA</span>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          </DialogContent>
        </Dialog>

        {selectedCustomerForDebt && (
          <Suspense fallback={null}>
            <CustomerCreditDialog
              customer={selectedCustomerForDebt}
              open={!!selectedCustomerForDebt}
              onOpenChange={(open) => !open && setSelectedCustomerForDebt(null)}
            />
          </Suspense>
        )}

        <OpenRegisterDialog
          isOpen={!isWaiter && !activeSession && !isLoadingSession && !userClosedRegisterDialog}
          onOpenChange={(open) => {
            if (!open) {
              setUserClosedRegisterDialog(true);
            }
          }}
        />

        {showServiceInvoiceDialog && (
          <GenerateServiceInvoiceDialog
            isOpen={showServiceInvoiceDialog}
            onClose={() => setShowServiceInvoiceDialog(false)}
            customers={customers}
            invoiceTypes={invoiceTypes}
            onLoadToCart={handleLoadServicesToCart}
            onDirectEmit={handleDirectEmitServiceInvoice}
            isElectronic={isElectronicActive}
            isEmitting={isEmittingServiceInvoice}
            currencySymbol={storeSettings?.currency === 'USD' ? 'US$' : 'RD$'}
            defaultTaxRate={storeSettings?.default_tax_rate || 18}
          />
        )}
      </div>
    );
  }

  // Desktop Layout
  const isClassicLayout = storeSettings?.pos_layout_mode === undefined 
    ? true 
    : storeSettings.pos_layout_mode === 'classic';

  return (
    <SimpleErrorBoundary>
      <div className="h-full flex-1 w-full flex flex-col animate-fade-in overflow-hidden bg-background pt-[max(0.25rem,env(safe-area-inset-top))] pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))] pb-[max(0.25rem,env(safe-area-inset-bottom))]">
        <div className={cn(
          "flex-1 flex flex-row min-h-0 overflow-hidden p-1.5 sm:p-2.5 gap-0",
          isDraggingSplitter && "select-none cursor-col-resize"
        )}>

          {isServices && servicesViewMode === 'services' ? (
            /* --- FULL DEDICATED SERVICES WORKSPACE (No empty cart, no duplicated payment summary) --- */
            <div className="flex-1 min-h-0 w-full overflow-hidden rounded-xl border bg-card shadow-sm">
              <ServicePOSWorkspace
                onOpenQuotes={handleShowQuotes}
                quoteCount={liveQuotesCount}
                customers={customers}
                invoiceTypes={invoiceTypes}
                products={products}
                menuButton={menuButton}
                actionButton={actionButtons}
                onDirectEmit={handleDirectEmitServiceInvoice}
                isElectronic={isElectronicActive}
                isEmitting={isEmittingServiceInvoice}
                onOpenPendingInvoices={() => setShowPendingInvoicesDialog(true)}
                pendingInvoicesCount={pendingSalesCount}
                onLoadToCart={handleLoadServicesToCart}
                onSwitchToCatalog={() => setServicesViewMode('catalog')}
                currencySymbol={storeSettings?.currency_symbol || 'RD$'}
                defaultTaxRate={storeSettings?.default_tax_rate ?? 18}
              />
            </div>
          ) : isClassicLayout ? (
            /* --- CLASSIC LAYOUT (Search top-left, Cart bottom-left, Payment right) --- */
            <>
              <div className="flex-1 flex flex-col min-h-0 gap-2 sm:gap-3 overflow-hidden pr-0.5">
                {isServices && (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between gap-3 flex-wrap animate-in fade-in duration-200">
                    <div className="flex items-center gap-2.5">
                      <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400">
                        <Briefcase className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-emerald-300">Modo Catálogo de Productos</p>
                        <p className="text-[11px] text-muted-foreground">Estás viendo el catálogo físico en lugar del facturador de servicios.</p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => setServicesViewMode('services')}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs h-8 px-3.5 rounded-lg gap-2 shadow-sm shadow-emerald-600/20"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Facturar Servicios
                    </Button>
                  </div>
                )}
                <div className="flex-shrink-0 z-20 relative">
                  <ProductSearchList
                    ref={searchInputRef}
                    products={products}
                    onAddToCart={addToCart}
                    onSearchFocus={handleSearchFocus}
                    menuButton={menuButton}
                    actionButton={actionButtons}
                    gridCols={storeSettings?.pos_layout_grid_cols || 4}
                    viewMode={storeSettings?.pos_view_mode || 'list'}
                    onViewModeChange={handleViewModeChange}
                    onGridColsChange={handleGridColsChange}
                    mode="classic"
                    onLayoutModeChange={handleLayoutModeChange}
                    onRefresh={handleRefreshProducts}
                    recipeAvailability={recipeAvailability}
                    isLoading={loadingProducts}
                    userName={profile?.full_name}
                  />
                  {products.length === 0 && !loadingProducts && (
                    <div className="mt-2 p-3 bg-muted/40 border rounded-xl text-xs flex items-center justify-between flex-wrap gap-2">
                      <span className="text-muted-foreground font-medium">No hay productos disponibles en el catálogo.</span>
                      <div className="flex gap-2">
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="h-7 text-[11px]"
                          onClick={() => refreshMasterData()}
                        >
                          <RefreshCcw className="w-3 h-3 mr-1" />
                          Recargar Catálogo
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                <div id="pos-cart-area" className="flex-1 min-h-[90px] sm:min-h-[120px] md:min-h-[160px] overflow-hidden rounded-xl border bg-card shadow-sm z-10">
                  <CartSummary
                    cart={cartWithOffers}
                    onUpdateQuantity={updateQuantity}
                    onUpdateComment={updateComment}
                    onUpdateDiscount={updateDiscount}
                    onAddExtra={addExtraToCartItem}
                    onRemoveExtra={removeExtraFromCartItem}
                    onRemoveFromCart={removeFromCart}
                    calculateItemTotal={calculateItemTotal}
                    currentOrderInfo={currentOrderInfo}
                    onClearOrder={handleClearOrder}
                    orderType={posOrderType}
                    onOrderTypeChange={setPosOrderType}
                    cartTotal={parseFloat(totals.total) || 0}
                    selectedTable={displayTableLabel || effectiveSelectedTable}
                    onOpenTableSelector={isServices ? undefined : () => setShowTableSelectorDialog(true)}
                    onClearTable={handleClearTable}
                    onSaveOrder={memoHandleSaveOrder}
                  />
                </div>
              </div>

              {/* Divisor arrastrable interactivo */}
              <POSResizableSplitter
                onResize={handleSplitterResize}
                onReset={handleSplitterReset}
                isDragging={isDraggingSplitter}
                setIsDragging={setIsDraggingSplitter}
              />

              {/* Right Panel: Payment Only */}
              <div 
                id="pos-payment-area" 
                style={{ width: `${rightPanelWidth}px` }} 
                className="flex-shrink-0 min-w-[240px] max-w-[85vw] min-h-0 flex flex-col overflow-y-auto pl-1"
              >
                <PaymentSummary
                  totals={totals}
                  selectedCustomer={selectedCustomer}
                  selectedInvoiceType={selectedInvoiceType}
                  cartLength={cart.length}
                  customers={customers}
                  invoiceTypes={invoiceTypes}
                  globalDiscount={globalDiscount}
                  onCustomerChange={setSelectedCustomer}
                  onInvoiceTypeChange={setSelectedInvoiceType}
                  onDiscountChange={setGlobalDiscount}
                  onCheckout={handleCheckout}
                  isInvoiceLimitReached={isInvoiceLimitReached}
                  onLoyaltyCustomerFound={handleLoyaltyCustomerFound}
                  onLoyaltyPointsBalance={handleLoyaltyPointsBalance}
                  onLoyaltyPointsRedeemed={handleLoyaltyPointsRedeemed}
                  onLoyaltyClearRedemption={handleLoyaltyClearRedemption}
                  loyaltyRedeemedPoints={loyaltyRedeemedPoints}
                  isClassicMode={isClassicLayout}
                  isElectronic={isElectronicActive}
                  hasActiveSession={!!activeSession}
                  onOpenRegister={handleOpenRegister}
                  isWaiter={isWaiter}
                  onSaveOrder={memoHandleSaveOrder}
                  selectedTable={displayTableLabel || effectiveSelectedTable}
                  applyLegalTip={!isServices && applyLegalTip}
                  onToggleLegalTip={setApplyLegalTip}
                />
              </div>
            </>
          ) : (
            /* --- CATALOG LAYOUT (Products Left, Cart+Payment Right) --- */
            <>
              {/* Panel principal - Catálogo de productos */}
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden rounded-xl border bg-card shadow-sm pr-0">
                {isServices && (
                  <div className="m-2 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between gap-3 flex-wrap animate-in fade-in duration-200">
                    <div className="flex items-center gap-2.5">
                      <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400">
                        <Briefcase className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-emerald-300">Modo Catálogo de Productos</p>
                        <p className="text-[11px] text-muted-foreground">Estás viendo el catálogo físico en lugar del facturador de servicios.</p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => setServicesViewMode('services')}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs h-8 px-3.5 rounded-lg gap-2 shadow-sm shadow-emerald-600/20"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Facturar Servicios
                    </Button>
                  </div>
                )}
                <ProductSearchList
                  ref={searchInputRef}
                  products={products}
                  onAddToCart={addToCart}
                  menuButton={menuButton}
                  actionButton={actionButtons}
                  gridCols={storeSettings?.pos_layout_grid_cols || 4}
                  viewMode={storeSettings?.pos_view_mode || 'grid'}
                  onViewModeChange={handleViewModeChange}
                  onGridColsChange={handleGridColsChange}
                  mode="catalog"
                  onLayoutModeChange={handleLayoutModeChange}
                  isLoading={loadingProducts}
                  recipeAvailability={recipeAvailability}
                  userName={profile?.full_name}
                />
                {products.length === 0 && !loadingProducts && (
                  <div className="m-2 p-3 bg-muted/40 border rounded-xl text-xs flex items-center justify-between flex-wrap gap-2">
                    <span className="text-muted-foreground font-medium">No hay productos disponibles en el catálogo.</span>
                    <div className="flex gap-2">
                      <Button 
                        size="sm" 
                        variant="outline" 
                        className="h-7 text-[11px]"
                        onClick={() => refreshMasterData()}
                      >
                        <RefreshCcw className="w-3 h-3 mr-1" />
                        Recargar Catálogo
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Divisor arrastrable interactivo */}
              <POSResizableSplitter
                onResize={handleSplitterResize}
                onReset={handleSplitterReset}
                isDragging={isDraggingSplitter}
                setIsDragging={setIsDraggingSplitter}
              />

              {/* Panel derecho - Carrito y Totales */}
              <div 
                id="pos-right-sidebar"
                style={{ width: `${rightPanelWidth}px` }} 
                className="flex flex-col gap-1.5 flex-shrink-0 min-w-[240px] max-w-[85vw] min-h-0 overflow-hidden pl-1"
              >
                {/* Carrito */}
                <div id="pos-cart-area" className="flex-1 min-h-[60px] overflow-hidden rounded-xl shadow-sm border bg-card flex flex-col">
                  <CartSummary
                    cart={cartWithOffers}
                    onUpdateQuantity={updateQuantity}
                    onUpdateComment={updateComment}
                    onUpdateDiscount={updateDiscount}
                    onAddExtra={addExtraToCartItem}
                    onRemoveExtra={removeExtraFromCartItem}
                    onRemoveFromCart={removeFromCart}
                    calculateItemTotal={calculateItemTotal}
                    currentOrderInfo={currentOrderInfo}
                    onClearOrder={handleClearOrder}
                    orderType={posOrderType}
                    onOrderTypeChange={setPosOrderType}
                    cartTotal={parseFloat(totals.total) || 0}
                    selectedTable={displayTableLabel || effectiveSelectedTable}
                    onOpenTableSelector={isServices ? undefined : () => setShowTableSelectorDialog(true)}
                    onClearTable={handleClearTable}
                    onSaveOrder={memoHandleSaveOrder}
                  />
                </div>

                {/* Resumen de Pago */}
                <div id="pos-payment-area" className="flex-shrink-0">
                  <PaymentSummary
                    totals={totals}
                    selectedCustomer={selectedCustomer}
                    selectedInvoiceType={selectedInvoiceType}
                    cartLength={cart.length}
                    customers={customers}
                    invoiceTypes={invoiceTypes}
                    globalDiscount={globalDiscount}
                    onCustomerChange={setSelectedCustomer}
                    onInvoiceTypeChange={setSelectedInvoiceType}
                    onDiscountChange={setGlobalDiscount}
                    onCheckout={handleCheckout}
                    isInvoiceLimitReached={isInvoiceLimitReached}
                    onLoyaltyCustomerFound={handleLoyaltyCustomerFound}
                    onLoyaltyPointsBalance={handleLoyaltyPointsBalance}
                    onLoyaltyPointsRedeemed={handleLoyaltyPointsRedeemed}
                    onLoyaltyClearRedemption={handleLoyaltyClearRedemption}
                    loyaltyRedeemedPoints={loyaltyRedeemedPoints}
                    isClassicMode={isClassicLayout}
                    isElectronic={isElectronicActive}
                    hasActiveSession={!!activeSession}
                    onOpenRegister={handleOpenRegister}
                    isWaiter={isWaiter}
                    onSaveOrder={memoHandleSaveOrder}
                    selectedTable={displayTableLabel || effectiveSelectedTable}
                    applyLegalTip={!isServices && applyLegalTip}
                    onToggleLegalTip={setApplyLegalTip}
                  />
                </div>
              </div>
            </>
          )}
        </div>

        <PaymentDialog
          isOpen={showPaymentDialog}
          onClose={() => setShowPaymentDialog(false)}
          totals={dialogTotals}
          paymentMethod={paymentMethod}
          amountReceived={amountReceived}
          change={change}
          received={received}
          total={total}
          surchargeAmount={surchargeAmount}
          selectedCustomer={selectedCustomer}
          creditDays={creditDays}
          onPaymentMethodChange={handlePaymentMethodChange}
          onAmountReceivedChange={setAmountReceived}
          onCreditDaysChange={setCreditDays}
          onProcessPayment={processPayment}
          isProcessing={createSale.isPending}
          availableMethods={storeSettings?.payment_methods}
          customers={customers}
          onCustomerChange={setSelectedCustomer}
          requiresCustomer={requiresCustomer}
          selectedInvoiceType={selectedInvoiceType}
          onInvoiceTypeChange={setSelectedInvoiceType}
          invoiceTypes={invoiceTypes}
          applyLegalTip={!isServices && applyLegalTip}
          onToggleLegalTip={setApplyLegalTip}
        />

        {
          saleData && (
            <Suspense fallback={null}>
              <PrintOptionsDialog
                isOpen={showPrintOptionsDialog}
                onClose={() => {
                  setShowPrintOptionsDialog(false);
                  setSaleData(null);
                }}
                saleData={saleData}
              />
            </Suspense>
          )
        }

        <CustomerDisplayDialog
          isOpen={showCustomerDisplayDialog}
          onClose={() => setShowCustomerDisplayDialog(false)}
          storeId={(storeId && storeId !== '00000000-0000-0000-0000-000000000000') ? storeId : (profile?.store_id && profile.store_id !== '00000000-0000-0000-0000-000000000000' ? profile.store_id : (storeSettings as any)?.store_id || 'default')}
          storeName={storeSettings?.name || companyInfo?.name || 'Supermercado'}
          storeLogo={(storeSettings as any)?.logo_url || companyInfo?.logo}
        />

        {showWebSalesDialog && (
          <Suspense fallback={null}>
            <WebSalesDialog
              isOpen={showWebSalesDialog}
              onClose={() => setShowWebSalesDialog(false)}
              onLoadToCart={handleLoadWebOrder}
            />
          </Suspense>
        )}

        {showOpenAccountsDialog && (
          <Suspense fallback={null}>
            <OpenAccountsDialog
              isOpen={showOpenAccountsDialog}
              onClose={() => setShowOpenAccountsDialog(false)}
              onLoadToCart={handleLoadWebOrder}
              onSelectTable={(tbl) => handleSelectTableWithPerson(tbl)}
            />
          </Suspense>
        )}

        {showPendingInvoicesDialog && (
          <Suspense fallback={null}>
            <PendingInvoicesDialog
              isOpen={showPendingInvoicesDialog}
              onClose={() => setShowPendingInvoicesDialog(false)}
              storeId={storeId || store?.id}
              onSelectSaleForPrint={(sale) => {
                setSaleData(sale);
                setShowPendingInvoicesDialog(false);
                setShowPrintOptionsDialog(true);
              }}
            />
          </Suspense>
        )}

        {showSaveOrderDialog && (
          <Suspense fallback={null}>
            <SaveOrderDialog
              isOpen={showSaveOrderDialog}
              onClose={() => setShowSaveOrderDialog(false)}
              cart={cart}
              orderSource={currentOrderSource}
              initialCustomerName={currentOrderInfo?.customerName || ''}
              initialNotes={(currentOrderInfo?.notes || '').replace(/\[COMER AQUÍ\]/g, '').replace(/\[PARA LLEVAR\]/g, '').trim()}
              initialTable={effectiveSelectedTable}
              onTableSelected={(tbl) => handleSelectTableWithPerson(tbl)}
              existingOrderId={currentWebOrderId}
              existingOrderNumber={currentOrderInfo?.orderNumber}
              posOrderType={posOrderType}
              customers={customers}
              initialCustomerId={selectedCustomer}
              onSaved={() => {
                setCart([]);
                setGlobalDiscount({ value: 0, type: 'percentage' });
                setCurrentOrderInfo(null);
                setCurrentOrderSource('pos');
                setCurrentWebOrderId(null);
                setSelectedTable(null);
              }}
            />
          </Suspense>
        )}

        {showTableSelectorDialog && (
          <Suspense fallback={null}>
            <TableSelectorDialog
              isOpen={showTableSelectorDialog}
              onClose={() => setShowTableSelectorDialog(false)}
              selectedTable={effectiveSelectedTable}
              initialPersonName={currentPersonOnTable}
              onSelectTable={handleSelectTableWithPerson}
              onClearTable={handleClearTable}
              onLoadTableOrder={(orderId) => {
                const target = openOrdersForTables.find((o: any) => o.id === orderId);
                if (target) {
                  handleGoToPOSFromCloseDay(target.id, target.customer_name, target.order_number);
                }
              }}
              occupiedTables={occupiedTablesList}
            />
          </Suspense>
        )}

        {showDailySalesDialog && (
          <Suspense fallback={null}>
            <DailySalesDialog
              isOpen={showDailySalesDialog}
              onClose={() => setShowDailySalesDialog(false)}
            />
          </Suspense>
        )}

        {showRefundDialog && (
          <Suspense fallback={null}>
            <RefundDialog
              isOpen={showRefundDialog}
              onClose={() => setShowRefundDialog(false)}
            />
          </Suspense>
        )}

        {showCashMovementsDialog && (
          <Suspense fallback={null}>
            <CashMovementsDialog
              isOpen={showCashMovementsDialog}
              onClose={() => setShowCashMovementsDialog(false)}
            />
          </Suspense>
        )}

        {showCloseDayDialog && (
          <Suspense fallback={null}>
            <CloseDayDialog
              isOpen={showCloseDayDialog}
              onClose={() => setShowCloseDayDialog(false)}
              onGoToPOS={handleGoToPOSFromCloseDay}
            />
          </Suspense>
        )}

        {showDigitalServicesDialog && (
          <Suspense fallback={null}>
            <DigitalServicesPOSDialog
              open={showDigitalServicesDialog}
              onOpenChange={setShowDigitalServicesDialog}
            />
          </Suspense>
        )}

        {/* --- DEBT COLLECTION DIALOGS --- */}
        <Dialog open={showDebtSelectDialog} onOpenChange={setShowDebtSelectDialog}>
          <DialogContent
            className="max-w-[95vw] sm:max-w-md w-full p-0 overflow-hidden bg-background border-border rounded-[2rem] shadow-lg"
            centerOnMobile={true}
          >
            <div className="p-6 border-b border-border bg-transparent flex items-center justify-between">
              <DialogHeader className="space-y-0.5">
                <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
                  <Users className="h-5 w-5 text-emerald-500" />
                  Seleccionar Cliente
                </DialogTitle>
                <DialogDescription className="text-muted-foreground text-[10px] font-bold uppercase tracking-wider">
                  Buscar cliente para cobro de deuda
                </DialogDescription>
              </DialogHeader>
            </div>
            <div className="p-4">
              <Command className="bg-transparent border-none [&_[cmdk-input-wrapper]]:border-border [&_[cmdk-input-wrapper]]:bg-muted [&_[cmdk-input-wrapper]]:rounded-xl [&_[cmdk-input-wrapper]]:px-4 [&_[cmdk-input-wrapper]]:h-12 [&_[cmdk-input-wrapper]_svg]:text-emerald-500 [&_[cmdk-input-wrapper]_svg]:h-4 [&_[cmdk-input-wrapper]_svg]:w-4">
                <CommandInput
                  placeholder="Buscar por nombre, cédula o código..."
                  className="h-12 bg-transparent text-foreground placeholder:text-muted-foreground border-none outline-none focus:ring-0 text-sm"
                />
                <CommandList className="max-h-[350px] overflow-y-auto no-scrollbar mt-3 pr-1">
                  <CommandEmpty className="py-8 text-center text-muted-foreground text-sm">No se encontraron clientes.</CommandEmpty>
                  <CommandGroup heading="Clientes con Deuda" className="[&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-black [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:text-red-500/80 [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                    {customers.filter(c => (customerBalances[c.id] || 0) > 0).map(customer => (
                      <CommandItem
                        key={customer.id}
                        value={`${customer.name} ${customer.rnc || ''} ${customer.phone || ''} ${customer.validation_code || ''} ${customer.id}`}
                        onSelect={() => {
                          setSelectedCustomerForDebt(customer);
                          setShowDebtSelectDialog(false);
                        }}
                        className="flex justify-between items-center cursor-pointer p-3 my-1 rounded-xl transition-all duration-200 border border-transparent hover:bg-muted hover:border-border text-foreground data-[selected='true']:bg-emerald-600/10 data-[selected='true']:text-emerald-400 data-[selected='true']:border-emerald-500/20"
                      >
                        <div className="flex flex-col">
                          <span className="font-bold text-sm text-foreground">{customer.name}</span>
                          <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5 items-center">
                            <span className="text-xs text-muted-foreground">{customer.phone || 'Sin teléfono'}</span>
                            {(customer.rnc || customer.validation_code) && (
                              <span className="text-[9px] text-muted-foreground font-bold bg-muted px-1.5 py-0.5 rounded border border-border">
                                {customer.rnc ? `ID: ${customer.rnc}` : ''}
                                {customer.rnc && customer.validation_code ? ' | ' : ''}
                                {customer.validation_code ? `Cód: ${customer.validation_code}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-black text-sm text-red-500">${(customerBalances[customer.id] || 0).toLocaleString()}</span>
                          <span className="text-[8px] font-black text-red-500 bg-red-500/10 border border-red-500/20 px-1 rounded">DEUDA</span>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                  <CommandGroup heading="Otros Clientes" className="[&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-black [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                    {customers.filter(c => !(customerBalances[c.id] || 0)).map(customer => (
                      <CommandItem
                        key={customer.id}
                        value={`${customer.name} ${customer.rnc || ''} ${customer.phone || ''} ${customer.validation_code || ''} ${customer.id}`}
                        onSelect={() => {
                          setSelectedCustomerForDebt(customer);
                          setShowDebtSelectDialog(false);
                        }}
                        className="flex justify-between items-center cursor-pointer p-3 my-1 rounded-xl transition-all duration-200 border border-transparent hover:bg-muted hover:border-border text-foreground data-[selected='true']:bg-emerald-600/10 data-[selected='true']:text-emerald-400 data-[selected='true']:border-emerald-500/20"
                      >
                        <div className="flex flex-col">
                          <span className="font-bold text-sm text-foreground">{customer.name}</span>
                          <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5 items-center">
                            <span className="text-xs text-muted-foreground">{customer.phone || 'Sin teléfono'}</span>
                            {(customer.rnc || customer.validation_code) && (
                              <span className="text-[9px] text-muted-foreground font-bold bg-muted px-1.5 py-0.5 rounded border border-border">
                                {customer.rnc ? `ID: ${customer.rnc}` : ''}
                                {customer.rnc && customer.validation_code ? ' | ' : ''}
                                {customer.validation_code ? `Cód: ${customer.validation_code}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="text-[8px] font-black text-muted-foreground bg-muted px-1.5 py-0.5 rounded border border-border">SIN DEUDA</span>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          </DialogContent>
        </Dialog>

        {selectedCustomerForDebt && (
          <Suspense fallback={null}>
            <CustomerCreditDialog
              customer={selectedCustomerForDebt}
              open={!!selectedCustomerForDebt}
              onOpenChange={(open) => !open && setSelectedCustomerForDebt(null)}
            />
          </Suspense>
        )}

        <OpenRegisterDialog
          isOpen={!isWaiter && (((!activeSession && !isLoadingSession && !userClosedRegisterDialog) || showOpenRegisterDialog))}
          onOpenChange={(open) => {
            if (!open) {
              setUserClosedRegisterDialog(true);
              setShowOpenRegisterDialog(false);
            }
          }}
        />

        <LimitReachedDialog
          isOpen={showLimitDialog}
          onClose={() => setShowLimitDialog(false)}
          title="Límite de Facturas Alcanzado"
          description="Has llegado al máximo de facturas permitidas en tu plan este mes. Para seguir facturando, necesitas un plan superior."
          limitType="invoices"
        />

        {/* ── NO PHONE WARNING DIALOG ── */}
        <Dialog open={showNoPhoneDialog} onOpenChange={(open) => { if (!open) setShowNoPhoneDialog(false); }}>
          <DialogContent className="max-w-sm rounded-2xl border border-border bg-card shadow-2xl p-5 gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                <AlertCircle className="w-4 h-4 text-primary" />
              </div>
              <div className="space-y-1 min-w-0 flex-1">
                <DialogTitle className="text-sm font-bold text-foreground leading-tight">
                  Teléfono de contacto faltante
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
                  <strong className="text-foreground font-semibold">{noPhoneCustomer?.name}</strong> no tiene un número registrado. ¿Deseas agregarlo ahora?
                </DialogDescription>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="tel"
                  placeholder="Ej: 809-555-0000"
                  value={quickPhoneInput}
                  onChange={(e) => setQuickPhoneInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && quickPhoneInput.trim() && (async () => {
                    if (!noPhoneCustomer || !quickPhoneInput.trim()) return;
                    setIsSavingPhone(true);
                    try {
                      await updateCustomerMutation.mutateAsync({ id: noPhoneCustomer.id, phone: quickPhoneInput.trim() } as any);
                      toast({ title: 'Teléfono guardado', description: `Número agregado para ${noPhoneCustomer.name}.` });
                      setShowNoPhoneDialog(false);
                    } catch (e) {
                      toast({ title: 'Error', description: 'No se pudo guardar el teléfono.', variant: 'destructive' });
                    } finally { setIsSavingPhone(false); }
                  })()}
                  className="flex-1 h-9 px-3 rounded-lg bg-background border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                  autoFocus
                />
                <Button
                  size="sm"
                  disabled={!quickPhoneInput.trim() || isSavingPhone}
                  className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs shrink-0 shadow-sm"
                  onClick={async () => {
                    if (!noPhoneCustomer || !quickPhoneInput.trim()) return;
                    setIsSavingPhone(true);
                    try {
                      await updateCustomerMutation.mutateAsync({ id: noPhoneCustomer.id, phone: quickPhoneInput.trim() } as any);
                      toast({ title: 'Teléfono guardado', description: `Número agregado para ${noPhoneCustomer.name}.` });
                      setShowNoPhoneDialog(false);
                    } catch (e) {
                      toast({ title: 'Error', description: 'No se pudo guardar el teléfono.', variant: 'destructive' });
                    } finally { setIsSavingPhone(false); }
                  }}
                >
                  {isSavingPhone ? 'Guardando...' : 'Guardar'}
                </Button>
              </div>

              <div className="flex justify-end pt-0.5">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs text-muted-foreground hover:text-foreground h-7 px-2 font-medium"
                  onClick={() => setShowNoPhoneDialog(false)}
                >
                  Omitir por ahora
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {showServiceInvoiceDialog && (
          <GenerateServiceInvoiceDialog
            isOpen={showServiceInvoiceDialog}
            onClose={() => setShowServiceInvoiceDialog(false)}
            customers={customers}
            invoiceTypes={invoiceTypes}
            onLoadToCart={handleLoadServicesToCart}
            onDirectEmit={handleDirectEmitServiceInvoice}
            isElectronic={isElectronicActive}
            isEmitting={isEmittingServiceInvoice}
            currencySymbol={storeSettings?.currency === 'USD' ? 'US$' : 'RD$'}
            defaultTaxRate={storeSettings?.default_tax_rate || 18}
          />
        )}
      </div >
    </SimpleErrorBoundary >
  );
};

// ── MEMOIZED PURE ACTION BUTTONS COMPONENT ──
// Separated from POSContent to avoid re-rendering on every searchTerm/cart change
interface POSActionButtonsProps {
  onOpenQuotes?: () => void;
  quotesCount?: number;
  profileName?: string;
  hasItems: boolean;
  isSavingOrder: boolean;
  currentWebOrderId: string | null;
  webOrdersCount: number;
  isFullscreen: boolean;
  isServices?: boolean;
  onSaveOrder: () => void;
  onOpenAccounts: () => void;
  onShowWebSales: () => void;
  onToggleFullscreen: () => void;
  onGenerateServiceInvoice?: () => void;
  selectedTable?: string | null;
  onOpenTableSelector?: () => void;
  onClearTable?: () => void;
  onOpenPendingInvoices?: () => void;
  pendingInvoicesCount?: number;
  onOpenDigitalServices?: () => void;
  onOpenCustomerDisplay?: () => void;
}

const POSActionButtons = React.memo<POSActionButtonsProps>(function POSActionButtons({
  onOpenQuotes,
  quotesCount,
  profileName,
  hasItems,
  isSavingOrder,
  currentWebOrderId,
  webOrdersCount,
  isFullscreen,
  isServices,
  onSaveOrder,
  onOpenAccounts,
  onShowWebSales,
  onToggleFullscreen,
  onOpenDigitalServices,
  onOpenCustomerDisplay,
  onGenerateServiceInvoice,
  selectedTable,
  onOpenTableSelector,
  onClearTable,
  onOpenPendingInvoices,
  pendingInvoicesCount,
}) {
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {/* Indicador de Mesa Seleccionada */}
      {selectedTable && (
        <div className="flex items-center h-8 pl-2 pr-1 rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400 text-xs font-bold gap-1.5 animate-in fade-in shrink-0">
          <button
            type="button"
            onClick={onOpenTableSelector}
            className="flex items-center gap-1.5 hover:underline focus:outline-none"
            title="Mesa activa - clic para cambiar de mesa"
          >
            <Utensils className="h-3.5 w-3.5 text-amber-500" />
            <span>{selectedTable}</span>
          </button>
          {onClearTable && (
            <button
              type="button"
              onClick={onClearTable}
              className="p-1 rounded hover:bg-amber-500/20 text-muted-foreground hover:text-destructive transition-colors ml-0.5"
              title="Quitar mesa asignada"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {/* Grupo 1: Acciones de venta / pedidos */}
      <div className="flex items-center gap-1 shrink-0">
        {hasItems && (
          <Button
            variant="outline"
            onClick={onSaveOrder}
            size="sm"
            className="h-8 px-2.5 gap-1.5 rounded-xl border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-700 dark:text-emerald-300 shadow-none transition-all animate-in fade-in zoom-in-95 duration-100 shrink-0"
            disabled={isSavingOrder}
            title="Guardar Pedido (F9)"
          >
            <Save className="h-3.5 w-3.5 text-emerald-500" />
            <span className="hidden sm:inline">
              {selectedTable ? `Guardar (${selectedTable})` : (currentWebOrderId ? 'Actualizar' : 'Guardar')}
            </span>
          </Button>
        )}

        {onGenerateServiceInvoice && !isServices && (
          <Button
            variant="outline"
            onClick={onGenerateServiceInvoice}
            size="sm"
            className="h-8 px-2.5 gap-1.5 rounded-xl border-border/60 bg-background hover:bg-muted/70 text-xs font-medium text-foreground shadow-none transition-all shrink-0"
            title="Generar Factura de Servicios (Formato Carta)"
          >
            <FileText className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="hidden lg:inline">Factura</span>
          </Button>
        )}

        <Button
          variant="outline"
          onClick={onOpenAccounts}
          size="sm"
          className="h-8 px-2.5 gap-1.5 rounded-xl border-border/60 bg-background hover:bg-muted/70 text-xs font-medium text-foreground shadow-none transition-all shrink-0"
          title="Ver Cuentas en Espera (F8)"
        >
          <ClipboardList className="h-3.5 w-3.5 text-emerald-500" />
          <span className="hidden sm:inline">Cuentas</span>
        </Button>

        {isServices ? (
          <Button
            variant="outline"
            onClick={onOpenPendingInvoices}
            size="sm"
            className={cn(
              "h-8 px-2.5 gap-1.5 rounded-xl text-xs font-medium shadow-none transition-all cursor-pointer shrink-0",
              pendingInvoicesCount && pendingInvoicesCount > 0
                ? "border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 font-semibold"
                : "border-border/60 bg-background hover:bg-muted/70 text-foreground"
            )}
            title="Ver Facturas Pendientes de Pago"
          >
            <Clock className="h-3.5 w-3.5 text-amber-500" />
            <span className="hidden sm:inline">Pendientes</span>
            {Boolean(pendingInvoicesCount && pendingInvoicesCount > 0) && (
              <span className="bg-amber-500 text-zinc-950 text-[10px] font-black rounded-full h-4 min-w-4 px-1 flex items-center justify-center">
                {pendingInvoicesCount}
              </span>
            )}
          </Button>
        ) : onOpenQuotes ? (
          <Button
            variant="outline"
            onClick={onOpenQuotes}
            size="sm"
            className={cn(
              "h-8 px-2.5 gap-1.5 rounded-xl text-xs font-medium shadow-none transition-all cursor-pointer shrink-0",
              quotesCount && quotesCount > 0
                ? "border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 font-semibold"
                : "border-border/60 bg-background hover:bg-muted/70 text-foreground"
            )}
            title="Ver Cotizaciones guardadas en el POS"
          >
            <FileText className="h-3.5 w-3.5 text-amber-500" />
            <span className="hidden sm:inline">Cotizaciones</span>
            {Boolean(quotesCount && quotesCount > 0) && (
              <span className="bg-amber-500 text-zinc-950 text-[10px] font-black rounded-full h-4 min-w-4 px-1 flex items-center justify-center">
                {quotesCount}
              </span>
            )}
          </Button>
        ) : null}
      </div>

      {/* Separador sutil */}
      <div className="h-4 w-px bg-border/60 mx-0.5 hidden sm:block shrink-0" />

      {/* Grupo 2: Canales y Herramientas */}
      <div className="flex items-center gap-1 shrink-0">
        <Button
          variant="outline"
          onClick={onShowWebSales}
          size="sm"
          className={cn(
            "h-8 px-2.5 gap-1.5 rounded-xl relative text-xs font-medium transition-all shadow-none shrink-0",
            webOrdersCount > 0
              ? "bg-emerald-500 text-zinc-950 font-bold border-emerald-500 hover:bg-emerald-400"
              : "border-border/60 bg-background hover:bg-muted/70 text-foreground"
          )}
          title="Pedidos Web"
        >
          <Store className={cn("h-3.5 w-3.5", webOrdersCount > 0 ? "text-zinc-950" : "text-emerald-500")} />
          <span className="hidden md:inline">Web</span>
          {webOrdersCount > 0 && (
            <span className="bg-destructive text-destructive-foreground text-[9px] font-black rounded-full h-4 min-w-4 px-1 flex items-center justify-center">
              {webOrdersCount > 9 ? '9+' : webOrdersCount}
            </span>
          )}
        </Button>

        {onOpenDigitalServices && (
          <Button
            variant="outline"
            onClick={onOpenDigitalServices}
            size="sm"
            className="h-8 px-2.5 gap-1.5 rounded-xl border-border/60 bg-background hover:bg-muted/70 text-xs font-medium text-foreground shadow-none transition-all cursor-pointer shrink-0"
            title="Venta de Servicios Digitales y Recargas (RecargameYa)"
          >
            <Smartphone className="h-3.5 w-3.5 text-emerald-500" />
            <span className="hidden xl:inline">Servicios</span>
          </Button>
        )}

        {onOpenCustomerDisplay && (
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenCustomerDisplay}
            className="h-8 px-2.5 gap-1.5 rounded-xl border-border/60 bg-background hover:bg-muted/70 text-xs font-medium text-foreground shadow-none transition-all cursor-pointer shrink-0"
            title="Vincular Visor de Clientes para Tablet"
          >
            <Tv className="h-3.5 w-3.5 text-teal-500" />
            <span className="hidden 2xl:inline">Visor</span>
          </Button>
        )}

        <Button
          variant="outline"
          size="icon"
          onClick={onToggleFullscreen}
          className="hidden md:flex h-8 w-8 rounded-xl border-border/60 bg-background text-muted-foreground hover:text-foreground hover:bg-muted/70 shadow-none items-center justify-center shrink-0"
          title="Pantalla Completa"
        >
          {isFullscreen ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
});

// ── MEMOIZED MENU BUTTON COMPONENT ──
interface POSMenuButtonProps {
  isMobile: boolean;
  navigationItems: Array<{ name: string; href: string; icon: React.ComponentType<{ className?: string }> }>;
  onNavigate: (href: string) => void;
  onDailySales: () => void;
  onRefund: () => void;
  onCashMovements: () => void;
  onCloseDay: () => void;
  onDebtSelect: () => void;
  onLogout: () => void;
  viewMode?: 'grid' | 'list';
  onViewModeChange?: (mode: 'grid' | 'list') => void;
  layoutMode?: 'classic' | 'catalog';
  onLayoutModeChange?: (mode: 'classic' | 'catalog') => void;
  userName?: string;
  activeSession: any;
  onOpenRegister: () => void;
  isWaiter?: boolean;
  onShowTables?: () => void;
  onCustomerDisplay?: () => void;
}

const POSMenuButton = React.memo<POSMenuButtonProps>(function POSMenuButton({
  isMobile,
  navigationItems,
  onNavigate,
  onDailySales,
  onRefund,
  onCashMovements,
  onCloseDay,
  onDebtSelect,
  onLogout,
  viewMode,
  onViewModeChange,
  layoutMode,
  onLayoutModeChange,
  userName,
  activeSession,
  onOpenRegister,
  isWaiter,
  onShowTables,
  onCustomerDisplay,
}) {
  const cashActionItems = isWaiter
    ? [
        ...(onShowTables
          ? [{ icon: Utensils, label: 'Mesas / Salón', description: 'Gestionar mesas activas', action: onShowTables, tone: 'emerald' as const }]
          : []),
      ]
    : [
        { icon: Receipt, label: 'Ventas del Día', description: 'Historial y reimpresión', action: onDailySales, tone: 'emerald' as const },
        { icon: DollarSign, label: 'Cobros de Deudas', description: 'Abonos de clientes', action: onDebtSelect, tone: 'default' as const },
        { icon: HandCoins, label: 'Movimientos de Caja', description: 'Entradas y salidas', action: onCashMovements, tone: 'default' as const },
        { icon: RefreshCcw, label: 'Devoluciones', description: 'Reembolsos y anulaciones', action: onRefund, tone: 'default' as const },
        activeSession
          ? { icon: Lock, label: 'Cierre de Caja', description: 'Finalizar turno actual', action: onCloseDay, tone: 'amber' as const }
          : { icon: Unlock, label: 'Abrir Caja', description: 'Iniciar turno de ventas', action: onOpenRegister, tone: 'emerald' as const },
      ];

  const showToolsSection = Boolean(onCustomerDisplay || (isMobile && onLayoutModeChange));

  return (
    <Sheet>
      <SheetTrigger asChild>
        {isMobile ? (
          <Button
            id="pos-menu-btn"
            variant="ghost"
            size="icon"
            className="h-10 w-10 text-zinc-400 hover:text-white hover:bg-white/5 rounded-xl transition-all shrink-0"
          >
            <MenuIcon className="h-6 w-6" />
          </Button>
        ) : (
          <Button
            id="pos-menu-btn"
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0 rounded-xl border-border/70 hover:bg-muted/70"
          >
            <MenuIcon className="h-4 w-4" />
          </Button>
        )}
      </SheetTrigger>
      <SheetContent
        side="left"
        hideCloseButton
        className="w-[84vw] max-w-[320px] sm:w-[320px] h-[100dvh] p-0 flex flex-col gap-0 overflow-hidden bg-background border-r border-border/60 dark:border-white/[0.08] shadow-2xl"
      >
        {/* Cabecera fija con usuario y estado de caja */}
        <div className="shrink-0 pt-[max(1.125rem,env(safe-area-inset-top))] pl-[max(1.125rem,env(safe-area-inset-left))] pr-4 pb-3.5 mobile-landscape:pt-[max(0.625rem,env(safe-area-inset-top))] mobile-landscape:pb-2.5 border-b border-border/50 dark:border-white/[0.07] bg-muted/20 dark:bg-white/[0.015]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center shrink-0">
                <Store className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="flex flex-col min-w-0">
                <SheetTitle className="text-[15px] font-bold leading-tight text-foreground truncate">
                  Menú POS
                </SheetTitle>
                {userName && (
                  <span className="text-[11.5px] text-muted-foreground truncate mt-0.5">
                    {userName}
                  </span>
                )}
              </div>
            </div>
            <SheetClose asChild>
              <button
                type="button"
                aria-label="Cerrar menú"
                className="h-8 w-8 rounded-full bg-muted/70 hover:bg-muted dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-muted-foreground hover:text-foreground flex items-center justify-center transition-all active:scale-95 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </SheetClose>
          </div>

          {!isWaiter && (
            <div className="mt-2.5 flex items-center">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full border",
                  activeSession
                    ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400"
                    : "bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    activeSession ? "bg-emerald-500" : "bg-amber-500"
                  )}
                />
                {activeSession ? 'Caja abierta' : 'Caja cerrada'}
              </span>
            </div>
          )}
        </div>

        {/* Cuerpo desplazable de arriba a abajo, organizado por secciones */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-3.5 pl-[max(0.875rem,env(safe-area-inset-left))] pr-3.5 flex flex-col gap-4 mobile-landscape:py-2.5 mobile-landscape:gap-3">
          {/* 1. Navegación principal */}
          {navigationItems.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/75 px-2">
                Navegación
              </span>
              <div className="flex flex-col gap-1">
                {navigationItems.map(item => {
                  const Icon = item.icon;
                  return (
                    <SheetClose asChild key={item.href}>
                      <button
                        type="button"
                        onClick={() => onNavigate(item.href)}
                        className="w-full px-2.5 py-2 mobile-landscape:py-1.5 rounded-xl flex items-center gap-3 border border-transparent hover:border-border/60 dark:hover:border-white/[0.08] bg-transparent hover:bg-muted/60 dark:hover:bg-white/[0.05] text-foreground transition-all active:scale-[0.985] group text-left select-none"
                      >
                        <span className="h-8 w-8 rounded-lg bg-muted/70 dark:bg-white/[0.05] border border-border/50 dark:border-white/[0.06] flex items-center justify-center shrink-0 group-hover:bg-emerald-500/10 group-hover:border-emerald-500/25 transition-colors">
                          <Icon className="h-4 w-4 text-muted-foreground group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                        </span>
                        <span className="text-[13.5px] font-semibold truncate flex-1">
                          {item.name}
                        </span>
                        <ChevronRight className="h-4 w-4 text-muted-foreground/40 group-hover:text-muted-foreground group-hover:translate-x-0.5 transition-all shrink-0" />
                      </button>
                    </SheetClose>
                  );
                })}
              </div>
            </section>
          )}

          {/* 2. Caja y Ventas (o Salón para meseros) */}
          {cashActionItems.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/75 px-2">
                {isWaiter ? 'Salón' : 'Caja y Ventas'}
              </span>
              <div className="flex flex-col gap-1">
                {cashActionItems.map((item, idx) => {
                  const isEmerald = item.tone === 'emerald';
                  const isAmber = item.tone === 'amber';
                  return (
                    <SheetClose asChild key={idx}>
                      <button
                        type="button"
                        onClick={item.action}
                        className={cn(
                          "w-full px-2.5 py-2 mobile-landscape:py-1.5 rounded-xl flex items-center gap-3 border transition-all active:scale-[0.985] group text-left select-none",
                          isEmerald
                            ? "bg-emerald-500/[0.09] hover:bg-emerald-500/[0.16] border-emerald-500/25"
                            : isAmber
                              ? "bg-amber-500/[0.07] hover:bg-amber-500/[0.14] border-amber-500/20"
                              : "bg-transparent hover:bg-muted/60 dark:hover:bg-white/[0.05] border-transparent hover:border-border/60 dark:hover:border-white/[0.08]"
                        )}
                      >
                        <span
                          className={cn(
                            "h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border transition-colors",
                            isEmerald
                              ? "bg-emerald-500/15 border-emerald-500/25 text-emerald-600 dark:text-emerald-400"
                              : isAmber
                                ? "bg-amber-500/15 border-amber-500/25 text-amber-600 dark:text-amber-400"
                                : "bg-muted/70 dark:bg-white/[0.05] border-border/50 dark:border-white/[0.06] text-muted-foreground group-hover:text-emerald-600 dark:group-hover:text-emerald-400 group-hover:bg-emerald-500/10 group-hover:border-emerald-500/25"
                          )}
                        >
                          <item.icon className="h-4 w-4" />
                        </span>
                        <div className="flex flex-col min-w-0 flex-1">
                          <span
                            className={cn(
                              "text-[13.5px] leading-tight truncate",
                              isEmerald
                                ? "font-semibold text-emerald-700 dark:text-emerald-300"
                                : isAmber
                                  ? "font-semibold text-amber-700 dark:text-amber-300"
                                  : "font-medium text-foreground"
                            )}
                          >
                            {item.label}
                          </span>
                          <span className="text-[11px] text-muted-foreground/80 truncate mt-0.5 leading-tight">
                            {item.description}
                          </span>
                        </div>
                        <ChevronRight
                          className={cn(
                            "h-4 w-4 shrink-0 transition-all group-hover:translate-x-0.5",
                            isEmerald
                              ? "text-emerald-600/60 dark:text-emerald-400/60"
                              : isAmber
                                ? "text-amber-600/60 dark:text-amber-400/60"
                                : "text-muted-foreground/40 group-hover:text-muted-foreground"
                          )}
                        />
                      </button>
                    </SheetClose>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. Herramientas y Vista del POS */}
          {showToolsSection && (
            <section className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/75 px-2">
                Herramientas y Vista
              </span>
              <div className="flex flex-col gap-2">
                {onCustomerDisplay && (
                  <SheetClose asChild>
                    <button
                      type="button"
                      onClick={onCustomerDisplay}
                      className="w-full px-2.5 py-2 mobile-landscape:py-1.5 rounded-xl flex items-center gap-3 border bg-teal-500/[0.08] hover:bg-teal-500/[0.15] border-teal-500/25 transition-all active:scale-[0.985] group text-left select-none"
                    >
                      <span className="h-8 w-8 rounded-lg bg-teal-500/15 border border-teal-500/25 flex items-center justify-center shrink-0 text-teal-600 dark:text-teal-400">
                        <Tv className="h-4 w-4" />
                      </span>
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="text-[13.5px] font-semibold text-teal-700 dark:text-teal-300 leading-tight truncate">
                          Visor de Clientes
                        </span>
                        <span className="text-[11px] text-muted-foreground/80 truncate mt-0.5 leading-tight">
                          Segunda pantalla / Tablet
                        </span>
                      </div>
                      <ChevronRight className="h-4 w-4 text-teal-600/60 dark:text-teal-400/60 group-hover:translate-x-0.5 transition-all shrink-0" />
                    </button>
                  </SheetClose>
                )}

                {isMobile && onLayoutModeChange && (
                  <div className="flex flex-col gap-2.5 p-2.5 rounded-xl bg-muted/40 dark:bg-white/[0.03] border border-border/50 dark:border-white/[0.06]">
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground px-0.5">Modo del POS</span>
                      <div className="grid grid-cols-2 bg-background/80 dark:bg-white/[0.04] p-1 rounded-lg gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onLayoutModeChange('classic')}
                          className={cn(
                            "h-7 mobile-landscape:h-6 text-[11px] font-medium rounded-md transition-colors",
                            layoutMode === 'classic'
                              ? "bg-emerald-500 text-zinc-950 font-semibold hover:bg-emerald-500 hover:text-zinc-950"
                              : "text-muted-foreground hover:text-foreground hover:bg-transparent"
                          )}
                        >
                          Búsqueda
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onLayoutModeChange('catalog')}
                          className={cn(
                            "h-7 mobile-landscape:h-6 text-[11px] font-medium rounded-md transition-colors",
                            layoutMode === 'catalog'
                              ? "bg-emerald-500 text-zinc-950 font-semibold hover:bg-emerald-500 hover:text-zinc-950"
                              : "text-muted-foreground hover:text-foreground hover:bg-transparent"
                          )}
                        >
                          Catálogo
                        </Button>
                      </div>
                    </div>

                    {layoutMode === 'catalog' && onViewModeChange && (
                      <div className="flex flex-col gap-1.5 pt-2 border-t border-border/40 dark:border-white/[0.06]">
                        <span className="text-[11px] font-medium text-muted-foreground px-0.5">Vista de Catálogo</span>
                        <div className="grid grid-cols-2 bg-background/80 dark:bg-white/[0.04] p-1 rounded-lg gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onViewModeChange('list')}
                            className={cn(
                              "h-7 mobile-landscape:h-6 text-[11px] font-medium rounded-md transition-colors",
                              viewMode === 'list'
                                ? "bg-emerald-500 text-zinc-950 font-semibold hover:bg-emerald-500 hover:text-zinc-950"
                                : "text-muted-foreground hover:text-foreground hover:bg-transparent"
                            )}
                          >
                            Lista
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onViewModeChange('grid')}
                            className={cn(
                              "h-7 mobile-landscape:h-6 text-[11px] font-medium rounded-md transition-colors",
                              viewMode === 'grid'
                                ? "bg-emerald-500 text-zinc-950 font-semibold hover:bg-emerald-500 hover:text-zinc-950"
                                : "text-muted-foreground hover:text-foreground hover:bg-transparent"
                            )}
                          >
                            Cuadros
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Pie fijo al borde inferior de la pantalla */}
        <div className="shrink-0 mt-auto p-3.5 pl-[max(0.875rem,env(safe-area-inset-left))] pb-[max(1rem,env(safe-area-inset-bottom))] mobile-landscape:py-2 border-t border-border/50 dark:border-white/[0.07] bg-muted/15 dark:bg-white/[0.015]">
          <SheetClose asChild>
            <Button
              onClick={onLogout}
              variant="ghost"
              className="w-full h-11 mobile-landscape:h-9 bg-red-500/10 hover:bg-red-500/15 text-red-500 dark:text-red-400 font-semibold rounded-xl border border-red-500/20 transition-colors text-sm flex items-center justify-center gap-2 active:scale-[0.98]"
            >
              <LogOut className="h-4 w-4" />
              Cerrar Sesión
            </Button>
          </SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  );
});

const POS = () => {
  return (
    <SimpleErrorBoundary>
      <POSSearchProvider>
        <POSContent />
      </POSSearchProvider>
    </SimpleErrorBoundary>
  );
};

export default POS;
