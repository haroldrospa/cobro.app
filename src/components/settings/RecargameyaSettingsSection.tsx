import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Smartphone,
  Server,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Activity,
  ExternalLink,
  PlusCircle,
  Coins,
  Building,
  Zap,
  Droplets,
  Layers
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useStoreSettings } from '@/hooks/useStoreSettings';
import { useDigitalServices } from '@/hooks/useDigitalServices';
import { useNavigate } from 'react-router-dom';

export const RecargameyaSettingsSection: React.FC = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const { settings, updateSettings, isUpdating: isUpdatingSettings } = useStoreSettings();
  const {
    config,
    updateApiConfig,
    isUpdatingConfig,
    checkHealth,
    wallet,
  } = useDigitalServices();

  const [useDigitalServices, setUseDigitalServices] = useState<boolean>(
    settings?.use_digital_services !== false
  );

  // Estados de credenciales (pre-poblados con las credenciales Sandbox oficiales)
  const [apiKey, setApiKey] = useState('pk_sandbox_UEWVseb7nfvpqEpzOAtqy1DZtmGCdyQ7');
  const [apiSecret, setApiSecret] = useState('sk_sandbox_sGBhA4YrrxDDoJfovfaYn2MHQIJ7iMM1PBeBiu5SgowcfzU8');
  const [apiEnv, setApiEnv] = useState<'sandbox' | 'production'>('sandbox');
  const [apiBaseUrl, setApiBaseUrl] = useState('https://recargameya.com/api/v1/public');
  const [showSecret, setShowSecret] = useState(false);

  // Estados de prueba de conectividad
  const [healthStatus, setHealthStatus] = useState<any | null>(null);
  const [isTestingHealth, setIsTestingHealth] = useState(false);

  useEffect(() => {
    if (settings?.use_digital_services !== undefined) {
      setUseDigitalServices(settings.use_digital_services === true);
    }
  }, [settings?.use_digital_services]);

  useEffect(() => {
    if (config) {
      if (config.api_key) setApiKey(config.api_key);
      if (config.api_secret) setApiSecret(config.api_secret);
      if (config.api_environment) setApiEnv(config.api_environment);
      if (config.api_base_url) setApiBaseUrl(config.api_base_url);
    }
  }, [config]);

  const handleToggleModule = async (checked: boolean) => {
    setUseDigitalServices(checked);
    try {
      await updateSettings({ use_digital_services: checked });
      toast({
        title: checked ? 'Módulo Activado' : 'Módulo Desactivado',
        description: checked
          ? 'Las recargas y cobro de facturas ahora están visibles en el POS y menú lateral.'
          : 'El módulo ha sido ocultado del POS y menú lateral.',
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Error al actualizar módulo',
        description: 'No se pudo guardar el estado del módulo.',
      });
    }
  };

  const handleTestApiConnection = async () => {
    setIsTestingHealth(true);
    setHealthStatus(null);
    try {
      const res = await checkHealth();
      setHealthStatus(res);
      if (res?.ok) {
        toast({
          title: '¡Conexión Exitosa con RecargameYa! 🚀',
          description: 'El servidor de recargas y pagos respondió correctamente.',
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Error de Conexión',
          description: res?.error || 'No se pudo validar la conexión con RecargameYa.',
        });
      }
    } catch (err: any) {
      const errObj = { ok: false, error: err.message || 'Error al conectar con la API' };
      setHealthStatus(errObj);
      toast({
        variant: 'destructive',
        title: 'Error al probar conexión',
        description: err.message || 'Error de red con la función de recargas.',
      });
    } finally {
      setIsTestingHealth(false);
    }
  };

  const handleSaveApiCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim() || !apiSecret.trim()) {
      toast({
        variant: 'destructive',
        title: 'Campos requeridos',
        description: 'Debes ingresar tanto la Public Key (pk_*) como la Secret Key (sk_*).',
      });
      return;
    }

    try {
      await updateApiConfig({
        apiKey: apiKey.trim(),
        apiSecret: apiSecret.trim(),
        environment: apiEnv,
        baseUrl: apiBaseUrl.trim(),
      });
      toast({
        title: 'Credenciales Guardadas',
        description: 'La configuración de RecargameYa API ha sido actualizada con éxito.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error al guardar credenciales',
        description: err?.message || 'Error de permisos o conexión.',
      });
    }
  };

  const hasCredentials = Boolean(apiKey && apiSecret);

  return (
    <div className="space-y-6">
      {/* 1. Tarjeta de Activación del Módulo */}
      <Card className="border border-border/70 shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 flex items-center justify-center shrink-0">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
                  Recargas Telefónicas & Pago de Facturas
                  <Badge variant="outline" className="border-border text-[10px] text-muted-foreground font-normal">
                    RecargameYa
                  </Badge>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground mt-0.5">
                  Venta de saldo (Claro, Altice, Viva), Luz prepago y cobro de facturas (Luz, Agua, DGII) en POS.
                </CardDescription>
              </div>
            </div>

            <div className="flex items-center gap-3 bg-muted/30 px-3 py-1.5 rounded-xl border border-border/50 shrink-0">
              <span className="text-xs font-semibold text-foreground">
                {useDigitalServices ? 'Módulo Activo' : 'Módulo Inactivo'}
              </span>
              <Switch
                checked={useDigitalServices}
                onCheckedChange={handleToggleModule}
                disabled={isUpdatingSettings}
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-1">
          {/* Accesos rápidos */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-muted/20 border border-border/50 flex flex-col justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Estado API</div>
                <div className="text-sm font-bold text-foreground mt-1 flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${hasCredentials ? (apiEnv === 'production' ? 'bg-emerald-500' : 'bg-blue-500') : 'bg-amber-500'}`}></span>
                  {hasCredentials ? (apiEnv === 'production' ? 'Producción (En Vivo)' : 'Sandbox (Pruebas)') : 'Sin Configurar'}
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground mt-2">
                {apiEnv === 'production' ? 'Transacciones reales debitadas de tu cuenta' : 'Modo pruebas para simular ventas y cobros'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-muted/20 border border-border/50 flex flex-col justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Billetera de Recargas</div>
                <div className="text-sm font-mono font-bold text-emerald-500 mt-1">
                  RD$ {Number(wallet?.balance || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                </div>
              </div>
              <div className="flex items-center gap-2 mt-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px] px-2.5 rounded-lg border-border/60"
                  onClick={() => navigate('/servicios-digitales')}
                >
                  <PlusCircle className="h-3 w-3 mr-1" />
                  Recargar Saldo
                </Button>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-muted/20 border border-border/50 flex flex-col justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Panel Completo</div>
                <div className="text-xs font-semibold text-foreground mt-1">
                  Historial, comisiones y liquidación
                </div>
              </div>
              <Button
                size="sm"
                className="h-7 text-[11px] px-2.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground mt-2 w-fit"
                onClick={() => navigate('/servicios-digitales')}
              >
                Abrir Panel
                <ExternalLink className="h-3 w-3 ml-1" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Tarjeta de Configuración de Llaves API */}
      <Card className="border border-border/70 shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Server className="h-4.5 w-4.5 text-primary" />
                Credenciales de Conexión RecargameYa
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                Ingresa tus llaves públicas y privadas para autenticar las peticiones con firma HMAC-SHA256.
              </CardDescription>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleTestApiConnection}
              disabled={isTestingHealth}
              className="h-8 rounded-xl text-xs font-semibold border-border/60 gap-1.5"
            >
              <Activity className={`h-3.5 w-3.5 ${isTestingHealth ? 'animate-spin' : 'text-primary'}`} />
              {isTestingHealth ? 'Probando...' : 'Probar Conexión (Ping)'}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Banner de resultado de prueba */}
          {healthStatus && (
            <div className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
              healthStatus.ok
                ? 'bg-emerald-500/10 border-emerald-500/20 text-foreground'
                : 'bg-destructive/10 border-destructive/20 text-destructive'
            }`}>
              {healthStatus.ok ? (
                <CheckCircle2 className="h-4.5 w-4.5 text-emerald-500 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="h-4.5 w-4.5 text-destructive shrink-0 mt-0.5" />
              )}
              <div className="flex-1 space-y-0.5">
                <div className="font-bold">
                  {healthStatus.ok ? '¡Conexión Verificada Correctamente!' : 'Fallo en la prueba de conexión'}
                </div>
                <div className="text-[11px] opacity-90">
                  {healthStatus.error || healthStatus.data?.message || (
                    healthStatus.data?.balance !== undefined
                      ? `Balance API: RD$ ${Number(healthStatus.data.balance).toFixed(2)} (${healthStatus.data.currency || 'DOP'})`
                      : 'El servidor de RecargameYa respondió 200 OK con las credenciales configuradas.'
                  )}
                </div>
              </div>
            </div>
          )}

          <form onSubmit={handleSaveApiCredentials} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Public Key */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span>Public Key (pk_*)</span>
                  <span className="text-[10px] text-muted-foreground font-normal">Identificador Público</span>
                </Label>
                <Input
                  type="text"
                  placeholder="pk_sandbox_... o pk_live_..."
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="h-10 text-xs font-mono rounded-xl bg-card border-border/70"
                />
              </div>

              {/* Secret Key */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span>Secret Key (sk_*)</span>
                  <span className="text-[10px] text-muted-foreground font-normal">Llave Criptográfica HMAC</span>
                </Label>
                <div className="relative">
                  <Input
                    type={showSecret ? 'text' : 'password'}
                    placeholder="sk_sandbox_... o sk_live_..."
                    value={apiSecret}
                    onChange={(e) => setApiSecret(e.target.value)}
                    className="h-10 text-xs font-mono rounded-xl bg-card border-border/70 pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret(!showSecret)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    title={showSecret ? 'Ocultar' : 'Mostrar'}
                  >
                    {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Modo de Entorno */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">
                  Modo de Entorno
                </Label>
                <select
                  value={apiEnv}
                  onChange={(e) => setApiEnv(e.target.value as 'sandbox' | 'production')}
                  className="w-full h-10 px-3 text-xs rounded-xl bg-card border border-border/70 text-foreground font-medium focus:outline-hidden focus:ring-2 focus:ring-ring"
                >
                  <option value="sandbox">Sandbox / Modo de Pruebas (pk_sandbox_ / sk_sandbox_)</option>
                  <option value="production">Producción / En Vivo (pk_live_ / sk_live_)</option>
                </select>
              </div>

              {/* Base URL */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">
                  Endpoint URL de la API
                </Label>
                <Input
                  type="text"
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  className="h-10 text-xs font-mono rounded-xl bg-card border-border/70"
                />
              </div>
            </div>

            {/* Aviso de seguridad */}
            <div className="p-3 bg-muted/30 rounded-xl border border-border/50 text-xs space-y-1 text-muted-foreground">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
                Seguridad de Firma en Backend
              </div>
              <p className="text-[11px] leading-relaxed">
                Las firmas criptográficas se computan en Supabase Edge Functions mediante el estándar HMAC-SHA256 (LF-separated canonical string). Tu clave secreta nunca se expone en el navegador del cliente.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
              <p className="text-xs text-muted-foreground">
                Recuerda pulsar Guardar para aplicar cualquier cambio en las credenciales.
              </p>
              <Button
                type="submit"
                disabled={isUpdatingConfig}
                className="h-10 px-6 font-bold text-xs rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs w-full sm:w-auto"
              >
                {isUpdatingConfig ? 'Guardando...' : 'Guardar Credenciales'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 3. Servicios Disponibles para Vender */}
      <Card className="border border-border/70 shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Layers className="h-4.5 w-4.5 text-primary" />
            Servicios y Facturas Habilitadas para Cobrar
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground mt-0.5">
            Los cajeros podrán vender estos servicios directamente desde el POS mediante el botón de Servicios Digitales.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl border border-border/50 bg-card space-y-1.5">
              <div className="font-bold text-foreground flex items-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5 text-primary" />
                Recargas Telefónicas
              </div>
              <p className="text-[11px] text-muted-foreground">
                Claro, Altice, Viva, Digicel Haití, Natcom Haití, Wind Telecom con paquetes de datos y recarga directa.
              </p>
            </div>

            <div className="p-3 rounded-xl border border-border/50 bg-card space-y-1.5">
              <div className="font-bold text-foreground flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                Luz Prepago & Electricidad
              </div>
              <p className="text-[11px] text-muted-foreground">
                Edesur Prepago, Edenorte Prepago, Edeeste Prepago, CEPM Punta Cana, CEB Bayahibe y Luz & Fuerza Las Terrenas.
              </p>
            </div>

            <div className="p-3 rounded-xl border border-border/50 bg-card space-y-1.5">
              <div className="font-bold text-foreground flex items-center gap-1.5">
                <Droplets className="h-3.5 w-3.5 text-blue-500" />
                Facturas, Agua & Gobierno
              </div>
              <p className="text-[11px] text-muted-foreground">
                CAASD, CORAASAN, DGII, TSS, Paso Rápido Peajes, Star Cable, Telecasa, Avon, Belcorp, Universidades y más.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
