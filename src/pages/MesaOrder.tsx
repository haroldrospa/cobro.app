import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import {
  Utensils,
  Search,
  X,
  Plus,
  Minus,
  Trash2,
  ShoppingBag,
  CheckCircle2,
  Sun,
  Moon,
  Clock,
  Receipt,
  ChevronRight,
  Store,
  AlertTriangle,
  Maximize,
  Minimize,
  MessageSquare,
  Tablet,
  QrCode,
  ChefHat,
  User,
  Package,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { useTheme } from '@/components/ThemeProvider';
import { useStoreBySlug, useStoreByStoreCode } from '@/hooks/useStore';
import { useStoreProducts } from '@/hooks/useStoreProducts';
import { useCreateStoreOrder } from '@/hooks/useStoreOrders';
import { Product } from '@/hooks/useProducts';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { formatTableCustomerName, buildTableOrderNotes } from '@/utils/tableUtils';
import { isRestaurantShopType } from '@/hooks/useBusinessType';

interface TableCartItem {
  product: Product;
  quantity: number;
  note?: string;
}

interface SessionTableOrder {
  id: string;
  order_number: string;
  tableName: string;
  personName?: string;
  total: number;
  createdAt: string;
  items: Array<{
    name: string;
    quantity: number;
    total: number;
    note?: string;
  }>;
}

const isDiscountActive = (product: Product): boolean => {
  const discount = product.discount_percentage || 0;
  if (discount <= 0) return false;
  const now = new Date();
  const startDate = product.discount_start_date ? new Date(product.discount_start_date) : null;
  const endDate = product.discount_end_date ? new Date(product.discount_end_date) : null;
  if (startDate && now < startDate) return false;
  if (endDate && now > endDate) return false;
  return true;
};

const getDiscountedPrice = (product: Product): number => {
  if (!isDiscountActive(product)) return product.price;
  return product.price * (1 - (product.discount_percentage || 0) / 100);
};

const MesaOrder: React.FC = () => {
  const { slug, tableName: rawTableParam } = useParams<{ slug: string; tableName?: string }>();
  const [searchParams] = useSearchParams();
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();

  // Resolve table name cleanly from URL path or query param
  const tableName = useMemo(() => {
    const raw = rawTableParam || searchParams.get('mesa') || searchParams.get('table') || 'Mesa';
    try {
      return decodeURIComponent(raw).trim() || 'Mesa';
    } catch {
      return raw.trim() || 'Mesa';
    }
  }, [rawTableParam, searchParams]);

  const zoneName = useMemo(() => {
    const raw = searchParams.get('zona') || '';
    try {
      return decodeURIComponent(raw).trim();
    } catch {
      return raw.trim();
    }
  }, [searchParams]);

  const isTabletMode = searchParams.get('modo') === 'tablet' || searchParams.get('mode') === 'tablet';

  // Fetch store & products publicly (no login required)
  const { data: storeBySlug, isLoading: loadingSlug } = useStoreBySlug(slug);
  const { data: storeByCode, isLoading: loadingCode } = useStoreByStoreCode(slug);
  const store = storeBySlug || storeByCode;
  const storeLoading = loadingSlug || loadingCode;

  const { data: products = [], isLoading: productsLoading } = useStoreProducts(store?.id);
  const createOrder = useCreateStoreOrder();

  const storeSettings = Array.isArray(store?.store_settings)
    ? store?.store_settings?.[0]
    : store?.store_settings;
  const isRestaurantStore = isRestaurantShopType((storeSettings as any)?.shop_type);
  const companySettingsRaw = store?.company_settings;
  const companySettings = (Array.isArray(companySettingsRaw)
    ? companySettingsRaw[0]
    : companySettingsRaw) as any;
  const storeName = companySettings?.company_name || store?.store_name || 'Menú Digital';
  const logoUrl = companySettings?.logo_url || null;

  // Check business hours (defaults to open if not configured)
  const isStoreCurrentlyOpen = useMemo(() => {
    const hours = (storeSettings as any)?.business_hours;
    if (!hours) return true;
    const now = new Date();
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const currentDay = days[now.getDay()];
    const todayHours = hours[currentDay];
    if (!todayHours || todayHours.closed) return false;
    const [openH, openM] = todayHours.open.split(':').map(Number);
    const [closeH, closeM] = todayHours.close.split(':').map(Number);
    const currentTime = now.getHours() * 60 + now.getMinutes();
    const openTime = openH * 60 + openM;
    let closeTime = closeH * 60 + closeM;
    if (closeTime <= openTime) closeTime += 24 * 60;
    if (currentTime >= openTime && currentTime < closeTime) return true;

    const yesterdayDay = days[(now.getDay() + 6) % 7];
    const yesterdayHours = hours[yesterdayDay];
    if (yesterdayHours && !yesterdayHours.closed) {
      const [yOpenH, yOpenM] = yesterdayHours.open.split(':').map(Number);
      const [yCloseH, yCloseM] = yesterdayHours.close.split(':').map(Number);
      const yOpenTime = yOpenH * 60 + yOpenM;
      const yCloseTime = yCloseH * 60 + yCloseM;
      if (yCloseTime <= yOpenTime) {
        return currentTime + 24 * 60 >= yOpenTime && currentTime + 24 * 60 < yCloseTime + 24 * 60;
      }
    }
    return false;
  }, [storeSettings]);

  // Storage keys scoped per store + table
  const storageSuffix = `${slug || 'store'}_${tableName.toLowerCase().replace(/\s+/g, '_')}`;
  const cartStorageKey = `cobro_mesa_cart_${storageSuffix}`;
  const nameStorageKey = `cobro_mesa_name_${storageSuffix}`;
  const ordersStorageKey = `cobro_mesa_orders_${storageSuffix}`;

  const [showTabletWelcome, setShowTabletWelcome] = useState<boolean>(isTabletMode);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [showCartDialog, setShowCartDialog] = useState(false);
  const [showOrdersDialog, setShowOrdersDialog] = useState(false);
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);
  const [orderNotes, setOrderNotes] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<SessionTableOrder | null>(null);
  const [tabletResetCountdown, setTabletResetCountdown] = useState<number | null>(null);

  const [personName, setPersonName] = useState<string>(() => {
    if (isTabletMode) return '';
    try {
      return localStorage.getItem(nameStorageKey) || '';
    } catch {
      return '';
    }
  });

  const [cart, setCart] = useState<TableCartItem[]>(() => {
    if (isTabletMode) return [];
    try {
      const saved = localStorage.getItem(cartStorageKey);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [sessionOrders, setSessionOrders] = useState<SessionTableOrder[]>(() => {
    try {
      const saved = localStorage.getItem(ordersStorageKey);
      if (!saved) return [];
      const parsed: SessionTableOrder[] = JSON.parse(saved);
      // Keep orders from the last 12 hours only
      const cutoff = Date.now() - 12 * 60 * 60 * 1000;
      return parsed.filter((o) => new Date(o.createdAt).getTime() >= cutoff);
    } catch {
      return [];
    }
  });

  // Persist cart in phone QR mode
  useEffect(() => {
    if (isTabletMode) return;
    try {
      localStorage.setItem(cartStorageKey, JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart, cartStorageKey, isTabletMode]);

  // Persist optional name in phone QR mode
  useEffect(() => {
    if (isTabletMode) return;
    try {
      if (personName.trim()) {
        localStorage.setItem(nameStorageKey, personName.trim());
      } else {
        localStorage.removeItem(nameStorageKey);
      }
    } catch {
      // ignore
    }
  }, [personName, nameStorageKey, isTabletMode]);

  // Persist session orders
  useEffect(() => {
    try {
      localStorage.setItem(ordersStorageKey, JSON.stringify(sessionOrders));
    } catch {
      // ignore
    }
  }, [sessionOrders, ordersStorageKey]);

  // Tablet auto-return countdown after confirmation
  useEffect(() => {
    if (!isTabletMode || !confirmedOrder) {
      setTabletResetCountdown(null);
      return;
    }
    setTabletResetCountdown(15);
    const interval = setInterval(() => {
      setTabletResetCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(interval);
          setConfirmedOrder(null);
          setShowTabletWelcome(true);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [isTabletMode, confirmedOrder]);

  // Sync fullscreen state
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const activeProducts = useMemo(
    () => products.filter((p) => p.track_inventory === false || (p.stock ?? 0) > 0),
    [products]
  );

  const categories = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    activeProducts.forEach((p) => {
      if (p.category?.name && p.category_id) {
        const existing = map.get(p.category_id);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(p.category_id, { id: p.category_id, name: p.category.name, count: 1 });
        }
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [activeProducts]);

  const filteredProducts = useMemo(() => {
    let list = activeProducts;
    if (selectedCategory) {
      list = list.filter((p) => p.category_id === selectedCategory);
    }
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.category?.name?.toLowerCase().includes(q) ||
          p.barcode?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [activeProducts, selectedCategory, searchTerm]);

  const addToCart = useCallback(
    (product: Product) => {
      if (!isStoreCurrentlyOpen) {
        toast({
          title: 'Negocio cerrado',
          description: 'En este momento no estamos recibiendo pedidos.',
          variant: 'destructive',
        });
        return;
      }
      setCart((prev) => {
        const existing = prev.find((i) => i.product.id === product.id);
        if (existing) {
          const maxStock = product.track_inventory === false ? Infinity : (product.stock ?? 0);
          if (existing.quantity >= maxStock) return prev;
          return prev.map((i) =>
            i.product.id === product.id ? { ...i, quantity: i.quantity + 1 } : i
          );
        }
        return [...prev, { product, quantity: 1 }];
      });
    },
    [isStoreCurrentlyOpen, toast]
  );

  const updateQuantity = useCallback((productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          if (item.product.track_inventory !== false && nextQty > (item.product.stock ?? 0)) {
            return item;
          }
          return { ...item, quantity: nextQty };
        })
        .filter(Boolean) as TableCartItem[]
    );
  }, []);

  const updateItemNote = useCallback((productId: string, note: string) => {
    setCart((prev) =>
      prev.map((item) => (item.product.id === productId ? { ...item, note } : item))
    );
  }, []);

  const removeFromCart = useCallback((productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const { cartTotal, cartSubtotal, cartTax, cartItemCount } = useMemo(() => {
    return cart.reduce(
      (acc, item) => {
        const price = getDiscountedPrice(item.product);
        const taxRate = (item.product.tax_percentage ?? 18) / 100;
        const quantity = item.quantity;
        let itemTotal: number;
        let itemTax: number;
        let itemSubtotal: number;

        if (item.product.cost_includes_tax) {
          itemTotal = price * quantity;
          itemSubtotal = itemTotal / (1 + taxRate);
          itemTax = itemTotal - itemSubtotal;
        } else {
          itemSubtotal = price * quantity;
          itemTax = itemSubtotal * taxRate;
          itemTotal = itemSubtotal + itemTax;
        }

        return {
          cartTotal: acc.cartTotal + itemTotal,
          cartSubtotal: acc.cartSubtotal + itemSubtotal,
          cartTax: acc.cartTax + itemTax,
          cartItemCount: acc.cartItemCount + quantity,
        };
      },
      { cartTotal: 0, cartSubtotal: 0, cartTax: 0, cartItemCount: 0 }
    );
  }, [cart]);

  const handleSubmitOrder = async () => {
    if (cart.length === 0 || !store) return;

    if (!isStoreCurrentlyOpen) {
      toast({
        title: 'Negocio cerrado',
        description: 'En este momento no estamos recibiendo pedidos.',
        variant: 'destructive',
      });
      return;
    }

    try {
      const items = cart.map((item) => {
        const taxPercentage = item.product.tax_percentage ?? 18;
        const discountPrice = getDiscountedPrice(item.product);
        const quantity = item.quantity;

        let subtotal: number;
        let taxAmount: number;
        let total: number;

        if (item.product.cost_includes_tax) {
          total = discountPrice * quantity;
          subtotal = total / (1 + taxPercentage / 100);
          taxAmount = total - subtotal;
        } else {
          subtotal = discountPrice * quantity;
          taxAmount = subtotal * (taxPercentage / 100);
          total = subtotal + taxAmount;
        }

        const cleanNote = item.note?.trim();
        const productNameWithNote = cleanNote
          ? `${item.product.name} (${cleanNote})`
          : item.product.name;

        return {
          product_id: item.product.id,
          product_name: productNameWithNote,
          quantity,
          unit_price: discountPrice,
          tax_percentage: taxPercentage,
          tax_amount: taxAmount,
          subtotal,
          total,
        };
      });

      const formattedCustomerName = formatTableCustomerName(tableName, personName.trim() || undefined);
      const structuredNotes = buildTableOrderNotes({
        tableName,
        isTablet: isTabletMode,
        customerNotes: orderNotes,
      });

      const created = await createOrder.mutateAsync({
        store_id: store.id,
        customer_name: formattedCustomerName,
        customer_address: isTabletMode
          ? `Mesa: ${tableName} (Tablet)`
          : `Mesa: ${tableName} (QR)`,
        payment_method: 'pending',
        order_status: 'preparing',
        subtotal: cartSubtotal,
        discount_total: 0,
        tax_total: cartTax,
        total: cartTotal,
        notes: structuredNotes,
        items,
      });

      const newSessionOrder: SessionTableOrder = {
        id: created.id,
        order_number: created.order_number,
        tableName,
        personName: personName.trim() || undefined,
        total: cartTotal,
        createdAt: new Date().toISOString(),
        items: cart.map((c) => ({
          name: c.product.name,
          quantity: c.quantity,
          total: getDiscountedPrice(c.product) * c.quantity,
          note: c.note?.trim() || undefined,
        })),
      };

      setSessionOrders((prev) => [newSessionOrder, ...prev].slice(0, 15));
      setConfirmedOrder(newSessionOrder);
      setCart([]);
      setOrderNotes('');
      setExpandedNoteId(null);
      setShowCartDialog(false);

      if (isTabletMode) {
        setPersonName('');
      }
    } catch (error: any) {
      console.error('Error submitting table QR order:', error);
      toast({
        variant: 'destructive',
        title: 'No se pudo enviar el pedido',
        description: error?.message || 'Verifica tu conexión e inténtalo nuevamente.',
      });
    }
  };

  const sessionOrdersTotal = useMemo(
    () => sessionOrders.reduce((sum, o) => sum + o.total, 0),
    [sessionOrders]
  );

  // Loading state
  if (storeLoading || productsLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-zinc-950 p-6 gap-4">
        <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center animate-pulse">
          <Utensils className="h-7 w-7" />
        </div>
        <div className="text-center space-y-1">
          <p className="text-sm font-black text-slate-900 dark:text-white">
            Cargando menú de {tableName}...
          </p>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Preparando tu experiencia de pedido rápido
          </p>
        </div>
      </div>
    );
  }

  // Store not found
  if (!store) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-zinc-950 p-6 text-center">
        <div className="h-16 w-16 rounded-2xl bg-slate-200/70 dark:bg-zinc-900 flex items-center justify-center mb-4 text-slate-400">
          <Store className="h-8 w-8" />
        </div>
        <h1 className="text-xl font-black text-slate-900 dark:text-white mb-1">
          Negocio no encontrado
        </h1>
        <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-xs mb-5">
          El código QR escaneado no corresponde a un negocio activo. Solicita asistencia a un mesero.
        </p>
        <Link to="/buscar-tienda">
          <Button variant="outline" className="rounded-xl text-xs font-bold">
            Buscar negocio
          </Button>
        </Link>
      </div>
    );
  }

  // Only available for restaurant-type businesses
  if (!isRestaurantStore) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-zinc-950 p-6 text-center">
        <div className="h-16 w-16 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-4">
          <Store className="h-8 w-8" />
        </div>
        <h1 className="text-xl font-black text-slate-900 dark:text-white mb-1">
          Pedidos en mesa no disponibles
        </h1>
        <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-xs mb-5">
          <strong>{storeName}</strong> no opera en modalidad de restaurante con mesas, pero puedes visitar su tienda online.
        </p>
        <Link to={`/tienda/${encodeURIComponent(store.slug || store.store_code || slug || '')}`}>
          <Button className="rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white">
            Ir a la tienda online
          </Button>
        </Link>
      </div>
    );
  }

  // Tablet Welcome / Attract Screen
  if (isTabletMode && showTabletWelcome) {
    return (
      <div
        onClick={() => setShowTabletWelcome(false)}
        className="min-h-screen bg-zinc-950 text-white flex flex-col items-center justify-between p-6 sm:p-10 cursor-pointer select-none relative overflow-hidden"
      >
        {/* Subtle decorative glow */}
        <div className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full bg-emerald-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 right-0 w-[400px] h-[400px] rounded-full bg-amber-500/10 blur-3xl" />

        {/* Top bar */}
        <div className="w-full max-w-2xl flex items-center justify-between relative z-10">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/10 text-xs font-bold text-zinc-200">
            <Tablet className="h-3.5 w-3.5 text-amber-400" />
            <span>Tablet Asignada</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              toggleFullscreen();
            }}
            className="text-zinc-300 hover:text-white hover:bg-white/10 rounded-xl text-xs gap-1.5"
          >
            {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            {isFullscreen ? 'Salir' : 'Pantalla completa'}
          </Button>
        </div>

        {/* Center Hero */}
        <div className="flex flex-col items-center text-center space-y-6 max-w-lg relative z-10 my-auto">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={storeName}
              className="h-24 w-24 sm:h-28 sm:w-28 rounded-3xl object-contain bg-white p-2 shadow-2xl border-2 border-emerald-500/40"
            />
          ) : (
            <div className="h-24 w-24 rounded-3xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-2xl">
              <Utensils className="h-12 w-12 text-white" />
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs sm:text-sm font-bold uppercase tracking-[0.25em] text-emerald-400">
              ¡Bienvenido a
            </p>
            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white">
              {storeName}
            </h1>
            {companySettings?.slogan && (
              <p className="text-sm text-zinc-400 max-w-md mx-auto">{companySettings.slogan}</p>
            )}
          </div>

          {/* Assigned Table Pill */}
          <div className="inline-flex items-center gap-3 px-6 py-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 shadow-lg">
            <Utensils className="h-6 w-6 text-amber-400" />
            <div className="text-left">
              <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300/90 leading-none">
                {zoneName || 'Mesa Asignada'}
              </p>
              <p className="text-2xl sm:text-3xl font-black text-white leading-tight">
                {tableName}
              </p>
            </div>
          </div>

          <Button
            size="lg"
            onClick={() => setShowTabletWelcome(false)}
            className="h-14 sm:h-16 px-10 rounded-2xl text-base sm:text-lg font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-xl shadow-emerald-600/30 active:scale-95 transition-all gap-2"
          >
            <span>Toca aquí para ver el menú</span>
            <ChevronRight className="h-5 w-5" />
          </Button>
        </div>

        <p className="text-xs text-zinc-500 relative z-10">
          Todo lo que pidas desde esta tablet saldrá automáticamente para <strong className="text-zinc-300">{tableName}</strong>
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 pb-28">
      {/* Sticky Compact Header */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-xl border-b border-slate-200/80 dark:border-zinc-800/80 shadow-xs">
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-2.5 flex items-center justify-between gap-2.5">
          {/* Store + Assigned Table Identity */}
          <div className="flex items-center gap-2.5 min-w-0">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={storeName}
                className="h-10 w-10 rounded-xl object-contain bg-slate-100 dark:bg-zinc-900 p-1 border border-slate-200 dark:border-zinc-800 shrink-0"
              />
            ) : (
              <div className="h-10 w-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Utensils className="h-5 w-5" />
              </div>
            )}

            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-black tracking-tight text-slate-900 dark:text-white truncate leading-tight">
                {storeName}
              </h1>
              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px] font-black">
                  <Utensils className="h-3 w-3" />
                  {tableName}
                </span>
                {zoneName && (
                  <span className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 hidden sm:inline">
                    • {zoneName}
                  </span>
                )}
                {isTabletMode && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                    <Tablet className="h-2.5 w-2.5" />
                    Tablet
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            {sessionOrders.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowOrdersDialog(true)}
                className="h-9 px-2.5 rounded-xl border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 font-bold text-xs gap-1.5"
              >
                <Receipt className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Pedidos</span>
                <span className="px-1.5 py-0.2 rounded-full bg-emerald-600 text-white text-[10px] font-black">
                  {sessionOrders.length}
                </span>
              </Button>
            )}

            {isTabletMode && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={toggleFullscreen}
                className="h-9 w-9 rounded-xl text-slate-600 dark:text-zinc-400"
                title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="h-9 w-9 rounded-xl text-slate-600 dark:text-zinc-400"
              title="Cambiar tema"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        {/* Search & Categories Sub-bar */}
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 pb-2.5 space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-zinc-500" />
            <Input
              type="text"
              placeholder="Buscar platos, bebidas, postres..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-10 pl-9 pr-9 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border-slate-200/70 dark:border-zinc-800 text-sm"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {categories.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 touch-pan-x">
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className={cn(
                  'px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-all active:scale-95',
                  !selectedCategory
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border border-slate-200/70 dark:border-zinc-800'
                )}
              >
                Todos ({activeProducts.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={cn(
                    'px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-all active:scale-95',
                    selectedCategory === cat.id
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border border-slate-200/70 dark:border-zinc-800'
                  )}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3.5 sm:px-6 pt-4 space-y-4">
        {/* Closed Business Notice */}
        {!isStoreCurrentlyOpen && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <p className="text-xs font-bold">
              El negocio se encuentra fuera de horario en este momento. Consulta con un mesero.
            </p>
          </div>
        )}

        {/* Quick Table Banner */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-gradient-to-r from-amber-500/10 via-emerald-500/5 to-transparent border border-amber-500/20">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              {isTabletMode ? <Tablet className="h-4 w-4" /> : <QrCode className="h-4 w-4" />}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black text-slate-900 dark:text-white leading-tight">
                Ordenando para <span className="text-amber-600 dark:text-amber-400">{tableName}</span>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                Agrega lo que desees y envía tu orden directo a cocina en segundos
              </p>
            </div>
          </div>
          {isTabletMode && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowTabletWelcome(true)}
              className="h-8 text-[11px] font-bold text-slate-500 shrink-0"
            >
              Inicio
            </Button>
          )}
        </div>

        {/* Product Grid */}
        {filteredProducts.length === 0 ? (
          <div className="py-16 text-center bg-white dark:bg-zinc-900/60 rounded-2xl border border-slate-200/70 dark:border-zinc-800">
            <Package className="h-10 w-10 text-slate-300 dark:text-zinc-600 mx-auto mb-2.5" />
            <p className="text-sm font-bold text-slate-700 dark:text-zinc-200">
              No encontramos productos
            </p>
            <p className="text-xs text-slate-400 dark:text-zinc-500 mt-1">
              Intenta con otra búsqueda o categoría
            </p>
            {(searchTerm || selectedCategory) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchTerm('');
                  setSelectedCategory(null);
                }}
                className="mt-4 rounded-xl text-xs font-bold"
              >
                Ver todo el menú
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {filteredProducts.map((product) => {
              const hasDiscount = isDiscountActive(product);
              const price = getDiscountedPrice(product);
              const cartItem = cart.find((c) => c.product.id === product.id);
              const qty = cartItem?.quantity || 0;

              return (
                <div
                  key={product.id}
                  className={cn(
                    'group relative bg-white dark:bg-zinc-900/90 rounded-2xl p-2.5 sm:p-3 border transition-all flex flex-col justify-between',
                    qty > 0
                      ? 'border-emerald-500 ring-1 ring-emerald-500/30 shadow-md'
                      : 'border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 shadow-xs'
                  )}
                >
                  {/* Image */}
                  <div
                    onClick={() => addToCart(product)}
                    className="relative aspect-[4/3] w-full rounded-xl bg-slate-100/80 dark:bg-zinc-800/60 mb-2.5 overflow-hidden flex items-center justify-center cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    {product.image_url ? (
                      <img
                        src={product.image_url}
                        alt={product.name}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <Utensils className="h-8 w-8 text-slate-300 dark:text-zinc-600" />
                    )}

                    {hasDiscount && (
                      <span className="absolute top-2 left-2 bg-rose-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-sm">
                        -{product.discount_percentage}%
                      </span>
                    )}

                    {qty > 0 && (
                      <span className="absolute top-2 right-2 h-6 min-w-[24px] px-1.5 rounded-full bg-emerald-600 text-white text-xs font-black flex items-center justify-center shadow-md">
                        {qty}
                      </span>
                    )}
                  </div>

                  {/* Info & Controls */}
                  <div className="flex-1 flex flex-col justify-between gap-2">
                    <div>
                      {product.category?.name && (
                        <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 truncate">
                          {product.category.name}
                        </p>
                      )}
                      <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-zinc-100 line-clamp-2 leading-snug">
                        {product.name}
                      </h3>
                    </div>

                    <div className="space-y-2 pt-1">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-black text-sm sm:text-base font-mono text-slate-900 dark:text-white">
                          ${price.toFixed(2)}
                        </span>
                        {hasDiscount && (
                          <span className="text-[10px] text-slate-400 line-through font-mono">
                            ${product.price.toFixed(2)}
                          </span>
                        )}
                      </div>

                      {qty === 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => addToCart(product)}
                          disabled={!isStoreCurrentlyOpen}
                          className="w-full h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs gap-1 active:scale-95 transition-all"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Agregar
                        </Button>
                      ) : (
                        <div className="flex items-center justify-between bg-emerald-500/10 dark:bg-emerald-500/15 border border-emerald-500/30 rounded-xl p-1">
                          <button
                            type="button"
                            onClick={() => updateQuantity(product.id, -1)}
                            className="h-7 w-7 rounded-lg bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 flex items-center justify-center shadow-xs active:scale-90"
                            aria-label="Restar"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="font-black text-xs font-mono text-emerald-700 dark:text-emerald-300">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => addToCart(product)}
                            className="h-7 w-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shadow-xs active:scale-90"
                            aria-label="Sumar"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Sticky Bottom Checkout Bar */}
      {cartItemCount > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 p-3 sm:p-4 bg-gradient-to-t from-white via-white/95 to-transparent dark:from-zinc-950 dark:via-zinc-950/95 pointer-events-none">
          <div className="max-w-2xl mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => setShowCartDialog(true)}
              className="w-full h-14 px-4 sm:px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-2xl shadow-emerald-600/35 flex items-center justify-between gap-3 active:scale-[0.99] transition-all"
            >
              <div className="flex items-center gap-2.5">
                <span className="h-8 min-w-[32px] px-2 rounded-xl bg-white/20 font-black text-sm flex items-center justify-center">
                  {cartItemCount}
                </span>
                <div className="text-left">
                  <p className="text-sm font-black leading-tight">Ver mi pedido</p>
                  <p className="text-[11px] text-emerald-100 font-semibold leading-tight">
                    Para {tableName}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 font-black text-base font-mono">
                <span>${cartTotal.toFixed(2)}</span>
                <ChevronRight className="h-5 w-5" />
              </div>
            </button>
          </div>
        </div>
      )}

      {/* 1-Step Order Review & Send Dialog */}
      <Dialog open={showCartDialog} onOpenChange={setShowCartDialog}>
        <DialogContent
          centerVertically
          className="w-[calc(100%-1rem)] sm:max-w-lg max-h-[calc(var(--visual-viewport-height,100dvh)-1.25rem)] sm:max-h-[88dvh] flex flex-col p-0 gap-0 rounded-2xl sm:rounded-3xl overflow-hidden bg-white dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 shadow-2xl"
        >
          <DialogHeader className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60 text-left">
            <div className="flex items-center gap-2.5 pr-8">
              <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Utensils className="h-4 w-4" />
              </div>
              <div className="text-left min-w-0">
                <DialogTitle className="text-base font-black text-slate-900 dark:text-white leading-tight">
                  Confirmar Pedido
                </DialogTitle>
                <p className="text-xs font-bold text-amber-600 dark:text-amber-400 truncate mt-0.5">
                  Mesa asignada: {tableName}{zoneName ? ` • ${zoneName}` : ''}
                </p>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3.5">
            <div className="space-y-3.5">
              {/* Items list */}
              <div className="space-y-2">
                {cart.map((item) => {
                  const unitPrice = getDiscountedPrice(item.product);
                  const isNoteOpen = expandedNoteId === item.product.id || !!item.note;

                  return (
                    <div
                      key={item.product.id}
                      className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800 space-y-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                            {item.product.name}
                          </p>
                          <p className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            ${(unitPrice * item.quantity).toFixed(2)}
                            {item.quantity > 1 && (
                              <span className="text-slate-400 dark:text-zinc-500 font-normal ml-1">
                                (${unitPrice.toFixed(2)} c/u)
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.product.id, -1)}
                            className="h-8 w-8 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-center"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-6 text-center font-black text-xs font-mono">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => addToCart(item.product)}
                            className="h-8 w-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.product.id)}
                            className="h-8 w-8 rounded-lg text-slate-400 hover:text-rose-500 flex items-center justify-center"
                            title="Quitar"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {isNoteOpen ? (
                        <Input
                          placeholder="Ej: Sin cebolla, término medio, sin hielo..."
                          value={item.note || ''}
                          onChange={(e) => updateItemNote(item.product.id, e.target.value)}
                          className="h-8 text-xs rounded-xl bg-white dark:bg-zinc-950"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => setExpandedNoteId(item.product.id)}
                          className="text-[11px] font-bold text-slate-500 hover:text-emerald-600 flex items-center gap-1"
                        >
                          <MessageSquare className="h-3 w-3 shrink-0" />
                          <span className="truncate">Agregar instrucción (sin cebolla, término, etc.)</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <Separator />

              {/* Fast Optional Info — zero required fields! */}
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-emerald-500" />
                    Tu nombre <span className="text-slate-400 font-normal">(opcional)</span>
                  </label>
                  <Input
                    placeholder="Ej: Carlos, María..."
                    value={personName}
                    onChange={(e) => setPersonName(e.target.value)}
                    className="h-9 sm:h-10 rounded-xl bg-slate-50 dark:bg-zinc-900 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
                    <ChefHat className="h-3.5 w-3.5 text-amber-500" />
                    Nota para cocina o mesero{' '}
                    <span className="text-slate-400 font-normal">(opcional)</span>
                  </label>
                  <Input
                    placeholder="Ej: Traer bebidas primero, servilletas extra..."
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    className="h-9 sm:h-10 rounded-xl bg-slate-50 dark:bg-zinc-900 text-sm"
                  />
                </div>
              </div>

              {/* Totals */}
              <div className="p-3 rounded-2xl bg-emerald-500/5 dark:bg-emerald-500/10 border border-emerald-500/20 space-y-1">
                <div className="flex justify-between text-xs text-slate-500 dark:text-zinc-400">
                  <span>Subtotal</span>
                  <span className="font-mono">${cartSubtotal.toFixed(2)}</span>
                </div>
                {cartTax > 0.005 && (
                  <div className="flex justify-between text-xs text-slate-500 dark:text-zinc-400">
                    <span>ITBIS / Impuestos</span>
                    <span className="font-mono">${cartTax.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-black text-slate-900 dark:text-white pt-1 border-t border-emerald-500/15">
                  <span>Total</span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">
                    ${cartTotal.toFixed(2)}
                  </span>
                </div>
                <p className="text-[11px] leading-snug text-slate-500 dark:text-zinc-400 pt-1">
                  Tu pedido se cargará automáticamente a <strong>{tableName}</strong> y pagas al finalizar con tu mesero o en caja.
                </p>
              </div>
            </div>
          </div>

          {/* Footer CTA */}
          <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-slate-200/70 dark:border-zinc-800 bg-slate-50/90 dark:bg-zinc-900/90 flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowCartDialog(false)}
              className="h-11 rounded-xl text-xs font-bold px-3.5 shrink-0"
            >
              Volver
            </Button>
            <Button
              type="button"
              onClick={handleSubmitOrder}
              disabled={createOrder.isPending || cart.length === 0 || !isStoreCurrentlyOpen}
              className="flex-1 min-w-0 h-11 rounded-xl text-xs sm:text-sm font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/25 gap-1.5"
            >
              {createOrder.isPending ? (
                <>
                  <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin shrink-0" />
                  <span className="truncate">Enviando...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span className="truncate">Enviar a {tableName} • ${cartTotal.toFixed(2)}</span>
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Instant Order Sent Confirmation Dialog */}
      <Dialog
        open={!!confirmedOrder}
        onOpenChange={(open) => {
          if (!open) setConfirmedOrder(null);
        }}
      >
        <DialogContent
          centerVertically
          className="w-[calc(100%-1.25rem)] sm:max-w-md max-h-[calc(var(--visual-viewport-height,100dvh)-1.5rem)] rounded-2xl sm:rounded-3xl p-5 sm:p-6 text-center bg-white dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 shadow-2xl overflow-y-auto overscroll-contain"
        >
          <div className="flex flex-col items-center gap-4">
            <div className="h-16 w-16 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center ring-8 ring-emerald-500/5">
              <CheckCircle2 className="h-10 w-10" />
            </div>

            <div className="space-y-1">
              <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-black text-xs px-3 py-0.5">
                <Utensils className="h-3 w-3 mr-1" />
                {confirmedOrder?.tableName}
              </Badge>
              <h2 className="text-xl font-black text-slate-900 dark:text-white pt-1">
                ¡Pedido Enviado!
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Tu orden <span className="font-mono font-bold text-slate-800 dark:text-zinc-200">#{confirmedOrder?.order_number}</span> ya fue recibida para <strong>{confirmedOrder?.tableName}</strong>.
              </p>
            </div>

            {confirmedOrder && (
              <div className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 text-left space-y-1.5 max-h-44 overflow-y-auto">
                {confirmedOrder.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between text-xs gap-2">
                    <span className="text-slate-700 dark:text-zinc-200">
                      <strong>{it.quantity}x</strong> {it.name}
                      {it.note && (
                        <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                          Nota: {it.note}
                        </span>
                      )}
                    </span>
                    <span className="font-mono font-bold shrink-0">${it.total.toFixed(2)}</span>
                  </div>
                ))}
                <div className="flex justify-between text-sm font-black pt-2 border-t border-slate-200 dark:border-zinc-800">
                  <span>Total del pedido</span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">
                    ${confirmedOrder.total.toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            <div className="w-full space-y-2 pt-1">
              <Button
                type="button"
                onClick={() => setConfirmedOrder(null)}
                className="w-full h-12 rounded-xl font-black bg-emerald-600 hover:bg-emerald-500 text-white gap-2"
              >
                <ShoppingBag className="h-4 w-4" />
                Pedir algo más
              </Button>

              {isTabletMode && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setConfirmedOrder(null);
                    setShowTabletWelcome(true);
                  }}
                  className="w-full h-9 rounded-xl text-xs font-bold text-slate-500"
                >
                  Volver a pantalla inicial
                  {tabletResetCountdown !== null ? ` (${tabletResetCountdown}s)` : ''}
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Session Orders History Dialog */}
      <Dialog open={showOrdersDialog} onOpenChange={setShowOrdersDialog}>
        <DialogContent
          centerVertically
          className="w-[calc(100%-1.25rem)] sm:max-w-md max-h-[calc(var(--visual-viewport-height,100dvh)-1.5rem)] sm:max-h-[85dvh] flex flex-col gap-0 rounded-2xl sm:rounded-3xl p-0 overflow-hidden bg-white dark:bg-zinc-950"
        >
          <DialogHeader className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-zinc-800 text-left">
            <DialogTitle className="text-base font-black flex items-center gap-2 pr-8">
              <Receipt className="h-4 w-4 text-emerald-500 shrink-0" />
              <span className="truncate">Pedidos enviados desde {tableName}</span>
            </DialogTitle>
          </DialogHeader>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3.5">
            <div className="space-y-3">
              {sessionOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-black text-xs">#{ord.order_number}</span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <Clock className="h-3 w-3" />
                      Enviado a cocina
                    </span>
                  </div>
                  <div className="space-y-1 text-xs">
                    {ord.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between gap-2">
                        <span className="min-w-0">
                          <strong>{it.quantity}x</strong> {it.name}
                        </span>
                        <span className="font-mono text-slate-500 shrink-0">${it.total.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between text-xs font-black pt-1.5 border-t border-slate-200/60 dark:border-zinc-800">
                    <span>Subtotal orden</span>
                    <span className="font-mono">${ord.total.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 flex items-center justify-between">
            <div>
              <p className="text-[11px] text-slate-500">Acumulado en esta sesión</p>
              <p className="text-base font-black font-mono text-emerald-600 dark:text-emerald-400">
                ${sessionOrdersTotal.toFixed(2)}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => setShowOrdersDialog(false)}
              className="rounded-xl font-bold text-xs"
            >
              Cerrar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MesaOrder;
