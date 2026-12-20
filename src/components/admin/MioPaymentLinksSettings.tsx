import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { CreditCard, ExternalLink, Loader2, Save, ShieldCheck } from 'lucide-react';
import {
  useMioPaymentLinks,
  MioPaymentLinksConfig,
  normalizeExternalUrl,
} from '@/hooks/useMioPaymentLinks';

export const MioPaymentLinksSettings: React.FC = () => {
  const { config, saveConfig, isSaving } = useMioPaymentLinks();
  const [local, setLocal] = useState<MioPaymentLinksConfig>(config);

  useEffect(() => {
    setLocal(config);
  }, [config]);

  const setField = <K extends keyof MioPaymentLinksConfig>(key: K, val: MioPaymentLinksConfig[K]) => {
    setLocal((prev) => ({ ...prev, [key]: val }));
  };

  const handleOpenPreview = (url: string) => {
    const normalized = normalizeExternalUrl(url);
    if (normalized) window.open(normalized, '_blank', 'noopener,noreferrer');
  };

  const renderUrlInput = (
    label: string,
    field: Exclude<keyof MioPaymentLinksConfig, 'enabled'>,
    placeholder: string
  ) => (
    <div className="space-y-1">
      <Label className="text-[11px] font-semibold text-foreground">{label}</Label>
      <div className="flex gap-1.5">
        <Input
          type="url"
          value={local[field]}
          onChange={(e) => setField(field, e.target.value)}
          placeholder={placeholder}
          className="h-8 text-xs font-mono rounded-lg bg-background"
        />
        {local[field].trim() && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => handleOpenPreview(local[field])}
            className="h-8 w-8 rounded-lg shrink-0"
            title="Probar link MÍO"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <Card className="border border-border/60 bg-card/60 shadow-sm rounded-2xl">
      <CardHeader className="p-5 border-b border-border/40">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-sky-500" />
              Pagos con Tarjeta — MÍO (Links de Pago)
              <Badge
                variant="outline"
                className={
                  local.enabled
                    ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30 text-[10px]'
                    : 'text-muted-foreground text-[10px]'
                }
              >
                {local.enabled ? 'Activo' : 'Desactivado'}
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground mt-0.5">
              Pega tus <strong>Miolinks</strong> (Links de Pago de MÍO Negocios) por cada plan para que tus clientes paguen sus membresías con tarjeta Visa o Mastercard.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2 shrink-0 bg-muted/40 px-3 py-1.5 rounded-xl border border-border/60">
            <Label htmlFor="mio-enabled-switch" className="text-xs font-semibold cursor-pointer">
              Habilitar MÍO
            </Label>
            <Switch
              id="mio-enabled-switch"
              checked={local.enabled}
              onCheckedChange={(checked) => setField('enabled', checked)}
            />
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Plan Emprendedor */}
          <div className="p-4 rounded-2xl border border-border/70 bg-card space-y-3">
            <div className="flex items-center justify-between border-b border-border/40 pb-2">
              <span className="text-xs font-bold text-foreground">Plan Emprendedor</span>
              <span className="text-[10px] font-mono text-emerald-500 font-bold">RD$ 840 / RD$ 8,400</span>
            </div>
            {renderUrlInput('Link Mensual (RD$ 840)', 'basicMonthlyUrl', 'https://mio.do/...')}
            {renderUrlInput('Link Anual (RD$ 8,400)', 'basicAnnualUrl', 'https://mio.do/...')}
          </div>

          {/* Plan Negocio */}
          <div className="p-4 rounded-2xl border border-border/70 bg-card space-y-3">
            <div className="flex items-center justify-between border-b border-border/40 pb-2">
              <span className="text-xs font-bold text-foreground">Plan Negocio</span>
              <span className="text-[10px] font-mono text-emerald-500 font-bold">RD$ 1,990 / RD$ 19,900</span>
            </div>
            {renderUrlInput('Link Mensual (RD$ 1,990)', 'proMonthlyUrl', 'https://mio.do/...')}
            {renderUrlInput('Link Anual (RD$ 19,900)', 'proAnnualUrl', 'https://mio.do/...')}
          </div>

          {/* Plan Corporativo + General */}
          <div className="p-4 rounded-2xl border border-border/70 bg-card space-y-3">
            <div className="flex items-center justify-between border-b border-border/40 pb-2">
              <span className="text-xs font-bold text-foreground">Corporativo y Link General</span>
              <span className="text-[10px] text-muted-foreground">Opcional</span>
            </div>
            {renderUrlInput('Corporativo Mensual', 'enterpriseMonthlyUrl', 'https://mio.do/...')}
            {renderUrlInput('Link MÍO General (respaldo)', 'generalCheckoutUrl', 'https://mio.do/... (si no hay link por plan)')}
          </div>
        </div>

        <div className="p-3 bg-muted/40 rounded-xl border border-border/60 text-xs text-muted-foreground flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-sky-500 shrink-0" />
            <span className="text-[11px]">
              Al activar MÍO y pegar tus links, aparecerá el botón <strong>Pagar con Tarjeta (MÍO)</strong> en los planes de Membresía y en la pantalla de suscripción vencida.
            </span>
          </div>
          <Button
            type="button"
            onClick={() => saveConfig(local)}
            disabled={isSaving}
            className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold gap-1.5 shrink-0"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Guardar Links MÍO
          </Button>
        </div>
      </CardContent>
    </Card>
  );
};
