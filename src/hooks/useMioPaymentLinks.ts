import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

export interface MioPaymentLinksConfig {
  enabled: boolean;
  basicMonthlyUrl: string;
  basicAnnualUrl: string;
  proMonthlyUrl: string;
  proAnnualUrl: string;
  enterpriseMonthlyUrl: string;
  enterpriseAnnualUrl: string;
  generalCheckoutUrl: string;
}

export const DEFAULT_MIO_PAYMENT_LINKS: MioPaymentLinksConfig = {
  enabled: false,
  basicMonthlyUrl: '',
  basicAnnualUrl: '',
  proMonthlyUrl: '',
  proAnnualUrl: '',
  enterpriseMonthlyUrl: '',
  enterpriseAnnualUrl: '',
  generalCheckoutUrl: '',
};

const SETTING_ID = 'mio_payment_links';

export function normalizeExternalUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function getMioLinkForPlan(
  config: MioPaymentLinksConfig | undefined,
  planId: string,
  isAnnual: boolean
): string | null {
  if (!config?.enabled) return null;

  let direct = '';
  if (planId === 'basic') {
    direct = isAnnual ? config.basicAnnualUrl : config.basicMonthlyUrl;
  } else if (planId === 'pro') {
    direct = isAnnual ? config.proAnnualUrl : config.proMonthlyUrl;
  } else if (planId === 'enterprise') {
    direct = isAnnual ? config.enterpriseAnnualUrl : config.enterpriseMonthlyUrl;
  }

  const chosen = normalizeExternalUrl(direct) || normalizeExternalUrl(config.generalCheckoutUrl);
  return chosen || null;
}

export const useMioPaymentLinks = () => {
  const queryClient = useQueryClient();

  const { data: config = DEFAULT_MIO_PAYMENT_LINKS, isLoading } = useQuery<MioPaymentLinksConfig>({
    queryKey: ['mio-payment-links'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('admin_global_settings')
        .select('value')
        .eq('id', SETTING_ID)
        .maybeSingle();

      if (error || !data?.value) {
        return DEFAULT_MIO_PAYMENT_LINKS;
      }

      try {
        const parsed = JSON.parse(data.value);
        return {
          ...DEFAULT_MIO_PAYMENT_LINKS,
          ...(typeof parsed === 'object' && parsed ? parsed : {}),
        };
      } catch {
        return DEFAULT_MIO_PAYMENT_LINKS;
      }
    },
    staleTime: 1000 * 60 * 5,
  });

  const saveMutation = useMutation({
    mutationFn: async (nextConfig: MioPaymentLinksConfig) => {
      const cleaned: MioPaymentLinksConfig = {
        enabled: Boolean(nextConfig.enabled),
        basicMonthlyUrl: nextConfig.basicMonthlyUrl.trim(),
        basicAnnualUrl: nextConfig.basicAnnualUrl.trim(),
        proMonthlyUrl: nextConfig.proMonthlyUrl.trim(),
        proAnnualUrl: nextConfig.proAnnualUrl.trim(),
        enterpriseMonthlyUrl: nextConfig.enterpriseMonthlyUrl.trim(),
        enterpriseAnnualUrl: nextConfig.enterpriseAnnualUrl.trim(),
        generalCheckoutUrl: nextConfig.generalCheckoutUrl.trim(),
      };

      const { error } = await supabase
        .from('admin_global_settings')
        .upsert({
          id: SETTING_ID,
          value: JSON.stringify(cleaned),
          updated_at: new Date().toISOString(),
        });

      if (error) throw error;
      return cleaned;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['mio-payment-links'], updated);
      queryClient.invalidateQueries({ queryKey: ['mio-payment-links'] });
      toast({
        title: 'Links de Pago MÍO guardados',
        description: updated.enabled
          ? 'Los clientes ya pueden pagar sus membresías con tarjeta vía MÍO.'
          : 'Configuración guardada (botón MÍO desactivado).',
      });
    },
    onError: (err: any) => {
      toast({
        title: 'Error guardando configuración de MÍO',
        description: err.message,
        variant: 'destructive',
      });
    },
  });

  const hasAnyLink = Boolean(
    config.enabled &&
      (config.basicMonthlyUrl ||
        config.basicAnnualUrl ||
        config.proMonthlyUrl ||
        config.proAnnualUrl ||
        config.enterpriseMonthlyUrl ||
        config.enterpriseAnnualUrl ||
        config.generalCheckoutUrl)
  );

  return {
    config,
    hasAnyLink,
    isLoading,
    saveConfig: saveMutation.mutateAsync,
    isSaving: saveMutation.isPending,
  };
};
