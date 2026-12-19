import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { lazy, Suspense, useEffect, useMemo } from "react";
import { OfflineIndicator } from "@/components/OfflineIndicator";
import { LoadingLogo } from "@/components/ui/loading-logo";
import { supabase } from "@/integrations/supabase/client";
import { shopperSupabase } from "@/integrations/supabase/shopperClient";
import ProtectedRoute from "./components/ProtectedRoute";
import RoleRedirect from "./components/RoleRedirect";
import RootRoute from "./components/RootRoute";
import { ScrollUnlocker } from "./components/ScrollUnlocker";
import { MasterDataProvider } from "@/providers/MasterDataProvider";
import { initializePaddle } from "@paddle/paddle-js";
import { isNativeApp } from "@/utils/platform";

// Lazy load components for code splitting
const Layout = lazy(() => import("./components/Layout"));
const Dashboard = lazy(() => import("./components/Dashboard"));
const POS = lazy(() => import("./components/POS"));
const Products = lazy(() => import("./components/Products"));
const Customers = lazy(() => import("./components/Customers"));
const Suppliers = lazy(() => import("./components/Suppliers"));
const Invoices = lazy(() => import("./components/Invoices"));
const Reports = lazy(() => import("./components/Reports"));
const Settings = lazy(() => import("./components/Settings"));
const Employees = lazy(() => import("./components/Employees"));
const Auth = lazy(() => import("./pages/Auth"));
const MiTienda = lazy(() => import("./pages/MiTienda"));
const Accounting = lazy(() => import("./components/Accounting"));
const Bank = lazy(() => import("./components/Bank"));
const Payroll = lazy(() => import("./components/Payroll"));
const Tienda = lazy(() => import("./pages/Tienda"));
const MesaOrder = lazy(() => import("./pages/MesaOrder"));
const BuscarTienda = lazy(() => import("./pages/BuscarTienda"));
const NotFound = lazy(() => import("./pages/NotFound"));
const UserSubscription = lazy(() => import("./pages/UserSubscription"));
const SubscriptionExpired = lazy(() => import("./pages/SubscriptionExpired"));
const SuperAdmin = lazy(() => import("./pages/admin/SuperAdmin"));
const StoreSuspended = lazy(() => import("./pages/StoreSuspended"));
const Delivery = lazy(() => import("./components/Delivery"));
const Kitchen = lazy(() => import("./components/KitchenDisplay"));
const CustomerDisplay = lazy(() => import("./pages/CustomerDisplay"));
const Attendance = lazy(() => import("./components/Attendance"));
const AttendanceKiosk = lazy(() => import("./pages/AttendanceKiosk"));
const DigitalServicesDashboard = lazy(() => import("./components/DigitalServicesDashboard"));
// Landing ya no se importa acá directo — ver RootRoute, que revisa la sesión
// antes de decidir si hace falta cargarla (evita bajar la landing completa
// de marketing para usuarios que ya tienen sesión iniciada).
const Onboarding = lazy(() => import("./pages/Onboarding"));

// Legal Pages
const Terms = lazy(() => import("./pages/legal/Terms"));
const Privacy = lazy(() => import("./pages/legal/Privacy"));
const Refunds = lazy(() => import("./pages/legal/Refunds"));
const AccountDeletion = lazy(() => import("./pages/legal/AccountDeletion"));

// Loading fallback component
const PageLoader = () => (
  <div className="fixed inset-0 flex items-center justify-center bg-background z-[9999]">
    <LoadingLogo />
  </div>
);

