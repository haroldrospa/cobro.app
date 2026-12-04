import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Home,
  ShoppingCart,
  Package,
  Users,
  MoreHorizontal,
  Bike,
  ChefHat,
  X,
  FileText,
  BarChart,
  Settings,
  Briefcase,
  User,
  Database,
  LogOut,
  Truck,
  Landmark,
  Smartphone,
  ChevronRight,
} from 'lucide-react';
import { useUserProfile } from '@/hooks/useUserProfile';
import { usePlatformAdmin } from '@/hooks/usePlatformAdmin';
import { useBusinessType } from '@/hooks/useBusinessType';
import { supabase } from '@/integrations/supabase/client';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { invalidateSessionCache } from '@/lib/authSession';

import { triggerHaptic } from '@/lib/haptics';

/**
 * Barra de navegación inferior para mobile.
 * Solo se muestra en pantallas < md (768px).
 * Muestra POS, Dashboard, Productos, Clientes y "Más" (menú lateral izquierdo).
 */
export const MobileBottomNav: React.FC = () => {
  const location = useLocation();
  const { profile } = useUserProfile();
  const { isPlatformAdmin } = usePlatformAdmin();
  const { hasKitchenDisplay, hasDelivery, hasDigitalServices } = useBusinessType();
  const [moreOpen, setMoreOpen] = React.useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const navigate = useNavigate();

  React.useEffect(() => {
    if (!moreOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [moreOpen]);

  // No mostrar en rutas de pantalla completa o panel maestro
  const hiddenRoutes = ['/', '/pos', '/kitchen', '/delivery', '/auth', '/admin'];
  const isHiddenRoute = hiddenRoutes.some(r =>
    r === '/' ? location.pathname === '/' : location.pathname.startsWith(r)
  );

  // Para kitchen/delivery, mostrar su única opción
  const isKitchen = profile?.role === 'kitchen';
  const isDelivery = profile?.role === 'delivery';

  if (isHiddenRoute && !isKitchen && !isDelivery) return null;

  const handleLogout = async () => {
    triggerHaptic('medium');
    setMoreOpen(false);
    invalidateSessionCache();
    await supabase.auth.signOut();
    queryClient.clear();
    navigate('/');
  };

  // Items principales del bottom nav (roles específicos)
  const primaryItems = React.useMemo(() => {
    if (isKitchen) return [{ name: 'Cocina', href: '/kitchen', icon: ChefHat }];
    if (isDelivery) return [{ name: 'Delivery', href: '/delivery', icon: Bike }];

    const isStaff = profile?.role === 'staff' || profile?.role === 'cashier';
    const isAccountant = profile?.role === 'accountant';

    if (isAccountant) {
      return [
        { name: 'Contabilidad', href: '/accounting', icon: FileText },
        { name: 'Banco', href: '/banco', icon: Landmark },
        { name: 'Proveedores', href: '/suppliers', icon: Truck },
        { name: 'Reportes', href: '/reports', icon: BarChart },
        ...(hasDigitalServices ? [{ name: 'Servicios', href: '/servicios-digitales', icon: Smartphone }] : []),
        { name: 'Facturas', href: '/invoices', icon: FileText },
      ];
    }

    if (isStaff) {
      return [
        { name: 'POS', href: '/pos', icon: ShoppingCart },
        ...(hasDelivery ? [{ name: 'Delivery', href: '/delivery', icon: Bike }] : []),
        { name: 'Clientes', href: '/customers', icon: Users },
      ];
    }

    // Admin/manager: 4 tabs principales
    return [
      { name: 'POS', href: '/pos', icon: ShoppingCart },
      { name: 'Inicio', href: '/dashboard', icon: Home },
      { name: 'Productos', href: '/products', icon: Package },
      { name: 'Contabilidad', href: '/accounting', icon: FileText },
    ];
  }, [profile, hasKitchenDisplay, hasDelivery, hasDigitalServices, isKitchen, isDelivery]);

  // Items del menú "Más"
  const moreItems = React.useMemo(() => {
    const isStaff = profile?.role === 'staff' || profile?.role === 'cashier';
    const isAccountant = profile?.role === 'accountant';
    if (isStaff || isAccountant) return [];

    return [
      ...(hasDelivery ? [{ name: 'Delivery', href: '/delivery', icon: Bike }] : []),
      ...(hasKitchenDisplay ? [{ name: 'Cocina', href: '/kitchen', icon: ChefHat }] : []),
      ...(hasDigitalServices ? [{ name: 'Servicios', href: '/servicios-digitales', icon: Smartphone }] : []),
      { name: 'Facturas', href: '/invoices', icon: FileText },
      { name: 'Reportes', href: '/reports', icon: BarChart },
      { name: 'Banco', href: '/banco', icon: Landmark },
      { name: 'Clientes', href: '/customers', icon: Users },
      { name: 'Proveedores', href: '/suppliers', icon: Truck },
      { name: 'Empleados', href: '/employees', icon: Users },
      { name: 'Nómina', href: '/payroll', icon: Briefcase },
      { name: 'Plan y Usuario', href: '/subscription', icon: User },
      { name: 'Configuración', href: '/settings', icon: Settings },
      ...(isPlatformAdmin
        ? [{ name: 'Panel Maestro', href: '/admin/super-panel', icon: Database }]
        : []),
    ];
  }, [profile, hasKitchenDisplay, hasDelivery, hasDigitalServices, isPlatformAdmin]);

  return (
    <>
      {/* Overlay oscuro cuando el menú lateral "Más" está abierto */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs md:hidden animate-in fade-in duration-200"
          onClick={() => {
            triggerHaptic('light');
            setMoreOpen(false);
          }}
        />
      )}

      {/* Menú lateral izquierdo de arriba a abajo con opciones en lista vertical */}
      <aside
        aria-label="Menú de navegación"
        aria-hidden={!moreOpen}
        className={cn(
          'fixed inset-y-0 left-0 z-[60] w-[82vw] max-w-[300px] h-[100dvh] md:hidden',
          'flex flex-col bg-background border-r border-border/60 dark:border-white/[0.08] shadow-2xl',
          'transition-transform duration-300 ease-out',
          moreOpen ? 'translate-x-0 pointer-events-auto' : '-translate-x-full pointer-events-none'
        )}
      >
        {/* Cabecera fija con safe-area */}
        <div className="shrink-0 flex items-center justify-between gap-2 pt-[max(1rem,env(safe-area-inset-top))] pl-[max(1rem,env(safe-area-inset-left))] pr-3 pb-3 mobile-landscape:pt-[max(0.625rem,env(safe-area-inset-top))] mobile-landscape:pb-2 border-b border-border/50 dark:border-white/[0.06]">
          <div className="flex flex-col min-w-0">
            <span className="font-bold text-base leading-tight text-foreground truncate">Menú</span>
            {profile?.full_name && (
              <span className="text-[11px] text-muted-foreground truncate mt-0.5">
                {profile.full_name}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Cerrar menú"
            onClick={() => {
              triggerHaptic('light');
              setMoreOpen(false);
            }}
            className="h-8 w-8 rounded-full bg-muted/60 hover:bg-muted dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-muted-foreground hover:text-foreground flex items-center justify-center active:scale-95 transition-all shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Lista vertical desplazable */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-3 flex flex-col gap-1.5 mobile-landscape:py-2 mobile-landscape:gap-1">
          {moreItems.map(item => {
            const Icon = item.icon;
            const isActive = location.pathname === item.href;
            return (
              <Link
                key={item.href}
                to={item.href}
                onClick={() => {
                  triggerHaptic('light');
                  setMoreOpen(false);
                  navigate(item.href);
                }}
                className={cn(
                  'w-full h-11 mobile-landscape:h-9 px-3 rounded-xl border flex items-center gap-3 transition-all duration-200 active:scale-[0.98] group select-none',
                  isActive
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-600 border-emerald-500 text-white shadow-sm shadow-emerald-500/15'
                    : 'bg-muted/30 dark:bg-white/[0.02] hover:bg-muted/70 dark:hover:bg-white/[0.06] border-border/40 dark:border-white/[0.05] text-foreground/90 hover:text-foreground'
                )}
              >
                <Icon
                  className={cn(
                    'h-4.5 w-4.5 shrink-0 transition-colors duration-200',
                    isActive
                      ? 'text-white'
                      : 'text-muted-foreground group-hover:text-emerald-500 dark:group-hover:text-emerald-400'
                  )}
                />
                <span className={cn('text-[13px] truncate flex-1 text-left transition-colors duration-200', isActive ? 'font-semibold text-white' : 'font-medium')}>
                  {item.name}
                </span>
                <ChevronRight
                  className={cn(
                    'h-4 w-4 shrink-0 transition-colors duration-200',
                    isActive ? 'text-white/80' : 'text-muted-foreground/50 group-hover:text-muted-foreground'
                  )}
                />
              </Link>
            );
          })}
        </div>

        {/* Pie fijo con Cerrar sesión */}
        <div className="shrink-0 p-3 pl-[max(0.75rem,env(safe-area-inset-left))] pb-[max(1rem,env(safe-area-inset-bottom))] mobile-landscape:py-2 border-t border-border/50 dark:border-white/[0.06]">
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center justify-center gap-2 w-full h-11 mobile-landscape:h-9 rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-500 dark:text-rose-400 hover:bg-rose-500/20 transition-all duration-200 active:scale-[0.98] group select-none"
          >
            <LogOut className="h-4.5 w-4.5 text-rose-500 dark:text-rose-400 transition-colors" />
            <span className="text-sm font-semibold">
              Salir
            </span>
          </button>
        </div>
      </aside>

      {/* Barra de tabs inferior */}
      <nav 
        className="fixed left-4 right-4 z-40 md:hidden select-none"
        style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-stretch bg-card/95 border border-border/80 shadow-[0_20px_40px_-10px_rgba(0,0,0,0.35)] rounded-[24px] overflow-hidden">
          {primaryItems.map(item => {
            const Icon = item.icon;
            const isActive = location.pathname === item.href ||
              (item.href === '/pos' && location.pathname === '/');
            return (
              <Link
                key={item.href}
                to={item.href}
                onClick={() => {
                  triggerHaptic('light');
                  setMoreOpen(false);
                  navigate(item.href);
                }}
                className={cn(
                  'relative flex-1 flex flex-col items-center justify-center py-3 min-h-[64px] gap-1 transition-all duration-200 active:scale-[0.92]',
                  isActive
                    ? 'text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className={cn('h-[22px] w-[22px] transition-transform duration-200', isActive && 'scale-110 drop-shadow-xs')} />
                <span className="text-[10px] font-bold tracking-tight">{item.name}</span>
                {isActive && (
                  <motion.div
                    layoutId="mobile-nav-indicator"
                    className="absolute bottom-0 h-1.5 w-10 rounded-t-full bg-primary"
                    transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                  />
                )}
              </Link>
            );
          })}

          {/* Botón "Más" */}
          {moreItems.length > 0 && (
            <button
              onClick={() => {
                triggerHaptic('light');
                setMoreOpen(v => !v);
              }}
              className={cn(
                'relative flex-1 flex flex-col items-center justify-center py-3 min-h-[64px] gap-1 transition-all duration-200 active:scale-[0.92]',
                moreOpen ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <MoreHorizontal className={cn('h-[22px] w-[22px] transition-transform duration-200', moreOpen && 'scale-110')} />
              <span className="text-[10px] font-bold tracking-tight">Más</span>
              {moreOpen && (
                  <motion.div
                    layoutId="mobile-nav-indicator"
                    className="absolute bottom-0 h-1.5 w-10 rounded-t-full bg-primary"
                    transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                  />
              )}
            </button>
          )}
        </div>
      </nav>
    </>
  );
};
