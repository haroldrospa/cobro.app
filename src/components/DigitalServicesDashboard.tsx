import React, { useState, useMemo, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Smartphone,
  Search,
  Printer,
  Plus,
  CheckCircle2,
  AlertCircle,
  Activity,
  Eye,
  EyeOff,
  ArrowRight,
} from 'lucide-react';
import { useDigitalServices, useDigitalTransactions } from '@/hooks/useDigitalServices';
import { useOfficialBankAccounts } from '@/hooks/useOfficialBankAccounts';
import { DigitalServicesPOSDialog } from '@/components/pos/DigitalServicesPOSDialog';
import { Label } from '@/components/ui/label';
import { BrandLogo } from '@/components/pos/BrandLogo';
import { CommissionRatesGrid } from '@/components/digital-services/CommissionRatesGrid';
import { BankTransferTopUpDialog } from '@/components/digital-services/BankTransferTopUpDialog';
import { TopupRequestsApprovalList } from '@/components/digital-services/TopupRequestsApprovalList';
import { WalletMovementsHistory } from '@/components/digital-services/WalletMovementsHistory';
import { cn } from '@/lib/utils';

export const DigitalServicesDashboard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('history');
  const [dateFilter, setDateFilter] = useState<'today' | 'this_week' | 'this_month' | 'all'>('today');
  const [searchTerm, setSearchTerm] = useState('');
  const [isSellDialogOpen, setIsSellDialogOpen] = useState(false);
  const [isTopUpDialogOpen, setIsTopUpDialogOpen] = useState(false);

  const {
    wallet,
    config,
    updateApiConfig,
    isUpdatingConfig,
    checkHealth
  } = useDigitalServices();

  const { activeAccounts: officialAccounts } = useOfficialBankAccounts();

  // Estados para Configuración de Credenciales API RecargameYa
  const [apiKey, setApiKey] = useState('pk_sandbox_UEWVseb7nfvpqEpzOAtqy1DZtmGCdyQ7');
  const [apiSecret, setApiSecret] = useState('sk_sandbox_sGBhA4YrrxDDoJfovfaYn2MHQIJ7iMM1PBeBiu5SgowcfzU8');
  const [apiEnv, setApiEnv] = useState<'sandbox' | 'production'>('sandbox');
  const [apiBaseUrl, setApiBaseUrl] = useState('https://recargameya.com/api/v1/public');
  const [showSecret, setShowSecret] = useState(false);
  const [healthStatus, setHealthStatus] = useState<any | null>(null);
  const [isTestingHealth, setIsTestingHealth] = useState(false);

  useEffect(() => {
    if (config) {
      if (config.api_key) setApiKey(config.api_key);
      if (config.api_secret) setApiSecret(config.api_secret);
      if (config.api_environment) setApiEnv(config.api_environment);
      if (config.api_base_url) setApiBaseUrl(config.api_base_url);
    }
  }, [config]);

  const handleTestApiConnection = async () => {
    setIsTestingHealth(true);
    setHealthStatus(null);
    try {
      const res = await checkHealth();
      setHealthStatus(res);
    } catch (err: any) {
      setHealthStatus({ ok: false, error: err.message || 'Error al conectar' });
    } finally {
      setIsTestingHealth(false);
    }
  };

  const handleSaveApiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateApiConfig({
      apiKey,
      apiSecret,
      environment: apiEnv,
      baseUrl: apiBaseUrl,
    });
  };

  const { data: transactions = [] } = useDigitalTransactions({
    dateFilter: dateFilter,
    limit: 50
  });

  // Cálculos de KPIs del periodo
  const kpis = useMemo(() => {
    let totalGross = 0;
    let totalCommission = 0;
    let totalProviderCost = 0;

    transactions.forEach(tx => {
      if (tx.status === 'completed') {
        totalGross += Number(tx.amount || 0);
        totalCommission += Number(tx.commission || 0);
        totalProviderCost += Number(tx.amount_charged || 0);
      }
    });

    return {
      totalGross,
      totalCommission,
      totalProviderCost,
      count: transactions.length
    };
  }, [transactions]);

  // Filtro de búsqueda en vivo
  const filteredTransactions = useMemo(() => {
    if (!searchTerm) return transactions;
    const term = searchTerm.toLowerCase();
    return transactions.filter(tx =>
      tx.target_number.toLowerCase().includes(term) ||
      tx.carrier.toLowerCase().includes(term) ||
      tx.client_reference_id.toLowerCase().includes(term)
    );
  }, [transactions, searchTerm]);

  const handlePrintSettlementReport = () => {
    const printWindow = window.open('', '_blank', 'width=450,height=600');
    if (!printWindow) return;

    printWindow.document.write(`
      <html>
        <head>
          <title>Cuadre de Servicios Digitales</title>
          <style>
            body { font-family: sans-serif; font-size: 13px; margin: 20px; color: #111; }
            .header { text-align: center; border-bottom: 2px solid #333; padding-bottom: 10px; margin-bottom: 15px; }
            .kpi-box { background: #f4f4f5; padding: 10px; border-radius: 6px; margin-bottom: 10px; }
            .row { display: flex; justify-content: space-between; margin: 6px 0; }
            .font-bold { font-weight: bold; }
            .text-xl { font-size: 18px; }
            .divider { border-top: 1px dashed #999; margin: 12px 0; }
            .profit { color: #16a34a; font-weight: bold; }
          </style>
        </head>
        <body>
          <div class="header">
            <h2 style="margin: 0;">REPORTE DE CUADRE: SERVICIOS DIGITALES</h2>
            <p style="margin: 4px 0; color: #666;">CobroApp &bull; Plataforma de Recargas</p>
            <small>Generado: ${new Date().toLocaleString()}</small>
          </div>

          <div class="kpi-box">
            <div class="row"><span>Período:</span><span class="font-bold">${dateFilter.toUpperCase()}</span></div>
            <div class="row"><span>Total Transacciones:</span><span class="font-bold">${kpis.count}</span></div>
          </div>

          <div class="divider"></div>

          <div class="row text-xl">
            <span>TOTAL RECAUDADO EN CAJA:</span>
            <span class="font-bold">RD$ ${kpis.totalGross.toFixed(2)}</span>
          </div>

          <div class="row profit text-xl">
            <span>GANANCIA COMERCIO (COMISIÓN):</span>
            <span>+ RD$ ${kpis.totalCommission.toFixed(2)}</span>
          </div>

          <div class="divider"></div>

          <div class="kpi-box" style="border: 1px solid #16a34a;">
            <div class="row font-bold text-xl">
              <span>MONTO A PAGAR A COBROAPP:</span>
              <span>RD$ ${kpis.totalProviderCost.toFixed(2)}</span>
            </div>
            <p style="font-size: 11px; margin: 5px 0 0 0; color: #555;">
              * Costo neto que corresponde a la plataforma. El dinero restante de comisiones pertenece íntegramente a tu negocio.
            </p>
          </div>

          <div class="divider"></div>
          <div style="text-align: center; font-size: 11px; color: #777; margin-top: 25px;">
            Firma Cajero: __________________________ &nbsp;&nbsp;&nbsp; Firma Administrador: __________________________
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 250);
  };

  const walletBalance = Number(wallet?.balance || 0);
  const showPeriodFilter = activeTab === 'history' || activeTab === 'settlement';

  return (
    <div className="w-full max-w-6xl mx-auto space-y-5">
      {/* 1. CABECERA MINIMALISTA Y RESPONSIVE */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-foreground truncate">
            Servicios Digitales
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Recargas, saldo disponible y comisiones
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-lg border-border/70 text-xs font-semibold gap-1.5"
            onClick={() => setIsTopUpDialogOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Recargar</span>
          </Button>

          <Button
            size="sm"
            className="h-9 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs gap-1.5"
            onClick={() => setIsSellDialogOpen(true)}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>Vender Recarga</span>
          </Button>
        </div>
      </div>

      {/* 2. RESUMEN FINANCIERO COMPACTO (2x2 en móvil, 4 cols en desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {/* Saldo */}
        <div className="rounded-xl border border-border/60 bg-card p-3 sm:p-4 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-muted-foreground truncate">
              Saldo disponible
            </span>
            <span
              className={cn(
                'h-2 w-2 rounded-full shrink-0',
                walletBalance < 100 ? 'bg-amber-500' : 'bg-emerald-500'
              )}
              title={walletBalance < 100 ? 'Saldo bajo' : 'Saldo activo'}
            />
          </div>
          <div className="text-base sm:text-xl font-bold text-foreground tabular-nums tracking-tight truncate">
            RD$ {walletBalance.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('wallet-movements')}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline w-fit cursor-pointer"
          >
            <span>Movimientos</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        {/* Recaudado */}
        <div className="rounded-xl border border-border/60 bg-card p-3 sm:p-4 flex flex-col justify-between gap-2 min-w-0">
          <span className="text-[11px] font-medium text-muted-foreground truncate">
            Recaudado
          </span>
          <div className="text-base sm:text-xl font-bold text-foreground tabular-nums tracking-tight truncate">
            RD$ {kpis.totalGross.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-muted-foreground truncate">
            {kpis.count} {kpis.count === 1 ? 'venta' : 'ventas'}
          </span>
        </div>

        {/* Ganancia */}
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-3 sm:p-4 flex flex-col justify-between gap-2 min-w-0">
          <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 truncate">
            Tu ganancia
          </span>
          <div className="text-base sm:text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums tracking-tight truncate">
            +RD$ {kpis.totalCommission.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-muted-foreground truncate">
            Comisión neta
          </span>
        </div>

        {/* A liquidar */}
        <div className="rounded-xl border border-border/60 bg-card p-3 sm:p-4 flex flex-col justify-between gap-2 min-w-0">
          <span className="text-[11px] font-medium text-muted-foreground truncate">
            A liquidar
          </span>
          <div className="text-base sm:text-xl font-bold text-foreground tabular-nums tracking-tight truncate">
            RD$ {kpis.totalProviderCost.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-muted-foreground truncate">
            Costo CobroApp
          </span>
        </div>
      </div>

      {/* 3. PESTAÑAS + FILTRO DE PERÍODO */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          {/* Scroll horizontal limpio desde la izquierda, nunca corta la primera pestaña */}
          <div className="w-full lg:w-auto overflow-x-auto no-scrollbar">
            <TabsList className="inline-flex w-max min-w-full sm:min-w-0 justify-start bg-muted/50 p-1 rounded-xl gap-0.5 h-auto">
              <TabsTrigger value="history" className="rounded-lg px-3 py-1.5 text-xs font-medium shrink-0">
                Ventas
              </TabsTrigger>
              <TabsTrigger value="wallet-movements" className="rounded-lg px-3 py-1.5 text-xs font-medium shrink-0">
                Movimientos
              </TabsTrigger>
              <TabsTrigger value="topup-requests" className="rounded-lg px-3 py-1.5 text-xs font-medium shrink-0">
                Recargas
              </TabsTrigger>
              <TabsTrigger value="settlement" className="rounded-lg px-3 py-1.5 text-xs font-medium shrink-0">
                Cuadre
              </TabsTrigger>
              <TabsTrigger value="commissions" className="rounded-lg px-3 py-1.5 text-xs font-medium shrink-0">
                Comisiones
              </TabsTrigger>
              <TabsTrigger value="bank-info" className="rounded-lg px-3 py-1.5 text-xs font-medium shrink-0">
                Bancos
              </TabsTrigger>
              <TabsTrigger value="api-config" className="rounded-lg px-3 py-1.5 text-xs font-medium shrink-0">
                API
              </TabsTrigger>
            </TabsList>
          </div>

          {/* Filtro de período limpio solo donde aplica */}
          {showPeriodFilter && (
            <div className="grid grid-cols-3 sm:inline-flex items-center bg-muted/50 p-1 rounded-xl gap-0.5 shrink-0">
              {([
                { id: 'today', label: 'Hoy' },
                { id: 'this_month', label: 'Este mes' },
                { id: 'all', label: 'Todos' },
              ] as const).map((period) => (
                <button
                  key={period.id}
                  type="button"
                  onClick={() => setDateFilter(period.id)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                    dateFilter === period.id
                      ? 'bg-background text-foreground shadow-xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {period.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* PESTAÑA: VENTAS */}
        <TabsContent value="history" className="mt-0">
          <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
            {/* Cabecera + buscador */}
            <div className="p-3.5 sm:p-4 border-b border-border/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground">Ventas realizadas</h2>
                <p className="text-xs text-muted-foreground">
                  {filteredTransactions.length} {filteredTransactions.length === 1 ? 'transacción' : 'transacciones'}
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  placeholder="Buscar teléfono o referencia..."
                  className="pl-8 h-8 text-xs rounded-lg border-border/60 bg-background"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-muted-foreground">
                No hay transacciones registradas en este período.
              </div>
            ) : (
              <>
                {/* Vista móvil: lista limpia sin scroll horizontal */}
                <div className="md:hidden divide-y divide-border/50">
                  {filteredTransactions.map((tx) => (
                    <div key={tx.id} className="p-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <BrandLogo id={tx.carrier} className="w-8 h-8 rounded-lg shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-foreground capitalize truncate">
                              {tx.carrier.replace('_', ' ')}
                            </span>
                            <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                              • Listo
                            </span>
                          </div>
                          <div className="text-xs font-mono text-muted-foreground truncate">
                            {tx.target_number}
                          </div>
                          <div className="text-[10px] text-muted-foreground/80 mt-0.5 truncate">
                            {new Date(tx.created_at).toLocaleDateString()}{' '}
                            {new Date(tx.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-bold text-foreground tabular-nums">
                          RD$ {Number(tx.amount).toFixed(2)}
                        </div>
                        <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                          +RD$ {Number(tx.commission).toFixed(2)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Vista escritorio: tabla limpia */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-muted/35 text-muted-foreground font-medium border-b border-border/60">
                      <tr>
                        <th className="py-2.5 px-4">Servicio</th>
                        <th className="py-2.5 px-4">Destino</th>
                        <th className="py-2.5 px-4">Cobrado</th>
                        <th className="py-2.5 px-4">Costo</th>
                        <th className="py-2.5 px-4">Ganancia</th>
                        <th className="py-2.5 px-4">Fecha</th>
                        <th className="py-2.5 px-4 text-right">Referencia</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {filteredTransactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-muted/20 transition-colors">
                          <td className="py-3 px-4 font-semibold text-foreground">
                            <div className="flex items-center gap-2">
                              <BrandLogo id={tx.carrier} className="w-6 h-6 rounded-md shrink-0" />
                              <span className="capitalize">{tx.carrier.replace('_', ' ')}</span>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono text-foreground">{tx.target_number}</td>
                          <td className="py-3 px-4 font-semibold text-foreground tabular-nums">
                            RD$ {Number(tx.amount).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-muted-foreground tabular-nums">
                            RD$ {Number(tx.amount_charged).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            +RD$ {Number(tx.commission).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-muted-foreground whitespace-nowrap">
                            {new Date(tx.created_at).toLocaleDateString()}{' '}
                            {new Date(tx.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-[11px] text-muted-foreground">
                            {tx.client_reference_id}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </TabsContent>

        {/* PESTAÑA: MOVIMIENTOS */}
        <TabsContent value="wallet-movements" className="mt-0">
          <WalletMovementsHistory />
        </TabsContent>

        {/* PESTAÑA: CUADRE */}
        <TabsContent value="settlement" className="mt-0">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-xl border border-border/60 bg-card p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Resumen de cuadre</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Efectivo en caja frente al saldo a liquidar a la plataforma.
                </p>
              </div>

              <div className="divide-y divide-border/50 rounded-xl border border-border/60 bg-muted/20 px-3.5 text-xs">
                <div className="py-3 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Efectivo cobrado</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    RD$ {kpis.totalGross.toFixed(2)}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between gap-2 text-emerald-600 dark:text-emerald-400">
                  <span>Tu comisión</span>
                  <span className="font-semibold tabular-nums">
                    -RD$ {kpis.totalCommission.toFixed(2)}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between gap-2 text-sm font-bold text-foreground">
                  <span>Neto a liquidar</span>
                  <span className="tabular-nums">RD$ {kpis.totalProviderCost.toFixed(2)}</span>
                </div>
              </div>

              <Button
                onClick={handlePrintSettlementReport}
                variant="outline"
                size="sm"
                className="w-full sm:w-auto h-9 rounded-lg border-border/70 text-xs font-medium gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                Imprimir cuadre
              </Button>
            </div>

            <div className="rounded-xl border border-border/60 bg-card p-4 sm:p-5 space-y-2.5 text-xs text-muted-foreground leading-relaxed">
              <h3 className="text-sm font-semibold text-foreground">¿Cómo funciona?</h3>
              <p>1. Recibes el efectivo directamente de tu cliente al vender una recarga.</p>
              <p>2. Tu comisión queda libre en caja desde el primer momento.</p>
              <p>3. Recarga tu billetera transfiriendo el monto neto cuando necesites más saldo.</p>
            </div>
          </div>
        </TabsContent>

        {/* PESTAÑA: COMISIONES */}
        <TabsContent value="commissions" className="mt-0">
          <CommissionRatesGrid />
        </TabsContent>

        {/* PESTAÑA: RECARGAS */}
        <TabsContent value="topup-requests" className="mt-0">
          <div className="rounded-xl border border-border/60 bg-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Solicitudes de recarga</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Transferencias reportadas para acreditar saldo a tu billetera.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => setIsTopUpDialogOpen(true)}
                className="w-full sm:w-auto h-9 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Reportar transferencia
              </Button>
            </div>
            <TopupRequestsApprovalList />
          </div>
        </TabsContent>

        {/* PESTAÑA: BANCOS */}
        <TabsContent value="bank-info" className="mt-0">
          <div className="rounded-xl border border-border/60 bg-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Cuentas bancarias oficiales</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Transfiere a una de estas cuentas y reporta el comprobante para recargar tu saldo.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => setIsTopUpDialogOpen(true)}
                className="w-full sm:w-auto h-9 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Reportar transferencia
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {officialAccounts.map((b) => (
                <div key={b.id} className="p-3.5 rounded-xl border border-border/60 bg-muted/15 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-xs text-foreground truncate">{b.bank}</span>
                    <Badge variant="secondary" className="text-[10px] font-medium shrink-0">
                      {b.badge || 'Oficial'}
                    </Badge>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground uppercase">{b.accountType}</div>
                    <div className="text-sm font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 break-all">
                      {b.accountNumber}
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground pt-2 border-t border-border/40 space-y-0.5">
                    <div className="truncate">Titular: <span className="text-foreground font-medium">{b.holder}</span></div>
                    <div className="truncate">RNC / Cédula: <span className="text-foreground font-medium">{b.taxId}</span></div>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 rounded-xl bg-muted/30 border border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-muted-foreground">
              <span>¿Necesitas ayuda con tu depósito?</span>
              <Button
                size="sm"
                variant="outline"
                className="w-full sm:w-auto h-8 rounded-lg border-border/70 text-xs shrink-0"
                onClick={() =>
                  window.open(
                    'https://wa.me/18090000000?text=Hola,%20acabo%20de%20realizar%20un%20deposito%20de%20saldo%20para%20recargas',
                    '_blank'
                  )
                }
              >
                WhatsApp Soporte
              </Button>
            </div>
          </div>
        </TabsContent>

        {/* PESTAÑA: API */}
        <TabsContent value="api-config" className="mt-0">
          <div className="rounded-xl border border-border/60 bg-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">API RecargameYa</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Credenciales de conexión para el envío de recargas.
                </p>
              </div>
              <Badge
                variant="outline"
                className={cn(
                  'w-fit text-[11px] font-medium',
                  apiKey && apiSecret
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'text-muted-foreground'
                )}
              >
                {apiKey && apiSecret
                  ? (apiEnv === 'production' ? 'En vivo' : 'Sandbox')
                  : 'Sin configurar'}
              </Badge>
            </div>

            {healthStatus && (
              <div
                className={cn(
                  'p-3 rounded-xl border text-xs flex items-start gap-2.5',
                  healthStatus.ok
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-foreground'
                    : 'bg-destructive/10 border-destructive/25 text-destructive'
                )}
              >
                {healthStatus.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold">
                    {healthStatus.ok ? 'Conexión exitosa' : 'Error de conexión'}
                  </div>
                  <div className="text-[11px] opacity-90 break-words">
                    {healthStatus.error || healthStatus.data?.message || (
                      healthStatus.data?.balance !== undefined
                        ? `Balance API: RD$ ${Number(healthStatus.data.balance).toFixed(2)}`
                        : 'Servidor respondiendo correctamente.'
                    )}
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleSaveApiConfig} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Public Key</Label>
                  <Input
                    type="text"
                    placeholder="pk_live_... o pk_sandbox_..."
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="h-9 text-xs font-mono rounded-lg bg-background border-border/70"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Secret Key</Label>
                  <div className="relative">
                    <Input
                      type={showSecret ? 'text' : 'password'}
                      placeholder="sk_live_... o sk_sandbox_..."
                      value={apiSecret}
                      onChange={(e) => setApiSecret(e.target.value)}
                      className="h-9 text-xs font-mono rounded-lg bg-background border-border/70 pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret(!showSecret)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Entorno</Label>
                  <div className="grid grid-cols-2 bg-muted/50 p-1 rounded-lg border border-border/60 gap-1">
                    <button
                      type="button"
                      onClick={() => setApiEnv('sandbox')}
                      className={cn(
                        'h-7 rounded-md text-xs font-medium transition-colors cursor-pointer',
                        apiEnv === 'sandbox'
                          ? 'bg-background text-foreground shadow-xs font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      Sandbox
                    </button>
                    <button
                      type="button"
                      onClick={() => setApiEnv('production')}
                      className={cn(
                        'h-7 rounded-md text-xs font-medium transition-colors cursor-pointer',
                        apiEnv === 'production'
                          ? 'bg-emerald-500 text-zinc-950 font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      Producción
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Base URL</Label>
                  <Input
                    type="text"
                    value={apiBaseUrl}
                    onChange={(e) => setApiBaseUrl(e.target.value)}
                    className="h-9 text-xs font-mono rounded-lg bg-background border-border/70"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-3 border-t border-border/60">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTestApiConnection}
                  disabled={isTestingHealth}
                  className="w-full sm:w-auto h-9 text-xs font-medium rounded-lg gap-1.5"
                >
                  <Activity className="h-3.5 w-3.5" />
                  {isTestingHealth ? 'Comprobando...' : 'Probar conexión'}
                </Button>

                <Button
                  type="submit"
                  disabled={isUpdatingConfig}
                  className="w-full sm:w-auto h-9 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 rounded-lg"
                >
                  {isUpdatingConfig ? 'Guardando...' : 'Guardar cambios'}
                </Button>
              </div>
            </form>
          </div>
        </TabsContent>
      </Tabs>

      {/* DIÁLOGO DE VENTA RÁPIDA */}
      <DigitalServicesPOSDialog
        open={isSellDialogOpen}
        onOpenChange={setIsSellDialogOpen}
      />

      {/* DIÁLOGO DE RECARGA DE BILLETERA VÍA TRANSFERENCIA */}
      <BankTransferTopUpDialog
        open={isTopUpDialogOpen}
        onOpenChange={setIsTopUpDialogOpen}
        defaultAmount={1000}
      />
    </div>
  );
};

export default DigitalServicesDashboard;