const App = () => {
  // Memoize QueryClient to prevent recreation on re-renders
  const queryClient = useMemo(() => new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: 'offlineFirst',
        gcTime: 1000 * 60 * 60 * 4,   // 4 hours — free RAM on mobile
        staleTime: 1000 * 60 * 5,     // 5 min fresh
        refetchOnWindowFocus: false,
        refetchOnReconnect: 'always',
        refetchOnMount: false,         // CRITICAL: keep false — true causes query storms on Dashboard
        retry: 1,
        retryDelay: 1500,
        throwOnError: false,
      },
      mutations: {
        networkMode: 'offlineFirst',
        retry: 0,
      }
    },
  }), []);

  // Precarga silenciosa en tiempo inactivo de módulos pesados para transición instantánea
  useEffect(() => {
    const preloadModules = () => {
      import("./components/Layout");
      import("./components/POS");
      import("./components/Dashboard");
      import("./components/Products");
    };

    if (typeof window !== 'undefined') {
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(preloadModules);
      } else {
        setTimeout(preloadModules, 800);
      }
    }
  }, []);

  // Global listener for Merchant (App) session
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      console.log(`🔑 Auth event: ${event}`);
      if (event === 'SIGNED_OUT' && !session) {
        console.log(`🚪 Clearing React Query cache due to auth event: ${event}`);
        queryClient.clear();
        
        Object.keys(localStorage).forEach(key => {
            if (
              key === 'cobro_last_user_id' ||
              key.includes('cobro_user_store_cache') ||
              key.includes('cobro_user_profile_cache') ||
              key.startsWith('posSettings_')
            ) {
              localStorage.removeItem(key);
            }
          });

          // Clear IndexedDB cache to prevent cross-store data contamination
          import('@/lib/offlineDB').then(({ offlineDB, OfflineStore }) => {
            const storesToClear = [
              OfflineStore.PRODUCTS,
              OfflineStore.CUSTOMERS,
              OfflineStore.CATEGORIES,
              OfflineStore.INVOICE_TYPES,
              OfflineStore.EXPENSES,
              OfflineStore.CASH_SESSIONS,
              OfflineStore.INVENTORY_MOVEMENTS,
              OfflineStore.FIXED_EXPENSES,
              OfflineStore.SUPPLIER_DEBTS,
              OfflineStore.SALES,
              OfflineStore.SETTINGS,
              OfflineStore.SYNC_QUEUE
            ];
            storesToClear.forEach(store => {
              offlineDB.clear(store).catch(err => console.error(`Error clearing offline store ${store}:`, err));
            });
          }).catch(err => console.error('Error importing offlineDB on sign out:', err));
      }
    });
    return () => subscription.unsubscribe();
  }, [queryClient]);

  // Global listener for Shopper (Store) session
  useEffect(() => {
    const { data: { subscription } } = shopperSupabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        // Clear shopper specific data
        queryClient.invalidateQueries({ queryKey: ['shopper-orders'] });
        localStorage.removeItem('shopper_profile');
      }
    });
    return () => subscription.unsubscribe();
  }, [queryClient]);

  // Initialize Paddle globally (solo en web — nunca en apps nativas iOS/Android)
  useEffect(() => {
    if (isNativeApp()) return;
    const rawToken = import.meta.env.VITE_PADDLE_CLIENT_TOKEN || '';
    const cleanToken = rawToken.replace(/['"]/g, '').trim();

    if (!cleanToken || cleanToken === 'test_token') {
      console.warn("⚠️ Paddle Client Token no configurado en .env");
      return;
    }

    const env = cleanToken.startsWith('test_') || cleanToken.startsWith('sandbox_') ? 'sandbox' : 'production';

    initializePaddle({
      environment: env as 'sandbox' | 'production',
      token: cleanToken,
    }).then(
      (paddleInstance) => {
        if (paddleInstance) {
          console.log(`✅ Paddle initialized successfully (${env})`);
        }
      }
    ).catch(err => console.error("❌ Failed to initialize Paddle", err));
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <MasterDataProvider>
          <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ScrollUnlocker />
          <OfflineIndicator />
          <Suspense fallback={<PageLoader />}>
            <Routes>
              {/* Public routes - no auth required */}
              <Route path="/" element={<RootRoute />} />
              <Route path="/inicio" element={<RootRoute />} />
              <Route path="/landing" element={<RootRoute />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/store-suspended" element={<StoreSuspended />} />
              <Route path="/tienda/:slug" element={<Tienda />} />
              <Route path="/mesa/:slug/:tableName" element={<MesaOrder />} />
              <Route path="/mesa/:slug" element={<MesaOrder />} />
              <Route path="/buscar-tienda" element={<BuscarTienda />} />
              <Route path="/terminos" element={<Terms />} />
              <Route path="/privacidad" element={<Privacy />} />
              <Route path="/reembolsos" element={<Refunds />} />
              <Route path="/eliminar-cuenta" element={<AccountDeletion />} />

              {/* Visor de Clientes (Customer-Facing Display Kiosk para Tablets) - 100% Público y sin sesión */}
              <Route path="/customer-display" element={<Suspense fallback={<PageLoader />}><CustomerDisplay /></Suspense>} />
              <Route path="/visor" element={<Suspense fallback={<PageLoader />}><CustomerDisplay /></Suspense>} />
              <Route path="/display" element={<Suspense fallback={<PageLoader />}><CustomerDisplay /></Suspense>} />
              <Route path="/cfd" element={<Suspense fallback={<PageLoader />}><CustomerDisplay /></Suspense>} />

              {/* Kiosko de Asistencia con Reconocimiento Facial (Dispositivo móvil vinculado por QR) */}
              <Route path="/asistencia-camara" element={<Suspense fallback={<PageLoader />}><AttendanceKiosk /></Suspense>} />
              <Route path="/kiosko-asistencia" element={<Suspense fallback={<PageLoader />}><AttendanceKiosk /></Suspense>} />

              {/* Full-screen protected routes - NO Layout header */}
              <Route
                path="/kitchen"
                element={
                  <ProtectedRoute>
                    <Suspense fallback={<PageLoader />}>
                      <Kitchen />
                    </Suspense>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/delivery"
                element={
                  <ProtectedRoute>
                    <Suspense fallback={<PageLoader />}>
                      <Delivery />
                    </Suspense>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/onboarding"
                element={
                  <ProtectedRoute>
                    <Suspense fallback={<PageLoader />}>
                      <Onboarding />
                    </Suspense>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/subscription-expired"
                element={
                  <ProtectedRoute>
                    <Suspense fallback={<PageLoader />}>
                      <SubscriptionExpired />
                    </Suspense>
                  </ProtectedRoute>
                }
              />

              {/* Protected routes - auth required, with Layout */}
              <Route
                path="/*"
                element={
                  <ProtectedRoute>
                    <Layout>
                      <Suspense fallback={<PageLoader />}>
                        <Routes>
                          <Route path="/app" element={<RoleRedirect />} />
                          <Route path="/dashboard" element={<Dashboard />} />
                          <Route path="/pos" element={<POS />} />
                          <Route path="/products" element={<Products />} />
                          <Route path="/customers" element={<Customers />} />
                          <Route path="/suppliers" element={<Suppliers />} />
                          <Route path="/invoices" element={<Invoices />} />
                          <Route path="/reports" element={<Reports />} />
                          <Route path="/settings" element={<Settings />} />
                          <Route path="/employees" element={<Employees />} />
                          <Route path="/attendance" element={<Attendance />} />
                          <Route path="/asistencia" element={<Attendance />} />
                          <Route path="/mi-tienda" element={<MiTienda />} />
                          <Route path="/accounting" element={<Accounting />} />
                          <Route path="/banco" element={<Bank />} />
                          <Route path="/payroll" element={<Payroll />} />
                          <Route path="/subscription" element={<UserSubscription />} />
                          <Route path="/servicios-digitales" element={<DigitalServicesDashboard />} />
                          <Route path="/admin/super-panel" element={<SuperAdmin />} />
                          <Route path="*" element={<NotFound />} />
                        </Routes>
                      </Suspense>
                    </Layout>
                  </ProtectedRoute>
                }
              />
            </Routes>
          </Suspense>
        </BrowserRouter>
        </MasterDataProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;
