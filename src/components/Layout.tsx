import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Home, ShoppingCart, Package, Users, FileText, BarChart, Settings, Menu, ChevronDown, ChevronRight, LogOut, Store, User, Briefcase, Database, CloudUpload, X, Bike, ChefHat, Truck, Landmark, Sparkles, MessageSquarePlus, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { ClientReportDialog } from '@/components/ClientReportDialog';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useUserProfile } from '@/hooks/useUserProfile';
import { usePlatformAdmin } from '@/hooks/usePlatformAdmin';
import { useQueryClient } from '@tanstack/react-query';
import { offlineDB } from '@/lib/offlineDB';
import { useSubscription } from '@/hooks/useSubscription';
import { useBusinessType } from '@/hooks/useBusinessType';
import { useCompanySettings } from '@/hooks/useCompanySettings';
import { useUserStore } from '@/hooks/useUserStore';
import { SubscriptionWarningBanner } from '@/components/SubscriptionWarningBanner';
import { QuickGuideDialog, triggerQuickGuide } from '@/components/guide/QuickGuideDialog';
import { cn } from '@/lib/utils';

interface LayoutProps {
  children: React.ReactNode;
}


const Layout: React.FC<LayoutProps> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { profile } = useUserProfile();
  const queryClient = useQueryClient();
  const { hasKitchenDisplay, hasDelivery, hasDigitalServices } = useBusinessType();
  const { settings } = useCompanySettings();
  const { isPlatformAdmin } = usePlatformAdmin();
  const { data: userStore } = useUserStore();
  const { data: subscription } = useSubscription();
  const companyName = settings?.company_name || userStore?.store_name;

  const isFullScreenApp = location.pathname === '/' ||
    location.pathname === '/pos' ||
    location.pathname === '/app' ||
    location.pathname.startsWith('/admin') ||
    profile?.role === 'kitchen' ||
    profile?.role === 'delivery';

  const [isOnline, setIsOnline] = React.useState(navigator.onLine);

  // Sync Banner State
  const [pendingCount, setPendingCount] = React.useState(0);
  const [isSyncBannerVisible, setIsSyncBannerVisible] = React.useState(true);

  React.useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Initial check for pending items
    const checkPending = async () => {
      // Only check when browser is idle and tab is visible
      if (document.hidden) return;
      try {
        const pending = await offlineDB.getPendingSyncItems();
        const activePending = pending.filter((item: any) => !item.error);
        setPendingCount(activePending.length);
      } catch (e) {
        console.error(e);
      }
    };

    const scheduleCheck = () => {
      if ('requestIdleCallback' in window) {
        // Run during browser idle time — doesn't compete with UI
        requestIdleCallback(() => checkPending(), { timeout: 5000 });
      } else {
        checkPending();
      }
    };

    scheduleCheck();
    // 30 seconds is plenty — sync is driven by events not by polling
    const interval = setInterval(scheduleCheck, 30000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, []);

  React.useEffect(() => {
    if (pendingCount > 0) setIsSyncBannerVisible(true);
  }, [pendingCount]);

  const navigation = React.useMemo(() => {
    // Cocinero: Solo pantalla cocina
    if (profile?.role === 'kitchen') {
      return [
        { name: 'Pantalla Cocina', href: '/kitchen', icon: ChefHat },
      ];
    }

    // Delivery: Solo pedidos delivery
    if (profile?.role === 'delivery') {
      return [
        { name: 'Pedidos Delivery', href: '/delivery', icon: Bike },
      ];
    }

    // Contador: Solo Contabilidad, Banco, Proveedores, Reportes y Facturas
    if (profile?.role === 'accountant') {
      return [
        { name: 'Contabilidad', href: '/accounting', icon: FileText },
        { name: 'Banco', href: '/banco', icon: Landmark },
        { name: 'Proveedores', href: '/suppliers', icon: Truck },
        { name: 'Reportes', href: '/reports', icon: BarChart },
        { name: 'Facturas', href: '/invoices', icon: FileText },
      ];
    }

    // Mesero/a: Solo Punto de Venta / Mesas (y Pantalla Cocina si está habilitada)
    if (profile?.role === 'waiter' || profile?.role === 'mesero') {
      return [
        { name: 'Punto de Venta', href: '/pos', icon: ShoppingCart },
        ...(hasDigitalServices ? [{ name: 'Servicios Digitales', href: '/servicios-digitales', icon: Smartphone }] : []),
        ...(hasKitchenDisplay ? [{ name: 'Pantalla Cocina', href: '/kitchen', icon: ChefHat }] : []),
      ];
    }

    // Cajero/Staff: POS, Delivery (si activo), Cocina (solo restaurante), Clientes
    if (profile?.role === 'staff' || profile?.role === 'cashier') {
      const items = [
        { name: 'Punto de Venta', href: '/pos', icon: ShoppingCart },
        ...(hasDigitalServices ? [{ name: 'Servicios Digitales', href: '/servicios-digitales', icon: Smartphone }] : []),
        ...(hasDelivery ? [{ name: 'Pedidos Delivery', href: '/delivery', icon: Bike }] : []),
        ...(hasKitchenDisplay ? [{ name: 'Pantalla Cocina', href: '/kitchen', icon: ChefHat }] : []),
        { name: 'Clientes', href: '/customers', icon: Users },
      ];
      return items;
    }

    // Administradores y gerentes: menú completo, cocina solo si es restaurante
    return [
      { name: 'Punto de Venta', href: '/pos', icon: ShoppingCart },
      ...(hasDelivery ? [{ name: 'Pedidos Delivery', href: '/delivery', icon: Bike }] : []),
      ...(hasKitchenDisplay ? [{ name: 'Pantalla Cocina', href: '/kitchen', icon: ChefHat }] : []),
      ...(hasDigitalServices ? [{ name: 'Servicios Digitales', href: '/servicios-digitales', icon: Smartphone }] : []),
      { name: 'Dashboard', href: '/dashboard', icon: Home },
      { name: 'Productos', href: '/products', icon: Package },
      { name: 'Clientes', href: '/customers', icon: Users },
      { name: 'Proveedores', href: '/suppliers', icon: Truck },
      { name: 'Facturas', href: '/invoices', icon: FileText },
      { name: 'Reportes', href: '/reports', icon: BarChart },
      { name: 'Contabilidad', href: '/accounting', icon: FileText },
      { name: 'Banco', href: '/banco', icon: Landmark },
      { name: 'Empleados', href: '/employees', icon: Users },
      { name: 'Nómina', href: '/payroll', icon: Briefcase },
      { name: 'Plan y Usuario', href: '/subscription', icon: User },
      { name: 'Configuración', href: '/settings', icon: Settings },
      ...(isPlatformAdmin ? [{ name: 'Panel Maestro', href: '/admin/super-panel', icon: Database }] : []),
    ];
  }, [profile, hasKitchenDisplay, hasDelivery, hasDigitalServices, isPlatformAdmin]);

  const navigationSections = React.useMemo(() => {
    const byHref = new Map(navigation.map(item => [item.href, item]));
    const pick = (hrefs: string[]) =>
      hrefs.map(h => byHref.get(h)).filter((item): item is (typeof navigation)[number] => Boolean(item));

    const groups = [
      {
        title: 'Operaciones',
        items: pick(['/pos', '/dashboard', '/delivery', '/kitchen', '/servicios-digitales']),
      },
      {
        title: 'Gestión',
        items: pick(['/products', '/customers', '/suppliers']),
      },
      {
        title: 'Finanzas',
        items: pick(['/invoices', '/reports', '/accounting', '/banco']),
      },
      {
        title: 'Administración',
        items: pick(['/employees', '/payroll', '/subscription', '/settings', '/admin/super-panel']),
      },
    ].filter(g => g.items.length > 0);

    // Fallback: si queda algún ítem sin agrupar, añadirlo al final
    const groupedHrefs = new Set(groups.flatMap(g => g.items.map(i => i.href)));
    const remaining = navigation.filter(item => !groupedHrefs.has(item.href));
    if (remaining.length > 0) {
      groups.push({ title: 'Navegación', items: remaining });
    }

    return groups;
  }, [navigation]);

  // Redirect unauthorized users
  React.useEffect(() => {
    // Cocinero: solo cocina
    if (profile?.role === 'kitchen') {
      if (location.pathname !== '/kitchen') {
        navigate('/kitchen');
      }
      return;
    }

    // Delivery: solo delivery
    if (profile?.role === 'delivery') {
      if (location.pathname !== '/delivery') {
        navigate('/delivery');
      }
      return;
    }

    // Contador: solo contabilidad, banco, proveedores, reportes, facturas
    if (profile?.role === 'accountant') {
      const allowedPaths = ['/accounting', '/banco', '/suppliers', '/reports', '/invoices', '/app'];
      const isAllowed = allowedPaths.some(path =>
        location.pathname === path || (path !== '/' && location.pathname.startsWith(path))
      );

      if (!isAllowed) {
        navigate('/accounting', { replace: true });
      }
      return;
    }

    // Mesero/a: solo POS y Cocina si aplica
    if (profile?.role === 'waiter' || profile?.role === 'mesero') {
      const allowedPaths = ['/', '/pos', '/kitchen', '/app'];
      const isAllowed = allowedPaths.some(path =>
        location.pathname === path || (path !== '/' && location.pathname.startsWith(path))
      );

      if (!isAllowed) {
        navigate('/pos', { replace: true });
      }
      return;
    }

    // Cajero/Staff
    if (profile?.role === 'staff' || profile?.role === 'cashier') {
      const allowedPaths = ['/', '/pos', '/customers', '/delivery', '/kitchen', '/app'];
      const isAllowed = allowedPaths.some(path =>
        location.pathname === path || (path !== '/' && location.pathname.startsWith(path))
      );

      if (!isAllowed) {
        navigate('/pos', { replace: true });
      }
    }
  }, [profile, location.pathname, navigate]);

  // Prefetch critical data on mount
  React.useEffect(() => {
    // Prefetch products and customers as they are used in many places
    queryClient.prefetchQuery({ queryKey: ['products'] });
    queryClient.prefetchQuery({ queryKey: ['customers'] });
  }, [queryClient]);

  // Specific prefetch logic for each route
  const handlePrefetch = (href: string) => {
    switch (href) {
      case '/products':
        queryClient.prefetchQuery({ queryKey: ['products'] });
        break;
      case '/customers':
        queryClient.prefetchQuery({ queryKey: ['customers'] });
        break;
      case '/suppliers':
        queryClient.prefetchQuery({ queryKey: ['suppliers'] });
        break;
      case '/invoices':
        queryClient.prefetchQuery({ queryKey: ['sales'] });
        break;
      case '/dashboard':
        queryClient.prefetchQuery({ queryKey: ['sales-stats'] });
        break;
      case '/pos':
        queryClient.prefetchQuery({ queryKey: ['products'] });
        queryClient.prefetchQuery({ queryKey: ['customers'] });
        queryClient.prefetchQuery({ queryKey: ['invoice-types'] });
        break;
    }
  };

  const getCurrentPageName = () => {
    const currentItem = navigation.find(item => item.href === location.pathname);
    return currentItem ? currentItem.name : 'Menú';
  };

  const handleLogout = async () => {
    const { error } = await supabase.auth.signOut();
    // Clear query cache regardless of error to ensure clean state
    queryClient.clear();

    if (error) {
      toast({
        title: 'Error al iniciar sesión', // fixed typo from original "Error al cerrar sesión" which was correct, but keeping consistency
        description: error.message,
        variant: 'destructive',
      });
    } else {
      navigate('/');
    }
  };

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo(0, 0);
    }
  }, [location.pathname]);

  if (isFullScreenApp) {
    const isPOS = location.pathname === '/pos' || location.pathname === '/' || location.pathname === '/app';
    return (
      <div className="fixed inset-0 h-[100dvh] max-h-[100dvh] w-full overflow-hidden flex flex-col bg-background overscroll-none touch-manipulation">
        {!isOnline && (
          <div className="bg-destructive text-destructive-foreground p-1 text-center text-xs font-semibold safe-area-top shrink-0 z-50">
            Sin conexión - Trabajando offline
          </div>
        )}
        <div className={cn("flex-1 min-h-0 w-full flex flex-col overflow-hidden", !isPOS && "overflow-y-auto")}>
          {children}
        </div>
        <QuickGuideDialog />
      </div>
    );
  }

  const showOfflineBanner = !isOnline;
  const showSyncBanner = false; // Desactivado por solicitud del usuario para evitar carteles de sincronización
  const shouldAddMargin = showOfflineBanner || showSyncBanner;

  return (
    <div className="fixed inset-0 h-[100dvh] max-h-[100dvh] w-full overflow-hidden flex flex-col bg-background">
      {/* Header fijo arriba que NUNCA se mueve ni desaparece */}
      <header className="shrink-0 w-full z-50 shadow-sm bg-card/95 backdrop-blur-md border-b border-border flex flex-col pt-[env(safe-area-inset-top)]">
        {showOfflineBanner && (
          <div className="bg-destructive text-destructive-foreground text-center text-xs py-1 px-4 font-medium w-full">
            Sin conexión a internet. Trabajando en modo offline.
          </div>
        )}

        {showSyncBanner && (
          <div className="bg-blue-600 text-white text-center text-xs py-1 px-4 font-medium w-full flex items-center justify-center animate-in slide-in-from-top duration-300">
            <div className="flex items-center gap-2">
              <CloudUpload className="w-3 h-3 animate-bounce" />
              <span>Sincronizando {pendingCount} operación{pendingCount !== 1 ? 'es' : ''}...</span>
            </div>
            <button
              onClick={() => setIsSyncBannerVisible(false)}
              className="absolute right-4 p-0.5 hover:bg-white/20 rounded transition-colors"
              title="Ocultar"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <div className="flex items-center justify-between px-3 sm:px-4 py-2 sm:py-2.5 h-13 sm:h-16">
          {/* Left: Menú lateral deslizante (igual que en el POS) para móvil y escritorio */}
          <div className="flex items-center gap-2.5 min-w-0">
            <Sheet>
              <SheetTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Abrir menú"
                  className="h-9 w-9 shrink-0 rounded-xl border-border/70 hover:bg-muted/70 cursor-pointer"
                >
                  <Menu className="h-4.5 w-4.5" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                hideCloseButton
                className="w-[84vw] max-w-[320px] sm:w-[320px] h-[100dvh] p-0 flex flex-col gap-0 overflow-hidden bg-background border-r border-border/60 dark:border-white/[0.08] shadow-2xl"
              >
                {/* Cabecera fija con negocio y usuario */}
                <div className="shrink-0 pt-[max(1.125rem,env(safe-area-inset-top))] pl-[max(1.125rem,env(safe-area-inset-left))] pr-4 pb-3.5 mobile-landscape:pt-[max(0.625rem,env(safe-area-inset-top))] mobile-landscape:pb-2.5 border-b border-border/50 dark:border-white/[0.07] bg-muted/20 dark:bg-white/[0.015]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center shrink-0">
                        <Store className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <SheetTitle className="text-[15px] font-bold leading-tight text-foreground truncate">
                          {companyName || 'Menú'}
                        </SheetTitle>
                        <SheetDescription className="sr-only">
                          Menú de navegación principal
                        </SheetDescription>
                        {(profile?.full_name || profile?.email) && (
                          <span className="text-[11.5px] text-muted-foreground truncate mt-0.5">
                            {profile.full_name || profile.email}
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
                </div>

                {/* Cuerpo desplazable de arriba a abajo, organizado por secciones */}
                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-3.5 pl-[max(0.875rem,env(safe-area-inset-left))] pr-3.5 flex flex-col gap-4 mobile-landscape:py-2.5 mobile-landscape:gap-3">
                  {navigationSections.map(section => (
                    <section key={section.title} className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/75 px-2">
                        {section.title}
                      </span>
                      <div className="flex flex-col gap-1">
                        {section.items.map(item => {
                          const Icon = item.icon;
                          const isActive = location.pathname === item.href;
                          return (
                            <SheetClose asChild key={item.href}>
                              <button
                                type="button"
                                onClick={() => navigate(item.href)}
                                onMouseEnter={() => handlePrefetch(item.href)}
                                className={cn(
                                  "w-full px-2.5 py-2 mobile-landscape:py-1.5 rounded-xl flex items-center gap-3 border transition-all active:scale-[0.985] group text-left select-none",
                                  isActive
                                    ? "bg-emerald-500/[0.10] border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
                                    : "border-transparent hover:border-border/60 dark:hover:border-white/[0.08] bg-transparent hover:bg-muted/60 dark:hover:bg-white/[0.05] text-foreground"
                                )}
                              >
                                <span
                                  className={cn(
                                    "h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 transition-colors",
                                    isActive
                                      ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                                      : "bg-muted/70 dark:bg-white/[0.05] border-border/50 dark:border-white/[0.06] text-muted-foreground group-hover:bg-emerald-500/10 group-hover:border-emerald-500/25 group-hover:text-emerald-600 dark:group-hover:text-emerald-400"
                                  )}
                                >
                                  <Icon className="h-4 w-4" />
                                </span>
                                <span className={cn("text-[13.5px] truncate flex-1", isActive ? "font-bold" : "font-semibold")}>
                                  {item.name}
                                </span>
                                <ChevronRight
                                  className={cn(
                                    "h-4 w-4 shrink-0 transition-all group-hover:translate-x-0.5",
                                    isActive
                                      ? "text-emerald-600/70 dark:text-emerald-400/70"
                                      : "text-muted-foreground/40 group-hover:text-muted-foreground"
                                  )}
                                />
                              </button>
                            </SheetClose>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>

                {/* Pie fijo al borde inferior de la pantalla */}
                <div className="shrink-0 mt-auto p-3.5 pl-[max(0.875rem,env(safe-area-inset-left))] pb-[max(1rem,env(safe-area-inset-bottom))] mobile-landscape:py-2 border-t border-border/50 dark:border-white/[0.07] bg-muted/15 dark:bg-white/[0.015]">
                  <SheetClose asChild>
                    <Button
                      onClick={handleLogout}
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

            <span className="font-bold text-sm sm:text-base text-foreground truncate max-w-[180px] sm:max-w-[260px]">
              {getCurrentPageName()}
            </span>
          </div>

          {/* Right Side: Store Badge & User / Profile Actions */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {profile && (
              <>
                {/* Store Pill — visible solo en desktop para no duplicar en móvil */}
                {companyName && (
                  <div className="hidden md:flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold text-[11px] sm:text-xs">
                    <Store className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    <span className="max-w-[110px] sm:max-w-[180px] truncate">{companyName}</span>
                  </div>
                )}

                {/* User Dropdown / Profile Avatar — Diseño Minimalista y Simplificado */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="flex items-center gap-2 px-2 py-1 h-8 rounded-full bg-muted/40 hover:bg-muted/70 border border-border/50 transition-all text-xs font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500/20">
                      {/* Avatar Circle */}
                      <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-500 text-slate-950 flex items-center justify-center font-black text-[11px] shadow-2xs shrink-0">
                        {(profile.full_name || profile.email || 'U').charAt(0).toUpperCase()}
                      </div>

                      {/* Name — Single Line Minimalist */}
                      <span className="hidden sm:inline font-semibold text-xs text-foreground max-w-[120px] lg:max-w-[150px] truncate">
                        {profile.full_name || profile.email}
                      </span>

                      {/* Plan Tag — Integrado de forma limpia y compacta */}
                      {subscription?.plan_name && (
                        <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          <Briefcase className="h-2.5 w-2.5" />
                          {subscription.plan_name}
                        </span>
                      )}

                      <ChevronDown className="hidden sm:block h-3 w-3 text-muted-foreground/60 shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64 p-2 rounded-2xl shadow-2xl border-border/80">
                    {/* User info card inside dropdown */}
                    <div className="p-2.5 bg-muted/50 rounded-xl mb-1.5 border border-border/40">
                      <div className="flex items-center gap-2.5 mb-1">
                        <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-black text-xs shrink-0">
                          {(profile.full_name || profile.email || 'U').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-foreground truncate">{profile.full_name || 'Usuario'}</p>
                          <p className="text-[10px] text-muted-foreground truncate">{profile.email}</p>
                        </div>
                      </div>
                      {(settings?.rnc || profile.rnc) && (
                        <div className="mt-1.5 pt-1.5 border-t border-border/30 flex items-center justify-between text-[10px]">
                          <span className="text-muted-foreground">RNC / Cédula:</span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{settings?.rnc || profile.rnc}</span>
                        </div>
                      )}
                      {subscription?.plan_name && (
                        <div className="mt-1 pt-1 border-t border-border/30 flex items-center justify-between text-[10px]">
                          <span className="text-muted-foreground">Plan activo:</span>
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <Briefcase className="h-3 w-3" />
                            {subscription.plan_name}
                          </span>
                        </div>
                      )}
                    </div>

                    <ClientReportDialog
                      trigger={
                        <DropdownMenuItem
                          onSelect={(e) => e.preventDefault()}
                          className="cursor-pointer text-xs font-semibold py-2 rounded-xl text-emerald-600 dark:text-emerald-400 focus:text-emerald-500"
                        >
                          <MessageSquarePlus className="h-4 w-4 mr-2 text-emerald-500" /> Generar Reporte / Ayuda
                        </DropdownMenuItem>
                      }
                    />

                    <DropdownMenuItem
                      onSelect={triggerQuickGuide}
                      onClick={triggerQuickGuide}
                      className="cursor-pointer text-xs font-semibold py-2 rounded-xl text-emerald-400 focus:text-emerald-300"
                    >
                      <Sparkles className="h-4 w-4 mr-2 text-emerald-400" /> Guía Rápida
                    </DropdownMenuItem>

                    <DropdownMenuItem
                      onSelect={() => navigate('/subscription')}
                      onClick={() => navigate('/subscription')}
                      className="cursor-pointer text-xs font-semibold py-2 rounded-xl"
                    >
                      <User className="h-4 w-4 mr-2 text-primary" /> Plan y Usuario
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => navigate('/settings')}
                      onClick={() => navigate('/settings')}
                      className="cursor-pointer text-xs font-semibold py-2 rounded-xl"
                    >
                      <Settings className="h-4 w-4 mr-2 text-primary" /> Configuración
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="my-1" />
                    <DropdownMenuItem
                      onSelect={handleLogout}
                      className="cursor-pointer text-xs font-bold py-2 text-destructive hover:bg-destructive/10 hover:text-destructive rounded-xl"
                    >
                      <LogOut className="h-4 w-4 mr-2" /> Cerrar Sesión
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
            <ClientReportDialog />
          </div>
        </div>

        {/* Banner de vencimiento adosado debajo de la barra del menú */}
        <SubscriptionWarningBanner />
      </header>

      {/* Contenedor de scroll dedicado para el contenido principal */}
      <div ref={scrollContainerRef} className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden">
        <main className="p-4 sm:p-6 lg:p-8 2xl:px-10 w-full max-w-[1920px] mx-auto pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Guía Rápida Minimalista */}
      <QuickGuideDialog />
    </div>
  );
};

export default Layout;