import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useTheme } from '@/components/ThemeProvider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { useInvoiceTypes } from '@/hooks/useInvoiceTypes';
import { useInvoiceSequences, useUpdateInvoiceSequence, useMaxInvoiceNumbers } from '@/hooks/useInvoiceSequences';
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useUserProfile } from "@/hooks/useUserProfile";
import { offlineDB, OfflineStore } from "@/lib/offlineDB";
import { useUserStore } from '@/hooks/useUserStore';
import { useCompanySettings } from '@/hooks/useCompanySettings';
import { useStoreSettings, PaymentMethod } from '@/hooks/useStoreSettings';
import { playNotificationSound, NotificationSoundType } from '@/utils/notificationSounds';
import { supabase } from '@/integrations/supabase/client';
import { useQueryClient } from '@tanstack/react-query';
import { ThermalPrinterDialog } from '@/components/settings/ThermalPrinterDialog';
import { isAndroidNative } from '@/utils/platform';
import { PrintSettingsDialog } from '@/components/settings/PrintSettingsDialog';
import MobileSettingsLayout from '@/components/settings/MobileSettingsLayout';
import SettingsStoreSection from '@/components/settings/SettingsStoreSection';
import BannerSettingsSection from '@/components/settings/BannerSettingsSection';
import StoreHoursSection from '@/components/settings/StoreHoursSection';
import { AiSettingsSection } from '@/components/settings/AiSettingsSection';
import { PedidosYaSettingsSection } from '@/components/settings/PedidosYaSettingsSection';
import { RecargameyaSettingsSection } from '@/components/settings/RecargameyaSettingsSection';
import { useIsMobile } from '@/hooks/use-mobile';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { InvoiceSequenceInput } from '@/components/settings/InvoiceSequenceInput';
import { useCategories, useCreateCategory, useUpdateCategory, useDeleteCategory } from '@/hooks/useCategories';
import { LoadingLogo } from '@/components/ui/loading-logo';
import {
  Building2,
  FileText,
  Calculator,
  Sparkles,
  CreditCard,
  Package,
  Settings as SettingsIcon,
  Save,
  Download,
  Upload,
  Printer,
  Bell,
  Shield,
  Database,
  Palette,
  Globe,
  Hash,
  Store,
  Copy,
  ExternalLink,
  Share2,
  Volume2,
  Mail,
  Send,
  Clock,
  Image as ImageIcon,
  ChefHat,
  Timer,
  Plus,
  Trash2,
  Edit,
  Bike,
  CheckCircle2,
  LayoutGrid,
  QrCode,
  Search,
  Loader2,
  Smartphone,
  RotateCcw,
  AlertCircle,
  Percent
} from 'lucide-react';
import { injectPrintStyles } from '@/utils/printHandler';
import { optimizeLogoImage } from '@/utils/imageCompression';
import BillingMethodSection from '@/components/settings/BillingMethodSection';
import { useAlanubeConfig } from '@/hooks/useAlanubeConfig';
import { lookupRnc } from '@/lib/rncLookup';
import BankAccountsList from '@/components/pos/BankAccountsList';

const INITIAL_COMPANY_INFO = {
  name: 'Mi Empresa',
  rnc: '',
  phone: '',
  email: '',
  address: '',
  website: '',
  logo: '',
  slogan: '',
  metaDescription: '',
  socialFacebook: '',
  socialInstagram: '',
  socialTwitter: '',
  logoSize: 120,
  logoCartSize: 200,
  logoSummarySize: 64,
};

const INITIAL_INVOICE_SETTINGS = {
  nextInvoiceNumber: '0001',
  invoicePrefix: 'FAC-',
  autoIncrement: true,
  showTax: true,
  defaultTaxRate: '18',
  currency: 'DOP',
  paymentTerms: '15',
  footerText: 'Gracias por su preferencia',
  emailGreeting: '¡Hola!',
  emailMessage: 'Le agradecemos sinceramente por elegirnos y por la confianza depositada en nosotros. Valoramos enormemente su preferencia y estamos comprometidos con brindarle siempre la mejor calidad y servicio.',
  showBarcode: false,
};

const INITIAL_SYSTEM_SETTINGS = {
  notifications: true,
  autoBackup: true,
  lowStockAlert: true,
  lowStockThreshold: '10',
  theme: 'dark',
  language: 'es',
  timezone: 'America/Santo_Domingo',
  backupFrequency: 'daily',
  retentionDays: '30',
  posLayoutGridCols: '2',
  aiApiKey: '',
};

const INITIAL_KITCHEN_SETTINGS = {
  yellowThreshold: 5,
  redThreshold: 10,
  alertThreshold: 15,
  soundType: 'bell' as NotificationSoundType,
  soundVolume: 0.8,
};

const INITIAL_PAYMENT_METHODS: PaymentMethod[] = [
  { id: 'cash', name: 'Efectivo', enabled: true },
  { id: 'card', name: 'Tarjeta', enabled: true },
  { id: 'transfer', name: 'Transferencia', enabled: true },
  { id: 'check', name: 'Cheque', enabled: false },
  { id: 'credit', name: 'Crédito', enabled: true },
];

const INITIAL_PRINT_SETTINGS = {
  paperSize: 'carta',
  useThermalPrinter: false,
  thermalPrinterConnected: false,
  thermalPrinterName: '',
  pageMargin: '0mm',
  containerPadding: '4px',
  logoMarginTop: '6px',
  logoMarginBottom: '6px',
  logoWidth: 'auto',
  fontSize: 12,
};

interface SettingsSnapshot {
  companyInfo: typeof INITIAL_COMPANY_INFO;
  invoiceSettings: typeof INITIAL_INVOICE_SETTINGS;
  systemSettings: typeof INITIAL_SYSTEM_SETTINGS;
  paymentMethods: PaymentMethod[];
  printSettings: typeof INITIAL_PRINT_SETTINGS;
  kitchenSettings: typeof INITIAL_KITCHEN_SETTINGS;
  shopType: string;
  useDelivery: boolean;
  useKitchen: boolean;
  useDigitalServices: boolean;
  applyLegalTipDefault: boolean;
}

const Settings = () => {
  const { toast } = useToast();
  const { theme, setTheme, scale, setScale } = useTheme();
  const isMobile = useIsMobile();
  const [mobileActiveSection, setMobileActiveSection] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [creatingStore, setCreatingStore] = useState(false);
  const [storeName, setStoreName] = useState('');
  const queryClient = useQueryClient();

  // Hooks for invoice sequences
  const { data: invoiceSequences, isLoading: sequencesLoading } = useInvoiceSequences();
  const { data: invoiceTypes } = useInvoiceTypes();
  const { data: maxInvoiceNumbers, statsMap: dgiiStatsMap, refetch: refetchMaxNumbers, isFetching: isFetchingMaxNumbers } = useMaxInvoiceNumbers();
  const [isRepairingSequences, setIsRepairingSequences] = useState(false);
  const [dgiiAuthorizedLimits, setDgiiAuthorizedLimits] = useState<Record<string, number>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('invoice_sequence_end_numbers') || localStorage.getItem('dgii_authorized_limits') || '{}');
      return saved;
    } catch {
      return {};
    }
  });

  const handleUpdateDgiiLimit = (invoiceTypeId: string, newLimit: number) => {
    setDgiiAuthorizedLimits(prev => {
      const next = { ...prev };
      if (newLimit > 0) {
        next[invoiceTypeId] = newLimit;
      } else {
        delete next[invoiceTypeId];
      }
      try {
        localStorage.setItem('invoice_sequence_end_numbers', JSON.stringify(next));
        localStorage.setItem('dgii_authorized_limits', JSON.stringify(next));
      } catch (e) {
        console.error('Error guardando invoice_sequence_end_numbers:', e);
      }
      return next;
    });
    toast({
      title: "Rango final actualizado",
      description: newLimit > 0
        ? `Se configuró el fin de secuencia a ${newLimit.toLocaleString()} comprobantes.`
        : "Se removió el límite final de la secuencia.",
    });
  };
  const updateSequenceMutation = useUpdateInvoiceSequence();

  // User profile and store hooks
  const { profile } = useUserProfile();
  const { data: userStore, isLoading: storeLoading } = useUserStore();
  const { settings: companySettingsDB, updateSettings, isUpdating, uploadLogo, isUploadingLogo, isLoading: companySettingsLoading } = useCompanySettings();
  const { settings: storeSettings, updateSettings: updateStoreSettings, isUpdating: isUpdatingStoreSettings, loadingSettings } = useStoreSettings();

  // Category hooks
  const { data: categories, isLoading: categoriesLoading } = useCategories();
  const createCategoryMutation = useCreateCategory();
  const updateCategoryMutation = useUpdateCategory();
  const deleteCategoryMutation = useDeleteCategory();

  const [showCategoryDialog, setShowCategoryDialog] = useState(false);
  const [categoryForm, setCategoryForm] = useState({ id: '', name: '', description: '' });

  // Alanube Config
  const { config: alanubeConfig } = useAlanubeConfig();
  const [localBillingMode, setLocalBillingMode] = useState<'ncf' | 'e-ncf'>('ncf');

  // Sync billing mode from database config
  useEffect(() => {
    if (alanubeConfig) {
      setLocalBillingMode(alanubeConfig.is_active ? 'e-ncf' : 'ncf');
    }
  }, [alanubeConfig]);

  // Company Information State - sync with database
  const [companyInfo, setCompanyInfo] = useState(INITIAL_COMPANY_INFO);

  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [shopType, setShopType] = useState('default');
  const [useDelivery, setUseDelivery] = useState<boolean>(true);
  const [useKitchen, setUseKitchen] = useState<boolean>(false);
  const [useDigitalServices, setUseDigitalServices] = useState<boolean>(true);
  const [applyLegalTipDefault, setApplyLegalTipDefault] = useState<boolean>(false);
  const [isLookingUpCompanyRnc, setIsLookingUpCompanyRnc] = useState(false);

  // Invoice Settings State - synced with storeSettings
  const [invoiceSettings, setInvoiceSettings] = useState(INITIAL_INVOICE_SETTINGS);

  // System Settings State - synced with storeSettings
  const [systemSettings, setSystemSettings] = useState(INITIAL_SYSTEM_SETTINGS);

  const [kitchenSettings, setKitchenSettings] = useState(INITIAL_KITCHEN_SETTINGS);

  // Payment methods state - synced with storeSettings
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>(() =>
    INITIAL_PAYMENT_METHODS.map(m => ({ ...m }))
  );

  // Print Settings State - synced with storeSettings
  const [printSettings, setPrintSettings] = useState(INITIAL_PRINT_SETTINGS);

  // Snapshot for tracking unsaved changes (dirty state).
  // Kept in lockstep with DB/localStorage hydration so initial loads and
  // background refetches never falsely trigger unsaved changes.
  const [savedSnapshot, setSavedSnapshot] = useState<SettingsSnapshot>(() => ({
    companyInfo: { ...INITIAL_COMPANY_INFO },
    invoiceSettings: { ...INITIAL_INVOICE_SETTINGS },
    systemSettings: { ...INITIAL_SYSTEM_SETTINGS },
    paymentMethods: INITIAL_PAYMENT_METHODS.map(m => ({ ...m })),
    printSettings: { ...INITIAL_PRINT_SETTINGS },
    kitchenSettings: { ...INITIAL_KITCHEN_SETTINGS },
    shopType: 'default',
    useDelivery: true,
    useKitchen: false,
    useDigitalServices: true,
    applyLegalTipDefault: false,
  }));

  const isCompanyDirty = useMemo(
    () => JSON.stringify(companyInfo) !== JSON.stringify(savedSnapshot.companyInfo),
    [companyInfo, savedSnapshot.companyInfo]
  );

  const isInvoiceDirty = useMemo(
    () => JSON.stringify(invoiceSettings) !== JSON.stringify(savedSnapshot.invoiceSettings),
    [invoiceSettings, savedSnapshot.invoiceSettings]
  );

  const isSystemDirty = useMemo(
    () => JSON.stringify(systemSettings) !== JSON.stringify(savedSnapshot.systemSettings),
    [systemSettings, savedSnapshot.systemSettings]
  );

  const isPaymentsDirty = useMemo(
    () => JSON.stringify(paymentMethods) !== JSON.stringify(savedSnapshot.paymentMethods),
    [paymentMethods, savedSnapshot.paymentMethods]
  );

  const isPrintDirty = useMemo(
    () => JSON.stringify(printSettings) !== JSON.stringify(savedSnapshot.printSettings),
    [printSettings, savedSnapshot.printSettings]
  );

  const isKitchenDirty = useMemo(
    () => JSON.stringify(kitchenSettings) !== JSON.stringify(savedSnapshot.kitchenSettings),
    [kitchenSettings, savedSnapshot.kitchenSettings]
  );

  const isStoreDirty = useMemo(
    () =>
      shopType !== savedSnapshot.shopType ||
      useDelivery !== savedSnapshot.useDelivery ||
      useKitchen !== savedSnapshot.useKitchen ||
      useDigitalServices !== savedSnapshot.useDigitalServices ||
      applyLegalTipDefault !== savedSnapshot.applyLegalTipDefault,
    [shopType, useDelivery, useKitchen, useDigitalServices, applyLegalTipDefault, savedSnapshot]
  );

  const isDirty = Boolean(
    isCompanyDirty ||
    isInvoiceDirty ||
    isSystemDirty ||
    isPaymentsDirty ||
    isPrintDirty ||
    isKitchenDirty ||
    isStoreDirty
  );

  // Track active user edits per section so background refetches don't overwrite them
  const dirtyStateRef = useRef({
    company: false,
    invoice: false,
    system: false,
    payments: false,
    print: false,
    kitchen: false,
    store: false,
  });
  dirtyStateRef.current = {
    company: isCompanyDirty,
    invoice: isInvoiceDirty,
    system: isSystemDirty,
    payments: isPaymentsDirty,
    print: isPrintDirty,
    kitchen: isKitchenDirty,
    store: isStoreDirty,
  };

  const hasStoreSettings = Boolean(storeSettings && Object.keys(storeSettings).length > 0);

  const handleLookupCompanyRnc = async () => {
    if (!companyInfo.rnc?.trim()) return;
    setIsLookingUpCompanyRnc(true);
    try {
      const result = await lookupRnc(companyInfo.rnc);
      if (result.success && result.name) {
        setCompanyInfo(prev => ({ ...prev, name: result.name! }));
        toast({
          title: "Empresa encontrada",
          description: `Nombre: ${result.name}`,
        });
      } else {
        toast({
          variant: "destructive",
          title: "Consulta fallida",
          description: result.error || "No se encontró empresa con este RNC/Cédula.",
        });
      }
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Error",
        description: "Error de conexión al consultar.",
      });
    } finally {
      setIsLookingUpCompanyRnc(false);
    }
  };

  // Sync company settings from database to local state + baseline snapshot
  useEffect(() => {
    if (dirtyStateRef.current.company) return;

    if (companySettingsDB) {
      const dbSettings = {
        name: companySettingsDB.company_name || userStore?.store_name || 'Mi Empresa',
        rnc: companySettingsDB.rnc || profile?.rnc || '',
        phone: companySettingsDB.phone || '',
        email: companySettingsDB.email || '',
        address: companySettingsDB.address || '',
        website: companySettingsDB.website || '',
        logo: companySettingsDB.logo_url || '',
        slogan: companySettingsDB.slogan || '',
        metaDescription: companySettingsDB.meta_description || '',
        socialFacebook: companySettingsDB.social_facebook || '',
        socialInstagram: companySettingsDB.social_instagram || '',
        socialTwitter: companySettingsDB.social_twitter || '',
        logoSize: companySettingsDB.logo_invoice_size || 120,
        logoCartSize: companySettingsDB.logo_cart_size || 200,
        logoSummarySize: companySettingsDB.logo_summary_size || 64,
      };
      setCompanyInfo(dbSettings);
      setLogoPreview(companySettingsDB.logo_url || null);
      setSavedSnapshot(prev => ({ ...prev, companyInfo: { ...dbSettings } }));
    } else if (userStore) {
      const fallbackCompanyInfo = {
        ...INITIAL_COMPANY_INFO,
        name: userStore.store_name || INITIAL_COMPANY_INFO.name,
        rnc: profile?.rnc || INITIAL_COMPANY_INFO.rnc,
      };
      setCompanyInfo(fallbackCompanyInfo);
      setSavedSnapshot(prev => ({ ...prev, companyInfo: { ...fallbackCompanyInfo } }));
    }
  }, [companySettingsDB, userStore, profile?.rnc]);

  // Sync invoice settings from database + baseline snapshot
  useEffect(() => {
    if (!hasStoreSettings || dirtyStateRef.current.invoice) return;

    let localSettings: any = {};
    try {
      localSettings = JSON.parse(localStorage.getItem('invoice_settings_local') || '{}');
    } catch (e) {
      console.error('Error parsing invoice_settings_local', e);
    }

    const nextInvoiceSettings = {
      nextInvoiceNumber: '0001',
      invoicePrefix: storeSettings.invoice_prefix || 'FAC-',
      autoIncrement: storeSettings.auto_increment ?? true,
      showTax: storeSettings.show_tax ?? true,
      defaultTaxRate: storeSettings.default_tax_rate != null ? String(storeSettings.default_tax_rate) : '18',
      currency: storeSettings.currency || 'DOP',
      paymentTerms: storeSettings.payment_terms != null ? String(storeSettings.payment_terms) : '15',
      footerText: storeSettings.invoice_footer_text || 'Gracias por su preferencia',
      emailGreeting: storeSettings.email_greeting || '¡Hola!',
      emailMessage: storeSettings.email_message || 'Le agradecemos sinceramente por elegirnos y por la confianza depositada en nosotros. Valoramos enormemente su preferencia y estamos comprometidos con brindarle siempre la mejor calidad y servicio.',
      showBarcode: storeSettings.show_barcode || localSettings.showBarcode || false,
    };
    setInvoiceSettings(nextInvoiceSettings);
    setSavedSnapshot(prev => ({ ...prev, invoiceSettings: { ...nextInvoiceSettings } }));
  }, [
    hasStoreSettings,
    storeSettings?.invoice_prefix,
    storeSettings?.auto_increment,
    storeSettings?.show_tax,
    storeSettings?.default_tax_rate,
    storeSettings?.currency,
    storeSettings?.payment_terms,
    storeSettings?.invoice_footer_text,
    storeSettings?.email_greeting,
    storeSettings?.email_message,
    storeSettings?.show_barcode,
  ]);

  // Sync store module flags from database + baseline snapshot
  useEffect(() => {
    if (!hasStoreSettings || dirtyStateRef.current.store) return;

    const nextShopType = storeSettings.shop_type || 'default';
    const nextUseDelivery = storeSettings.use_delivery !== false;
    const nextUseKitchen = storeSettings.use_kitchen === true;
    const nextUseDigitalServices = storeSettings.use_digital_services !== false;
    const nextApplyLegalTipDefault = storeSettings.apply_legal_tip_default === true;

    setShopType(nextShopType);
    setUseDelivery(nextUseDelivery);
    setUseKitchen(nextUseKitchen);
    setUseDigitalServices(nextUseDigitalServices);
    setApplyLegalTipDefault(nextApplyLegalTipDefault);
    setSavedSnapshot(prev => ({
      ...prev,
      shopType: nextShopType,
      useDelivery: nextUseDelivery,
      useKitchen: nextUseKitchen,
      useDigitalServices: nextUseDigitalServices,
      applyLegalTipDefault: nextApplyLegalTipDefault,
    }));
  }, [
    hasStoreSettings,
    storeSettings?.shop_type,
    storeSettings?.use_delivery,
    storeSettings?.use_kitchen,
    storeSettings?.use_digital_services,
    storeSettings?.apply_legal_tip_default,
  ]);

  // Sync system settings from database + baseline snapshot
  useEffect(() => {
    if (!hasStoreSettings || dirtyStateRef.current.system) return;

    const nextSystemSettings = {
      notifications: storeSettings.notifications_enabled ?? true,
      autoBackup: storeSettings.auto_backup ?? false,
      lowStockAlert: storeSettings.low_stock_alert ?? false,
      lowStockThreshold: storeSettings.low_stock_threshold != null ? String(storeSettings.low_stock_threshold) : '10',
      theme: storeSettings.theme || 'light',
      language: storeSettings.language || 'es',
      timezone: storeSettings.timezone || 'America/Santo_Domingo',
      backupFrequency: storeSettings.backup_frequency || 'daily',
      retentionDays: storeSettings.log_retention_days != null ? String(storeSettings.log_retention_days) : '30',
      posLayoutGridCols: storeSettings.pos_layout_grid_cols != null ? String(storeSettings.pos_layout_grid_cols) : '2',
      aiApiKey: storeSettings.ai_api_key || '',
    };
    setSystemSettings(nextSystemSettings);
    setSavedSnapshot(prev => ({ ...prev, systemSettings: { ...nextSystemSettings } }));
  }, [
    hasStoreSettings,
    storeSettings?.notifications_enabled,
    storeSettings?.auto_backup,
    storeSettings?.low_stock_alert,
    storeSettings?.low_stock_threshold,
    storeSettings?.theme,
    storeSettings?.language,
    storeSettings?.timezone,
    storeSettings?.backup_frequency,
    storeSettings?.log_retention_days,
    storeSettings?.pos_layout_grid_cols,
    storeSettings?.ai_api_key,
  ]);

  // Sync kitchen settings from database + baseline snapshot
  useEffect(() => {
    if (!hasStoreSettings || dirtyStateRef.current.kitchen) return;

    const nextKitchenSettings = {
      yellowThreshold: storeSettings.kitchen_yellow_threshold || 5,
      redThreshold: storeSettings.kitchen_red_threshold || 10,
      alertThreshold: storeSettings.kitchen_alert_threshold || 15,
      soundType: (storeSettings.kitchen_sound_type as NotificationSoundType) || 'bell',
      soundVolume: storeSettings.kitchen_sound_volume ?? 0.8,
    };
    setKitchenSettings(nextKitchenSettings);
    setSavedSnapshot(prev => ({ ...prev, kitchenSettings: { ...nextKitchenSettings } }));
  }, [
    hasStoreSettings,
    storeSettings?.kitchen_yellow_threshold,
    storeSettings?.kitchen_red_threshold,
    storeSettings?.kitchen_alert_threshold,
    storeSettings?.kitchen_sound_type,
    storeSettings?.kitchen_sound_volume,
  ]);

  // Sync payment methods from database + baseline snapshot
  useEffect(() => {
    if (!storeSettings?.payment_methods || dirtyStateRef.current.payments) return;

    const nextPaymentMethods = storeSettings.payment_methods.map(m => ({ ...m }));
    setPaymentMethods(nextPaymentMethods);
    setSavedSnapshot(prev => ({
      ...prev,
      paymentMethods: nextPaymentMethods.map(m => ({ ...m })),
    }));
  }, [storeSettings?.payment_methods]);

  // Sync print settings from database + baseline snapshot
  useEffect(() => {
    if (!hasStoreSettings || dirtyStateRef.current.print) return;

    const hasPrinterSaved = Boolean(storeSettings.thermal_printer_name);

    console.log('📡 Cargando configuración de impresora desde DB:', {
      thermal_printer_name: storeSettings.thermal_printer_name,
      use_thermal_printer: storeSettings.use_thermal_printer,
      hasPrinterSaved,
    });

    let localMargins: any = {};
    try {
      localMargins = JSON.parse(localStorage.getItem('print_margins_settings') || '{}');
    } catch (e) {
      console.error('Error parsing print_margins_settings', e);
    }

    const nextPrintSettings = {
      paperSize: storeSettings.paper_size || 'carta',
      useThermalPrinter: storeSettings.use_thermal_printer ?? false,
      thermalPrinterName: storeSettings.thermal_printer_name || '',
      thermalPrinterConnected: hasPrinterSaved,
      // Prioritize LocalStorage -> DB -> Default
      pageMargin: localMargins.pageMargin || storeSettings.page_margin || '0mm',
      containerPadding: localMargins.containerPadding || storeSettings.container_padding || '4px',
      logoMarginTop: localMargins.logoMarginTop || storeSettings.logo_margin_top || '6px',
      logoMarginBottom: localMargins.logoMarginBottom || storeSettings.logo_margin_bottom || '6px',
      logoWidth: localMargins.logoWidth || 'auto',
      fontSize: localMargins.fontSize || storeSettings.invoice_font_size || 12,
    };

    setPrintSettings(nextPrintSettings);
    setSavedSnapshot(prev => ({ ...prev, printSettings: { ...nextPrintSettings } }));

    console.log('✅ Configuración de impresora cargada');
  }, [
    hasStoreSettings,
    storeSettings?.paper_size,
    storeSettings?.use_thermal_printer,
    storeSettings?.thermal_printer_name,
    storeSettings?.page_margin,
    storeSettings?.container_padding,
    storeSettings?.logo_margin_top,
    storeSettings?.logo_margin_bottom,
    storeSettings?.invoice_font_size,
  ]);

  // Thermal printer dialog state
  const [showPrinterDialog, setShowPrinterDialog] = useState(false);
  const [logoUploadError, setLogoUploadError] = useState<string | null>(null);

  const handleLogoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      const MAX_LOGO_SIZE_MB = 20;
      if (file.size > MAX_LOGO_SIZE_MB * 1024 * 1024) {
        toast({
          title: "Error",
          description: `El archivo es muy grande. Máximo ${MAX_LOGO_SIZE_MB}MB.`,
          variant: "destructive",
        });
        return;
      }

      try {
        setLogoUploadError(null);
        // Optimizar automáticamente imágenes grandes manteniendo transparencia y nitidez
        const fileToUpload = await optimizeLogoImage(file);
        // Upload to Supabase storage
        const publicUrl = await uploadLogo(fileToUpload);
        const urlWithTimestamp = `${publicUrl}?t=${Date.now()}`; // Bypass cache
        setLogoPreview(urlWithTimestamp);
        setCompanyInfo(prev => ({ ...prev, logo: urlWithTimestamp }));
        setSavedSnapshot(prev => ({
          ...prev,
          companyInfo: { ...prev.companyInfo, logo: urlWithTimestamp },
        }));

        toast({
          title: "Logo subido",
          description: "El logo se ha guardado correctamente.",
        });
      } catch (error: any) {
        console.error('Error uploading logo:', error);
        toast({
          title: "Error",
          description: error.message || "No se pudo subir el logo.",
          variant: "destructive",
        });
        setLogoUploadError(error.message || "No se pudo subir el logo. Verifique permisos.");
      }
    }
  };

  const handleRemoveLogo = async () => {
    try {
      await updateSettings({ logo_url: null });
      setLogoPreview(null);
      setCompanyInfo(prev => ({ ...prev, logo: '' }));
      setSavedSnapshot(prev => ({
        ...prev,
        companyInfo: { ...prev.companyInfo, logo: '' },
      }));

      toast({
        title: "Logo removido",
        description: "El logo se ha removido correctamente.",
      });
    } catch (error) {
      console.error('Error removing logo:', error);
    }
  };

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const handleDiscardChanges = () => {
    setCompanyInfo({ ...savedSnapshot.companyInfo });
    setInvoiceSettings({ ...savedSnapshot.invoiceSettings });
    setSystemSettings({ ...savedSnapshot.systemSettings });
    setPaymentMethods(savedSnapshot.paymentMethods.map(m => ({ ...m })));
    setPrintSettings({ ...savedSnapshot.printSettings });
    setKitchenSettings({ ...savedSnapshot.kitchenSettings });
    setShopType(savedSnapshot.shopType);
    setUseDelivery(savedSnapshot.useDelivery);
    setUseKitchen(savedSnapshot.useKitchen);
    setUseDigitalServices(savedSnapshot.useDigitalServices);
    setApplyLegalTipDefault(savedSnapshot.applyLegalTipDefault ?? false);
    if (savedSnapshot.companyInfo.logo) {
      setLogoPreview(savedSnapshot.companyInfo.logo);
    } else {
      setLogoPreview(null);
    }
    toast({
      title: "Cambios descartados",
      description: "Se restauró la configuración original.",
    });
  };

  const handleSaveAllChanges = async () => {
    if (!isDirty) return;
    setLoading(true);
    try {
      const promises: Promise<any>[] = [];

      if (isCompanyDirty) {
        promises.push(
          updateSettings({
            company_name: companyInfo.name,
            rnc: companyInfo.rnc || null,
            phone: companyInfo.phone || null,
            email: companyInfo.email || null,
            address: companyInfo.address || null,
            website: companyInfo.website || null,
            slogan: companyInfo.slogan || null,
            meta_description: companyInfo.metaDescription || null,
            social_facebook: companyInfo.socialFacebook || null,
            social_instagram: companyInfo.socialInstagram || null,
            social_twitter: companyInfo.socialTwitter || null,
            logo_invoice_size: companyInfo.logoSize,
            logo_cart_size: companyInfo.logoCartSize,
            logo_summary_size: companyInfo.logoSummarySize,
          }).then(() => {
            localStorage.setItem('company-info', JSON.stringify(companyInfo));
          })
        );
      }

      if (isInvoiceDirty) {
        let localSettings: any = {};
        try {
          localSettings = JSON.parse(localStorage.getItem('invoice_settings_local') || '{}');
        } catch (e) {
          console.error('Error parsing invoice_settings_local', e);
        }
        localStorage.setItem('invoice_settings_local', JSON.stringify({
          ...localSettings,
          showBarcode: invoiceSettings.showBarcode
        }));

        localStorage.setItem('print_margins_settings', JSON.stringify({
          pageMargin: printSettings.pageMargin,
          containerPadding: printSettings.containerPadding,
          logoMarginTop: printSettings.logoMarginTop,
          logoMarginBottom: printSettings.logoMarginBottom,
          logoWidth: printSettings.logoWidth,
          fontSize: printSettings.fontSize
        }));

        injectPrintStyles();

        promises.push(
          updateStoreSettings({
            invoice_prefix: invoiceSettings.invoicePrefix,
            auto_increment: invoiceSettings.autoIncrement,
            show_tax: invoiceSettings.showTax,
            default_tax_rate: parseFloat(invoiceSettings.defaultTaxRate) || 18,
            currency: invoiceSettings.currency,
            payment_terms: parseInt(invoiceSettings.paymentTerms) || 15,
            email_message: invoiceSettings.emailMessage,
            show_barcode: invoiceSettings.showBarcode,
          }).catch(err => {
            console.warn('DB update warning for invoice settings', err);
          })
        );
      }

      if (isPaymentsDirty) {
        promises.push(
          updateStoreSettings({
            payment_methods: paymentMethods,
          })
        );
      }

      if (isPrintDirty) {
        if (!isInvoiceDirty) {
          localStorage.setItem('print_margins_settings', JSON.stringify({
            pageMargin: printSettings.pageMargin,
            containerPadding: printSettings.containerPadding,
            logoMarginTop: printSettings.logoMarginTop,
            logoMarginBottom: printSettings.logoMarginBottom,
            logoWidth: printSettings.logoWidth,
            fontSize: printSettings.fontSize
          }));

          injectPrintStyles();
        }

        promises.push(
          updateStoreSettings({
            paper_size: printSettings.paperSize,
            use_thermal_printer: printSettings.useThermalPrinter,
            thermal_printer_name: printSettings.thermalPrinterName || null,
            invoice_font_size: printSettings.fontSize,
          }).catch(err => {
            console.warn('DB update warning for print settings', err);
          })
        );
      }

      if (isSystemDirty) {
        promises.push(
          updateStoreSettings({
            notifications_enabled: systemSettings.notifications,
            auto_backup: systemSettings.autoBackup,
            theme: systemSettings.theme,
            language: systemSettings.language,
            timezone: systemSettings.timezone,
            backup_frequency: systemSettings.backupFrequency,
            log_retention_days: parseInt(systemSettings.retentionDays) || 30,
            pos_layout_grid_cols: parseInt(systemSettings.posLayoutGridCols) || 2,
            ai_api_key: systemSettings.aiApiKey,
          })
        );
      }

      if (isStoreDirty) {
        promises.push(
          updateStoreSettings({
            shop_type: shopType,
            use_delivery: useDelivery,
            use_kitchen: useKitchen,
            use_digital_services: useDigitalServices,
            apply_legal_tip_default: applyLegalTipDefault,
          } as any)
        );
      }

      if (isKitchenDirty) {
        promises.push(
          updateStoreSettings({
            kitchen_yellow_threshold: kitchenSettings.yellowThreshold,
            kitchen_red_threshold: kitchenSettings.redThreshold,
            kitchen_alert_threshold: kitchenSettings.alertThreshold,
            kitchen_sound_type: kitchenSettings.soundType,
            kitchen_sound_volume: kitchenSettings.soundVolume,
          } as any)
        );
      }

      await Promise.all(promises);

      setSavedSnapshot({
        companyInfo: { ...companyInfo },
        invoiceSettings: { ...invoiceSettings },
        systemSettings: { ...systemSettings },
        paymentMethods: paymentMethods.map(m => ({ ...m })),
        printSettings: { ...printSettings },
        kitchenSettings: { ...kitchenSettings },
        shopType,
        useDelivery,
        useKitchen,
        useDigitalServices,
        applyLegalTipDefault,
      });

      toast({
        title: "Configuración guardada",
        description: "Todos los cambios se han guardado exitosamente.",
      });
    } catch (error) {
      console.error('Error al guardar configuración:', error);
      toast({
        title: "Error",
        description: "No se pudo guardar la configuración completa.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSettings = async (section: string) => {
    setLoading(true);
    try {
      if (section === 'empresa') {
        // Save to Supabase database
        await updateSettings({
          company_name: companyInfo.name,
          rnc: companyInfo.rnc || null,
          phone: companyInfo.phone || null,
          email: companyInfo.email || null,
          address: companyInfo.address || null,
          website: companyInfo.website || null,
          slogan: companyInfo.slogan || null,
          meta_description: companyInfo.metaDescription || null,
          social_facebook: companyInfo.socialFacebook || null,
          social_instagram: companyInfo.socialInstagram || null,
          social_twitter: companyInfo.socialTwitter || null,
          logo_invoice_size: companyInfo.logoSize,
          logo_cart_size: companyInfo.logoCartSize,
          logo_summary_size: companyInfo.logoSummarySize,
        });

        // Also sync to localStorage for offline access
        localStorage.setItem('company-info', JSON.stringify(companyInfo));
      } else if (section === 'facturas') {
        // Save local settings (like barcode) to localStorage FIRST to ensure persistence
        let localSettings: any = {};
        try {
          localSettings = JSON.parse(localStorage.getItem('invoice_settings_local') || '{}');
        } catch (e) {
          console.error('Error parsing invoice_settings_local', e);
        }
        localStorage.setItem('invoice_settings_local', JSON.stringify({
          ...localSettings,
          showBarcode: invoiceSettings.showBarcode
        }));

        // Also save print margins & font size since it's now editable in this section
        localStorage.setItem('print_margins_settings', JSON.stringify({
          pageMargin: printSettings.pageMargin,
          containerPadding: printSettings.containerPadding,
          logoMarginTop: printSettings.logoMarginTop,
          logoMarginBottom: printSettings.logoMarginBottom,
          logoWidth: printSettings.logoWidth,
          fontSize: printSettings.fontSize // Save font size FROM INVOICE TAB
        }));

        // Refresh print styles immediately
        injectPrintStyles();

        // Try access DB update, but don't block if it fails (e.g. missing column)
        try {
          await updateStoreSettings({
            invoice_prefix: invoiceSettings.invoicePrefix,
            auto_increment: invoiceSettings.autoIncrement,
            show_tax: invoiceSettings.showTax,
            default_tax_rate: parseFloat(invoiceSettings.defaultTaxRate) || 18,
            currency: invoiceSettings.currency,
            payment_terms: parseInt(invoiceSettings.paymentTerms) || 15,
            email_message: invoiceSettings.emailMessage,
            show_barcode: invoiceSettings.showBarcode,
          });

          // FIX: Also save logo size which is part of company_settings
          await updateSettings({
            logo_invoice_size: companyInfo.logoSize
          });
        } catch (err) {
          console.warn('Database update failed for invoice settings (likely missing columns), but local settings saved.', err);
        }
      } else if (section === 'pagos') {
        // Save payment methods to database
        await updateStoreSettings({
          payment_methods: paymentMethods,
        });
      } else if (section === 'productos') {
        // Save product settings to database
        await updateStoreSettings({
          low_stock_alert: systemSettings.lowStockAlert,
          low_stock_threshold: parseInt(systemSettings.lowStockThreshold) || 10,
        });
      } else if (section === 'sistema') {
        // Save system settings to database
        await updateStoreSettings({
          notifications_enabled: systemSettings.notifications,
          auto_backup: systemSettings.autoBackup,
          theme: systemSettings.theme,
          language: systemSettings.language,
          timezone: systemSettings.timezone,
          backup_frequency: systemSettings.backupFrequency,
          log_retention_days: parseInt(systemSettings.retentionDays) || 30,
          pos_layout_grid_cols: parseInt(systemSettings.posLayoutGridCols) || 2,
          ai_api_key: systemSettings.aiApiKey,
        });
      } else if (section === 'impresion') {
        // Save visual settings to LocalStorage FIRST (as DB likely lacks these columns)
        localStorage.setItem('print_margins_settings', JSON.stringify({
          pageMargin: printSettings.pageMargin,
          containerPadding: printSettings.containerPadding,
          logoMarginTop: printSettings.logoMarginTop,
          logoMarginBottom: printSettings.logoMarginBottom,
          logoWidth: printSettings.logoWidth, // Ensure this is preserved/saved
          fontSize: printSettings.fontSize // Save font size
        }));

        // Save supported print settings to database with try/catch
        try {
          await updateStoreSettings({
            paper_size: printSettings.paperSize,
            use_thermal_printer: printSettings.useThermalPrinter,
            thermal_printer_name: printSettings.thermalPrinterName || null,
            invoice_font_size: printSettings.fontSize, // Save to DB if supported
          });
        } catch (err) {
          console.warn('Database update failed for print settings, but local settings saved.', err);
        }

        // Refresh print styles immediately
        injectPrintStyles();
      } else if (section === 'tienda') {
        await updateStoreSettings({
          shop_type: shopType,
          use_delivery: useDelivery,
          use_kitchen: useKitchen,
          use_digital_services: useDigitalServices,
          apply_legal_tip_default: applyLegalTipDefault,
        } as any);
      } else if (section === 'cocina') {
        await updateStoreSettings({
          kitchen_yellow_threshold: kitchenSettings.yellowThreshold,
          kitchen_red_threshold: kitchenSettings.redThreshold,
          kitchen_alert_threshold: kitchenSettings.alertThreshold,
          kitchen_sound_type: kitchenSettings.soundType,
          kitchen_sound_volume: kitchenSettings.soundVolume,
        } as any);
      }

      // Update snapshot for the saved section
      setSavedSnapshot(prev => {
        if (section === 'empresa') return { ...prev, companyInfo: { ...companyInfo } };
        if (section === 'facturas') {
          return {
            ...prev,
            companyInfo: { ...prev.companyInfo, logoSize: companyInfo.logoSize },
            invoiceSettings: { ...invoiceSettings },
            printSettings: { ...printSettings },
          };
        }
        if (section === 'pagos') return { ...prev, paymentMethods: paymentMethods.map(m => ({ ...m })) };
        if (section === 'productos') {
          return {
            ...prev,
            systemSettings: {
              ...prev.systemSettings,
              lowStockAlert: systemSettings.lowStockAlert,
              lowStockThreshold: systemSettings.lowStockThreshold,
            },
          };
        }
        if (section === 'impresion') return { ...prev, printSettings: { ...printSettings } };
        if (section === 'sistema') return { ...prev, systemSettings: { ...systemSettings } };
        if (section === 'tienda') return { ...prev, shopType, useDelivery, useKitchen, useDigitalServices, applyLegalTipDefault };
        if (section === 'cocina') return { ...prev, kitchenSettings: { ...kitchenSettings }, useKitchen };
        return prev;
      });

      const sectionNames: Record<string, string> = {
        'empresa': 'Empresa',
        'facturas': 'Facturación',
        'pagos': 'Métodos de Pago',
        'productos': 'Productos',
        'sistema': 'Sistema',
        'impresion': 'Impresión',
        'tienda': 'Tienda',
        'cocina': 'Cocina'
      };

      let toastTitle = "Configuración guardada";
      let toastDesc = `Los cambios en ${sectionNames[section] || section} se han guardado correctamente.`;

      // Custom message for sections that save to localStorage
      if (section === 'impresion' || section === 'facturas') {
        toastTitle = "Configuración Actualizada";
        toastDesc = `La configuración de ${sectionNames[section] || section} (incluyendo tamaño de letra) se ha guardado correctamente.`;
      }

      toast({
        title: toastTitle,
        description: toastDesc,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "No se pudo guardar la configuración.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateSequence = async (id: string, newNumber: number, invoiceTypeId: string) => {
    try {
      await updateSequenceMutation.mutateAsync({ id, current_number: newNumber, invoice_type_id: invoiceTypeId });
      toast({
        title: "Secuencia actualizada",
        description: "La secuencia de facturación se ha actualizado correctamente.",
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "No se pudo actualizar la secuencia.",
        variant: "destructive",
      });
    }
  };

  const handleUpdateEndNumber = async (id: string, newEndNumber: number | null, invoiceTypeId: string) => {
    try {
      await updateSequenceMutation.mutateAsync({ id, end_number: newEndNumber, invoice_type_id: invoiceTypeId });
      handleUpdateDgiiLimit(invoiceTypeId, newEndNumber || 0);
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "No se pudo actualizar el fin de secuencia.",
        variant: "destructive",
      });
    }
  };

  const handleRepairAllSequences = async (silent = false) => {
    if (!invoiceSequences || isRepairingSequences) return;
    setIsRepairingSequences(true);
    try {
      // 1. Limpieza preventiva en base de datos: descartar como 'ACEPTADO' ventas electrónicas sin firma oficial
      if (profile?.store_id) {
        try {
          await supabase
            .from('sales')
            .update({ estado_fiscal: 'RECHAZADO' })
            .eq('store_id', profile.store_id)
            .eq('estado_fiscal', 'ACEPTADO')
            .ilike('invoice_number', 'E%')
            .is('codigo_seguridad', null);
        } catch (cleanErr) {
          console.warn('[handleRepairAllSequences] Limpieza de ventas locales desfasadas omitida:', cleanErr);
        }
      }

      const refreshed = await refetchMaxNumbers();
      const latestStats: Record<string, any> = (refreshed.data as any) || dgiiStatsMap || {};
      let repairedCount = 0;
      const repairedDetails: string[] = [];

      const targetTypes = localBillingMode === 'e-ncf'
        ? ['E31', 'E32', 'E33', 'E34', 'E41', 'E44', 'E45', 'E46']
        : ['B01', 'B02', 'B03', 'B04', 'B11', 'B14', 'B15', 'B16'];

      const activeSequences = invoiceSequences.filter(s => targetTypes.includes(s.invoice_type_id));

      for (const seq of activeSequences) {
        const stats = latestStats[seq.invoice_type_id];
        const lastAccepted = typeof stats === 'object' ? (stats?.lastAcceptedSeq || 0) : (Number(stats) || 0);
        const emittedCount = typeof stats === 'object' ? (stats?.emittedCount || 0) : 0;

        // Determinar el número base según la DGII:
        // Si hay una última secuencia aceptada válida y coincide o es menor o igual al conteo:
        // O si emittedCount > 0, usar el número adecuado según los comprobantes reales emitidos en DGII.
        let targetNumber = seq.current_number;
        if (lastAccepted > 0 && lastAccepted <= emittedCount) {
          targetNumber = lastAccepted;
        } else if (emittedCount > 0) {
          targetNumber = emittedCount;
        } else if (lastAccepted > 0) {
          targetNumber = lastAccepted;
        } else if (seq.current_number > 0 && emittedCount === 0 && lastAccepted === 0) {
          targetNumber = 0;
        }

        if (targetNumber !== seq.current_number) {
          await updateSequenceMutation.mutateAsync({
            id: seq.id,
            current_number: targetNumber,
            invoice_type_id: seq.invoice_type_id,
          });
          repairedCount++;
          repairedDetails.push(`${seq.invoice_type_id} → Próximo #${targetNumber + 1}`);
        }
      }

      if (repairedCount > 0) {
        toast({
          title: "Reparación Automática Completada (DGII)",
          description: `Se sincronizaron ${repairedCount} secuencia(s) según los comprobantes emitidos: ${repairedDetails.join(', ')}`,
        });
      } else if (!silent) {
        toast({
          title: "Secuencias al día con la DGII",
          description: `Todas las secuencias de ${localBillingMode === 'e-ncf' ? 'Facturación Electrónica' : 'Facturación Fiscal'} coinciden con los comprobantes emitidos.`,
        });
      }
    } catch (error: any) {
      if (!silent) {
        toast({
          title: "Error al reparar secuencias",
          description: error?.message || "No se pudo sincronizar con DGII.",
          variant: "destructive",
        });
      }
    } finally {
      setIsRepairingSequences(false);
    }
  };

  // Auto-reparar únicamente si el próximo número configurado choca con un comprobante ya aceptado en DGII
  useEffect(() => {
    if (!invoiceSequences || !dgiiStatsMap || isRepairingSequences) return;
    const targetTypes = localBillingMode === 'e-ncf'
      ? ['E31', 'E32', 'E33', 'E34', 'E41', 'E44', 'E45', 'E46']
      : ['B01', 'B02', 'B03', 'B04', 'B11', 'B14', 'B15', 'B16'];

    const hasCollision = invoiceSequences
      .filter(seq => targetTypes.includes(seq.invoice_type_id))
      .some(seq => {
        const nextNum = seq.current_number + 1;
        const acceptedList = dgiiStatsMap[seq.invoice_type_id]?.acceptedSeqNumbers || [];
        return acceptedList.includes(nextNum);
      });
    if (hasCollision) {
      handleRepairAllSequences(true);
    }
  }, [invoiceSequences, dgiiStatsMap, localBillingMode]);

  const handleSavePrintSettings = async () => {
    await handleSaveSettings('impresion');
  };

  const handleTestPrint = () => {
    // Check if thermal printer should be used
    if (printSettings.useThermalPrinter && printSettings.thermalPrinterConnected) {
      handleThermalTestPrint();
      return;
    }

    // Regular browser print test
    const testInvoiceHTML = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Prueba de Impresión</title>
          <style>
            /* Reset defaults */
            * {
              box-sizing: border-box;
            }
            
            /* Page setup */
            @page {
              margin: 0;
              size: ${printSettings.paperSize === '80mm' || printSettings.paperSize === '58mm' ? 'auto' : printSettings.paperSize === 'carta' ? 'letter' : 'auto'};
            }

            @media print {
              html, body {
                width: ${printSettings.paperSize === '80mm' ? '72mm' : printSettings.paperSize === '58mm' ? '48mm' : '100%'};
                margin: 0; /* Important for thermal */
              }
            }

            body {
              font-family: 'Courier New', Courier, monospace;
              margin: 0;
              width: ${printSettings.paperSize === '80mm' ? '72mm' :
        printSettings.paperSize === '58mm' ? '48mm' : '100%'};
              /* Add a small margin for the content itself inside the paper */
              padding: ${printSettings.paperSize === '80mm' || printSettings.paperSize === '58mm' ? '2mm' : '20px'};
              color: #000;
              background: #fff;
            }

            .test-header {
              text-align: center;
              margin-bottom: 10px;
              padding-bottom: 5px;
              border-bottom: 2px dashed #000;
            }

            .test-content {
              padding: 5px 0;
            }

            /* Adjust sizes for thermal printing readability */
            h1 { font-size: ${Math.round((printSettings.fontSize || 12) * 1.5)}px; margin: 0; }
            h2 { font-size: ${Math.round((printSettings.fontSize || 12) * 1.3)}px; margin: 5px 0; }
            p { font-size: ${printSettings.fontSize || 12}px; margin: 3px 0; }
            
            /* Helper classes */
            .text-center { text-align: center; }
            .text-right { text-align: right; }
            .font-bold { font-weight: bold; }
          </style>
        </head>
        <body>
          <div class="test-header">
            <h1>PRUEBA DE IMPRESIÓN</h1>
            <p>Tamaño de papel: ${printSettings.paperSize}</p>
          </div>
          <div class="test-content">
            <h2>Información del Sistema</h2>
            <p><strong>Fecha:</strong> ${new Date().toLocaleDateString()}</p>
            <p><strong>Hora:</strong> ${new Date().toLocaleTimeString()}</p>
            <p><strong>Formato:</strong> ${printSettings.paperSize}</p>
            <hr style="margin: 15px 0; border: none; border-top: 1px dashed #000;" />
            <h2>Prueba de Texto</h2>
            <p>Este es un texto de prueba para verificar la impresión.</p>
            <p>ABCDEFGHIJKLMNOPQRSTUVWXYZ</p>
            <p>abcdefghijklmnopqrstuvwxyz</p>
            <p>0123456789</p>
            <hr style="margin: 15px 0; border: none; border-top: 1px dashed #000;" />
            <h2>Prueba de Formato</h2>
            <p><strong>Negrita</strong> | <em>Cursiva</em> | <u>Subrayado</u></p>
            <p class="text-center">Texto Centrado</p>
            <p class="text-right">Texto Derecha</p>
            
            <div style="margin-top: 20px; text-align: center;">
              <p>*** FIN DE PRUEBA ***</p>
            </div>
          </div>
        </body>
      </html>
    `;

    // Use iframe method (more reliable, won't be blocked by popup blockers)
    const printWithIframe = () => {
      return new Promise<void>((resolve, reject) => {
        try {
          // First try window.open
          const printWindow = window.open('', '_blank', 'width=800,height=600');
          if (printWindow) {
            printWindow.document.write(testInvoiceHTML);
            printWindow.document.close();
            printWindow.onload = () => {
              setTimeout(() => {
                printWindow.print();
                resolve();
              }, 200);
            };
            // Fallback if onload doesn't fire
            setTimeout(() => {
              printWindow.print();
              resolve();
            }, 500);
          } else {
            // Fallback to iframe if popup is blocked
            const iframe = document.createElement('iframe');
            iframe.style.position = 'fixed';
            iframe.style.right = '0';
            iframe.style.bottom = '0';
            iframe.style.width = '0';
            iframe.style.height = '0';
            iframe.style.border = 'none';
            document.body.appendChild(iframe);

            const iframeDoc = iframe.contentWindow?.document;
            if (iframeDoc) {
              iframeDoc.open();
              iframeDoc.write(testInvoiceHTML);
              iframeDoc.close();

              setTimeout(() => {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
                setTimeout(() => {
                  document.body.removeChild(iframe);
                  resolve();
                }, 1000);
              }, 300);
            } else {
              reject(new Error('No se pudo crear el documento de impresión'));
            }
          }
        } catch (error) {
          reject(error);
        }
      });
    };

    printWithIframe()
      .then(() => {
        toast({
          title: "Impresión enviada",
          description: `Documento de prueba enviado a la impresora (${printSettings.paperSize})`,
        });
      })
      .catch((error) => {
        console.error('Error printing:', error);
        toast({
          title: "Error de impresión",
          description: "No se pudo imprimir. Intenta de nuevo.",
          variant: "destructive",
        });
      });
  };

  // Thermal printer functions
  const handleConnectThermalPrinter = async () => {
    // La app nativa de Android usa el plugin Bluetooth nativo (ver
    // ThermalPrinterDialog.tsx / bluetoothPrinter.ts), no Web Serial API —
    // que ni siquiera existe dentro de un WebView. Ese chequeo era el bug:
    // siempre fallaba acá adentro y el diálogo nunca llegaba a abrirse.
    if (!isAndroidNative()) {
      const { thermalPrinter } = await import('@/utils/thermalPrinter');

      if (!thermalPrinter.isSupported()) {
        toast({
          title: "No soportado",
          description: "Tu navegador no soporta Web Serial API. Usa Chrome, Edge u Opera.",
          variant: "destructive",
        });
        return;
      }
    }

    setShowPrinterDialog(true);
  };

  const handlePrinterConnected = async (deviceName: string) => {
    console.log('🖨️ Conectando impresora:', deviceName);

    // Actualizar estado local y snapshot
    setPrintSettings(prev => ({
      ...prev,
      thermalPrinterConnected: true,
      thermalPrinterName: deviceName,
      useThermalPrinter: true,
    }));
    setSavedSnapshot(prev => ({
      ...prev,
      printSettings: {
        ...prev.printSettings,
        thermalPrinterConnected: true,
        thermalPrinterName: deviceName,
        useThermalPrinter: true,
      },
    }));

    // Guardar en la base de datos
    try {
      console.log('💾 Guardando en base de datos...', {
        thermal_printer_name: deviceName,
        use_thermal_printer: true,
      });

      await updateStoreSettings({
        thermal_printer_name: deviceName,
        use_thermal_printer: true,
      });

      console.log('✅ Impresora guardada exitosamente en la base de datos');

      toast({
        title: "Impresora Guardada",
        description: `"${deviceName}" ha sido configurada como impresora predeterminada`,
      });
    } catch (error) {
      console.error('❌ Error saving printer:', error);
      toast({
        title: "Error al guardar",
        description: "La impresora se conectó pero no se pudo guardar la configuración",
        variant: "destructive",
      });
    }
  };

  const handleDisconnectThermalPrinter = async () => {
    const { thermalPrinter } = await import('@/utils/thermalPrinter');
    await thermalPrinter.disconnect();

    // Actualizar estado local y snapshot
    setPrintSettings(prev => ({
      ...prev,
      thermalPrinterConnected: false,
      thermalPrinterName: '',
      useThermalPrinter: false,
    }));
    setSavedSnapshot(prev => ({
      ...prev,
      printSettings: {
        ...prev.printSettings,
        thermalPrinterConnected: false,
        thermalPrinterName: '',
        useThermalPrinter: false,
      },
    }));

    // Guardar en la base de datos
    try {
      await updateStoreSettings({
        thermal_printer_name: null,
        use_thermal_printer: false,
      });

      toast({
        title: "Desconectado",
        description: "Impresora térmica desconectada y configuración guardada",
      });
    } catch (error) {
      console.error('Error saving disconnection:', error);
      toast({
        title: "Desconectado",
        description: "Impresora térmica desconectada (pero hubo un error al guardar)",
        variant: "destructive",
      });
    }
  };

  const handleThermalTestPrint = async () => {
    const { handlePrint, injectPrintStyles, markContentAsPrintable } = await import('@/utils/printHandler');
    const { generateCleanInvoiceHTML } = await import('@/utils/generateCleanInvoiceHTML');
    const JsBarcode = (await import('jsbarcode')).default;

    toast({
      title: "Imprimiendo...",
      description: "Enviando factura de prueba...",
    });

    try {
      // Generate barcode if needed (only for NCF)
      let barcodeDataUrl: string | undefined;
      const isElectronic = localBillingMode === 'e-ncf';
      const showBarcode = isElectronic ? false : invoiceSettings.showBarcode;
      if (showBarcode) {
        try {
          const canvas = document.createElement('canvas');
          JsBarcode(canvas, 'B0200000001', {
            format: "CODE128",
            width: 2,
            height: 50,
            displayValue: true,
            fontSize: 12,
            margin: 5
          });
          barcodeDataUrl = canvas.toDataURL();
        } catch (error) {
          console.error('Error generating barcode:', error);
        }
      }

      // Ensure styles are injected
      injectPrintStyles();

      // Determine format from settings
      let format: '80mm' | '58mm' | 'A4' = '80mm';
      if (printSettings.paperSize === '58mm' || printSettings.paperSize === '58mm') {
        format = '58mm';
      } else if (printSettings.paperSize === 'A4' || printSettings.paperSize === 'carta') {
        format = 'A4';
      }

      // Generate test invoice HTML using EXACT same structure as preview
      const htmlContent = generateCleanInvoiceHTML(
        {
          name: companyInfo.name,
          logo: companyInfo.logo,
          logoSize: companyInfo.logoSize || 120,
          rnc: companyInfo.rnc,
          phone: companyInfo.phone,
          address: companyInfo.address,
          pageMargin: printSettings.pageMargin,
          containerPadding: printSettings.containerPadding,
          logoMarginBottom: printSettings.logoMarginBottom,
          fontSize: printSettings.fontSize, // Added font size
          paperSize: printSettings.paperSize,
        },
        {
          invoiceNumber: localBillingMode === 'e-ncf' ? 'E310000000001' : 'B0200000001',
          invoicePrefix: localBillingMode === 'e-ncf' ? 'E31' : 'B02',
          date: new Date(),
          items: [
            { name: 'Producto Ejemplo', quantity: 1, price: 100.00, total: 100.00 },
            { name: 'Servicio Ejemplo', quantity: 2, price: 75.00, total: 150.00 }
          ],
          subtotal: 250.00,
          tax: 45.00,
          taxRate: 18,
          total: 295.00,
          currency: invoiceSettings.currency || 'DOP',
          paymentTerms: invoiceSettings.paymentTerms,
          footerText: invoiceSettings.footerText,
          showBarcode: showBarcode,
          barcodeDataUrl: barcodeDataUrl,
          isElectronic: localBillingMode === 'e-ncf',
          encf: localBillingMode === 'e-ncf' ? 'E310000000001' : undefined,
          securityCode: localBillingMode === 'e-ncf' ? 'A1B2C3' : undefined,
          signatureDate: localBillingMode === 'e-ncf' ? new Date().toISOString() : undefined,
          qrCodeUrl: localBillingMode === 'e-ncf' ? 'https://dgii.gov.do/ecf/E310000000001' : undefined,
          paymentMethod: 'Transferencia',
          bankAccounts: (settings as any)?.bank_accounts || [],
        }
      );

      // Create print container
      let printContainer = document.getElementById('temp-print-container');
      if (!printContainer) {
        printContainer = document.createElement('div');
        printContainer.id = 'temp-print-container';
        document.body.appendChild(printContainer);
      }

      printContainer.innerHTML = htmlContent;
      markContentAsPrintable('temp-print-container');

      await handlePrint(format);

      // Clean up
      if (printContainer.parentNode) {
        printContainer.parentNode.removeChild(printContainer);
      }

      toast({
        title: "Impresión exitosa",
        description: "La factura de prueba ha sido enviada.",
        duration: 3000,
      });
    } catch (error: any) {
      console.error("Error printing test invoice:", error);
      toast({
        title: "Error",
        description: error.message || "Error al imprimir",
        variant: "destructive",
      });
    }
  };

  // Create store function
  const handleCreateStore = async () => {
    if (!storeName.trim()) {
      toast({
        title: "Error",
        description: "Por favor ingresa un nombre para tu tienda",
        variant: "destructive",
      });
      return;
    }

    setCreatingStore(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        throw new Error("No estás autenticado");
      }

      const { data, error } = await supabase.rpc('create_store_for_user', {
        user_id: user.id,
        company_name: storeName.trim()
      });

      if (error) throw error;

      toast({
        title: "¡Tienda creada!",
        description: "Tu tienda ha sido configurada exitosamente",
      });

      // Refresh store data
      queryClient.invalidateQueries({ queryKey: ['user-store'] });
      setStoreName('');
    } catch (error: any) {
      console.error('Error creating store:', error);
      toast({
        title: "Error",
        description: error.message || "No se pudo crear la tienda",
        variant: "destructive",
      });
    } finally {
      setCreatingStore(false);
    }
  };

  const handleUpdateStoreName = async (newName: string) => {
    if (!newName.trim() || !userStore?.id) return;

    setLoading(true);
    try {
      // Create a slug from the name: "My Store" -> "my-store"
      const baseSlug = newName.trim().toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // Remove accents
        .replace(/[^\w\s-]/g, '') // Remove special chars
        .replace(/\s+/g, '-'); // Replace spaces with hyphens

      const storeCode = userStore.store_code || '';
      // Ensure unique slug by appending store code
      const newSlug = storeCode ? `${baseSlug}-${storeCode.toLowerCase()}` : baseSlug;

      const { error } = await supabase
        .from('stores')
        .update({
          store_name: newName.trim(),
          slug: newSlug
        })
        .eq('id', userStore.id);

      if (error) throw error;

      toast({
        title: "Nombre y enlace actualizados",
        description: "El nombre de la tienda y su enlace se han actualizado correctamente",
      });

      queryClient.invalidateQueries({ queryKey: ['user-store'] });
    } catch (error: any) {
      console.error('Error updating store:', error);
      toast({
        title: "Error",
        description: "No se pudo actualizar el nombre de la tienda",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };
  const handleExportData = async (isGlobal = false) => {
    if (!userStore?.id && !isGlobal) return;
    setLoading(true);
    try {
      // List of all functional tables in the database
      const tables = [
        'profiles', 'stores', 'categories', 'products', 'customers',
        'sales', 'sale_items', 'suppliers', 'expenses', 'payrolls',
        'payroll_items', 'invoice_sequences', 'invoice_types',
        'store_settings', 'company_settings', 'cash_sessions',
        'cash_movements', 'open_orders', 'open_order_items',
        'payment_methods_config'
      ];

      const backupData: any = {
        version: "1.1",
        timestamp: new Date().toISOString(),
        store_id: isGlobal ? 'GLOBAL' : userStore?.id,
        type: isGlobal ? 'FULL_DATABASE' : 'STORE_BACKUP',
        data: {}
      };

      for (const table of tables) {
        let query = supabase.from(table as any).select('*');

        let result;
        if (isGlobal) {
          result = await query;
        } else {
          // Try with store filter, fallback to no filter if column is missing
          result = await query.eq('store_id', userStore?.id);

          if (result.error && result.error.code === '42703') { // Column does not exist
            console.log(`Column store_id missing in ${table}, fetching without filter (RLS will still apply)`);
            result = await supabase.from(table as any).select('*');
          }
        }

        if (result.error) {
          console.warn(`Error fetching ${table}:`, result.error);
          continue;
        }
        backupData.data[table] = result.data;
      }

      const fileName = isGlobal
        ? `full-backup-${new Date().toISOString().split('T')[0]}.json`
        : `backup-${userStore?.slug || 'store'}-${new Date().toISOString().split('T')[0]}.json`;

      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      toast({
        title: isGlobal ? "Respaldo global completado" : "Respaldo completado",
        description: `El archivo ha sido descargado correctamente. (${tables.length} tablas procesadas)`,
      });
    } catch (error: any) {
      toast({
        title: "Error al exportar",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleImportData = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !userStore?.id) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const backupData = JSON.parse(e.target?.result as string);

        if (!confirm("Atención: Esto reemplazará tus datos actuales. ¿Deseas continuar?")) return;

        setLoading(true);
        toast({ title: "Restaurando...", description: "Por favor espera mientras se procesan los datos." });

        const tables = [
          'payroll_items', 'payrolls', 'sale_items', 'sales',
          'expenses', 'suppliers', 'products', 'categories',
          'customers', 'invoice_sequences', 'store_settings', 'company_settings'
        ];

        // 1. Clear IndexedDB first to prevent offlineSync from uploading deleted items
        const localStores = Object.values(OfflineStore);
        for (const store of localStores) {
          await offlineDB.clear(store as OfflineStore);
        }

        // 2. Delete existing data for this store in correct order (children first)
        for (const table of tables) {
          await supabase.from(table as any).delete().eq('store_id', userStore.id);
        }

        // 2. Insert new data in correct order (parents first)
        const insertOrder = [
          'company_settings', 'store_settings', 'invoice_sequences',
          'categories', 'suppliers', 'products', 'customers',
          'sales', 'sale_items', 'payrolls', 'payroll_items', 'expenses'
        ];

        for (const table of insertOrder) {
          const rows = backupData.data[table];
          if (rows && rows.length > 0) {
            // Remove IDs to allow fresh insertion or keep them if needed? 
            // Better to keep them for relationship consistency if they are UUIDs.
            const rowsToInsert = rows.map((row: any) => ({
              ...row,
              store_id: userStore.id
            }));

            const { error } = await supabase.from(table as any).insert(rowsToInsert);
            if (error) console.error(`Error inserting into ${table}:`, error);
          }
        }

        toast({
          title: "Restauración exitosa",
          description: "Tus datos han sido restaurados correctamente. Recargando el sistema...",
        });

        // Force a complete reload to clear RAM, React Query cache, and contexts
        setTimeout(() => {
          window.location.href = '/';
        }, 1500);
      } catch (error: any) {
        toast({
          title: "Error al importar",
          description: "El archivo no es válido o está dañado.",
          variant: "destructive",
        });
        setLoading(false);
      } finally {
        // Reset input
        event.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleResetSystem = async () => {
    if (!userStore?.id) return;

    const confirmed = confirm("¿ESTÁS COMPLETAMENTE SEGURO? Esta acción borrará TODOS tus productos, ventas, clientes y gastos. No se puede deshacer.");
    if (!confirmed) return;

    const doubleConfirmed = prompt("Escribe 'BORRAR TODO' para confirmar el reseteo del sistema:");
    if (doubleConfirmed !== 'BORRAR TODO') {
      toast({ title: "Cancelado", description: "La palabra de confirmación no coincide." });
      return;
    }

    setLoading(true);
    try {
      const tables = [
        'payroll_items', 'payrolls', 'sale_items', 'sales',
        'expenses', 'suppliers', 'products', 'categories',
        'customers', 'invoice_sequences'
      ];

      // Clear local database to prevent ghostly syncs
      const localStores = Object.values(OfflineStore);
      for (const store of localStores) {
        await offlineDB.clear(store as OfflineStore);
      }

      for (const table of tables) {
        await supabase.from(table as any).delete().eq('store_id', userStore.id);
      }

      // Re-initialize default invoice sequences
      const { data: invoiceTypes } = await supabase.from('invoice_types').select('id');
      if (invoiceTypes) {
        const sequences = invoiceTypes.map(type => ({
          invoice_type_id: type.id,
          current_number: 0,
          store_id: userStore.id
        }));
        await supabase.from('invoice_sequences').insert(sequences);
      }

      toast({
        title: "Sistema reseteado",
        description: "Se han eliminado todos los datos. Reiniciando sistema...",
      });

      // Force a complete reload to clear RAM, React Query cache, and contexts
      setTimeout(() => {
        window.location.href = '/';
      }, 1500);
    } catch (error: any) {
      toast({
        title: "Error",
        description: "No se pudo resetear el sistema.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Mobile banners section content
  const mobileBannersSectionContent = (
    <BannerSettingsSection />
  );

  // Mobile-optimized sections content
  const mobileStoreSectionContent = (
    <div className="space-y-8">
      {/* ── Módulos activos (Mobile) ── */}
      <div className="p-4 rounded-2xl border bg-zinc-900/40 backdrop-blur-md border-zinc-800/40 space-y-3">
        <div className="flex items-center justify-between p-3 rounded-xl border bg-zinc-950/40">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
              <Bike className="h-4 w-4 text-blue-400" />
            </div>
            <p className="font-medium text-xs">Delivery</p>
          </div>
          <Switch
            checked={useDelivery}
            onCheckedChange={(checked) => setUseDelivery(checked)}
          />
        </div>
        {shopType === 'restaurant' && (
          <div className="flex items-center justify-between p-3 rounded-xl border bg-zinc-950/40">
            <div className="flex items-center gap-3">
              <div className="h-8 w-8 rounded-lg bg-orange-500/10 flex items-center justify-center">
                <ChefHat className="h-4 w-4 text-orange-400" />
              </div>
              <p className="font-medium text-xs">Pantalla de Cocina (KDS)</p>
            </div>
            <Switch
              checked={useKitchen}
              onCheckedChange={(checked) => setUseKitchen(checked)}
            />
          </div>
        )}
        {shopType !== 'services' && (
          <div className="flex items-center justify-between p-3 rounded-xl border bg-zinc-950/40">
            <div className="flex items-center gap-3">
              <div className="h-8 w-8 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                <Percent className="h-4 w-4 text-emerald-400" />
              </div>
              <div>
                <p className="font-medium text-xs">10% de Ley por defecto</p>
                <p className="text-[10px] text-muted-foreground">Propina legal de servicio en POS</p>
              </div>
            </div>
            <Switch
              checked={applyLegalTipDefault}
              onCheckedChange={(checked) => setApplyLegalTipDefault(checked)}
            />
          </div>
        )}
      </div>

      <SettingsStoreSection
        storeLoading={storeLoading}
        userStore={userStore}
        profile={profile}
        storeName={storeName}
        setStoreName={setStoreName}
        creatingStore={creatingStore}
        handleCreateStore={handleCreateStore}
        onUpdateStoreName={handleUpdateStoreName}
        isMobile={true}
        logoUrl={logoPreview}
        shopType={shopType}
        setShopType={setShopType}
        handleSaveSettings={handleSaveSettings}
        onSaveBusinessType={(type) => setShopType(type)}
        onPaperSizeChange={(size) => setPrintSettings(prev => ({ ...prev, paperSize: size }))}
      />
      <Separator />
      <BannerSettingsSection />
      <Separator />
      <StoreHoursSection />
    </div>
  );

  const mobileCompanySectionContent = (
    <div className="space-y-6">
      <div className="p-6 bg-zinc-900/40 backdrop-blur-md border border-zinc-900 rounded-[2rem] space-y-6 text-left">
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="company-name" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Nombre de la Empresa</Label>
            <Input id="company-name" className="bg-zinc-950/50 border-zinc-800 rounded-xl h-11" value={companyInfo.name} onChange={(e) => setCompanyInfo({ ...companyInfo, name: e.target.value })} />
          </div>
          <div className="space-y-3">
            <Label htmlFor="company-rnc" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">RNC</Label>
            <div className="relative flex items-center">
              <Input id="company-rnc" className="bg-zinc-950/50 border-zinc-800 rounded-xl h-11 pr-12 w-full" value={companyInfo.rnc} onChange={(e) => setCompanyInfo({ ...companyInfo, rnc: e.target.value })} />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-1 w-9 h-9 text-zinc-400 hover:text-white"
                onClick={handleLookupCompanyRnc}
                disabled={isLookingUpCompanyRnc || !companyInfo.rnc}
                title="Buscar en DGII"
              >
                {isLookingUpCompanyRnc ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="company-phone" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Teléfono</Label>
            <Input id="company-phone" className="bg-zinc-950/50 border-zinc-800 rounded-xl h-11" value={companyInfo.phone} onChange={(e) => setCompanyInfo({ ...companyInfo, phone: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="company-email" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Email</Label>
            <Input id="company-email" type="email" className="bg-zinc-950/50 border-zinc-800 rounded-xl h-11" value={companyInfo.email} onChange={(e) => setCompanyInfo({ ...companyInfo, email: e.target.value })} />
          </div>
        </div>
      </div>
      <Button 
        onClick={() => handleSaveSettings('empresa')} 
        disabled={loading || isUpdating || isUploadingLogo} 
        className="w-full bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl h-12 font-bold shadow-[0_0_20px_rgba(16,185,129,0.1)] transition-all mt-4"
      >
        <Save className="mr-2 h-4 w-4" />
        Guardar Información
      </Button>
    </div>
  );

  const mobileInvoicesSectionContent = (
    <div className="space-y-6">
      {/* --- GRUPO 1: FORMATO Y NUMERACIÓN --- */}
      <div className="p-6 bg-zinc-900/40 backdrop-blur-md border border-zinc-900 rounded-[2rem] space-y-6 text-left">
        <h3 className="text-xs font-black uppercase tracking-widest text-emerald-500 pl-1 border-l-2 border-emerald-500">
          Formato y Numeración
        </h3>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="invoice-prefix" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Prefijo de Factura</Label>
            <Input id="invoice-prefix" className="bg-zinc-950/50 border-zinc-800 rounded-xl h-11 text-zinc-100 focus:border-emerald-500 focus:ring-emerald-500/20" value={invoiceSettings.invoicePrefix} onChange={(e) => setInvoiceSettings({ ...invoiceSettings, invoicePrefix: e.target.value.toUpperCase() })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="currency" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Moneda</Label>
            <Select value={invoiceSettings.currency} onValueChange={(value) => setInvoiceSettings({ ...invoiceSettings, currency: value })}>
              <SelectTrigger className="bg-zinc-950/50 border-zinc-800 rounded-xl h-11 text-zinc-100">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-800 rounded-xl text-zinc-100">
                <SelectItem value="DOP">Peso Dominicano (DOP)</SelectItem>
                <SelectItem value="USD">Dólar Americano (USD)</SelectItem>
                <SelectItem value="EUR">Euro (EUR)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="tax-rate-mob" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Impuesto / ITBIS (%)</Label>
              <Input id="tax-rate-mob" type="number" className="bg-zinc-950/50 border-zinc-800 rounded-xl h-11 text-zinc-100" value={invoiceSettings.defaultTaxRate} onChange={(e) => setInvoiceSettings({ ...invoiceSettings, defaultTaxRate: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="payment-terms-mob" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Términos Pago (días)</Label>
              <Input id="payment-terms-mob" type="number" className="bg-zinc-950/50 border-zinc-800 rounded-xl h-11 text-zinc-100" value={invoiceSettings.paymentTerms} onChange={(e) => setInvoiceSettings({ ...invoiceSettings, paymentTerms: e.target.value })} />
            </div>
          </div>
        </div>
        
        <Separator className="bg-zinc-800/50" />
        
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold text-zinc-100 text-sm">Auto-incrementar</p>
              <p className="text-[10px] text-zinc-500">Número automático de factura</p>
            </div>
            <Switch checked={invoiceSettings.autoIncrement} onCheckedChange={(checked) => setInvoiceSettings({ ...invoiceSettings, autoIncrement: checked })} />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold text-zinc-100 text-sm">Código NCF</p>
              <p className="text-[10px] text-zinc-500">Mostrar código barras al final</p>
            </div>
            <Switch checked={invoiceSettings.showBarcode} onCheckedChange={(checked) => setInvoiceSettings({ ...invoiceSettings, showBarcode: checked })} />
          </div>
        </div>
      </div>

      {/* --- GRUPO 2: ASPECTO Y DISEÑO DEL RECIBO --- */}
      <div className="p-6 bg-zinc-900/40 backdrop-blur-md border border-zinc-900 rounded-[2rem] space-y-6 text-left">
        <h3 className="text-xs font-black uppercase tracking-widest text-emerald-500 pl-1 border-l-2 border-emerald-500">
          Diseño del Recibo
        </h3>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Tamaño de Fuente ({printSettings.fontSize || 12}px)</Label>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min="8"
                max="24"
                step="1"
                value={printSettings.fontSize || 12}
                onChange={(e) => setPrintSettings({ ...printSettings, fontSize: parseInt(e.target.value) || 12 })}
                className="flex-1 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="footer-text-mob" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Texto del Pie de Página</Label>
            <Textarea 
              id="footer-text-mob" 
              className="bg-zinc-950/50 border-zinc-800 rounded-xl text-zinc-100 focus:border-emerald-500" 
              value={invoiceSettings.footerText} 
              onChange={(e) => setInvoiceSettings({ ...invoiceSettings, footerText: e.target.value })} 
              rows={2} 
              placeholder="Gracias por su compra..."
            />
          </div>
        </div>
      </div>

      {/* --- GRUPO 3: CONFIGURACIÓN DE CORREOS --- */}
      <div className="p-6 bg-zinc-900/40 backdrop-blur-md border border-zinc-900 rounded-[2rem] space-y-6 text-left">
        <h3 className="text-xs font-black uppercase tracking-widest text-emerald-500 pl-1 border-l-2 border-emerald-500">
          Personalización de Correos
        </h3>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email-greeting-mob" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Saludo del Email</Label>
            <Input id="email-greeting-mob" className="bg-zinc-950/50 border-zinc-800 rounded-xl h-11 text-zinc-100" value={invoiceSettings.emailGreeting} onChange={(e) => setInvoiceSettings({ ...invoiceSettings, emailGreeting: e.target.value })} placeholder="Ej: ¡Hola!" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email-message-mob" className="text-xs font-bold uppercase tracking-widest text-zinc-500 pl-1">Mensaje del Email</Label>
            <Textarea 
              id="email-message-mob" 
              className="bg-zinc-950/50 border-zinc-800 rounded-xl text-zinc-100 focus:border-emerald-500" 
              value={invoiceSettings.emailMessage} 
              onChange={(e) => setInvoiceSettings({ ...invoiceSettings, emailMessage: e.target.value })} 
              rows={3} 
              placeholder="Escribe el mensaje que acompañará la factura adjunta..."
            />
          </div>
        </div>
      </div>

      <Button 
        type="button"
        variant="outline"
        onClick={handleThermalTestPrint}
        className="w-full rounded-2xl h-12 font-bold gap-2 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 transition-all mt-4"
      >
        <Printer className="h-4 w-4" />
        Imprimir Vista Previa de Prueba
      </Button>

      <Button 
        onClick={() => handleSaveSettings('facturas')} 
        disabled={loading || isUpdatingStoreSettings} 
        className="w-full bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl h-12 font-bold shadow-[0_0_20px_rgba(16,185,129,0.1)] transition-all mt-2"
      >
        <Save className="mr-2 h-4 w-4" />
        Guardar Configuración
      </Button>
    </div>
  );

  const mobilePaymentsSectionContent = (
    <div className="space-y-6">
      <div className="p-6 bg-zinc-900/40 backdrop-blur-md border border-zinc-900 rounded-[2rem] space-y-4 text-left">
        {paymentMethods.map((method) => (
          <div key={method.id} className="p-3 rounded-2xl bg-zinc-800/40 border border-zinc-800/80 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="font-bold text-zinc-100 text-sm tracking-tight capitalize">{method.name}</h4>
                <p className="text-[10px] text-zinc-500">Módulo de cobro activo</p>
              </div>
              <Switch
                checked={method.enabled}
                onCheckedChange={(checked) => {
                  setPaymentMethods(prev => prev.map(m =>
                    m.id === method.id ? { ...m, enabled: checked } : m
                  ));
                }}
              />
            </div>
            {(method.id === 'transfer' || method.id === 'bank') && method.enabled && (
              <div className="pt-2 border-t border-zinc-700/40">
                <BankAccountsList
                  allowEdit={true}
                  onAccountsChange={(accounts) => {
                    const applyAccounts = (methods: PaymentMethod[]) =>
                      methods.map(m =>
                        (m.id === 'transfer' || m.id === 'bank') ? { ...m, bank_accounts: accounts } : m
                      );
                    setPaymentMethods(applyAccounts);
                    setSavedSnapshot(prev => ({
                      ...prev,
                      paymentMethods: applyAccounts(prev.paymentMethods),
                    }));
                  }}
                />
              </div>
            )}
          </div>
        ))}
      </div>
      <Button 
        onClick={() => handleSaveSettings('pagos')} 
        disabled={loading || isUpdatingStoreSettings} 
        className="w-full bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl h-12 font-bold shadow-[0_0_20px_rgba(16,185,129,0.1)] transition-all mt-4"
      >
        <Save className="mr-2 h-4 w-4" />
        Guardar Cambios
      </Button>
    </div>
  );


  const mobilePrintSectionContent = (
    <div className="space-y-6 pb-20">
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="paper-size">Tamaño de Papel</Label>
          <Select
            value={printSettings.paperSize}
            onValueChange={(value) => setPrintSettings({ ...printSettings, paperSize: value })}
          >
            <SelectTrigger id="paper-size">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="80mm">80mm (Térmica Estándar)</SelectItem>
              <SelectItem value="58mm">58mm (Térmica Pequeña)</SelectItem>
              <SelectItem value="A4">A4</SelectItem>
              <SelectItem value="carta">Carta</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="page-margin" className="text-xs">Margen Página</Label>
            <Select
              value={printSettings.pageMargin}
              onValueChange={(value) => setPrintSettings({ ...printSettings, pageMargin: value })}
            >
              <SelectTrigger id="page-margin" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0mm">0mm</SelectItem>
                <SelectItem value="2mm">2mm</SelectItem>
                <SelectItem value="4mm">4mm</SelectItem>
                <SelectItem value="6mm">6mm</SelectItem>
                <SelectItem value="8mm">8mm</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="container-padding" className="text-xs">Padding Interno</Label>
            <Select
              value={printSettings.containerPadding}
              onValueChange={(value) => setPrintSettings({ ...printSettings, containerPadding: value })}
            >
              <SelectTrigger id="container-padding" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0px">0px</SelectItem>
                <SelectItem value="4px">4px</SelectItem>
                <SelectItem value="8px">8px</SelectItem>
                <SelectItem value="12px">12px</SelectItem>
                <SelectItem value="16px">16px</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="logo-margin-top" className="text-xs">Margen Logo (Superior)</Label>
            <Select
              value={printSettings.logoMarginTop || '6px'}
              onValueChange={(value) => setPrintSettings({ ...printSettings, logoMarginTop: value })}
            >
              <SelectTrigger id="logo-margin-top" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0px">0px</SelectItem>
                <SelectItem value="2px">2px</SelectItem>
                <SelectItem value="4px">4px</SelectItem>
                <SelectItem value="6px">6px</SelectItem>
                <SelectItem value="8px">8px</SelectItem>
                <SelectItem value="12px">12px</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="logo-margin-bottom" className="text-xs">Margen Logo (Inferior)</Label>
            <Select
              value={printSettings.logoMarginBottom}
              onValueChange={(value) => setPrintSettings({ ...printSettings, logoMarginBottom: value })}
            >
              <SelectTrigger id="logo-margin-bottom" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0px">0px</SelectItem>
                <SelectItem value="2px">2px</SelectItem>
                <SelectItem value="4px">4px</SelectItem>
                <SelectItem value="6px">6px</SelectItem>
                <SelectItem value="8px">8px</SelectItem>
                <SelectItem value="12px">12px</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Separator />

        <div className="flex items-center justify-between p-3.5 bg-card border rounded-xl">
          <div>
            <p className="font-medium text-sm">Impresión Directa</p>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
              {printSettings.thermalPrinterConnected ? (
                <>
                  <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                  <span className="text-emerald-400">{printSettings.thermalPrinterName}</span>
                </>
              ) : 'No conectada'}
            </p>
          </div>
          <Switch
            checked={printSettings.useThermalPrinter}
            onCheckedChange={(checked) => setPrintSettings({ ...printSettings, useThermalPrinter: checked })}
            disabled={!printSettings.thermalPrinterConnected}
          />
        </div>

        <div className="flex gap-2">
          <Button
            onClick={handleConnectThermalPrinter}
            variant="outline"
            size="sm"
            className="flex-1 h-9 text-xs"
          >
            <Printer className="mr-1.5 h-3.5 w-3.5 text-primary" />
            {printSettings.thermalPrinterConnected ? 'Cambiar Impresora' : 'Conectar Impresora'}
          </Button>

          {printSettings.thermalPrinterConnected && (
            <Button
              onClick={handleDisconnectThermalPrinter}
              variant="outline"
              size="sm"
              className="h-9 text-xs text-destructive border-destructive/20 hover:bg-destructive/10 px-3"
            >
              Desconectar
            </Button>
          )}
        </div>

        <div className="flex gap-2 pt-2">
          <Button onClick={handleSavePrintSettings} disabled={loading || isUpdatingStoreSettings} className="flex-1">
            <Save className="mr-2 h-4 w-4" />
            Guardar
          </Button>
          <Button onClick={handleTestPrint} variant="outline" title="Prueba de Impresión">
            <Printer className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );

  // Mobile Notifications Section Content
  const mobileNotificationsSectionContent = (
    <div className="space-y-6">
      <div className="space-y-4">
        <h4 className="font-medium flex items-center">
          <Volume2 className="mr-2 h-4 w-4" />
          Sonido de Pedidos Web
        </h4>

        <div className="flex items-center justify-between p-4 bg-card border rounded-lg">
          <div>
            <p className="font-medium text-sm">Sonido de Notificación</p>
            <p className="text-xs text-muted-foreground">Reproducir sonido con nuevos pedidos</p>
          </div>
          <Switch
            checked={storeSettings?.web_order_sound_enabled ?? true}
            onCheckedChange={(checked) => updateStoreSettings({ web_order_sound_enabled: checked })}
          />
        </div>

        {(storeSettings?.web_order_sound_enabled ?? true) && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Tipo de Sonido</Label>
              <div className="flex gap-2">
                <Select
                  value={storeSettings?.web_order_sound_type ?? 'chime'}
                  onValueChange={(value) => updateStoreSettings({ web_order_sound_type: value })}
                >
                  <SelectTrigger className="flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="chime">🔔 Campanilla</SelectItem>
                    <SelectItem value="bell">🛎️ Campana</SelectItem>
                    <SelectItem value="ding">✨ Ding</SelectItem>
                    <SelectItem value="alert">⚠️ Alerta</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => {
                    import('@/utils/notificationSounds').then(({ playNotificationSound }) => {
                      playNotificationSound(
                        (storeSettings?.web_order_sound_type as any) ?? 'chime',
                        true,
                        storeSettings?.web_order_sound_volume ?? 0.7
                      );
                    });
                  }}
                >
                  <Volume2 className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Volumen</Label>
                <span className="text-sm text-muted-foreground">
                  {Math.round((storeSettings?.web_order_sound_volume ?? 0.7) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={storeSettings?.web_order_sound_volume ?? 0.7}
                onChange={(e) => updateStoreSettings({ web_order_sound_volume: parseFloat(e.target.value) })}
                className="w-full h-2 bg-secondary rounded-full appearance-none cursor-pointer accent-primary"
              />
            </div>
          </div>
        )}
      </div>

      <Separator />

      <div className="space-y-3">
        <h4 className="font-medium flex items-center">
          <Bell className="mr-2 h-4 w-4" />
          Notificaciones del Sistema
        </h4>
        <div className="flex items-center justify-between p-4 bg-card border rounded-lg">
          <div>
            <p className="font-medium text-sm">Notificaciones</p>
            <p className="text-xs text-muted-foreground">Recibir alertas del sistema</p>
          </div>
          <Switch
            checked={systemSettings.notifications}
            onCheckedChange={(checked) => setSystemSettings({ ...systemSettings, notifications: checked })}
          />
        </div>
      </div>
    </div>
  );

  const mobileSystemSectionContent = (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="space-y-2">
          <Label>Idioma</Label>
          <Select value={systemSettings.language} onValueChange={(value) => setSystemSettings({ ...systemSettings, language: value })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="es">Español</SelectItem>
              <SelectItem value="en">English</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Zona Horaria</Label>
          <Select value={systemSettings.timezone} onValueChange={(value) => setSystemSettings({ ...systemSettings, timezone: value })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="America/Santo_Domingo">Santo Domingo</SelectItem>
              <SelectItem value="America/New_York">New York</SelectItem>
              <SelectItem value="America/Los_Angeles">Los Angeles</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Tema</Label>
          <Select value={systemSettings.theme} onValueChange={(value) => setSystemSettings({ ...systemSettings, theme: value })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="dark">Oscuro</SelectItem>
              <SelectItem value="light">Claro</SelectItem>
              <SelectItem value="auto">Automático</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-4 pt-2">
          <div className="flex items-center justify-between">
            <Label>Zoom / Tamaño</Label>
            <span className="text-sm text-muted-foreground">{Math.round(scale * 100)}%</span>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-xs">A</span>
            <input
              type="range"
              min="0.7"
              max="1.3"
              step="0.05"
              value={scale}
              onChange={(e) => setScale(parseFloat(e.target.value))}
              className="w-full h-2 bg-secondary rounded-full appearance-none cursor-pointer accent-primary"
            />
            <span className="text-lg font-bold">A</span>
          </div>
        </div>
      </div>
      <Separator />
      <div className="space-y-3">
        <div className="p-6 bg-zinc-900/40 backdrop-blur-md border border-zinc-900 rounded-[2rem] space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold text-zinc-100 text-sm">Respaldo Automático</p>
              <p className="text-xs text-zinc-500">Crear respaldos de los datos</p>
            </div>
            <Switch
              checked={systemSettings.autoBackup}
              onCheckedChange={(checked) => setSystemSettings({ ...systemSettings, autoBackup: checked })}
            />
          </div>
        </div>
        <Button 
          onClick={() => handleSaveSettings('sistema')} 
          disabled={loading || isUpdatingStoreSettings} 
          className="w-full bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl h-12 font-bold shadow-[0_0_20px_rgba(16,185,129,0.1)] transition-all"
        >
          <Save className="mr-2 h-4 w-4" />
          Guardar Configuración
        </Button>
      </div>
    </div>
  );

  const mobileAdvancedSectionContent = (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="space-y-2">
          <Label>Frecuencia de Respaldo</Label>
          <Select defaultValue="daily">
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="hourly">Cada Hora</SelectItem>
              <SelectItem value="daily">Diario</SelectItem>
              <SelectItem value="weekly">Semanal</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <Separator />
      <div className="p-4 border border-destructive rounded-lg">
        <h5 className="font-medium mb-2 text-destructive">Zona de Peligro</h5>
        <p className="text-sm text-muted-foreground mb-4">
          Esto eliminará todos los datos
        </p>
        <Button variant="destructive" size="sm" className="w-full">
          Resetear Sistema
        </Button>
      </div>
    </div>
  );

  const mobileKitchenSectionContent = (
    <div className="space-y-6">
      <div className="space-y-6 bg-card border rounded-[2rem] p-6 shadow-sm">
        <div className="flex items-center justify-between p-4 rounded-2xl border bg-muted/40">
          <div className="flex items-center gap-3">
            <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${
              useKitchen ? 'bg-emerald-500/20 text-emerald-400' : 'bg-orange-500/10 text-orange-400'
            }`}>
              <ChefHat className="h-5 w-5" />
            </div>
            <div>
              <p className="font-semibold text-sm">Pantalla de Cocina (KDS)</p>
              <p className="text-xs text-muted-foreground">
                {useKitchen ? 'Habilitada en el menú' : 'Desactivada por defecto'}
              </p>
            </div>
          </div>
          <Switch
            checked={useKitchen}
            onCheckedChange={(checked) => setUseKitchen(checked)}
          />
        </div>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="flex justify-between">
              <span>Umbral Amarillo (min)</span>
              <span className="text-yellow-600 font-bold">{kitchenSettings.yellowThreshold}m</span>
            </Label>
            <Input
              type="number"
              value={kitchenSettings.yellowThreshold}
              onChange={(e) => setKitchenSettings({ ...kitchenSettings, yellowThreshold: parseInt(e.target.value) || 0 })}
            />
          </div>
          <div className="space-y-2">
            <Label className="flex justify-between">
              <span>Umbral Rojo (min)</span>
              <span className="text-red-500 font-bold">{kitchenSettings.redThreshold}m</span>
            </Label>
            <Input
              type="number"
              value={kitchenSettings.redThreshold}
              onChange={(e) => setKitchenSettings({ ...kitchenSettings, redThreshold: parseInt(e.target.value) || 0 })}
            />
          </div>
          <div className="space-y-2">
            <Label className="flex justify-between">
              <span>Super Alerta (min)</span>
              <span className="text-red-600 font-bold animate-pulse">{kitchenSettings.alertThreshold}m</span>
            </Label>
            <Input
              type="number"
              value={kitchenSettings.alertThreshold}
              onChange={(e) => setKitchenSettings({ ...kitchenSettings, alertThreshold: parseInt(e.target.value) || 0 })}
            />
          </div>
          <div className="space-y-3 pt-3 border-t">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tono de Super Alerta</Label>
            <div className="flex gap-2">
              <Select
                value={kitchenSettings.soundType}
                onValueChange={(val: NotificationSoundType) => {
                  setKitchenSettings(prev => ({ ...prev, soundType: val }));
                  playNotificationSound(val, true, kitchenSettings.soundVolume);
                }}
              >
                <SelectTrigger className="flex-1 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bell">🛎️ Campana</SelectItem>
                  <SelectItem value="alert">⚠️ Alerta Urgente</SelectItem>
                  <SelectItem value="chime">🔔 Campanilla</SelectItem>
                  <SelectItem value="ding">✨ Ding</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                className="rounded-xl px-3 gap-1.5 shrink-0"
                onClick={() => {
                  playNotificationSound(kitchenSettings.soundType, true, kitchenSettings.soundVolume);
                }}
              >
                <Volume2 className="h-4 w-4" />
                <span className="text-xs">Probar</span>
              </Button>
            </div>
          </div>
        </div>
        <Button onClick={() => handleSaveSettings('cocina')} disabled={loading || isUpdatingStoreSettings} className="w-full mt-4 rounded-2xl h-12 font-bold">
          <Save className="mr-2 h-4 w-4" />
          Guardar Configuración
        </Button>
      </div>
    </div>
  );

  const handleSaveAiApiKey = async (apiKey: string | null) => {
    const normalizedKey = apiKey || '';
    setSystemSettings(prev => ({ ...prev, aiApiKey: normalizedKey }));
    setSavedSnapshot(prev => ({
      ...prev,
      systemSettings: { ...prev.systemSettings, aiApiKey: normalizedKey },
    }));
    await updateStoreSettings({
      ai_api_key: apiKey
    });
  };

  const mobileAiSectionContent = (
    <AiSettingsSection
      initialApiKey={storeSettings?.ai_api_key || systemSettings.aiApiKey}
      onSaveApiKey={handleSaveAiApiKey}
      isLoading={isUpdatingStoreSettings}
    />
  );

  // Loading state
  if (storeLoading || companySettingsLoading || loadingSettings || sequencesLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <LoadingLogo text="Cargando configuración..." />
      </div>
    );
  }

  // Mobile layout
  if (isMobile) {
    return (
      <div className="h-full">
        <MobileSettingsLayout
          activeSection={mobileActiveSection}
          onSectionChange={setMobileActiveSection}
          businessType={shopType === 'store' ? 'store' : shopType === 'supermarket' ? 'supermarket' : shopType === 'services' ? 'services' : 'restaurant'}
        >
          {{
            store: mobileStoreSectionContent,
            company: mobileCompanySectionContent,
            invoices: mobileInvoicesSectionContent,
            payments: mobilePaymentsSectionContent,
            print: mobilePrintSectionContent,
            notifications: mobileNotificationsSectionContent,
            cocina: mobileKitchenSectionContent,
            ai: mobileAiSectionContent,
            recargas: <RecargameyaSettingsSection />,
            system: mobileSystemSectionContent,
            advanced: mobileAdvancedSectionContent,
          }}
        </MobileSettingsLayout>

        {/* Floating Save/Discard Bar for Mobile */}
        {isDirty && (
          <div className="fixed bottom-4 inset-x-0 mx-auto z-50 max-w-sm px-4 pointer-events-none animate-in slide-in-from-bottom-4 fade-in duration-300">
            <div className="pointer-events-auto bg-zinc-950/95 backdrop-blur-xl border border-zinc-800 shadow-[0_12px_40px_rgba(0,0,0,0.6)] rounded-2xl p-3 flex items-center justify-between gap-2 text-white ring-1 ring-emerald-500/20">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
                <span className="text-xs font-bold text-zinc-200 truncate">Cambios pendientes</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleDiscardChanges}
                  disabled={loading}
                  className="h-8 px-2.5 text-xs text-zinc-400 hover:text-white rounded-lg"
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1" />
                  Descartar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSaveAllChanges}
                  disabled={loading}
                  className="h-8 px-3 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg"
                >
                  {loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5 mr-1" />
                      Guardar
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}

        <ThermalPrinterDialog
          open={showPrinterDialog}
          onOpenChange={setShowPrinterDialog}
          onConnect={handlePrinterConnected}
        />
      </div>
    );
  }

  // Desktop layout (existing)
  return (
    <div className="min-h-screen animate-fade-in pb-20 bg-background/50">
      {/* Header Compacto y Adaptable */}
      <div className="w-full max-w-7xl 2xl:max-w-[1600px] mx-auto px-4 sm:px-6 pt-4 pb-2">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-black uppercase tracking-tight text-foreground">
                Configuración
              </h1>
              <span className="text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                Centro de Control
              </span>
              {isDirty && (
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-500 border border-amber-500/30 animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                  Cambios pendientes
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Personaliza el sistema, diseño de facturas, módulos e impresoras de tu negocio
            </p>
          </div>

          {/* Quick Header Actions when dirty */}
          {isDirty && (
            <div className="flex items-center gap-2 animate-in fade-in slide-in-from-right-4 duration-300">
              <Button
                variant="outline"
                size="sm"
                onClick={handleDiscardChanges}
                disabled={loading}
                className="h-9 px-3.5 text-xs font-semibold rounded-xl border-border/60 hover:bg-destructive/10 hover:text-destructive hover:border-destructive/30 transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                Descartar
              </Button>
              <Button
                size="sm"
                onClick={handleSaveAllChanges}
                disabled={loading}
                className="h-9 px-4 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-900/20 transition-all"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    Guardando...
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5 mr-1.5" />
                    Guardar cambios
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="w-full max-w-7xl 2xl:max-w-[1600px] mx-auto px-4 sm:px-6">
        <Tabs defaultValue="invoices" className="flex flex-col gap-5 space-y-0">
          
          <div className="w-full pb-3 border-b border-border/40">
            <div className="w-full overflow-x-auto no-scrollbar scroll-smooth py-1">
              <TabsList className="inline-flex w-max min-w-full xl:min-w-0 items-center justify-start xl:justify-center gap-1.5 bg-muted/20 p-1.5 rounded-xl border border-border/30 h-auto">
                <TabsTrigger value="store" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Mi Tienda</TabsTrigger>
                <TabsTrigger value="company" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Empresa</TabsTrigger>
                <TabsTrigger value="billing-method" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Método de Factura</TabsTrigger>
                <TabsTrigger value="invoices" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Preferencias</TabsTrigger>
                <TabsTrigger value="payments" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Métodos de Pago</TabsTrigger>
                <TabsTrigger value="print" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Impresión</TabsTrigger>
                <TabsTrigger value="notifications" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Comunicaciones</TabsTrigger>
                {(shopType === 'restaurant' || useKitchen) && (
                  <TabsTrigger value="cocina" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Cocina KDS</TabsTrigger>
                )}
                <TabsTrigger value="ai" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  Inteligencia Artificial
                </TabsTrigger>
                {shopType !== 'services' && (
                  <TabsTrigger value="pedidosya" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-red-600 data-[state=active]:text-white data-[state=active]:shadow-sm flex items-center gap-1.5">
                    🛵 PedidosYa
                  </TabsTrigger>
                )}
                <TabsTrigger value="recargas" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-emerald-600 data-[state=active]:text-white data-[state=active]:shadow-sm flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5" />
                  Recargas & Facturas
                </TabsTrigger>
                <TabsTrigger value="system" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Apariencia</TabsTrigger>
                <TabsTrigger value="advanced" className="shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:bg-zinc-800/60 hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Avanzado</TabsTrigger>
              </TabsList>
            </div>
          </div>

          <div className="flex-1 w-full min-w-0 mx-auto">
            {/* Store Settings - Mi Tienda */}
            <TabsContent value="store" className="space-y-6 mt-0">
          {/* ── Módulos activos ── */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-lg">
                <LayoutGrid className="h-5 w-5 text-primary" />
                Módulos del Sistema
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {/* Delivery toggle */}
              <div className="flex items-center justify-between p-3.5 rounded-xl border bg-card">
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-lg bg-blue-500/10 flex items-center justify-center">
                    <Bike className="h-4 w-4 text-blue-400" />
                  </div>
                  <p className="font-medium text-sm">Delivery</p>
                </div>
                <Switch
                  checked={useDelivery}
                  onCheckedChange={(checked) => setUseDelivery(checked)}
                />
              </div>

              {/* Kitchen toggle — functional, only shown for restaurant type */}
              {shopType === 'restaurant' && (
                <div className={`flex items-center justify-between p-3.5 rounded-xl border bg-card transition-opacity ${!useKitchen ? 'opacity-70' : ''}`}>
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-lg bg-orange-500/10 flex items-center justify-center">
                      <ChefHat className="h-4 w-4 text-orange-400" />
                    </div>
                    <div>
                      <p className="font-medium text-sm">Pantalla de Cocina (KDS)</p>
                      <p className="text-xs text-muted-foreground">
                        {useKitchen ? 'Activada' : 'Desactivada por defecto'}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={useKitchen}
                    onCheckedChange={(checked) => setUseKitchen(checked)}
                  />
                </div>
              )}

              {/* Recargas & Servicios Digitales toggle */}
              <div className="flex items-center justify-between p-3.5 rounded-xl border bg-card">
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                    <Smartphone className="h-4 w-4 text-emerald-400" />
                  </div>
                  <div>
                    <p className="font-medium text-sm">Recargas & Facturas (RecargameYa)</p>
                    <p className="text-xs text-muted-foreground">
                      {useDigitalServices ? 'Habilitado en POS y menú lateral' : 'Desactivado'}
                    </p>
                  </div>
                </div>
                <Switch
                  checked={useDigitalServices}
                  onCheckedChange={(checked) => setUseDigitalServices(checked)}
                />
              </div>

              {/* 10% de Ley toggle para todos excepto servicios */}
              {shopType !== 'services' && (
                <div className="flex items-center justify-between p-3.5 rounded-xl border bg-card">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                      <Percent className="h-4 w-4 text-emerald-400" />
                    </div>
                    <div>
                      <p className="font-medium text-sm">10% de Ley por defecto (Propina legal)</p>
                      <p className="text-xs text-muted-foreground">
                        {applyLegalTipDefault ? 'Aplicado automáticamente al abrir ventas (modificable en cada venta)' : 'Desactivado por defecto'}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={applyLegalTipDefault}
                    onCheckedChange={(checked) => setApplyLegalTipDefault(checked)}
                  />
                </div>
              )}
            </CardContent>
          </Card>

          <SettingsStoreSection
            storeLoading={storeLoading}
            userStore={userStore}
            profile={profile}
            storeName={storeName}
            setStoreName={setStoreName}
            creatingStore={creatingStore}
            handleCreateStore={handleCreateStore}
            onUpdateStoreName={handleUpdateStoreName}
            logoUrl={logoPreview}
            shopType={shopType}
            setShopType={setShopType}
            handleSaveSettings={handleSaveSettings}
            onSaveBusinessType={(type) => setShopType(type)}
            onPaperSizeChange={(size) => setPrintSettings(prev => ({ ...prev, paperSize: size }))}
          />
          <Separator />
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <ImageIcon className="mr-2 h-5 w-5" />
                Banners Promocionales
              </CardTitle>
              <CardDescription>
                Configura los banners que aparecerán en la parte superior de tu tienda
              </CardDescription>
            </CardHeader>
            <CardContent>
              <BannerSettingsSection />
            </CardContent>
          </Card>
          <StoreHoursSection />
        </TabsContent>

        {/* Company Settings */}
        <TabsContent value="company" className="space-y-6 mt-0">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center text-lg">
                <Building2 className="mr-2 h-5 w-5 text-primary" />
                Información de la Empresa
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="company-name">Nombre de la Empresa</Label>
                  <Input
                    id="company-name"
                    value={companyInfo.name}
                    onChange={(e) => setCompanyInfo({ ...companyInfo, name: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="company-rnc">RNC</Label>
                  <div className="relative flex items-center">
                    <Input
                      id="company-rnc"
                      className="pr-10"
                      value={companyInfo.rnc}
                      onChange={(e) => setCompanyInfo({ ...companyInfo, rnc: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 w-8 h-8 text-muted-foreground hover:text-foreground"
                      onClick={handleLookupCompanyRnc}
                      disabled={isLookingUpCompanyRnc || !companyInfo.rnc}
                      title="Buscar en DGII"
                    >
                      {isLookingUpCompanyRnc ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="company-phone">Teléfono</Label>
                  <Input
                    id="company-phone"
                    value={companyInfo.phone}
                    onChange={(e) => setCompanyInfo({ ...companyInfo, phone: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="company-email">Email</Label>
                  <Input
                    id="company-email"
                    type="email"
                    value={companyInfo.email}
                    onChange={(e) => setCompanyInfo({ ...companyInfo, email: e.target.value })}
                  />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="company-website">Sitio Web</Label>
                  <Input
                    id="company-website"
                    value={companyInfo.website}
                    onChange={(e) => setCompanyInfo({ ...companyInfo, website: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="company-address">Dirección</Label>
                <Textarea
                  id="company-address"
                  value={companyInfo.address}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, address: e.target.value })}
                  rows={2}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="company-description">Descripción de la Tienda (Acerca de nosotros)</Label>
                <Textarea
                  id="company-description"
                  value={companyInfo.metaDescription}
                  onChange={(e) => setCompanyInfo({ ...companyInfo, metaDescription: e.target.value })}
                  rows={2}
                  placeholder="Ofrecemos productos de la más alta calidad..."
                />
              </div>

              <div className="space-y-3">
                <Label className="text-sm font-medium">Redes Sociales</Label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="social-facebook-desk" className="text-xs text-muted-foreground">Facebook</Label>
                    <Input
                      id="social-facebook-desk"
                      value={companyInfo.socialFacebook}
                      onChange={(e) => setCompanyInfo({ ...companyInfo, socialFacebook: e.target.value })}
                      placeholder="https://facebook.com/..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="social-instagram-desk" className="text-xs text-muted-foreground">Instagram</Label>
                    <Input
                      id="social-instagram-desk"
                      value={companyInfo.socialInstagram}
                      onChange={(e) => setCompanyInfo({ ...companyInfo, socialInstagram: e.target.value })}
                      placeholder="https://instagram.com/..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="social-twitter-desk" className="text-xs text-muted-foreground">Twitter / X</Label>
                    <Input
                      id="social-twitter-desk"
                      value={companyInfo.socialTwitter}
                      onChange={(e) => setCompanyInfo({ ...companyInfo, socialTwitter: e.target.value })}
                      placeholder="https://twitter.com/..."
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <Label>Logo de la Empresa</Label>

                {logoPreview ? (
                  <div className="flex items-center gap-4 p-3 rounded-xl border bg-muted/20">
                    <div className="flex items-center justify-center w-20 h-20 border rounded-lg bg-card p-2 shrink-0">
                      <img
                        src={logoPreview}
                        alt="Logo preview"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => document.getElementById('company-logo')?.click()}
                      >
                        Cambiar Logo
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive/10"
                        onClick={handleRemoveLogo}
                      >
                        Remover
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="flex flex-col items-center justify-center w-full max-w-xs h-24 border-2 border-dashed border-border rounded-xl cursor-pointer hover:bg-muted/30 transition-colors"
                    onClick={() => document.getElementById('company-logo')?.click()}
                  >
                    <Upload className="h-5 w-5 text-muted-foreground mb-1" />
                    <p className="text-xs text-muted-foreground">Subir Logo</p>
                  </div>
                )}

                <Input
                  id="company-logo"
                  type="file"
                  accept="image/jpeg,image/png,image/jpg,image/webp,image/svg+xml"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
                {logoUploadError && (
                  <p className="text-xs text-destructive font-medium mt-1">
                    {logoUploadError}
                  </p>
                )}
              </div>

              <div className="pt-2">
                <Button onClick={() => handleSaveSettings('empresa')} disabled={loading || isUpdating || isUploadingLogo} className="gap-2">
                  <Save className="h-4 w-4" />
                  Guardar Información
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Billing Method Settings */}
        <TabsContent value="billing-method" className="space-y-6 mt-0">
          <BillingMethodSection onModeChange={setLocalBillingMode} />

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center text-lg">
                <Hash className="mr-2 h-5 w-5 text-primary" />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 w-full">
                    <div>
                      <div className="flex items-center">
                        <span>Secuencias de Facturas</span>
                      </div>
                      <p className="text-xs font-normal text-muted-foreground mt-1">
                        Sincronización automática con comprobantes emitidos y secuencias disponibles autorizadas por la DGII.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleRepairAllSequences(false)}
                      disabled={isRepairingSequences || isFetchingMaxNumbers || sequencesLoading}
                      className="gap-2 border-primary/40 text-primary hover:bg-primary/10 shrink-0"
                    >
                      {isRepairingSequences || isFetchingMaxNumbers ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      Reparación Automática DGII
                    </Button>
                  </div>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {sequencesLoading ? (
                <div className="text-center py-4 text-muted-foreground text-sm">
                  Cargando secuencias...
                </div>
              ) : (
                <div className="space-y-2.5">
                  {(() => {
                    const isElectronic = localBillingMode === 'e-ncf';
                    const targetTypes = isElectronic
                      ? ['E31', 'E32', 'E33', 'E34', 'E41', 'E44', 'E45', 'E46']
                      : ['B01', 'B02', 'B03', 'B04', 'B11', 'B14', 'B15', 'B16'];

                    const filteredSequences = invoiceSequences
                      ?.filter(seq => targetTypes.includes(seq.invoice_type_id))
                      ?.sort((a, b) => targetTypes.indexOf(a.invoice_type_id) - targetTypes.indexOf(b.invoice_type_id)) || [];

                    if (filteredSequences.length === 0) {
                      return (
                        <div className="text-center py-6 text-muted-foreground text-sm">
                          {isElectronic
                            ? 'Inicializando secuencias electrónicas...'
                            : 'No se encontraron secuencias configuradas para Facturación Fiscal (NCF).'}
                        </div>
                      );
                    }

                    return filteredSequences.map((sequence) => {
                      const invoiceType = invoiceTypes?.find(type => type.id === sequence.invoice_type_id);
                      const displayId = sequence.invoice_type_id;
                      const displayName = invoiceType?.name || (isElectronic ? `Comprobante ${displayId}` : `Factura ${displayId}`);

                      return (
                        <div key={sequence.id} className="flex flex-col gap-3 p-4 border rounded-xl bg-card hover:border-primary/30 transition-all shadow-sm">
                          <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-2">
                            <div className="flex items-center gap-2">
                              <span className="font-bold font-mono text-base text-primary bg-primary/10 px-2.5 py-0.5 rounded-lg">{displayId}</span>
                              <span className="text-muted-foreground">•</span>
                              <span className="text-sm font-semibold text-foreground">{displayName}</span>
                            </div>
                            {isElectronic && (
                              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 bg-blue-500/10 text-blue-500 border border-blue-500/20 rounded-full">
                                Facturación Electrónica e-CF
                              </span>
                            )}
                          </div>
                          <div className="w-full">
                            <InvoiceSequenceInput
                              key={`${sequence.id}-${displayId}`}
                              id={sequence.id}
                              invoiceTypeId={sequence.invoice_type_id}
                              currentNumber={sequence.current_number}
                              endNumber={sequence.end_number ?? dgiiAuthorizedLimits[sequence.invoice_type_id] ?? null}
                              onUpdate={handleUpdateSequence}
                              onUpdateEndNumber={handleUpdateEndNumber}
                              emittedCount={dgiiStatsMap?.[sequence.invoice_type_id]?.emittedCount || 0}
                              maxUsedNumber={dgiiStatsMap?.[sequence.invoice_type_id]?.lastAcceptedSeq || maxInvoiceNumbers?.[sequence.invoice_type_id] || 0}
                              lastAcceptedEncf={dgiiStatsMap?.[sequence.invoice_type_id]?.lastAcceptedEncf || null}
                              acceptedSeqNumbers={dgiiStatsMap?.[sequence.invoice_type_id]?.acceptedSeqNumbers || []}
                              authorizedLimit={dgiiAuthorizedLimits[sequence.invoice_type_id] || 0}
                              onLimitChange={handleUpdateDgiiLimit}
                              isElectronic={isElectronic}
                            />
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Invoice Settings */}
        <TabsContent value="invoices" className="space-y-6 mt-0">
          <div className="flex flex-col space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div>
              <h2 className="text-2xl font-bold tracking-tight bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent">Configuración de Facturas</h2>
              <p className="text-muted-foreground mt-1">Personaliza el diseño, formato y comportamiento de tus recibos impresos y digitales.</p>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 lg:gap-8 items-start">
              {/* Columna Izquierda: Formulario (7 columnas en pantallas grandes) */}
              <div className="xl:col-span-7 space-y-6">
                
                {/* Sección 1: Diseño Visual */}
                <div className="rounded-xl border border-border/50 bg-card/30 backdrop-blur-md p-6 shadow-sm transition-all hover:shadow-md hover:border-primary/20">
                  <h3 className="text-lg font-semibold flex items-center mb-6 text-foreground/90">
                    <div className="p-2 rounded-md bg-primary/10 mr-3">
                      <Palette className="h-4 w-4 text-primary" />
                    </div>
                    Diseño Visual
                  </h3>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-3">
                      <Label htmlFor="logo-size" className="text-sm font-medium">Tamaño del Logo (px)</Label>
                      <div className="relative">
                        <Input
                          id="logo-size"
                          type="number"
                          min="40"
                          max="500"
                          value={companyInfo.logoSize}
                          onChange={(e) => setCompanyInfo({ ...companyInfo, logoSize: parseInt(e.target.value) || 120 })}
                          className="bg-background/50 border-border/50 focus:bg-background transition-colors"
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <Label htmlFor="font-size" className="text-sm font-medium">Tamaño de Fuente (px)</Label>
                      <div className="flex items-center gap-3 bg-background/50 border border-border/50 rounded-md p-1 pr-3">
                        <Input
                          id="font-size"
                          type="number"
                          min="8"
                          max="24"
                          value={printSettings.fontSize || 12}
                          onChange={(e) => setPrintSettings({ ...printSettings, fontSize: parseInt(e.target.value) || 12 })}
                          className="w-16 h-8 border-0 bg-transparent shadow-none focus-visible:ring-0"
                        />
                        <input
                          type="range"
                          min="8"
                          max="24"
                          step="1"
                          value={printSettings.fontSize || 12}
                          onChange={(e) => setPrintSettings({ ...printSettings, fontSize: parseInt(e.target.value) || 12 })}
                          className="flex-1 accent-primary cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
                    <div className="space-y-3">
                      <Label htmlFor="logo-margin-top-invoice" className="text-sm font-medium">Margen Superior del Logo</Label>
                      <Select
                        value={printSettings.logoMarginTop || '6px'}
                        onValueChange={(value) => setPrintSettings({ ...printSettings, logoMarginTop: value })}
                      >
                        <SelectTrigger id="logo-margin-top-invoice" className="bg-background/50 border-border/50">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="0px">Sin espacio (0px)</SelectItem>
                          <SelectItem value="2px">Muy pequeño (2px)</SelectItem>
                          <SelectItem value="4px">Pequeño (4px)</SelectItem>
                          <SelectItem value="6px">Normal (6px)</SelectItem>
                          <SelectItem value="8px">Medio (8px)</SelectItem>
                          <SelectItem value="12px">Grande (12px)</SelectItem>
                          <SelectItem value="16px">Muy grande (16px)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-3">
                      <Label htmlFor="logo-margin-invoice" className="text-sm font-medium">Margen Inferior del Logo</Label>
                      <Select
                        value={printSettings.logoMarginBottom || '6px'}
                        onValueChange={(value) => setPrintSettings({ ...printSettings, logoMarginBottom: value })}
                      >
                        <SelectTrigger id="logo-margin-invoice" className="bg-background/50 border-border/50">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="0px">Sin espacio (0px)</SelectItem>
                          <SelectItem value="2px">Muy pequeño (2px)</SelectItem>
                          <SelectItem value="4px">Pequeño (4px)</SelectItem>
                          <SelectItem value="6px">Normal (6px)</SelectItem>
                          <SelectItem value="8px">Medio (8px)</SelectItem>
                          <SelectItem value="12px">Grande (12px)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="mt-6 pt-6 border-t border-border/30 flex flex-row items-center justify-between group">
                    <div className="space-y-1">
                      <Label htmlFor="logo-width" className="text-sm font-medium cursor-pointer">Ajustar al Ancho Completo</Label>
                      <p className="text-xs text-muted-foreground group-hover:text-foreground/80 transition-colors">
                        Expande el logo a todo el ancho del ticket
                      </p>
                    </div>
                    <Switch
                      id="logo-width"
                      checked={printSettings.logoWidth === 'full'}
                      onCheckedChange={(checked) => setPrintSettings({ ...printSettings, logoWidth: checked ? 'full' : 'auto' })}
                      className="data-[state=checked]:bg-primary"
                    />
                  </div>
                </div>

                {/* Sección 2: Datos y Finanzas */}
                <div className="rounded-xl border border-border/50 bg-card/30 backdrop-blur-md p-6 shadow-sm transition-all hover:shadow-md hover:border-primary/20">
                  <h3 className="text-lg font-semibold flex items-center mb-6 text-foreground/90">
                    <div className="p-2 rounded-md bg-primary/10 mr-3">
                      <FileText className="h-4 w-4 text-primary" />
                    </div>
                    Datos y Finanzas
                  </h3>
                  
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="space-y-3">
                      <Label htmlFor="currency" className="text-sm font-medium">Moneda</Label>
                      <Select value={invoiceSettings.currency} onValueChange={(value) => setInvoiceSettings({ ...invoiceSettings, currency: value })}>
                        <SelectTrigger className="bg-background/50 border-border/50">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="DOP">DOP - Peso</SelectItem>
                          <SelectItem value="USD">USD - Dólar</SelectItem>
                          <SelectItem value="EUR">EUR - Euro</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-3">
                      <Label htmlFor="tax-rate" className="text-sm font-medium">Impuesto (%)</Label>
                      <Input
                        id="tax-rate"
                        type="number"
                        value={invoiceSettings.defaultTaxRate}
                        onChange={(e) => setInvoiceSettings({ ...invoiceSettings, defaultTaxRate: e.target.value })}
                        className="bg-background/50 border-border/50"
                      />
                    </div>
                    
                    <div className="space-y-3">
                      <Label htmlFor="payment-terms" className="text-sm font-medium">Términos (días)</Label>
                      <Input
                        id="payment-terms"
                        type="number"
                        value={invoiceSettings.paymentTerms}
                        onChange={(e) => setInvoiceSettings({ ...invoiceSettings, paymentTerms: e.target.value })}
                        className="bg-background/50 border-border/50"
                      />
                    </div>
                  </div>
                  
                  <div className="mt-6 pt-6 border-t border-border/30 space-y-5">
                    <div className="flex flex-row items-center justify-between group">
                      <div className="space-y-1">
                        <Label htmlFor="show-barcode" className="text-sm font-medium cursor-pointer">Mostrar Código de Barras NCF</Label>
                        <p className="text-xs text-muted-foreground group-hover:text-foreground/80 transition-colors">Añade el código al pie de la factura</p>
                      </div>
                      <Switch
                        id="show-barcode"
                        checked={invoiceSettings.showBarcode || false}
                        onCheckedChange={(checked) => setInvoiceSettings({ ...invoiceSettings, showBarcode: checked })}
                      />
                    </div>
                    
                    <div className="flex flex-row items-center justify-between group">
                      <div className="space-y-1">
                        <Label htmlFor="auto-increment" className="text-sm font-medium cursor-pointer">Auto-incrementar Numeración</Label>
                        <p className="text-xs text-muted-foreground group-hover:text-foreground/80 transition-colors">Suma 1 automáticamente a la siguiente factura</p>
                      </div>
                      <Switch
                        id="auto-increment"
                        checked={invoiceSettings.autoIncrement}
                        onCheckedChange={(checked) => setInvoiceSettings({ ...invoiceSettings, autoIncrement: checked })}
                      />
                    </div>
                  </div>
                </div>

                {/* Sección 3: Textos y Mensajes */}
                <div className="rounded-xl border border-border/50 bg-card/30 backdrop-blur-md p-6 shadow-sm transition-all hover:shadow-md hover:border-primary/20">
                  <h3 className="text-lg font-semibold flex items-center mb-6 text-foreground/90">
                    <div className="p-2 rounded-md bg-primary/10 mr-3">
                      <Mail className="h-4 w-4 text-primary" />
                    </div>
                    Textos y Correos
                  </h3>

                  <div className="space-y-5">
                    <div className="space-y-3">
                      <Label htmlFor="footer-text" className="text-sm font-medium">Mensaje en Pie de Página (Impreso)</Label>
                      <Textarea
                        id="footer-text"
                        value={invoiceSettings.footerText}
                        onChange={(e) => setInvoiceSettings({ ...invoiceSettings, footerText: e.target.value })}
                        rows={2}
                        className="bg-background/50 border-border/50 resize-none focus-visible:ring-primary/50"
                        placeholder="Ej: ¡Gracias por su compra! Vuelva pronto."
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-border/30">
                      <div className="space-y-3">
                        <Label htmlFor="email-greeting" className="text-sm font-medium">Saludo del Correo</Label>
                        <Input
                          id="email-greeting"
                          placeholder="Ej: ¡Hola!"
                          value={invoiceSettings.emailGreeting}
                          onChange={(e) => setInvoiceSettings({ ...invoiceSettings, emailGreeting: e.target.value })}
                          className="bg-background/50 border-border/50"
                        />
                      </div>

                      <div className="space-y-3">
                        <Label htmlFor="email-message" className="text-sm font-medium">Cuerpo del Correo</Label>
                        <Textarea
                          id="email-message"
                          placeholder="Escribe el mensaje de agradecimiento..."
                          value={invoiceSettings.emailMessage}
                          onChange={(e) => setInvoiceSettings({ ...invoiceSettings, emailMessage: e.target.value })}
                          rows={3}
                          className="bg-background/50 border-border/50 resize-none focus-visible:ring-primary/50"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Botón de Guardar */}
                <div className="sticky bottom-4 z-10 pt-2 pb-2 bg-gradient-to-t from-background via-background/95 to-transparent backdrop-blur-xs">
                  <Button 
                    onClick={() => handleSaveSettings('facturas')} 
                    disabled={loading || isUpdatingStoreSettings}
                    className="w-full sm:w-auto px-8 shadow-[0_0_20px_rgba(var(--primary-rgb),0.3)] hover:shadow-[0_0_30px_rgba(var(--primary-rgb),0.5)] transition-all font-semibold rounded-xl"
                    size="lg"
                  >
                    <Save className="mr-2 h-5 w-5" />
                    Guardar Cambios
                  </Button>
                </div>
              </div>

              {/* Columna Derecha: Vista Previa (5 columnas en pantallas grandes) */}
              <div className="xl:col-span-5 relative">
                <div className="sticky top-4 rounded-2xl overflow-hidden shadow-2xl border border-white/5 bg-[#0a0a0a] flex flex-col h-[calc(100vh-100px)] max-h-[780px] min-h-[440px] ring-1 ring-white/10">
                  
                  {/* Header de la vista previa estilo macOS */}
                  <div className="flex items-center justify-between px-4 py-3 border-b border-white/5 bg-[#111]">
                    <div className="flex items-center gap-2">
                      <div className="h-3 w-3 rounded-full bg-[#ff5f56]"></div>
                      <div className="h-3 w-3 rounded-full bg-[#ffbd2e]"></div>
                      <div className="h-3 w-3 rounded-full bg-[#27c93f]"></div>
                      <span className="ml-3 text-xs font-medium text-white/50 tracking-wider">PREVIEW</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.8)] animate-pulse"></div>
                        <span className="text-[9px] font-bold text-emerald-400 uppercase tracking-widest">En Vivo</span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleThermalTestPrint}
                        className="h-7 px-3 text-xs font-bold gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-all"
                        title="Imprimir esta vista previa"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>Imprimir</span>
                      </Button>
                    </div>
                  </div>

                  {/* Contenedor del recibo scrollable */}
                  <div className="flex-1 overflow-y-auto p-6 md:p-8 flex justify-center custom-scrollbar relative">
                    {/* Efecto de luz radial de fondo */}
                    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.05)_0%,transparent_70%)] pointer-events-none"></div>
                    
                    {/* El Recibo Físico */}
                    <div className="w-full max-w-[320px] bg-[#fcfcfc] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.8)] transition-all duration-300 relative group h-fit z-10"
                         style={{ 
                           color: '#111', 
                           fontSize: `${printSettings.fontSize || 12}px`, 
                           lineHeight: '1.4',
                         }}>
                      
                      {/* Efecto de papel rasgado superior (CSS puro) */}
                      <div className="absolute top-0 left-0 right-0 h-2 w-full bg-[radial-gradient(circle_at_10px_0,#fcfcfc_10px,transparent_11px)]" style={{ backgroundSize: '20px 10px', marginTop: '-10px', filter: 'drop-shadow(0 -1px 2px rgba(0,0,0,0.1))' }}></div>
                      
                      <div className="p-5">
                        {/* Top Badge */}
                        <div className="flex justify-center mb-2">
                          <span className="text-[8px] font-extrabold uppercase tracking-widest text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">Recibo de Compra</span>
                        </div>

                        {/* Logo */}
                        {companyInfo.logo && (
                          <div className="text-center transition-all duration-300" style={{ marginTop: printSettings.logoMarginTop, marginBottom: printSettings.logoMarginBottom }}>
                            <img
                              src={companyInfo.logo}
                              alt="Logo"
                              className="mx-auto w-auto object-contain grayscale opacity-90 mix-blend-multiply"
                              style={{
                                maxHeight: printSettings.logoWidth === 'full' ? 'none' : `${Math.min(companyInfo.logoSize || 64, 60)}px`,
                                width: printSettings.logoWidth === 'full' ? '100%' : 'auto',
                                height: 'auto',
                                maxWidth: '80%'
                              }}
                            />
                          </div>
                        )}

                        {/* Header */}
                        <div className="text-center pb-2 mb-2">
                          <h2 className="font-black uppercase tracking-tight text-zinc-900" style={{ fontSize: '1.25em' }}>{companyInfo.name || 'Mi Negocio'}</h2>
                          {companyInfo.rnc && <p className="leading-tight text-slate-600 font-medium" style={{ fontSize: '0.85em' }}>RNC: {companyInfo.rnc}</p>}
                          {companyInfo.phone && <p className="leading-tight text-slate-600 font-medium" style={{ fontSize: '0.85em' }}>Tel: {companyInfo.phone}</p>}
                          {companyInfo.address && <p className="leading-tight text-slate-600 font-medium mt-0.5" style={{ fontSize: '0.85em' }}>{companyInfo.address}</p>}
                        </div>

                        {/* Ultra-Modern NCF Card Box */}
                        <div className="bg-white text-black rounded-md p-2 my-2 text-center border-2 border-black">
                          <p className="font-black uppercase tracking-widest text-black text-[9px]">
                            {localBillingMode === 'e-ncf' ? 'COMPROBANTE ELECTRÓNICO (e-NCF)' : 'NCF / COMPROBANTE FISCAL'}
                          </p>
                          <p className="font-mono font-black tracking-widest text-black text-base mt-0.5">
                            {localBillingMode === 'e-ncf' ? 'E310000000001' : 'B0200000001'}
                          </p>
                          <p className="text-[9px] text-black font-bold mt-0.5">📅 {new Date().toLocaleDateString('es-DO')} • {new Date().toLocaleTimeString('es-DO', {hour: '2-digit', minute:'2-digit'})}</p>
                        </div>

                        {/* Customer Info */}
                        <div className="border-y border-dashed border-slate-300 py-1.5 my-2.5 text-[11px]">
                          <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Cliente</p>
                          <p className="font-bold text-zinc-900">CLIENTE FINAL</p>
                        </div>

                        {/* Items ejemplo */}
                        <div className="my-2.5 space-y-1.5">
                          <div className="flex justify-between items-center text-[10px] font-extrabold text-slate-500 uppercase pb-1 border-b-2 border-zinc-900 tracking-wider">
                            <span>Artículos / Cant.</span>
                            <span>Total</span>
                          </div>
                          <div className="py-1 border-b border-dotted border-slate-200 text-[11px]">
                            <div className="flex justify-between items-baseline">
                              <span className="font-bold text-zinc-900">Producto Ejemplo</span>
                              <span className="font-mono font-extrabold text-zinc-900">{invoiceSettings.currency} 100.00</span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-600 font-semibold bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 inline-block mt-0.5">1 × {invoiceSettings.currency} 100.00</span>
                            </div>
                          </div>
                          <div className="py-1 border-b border-dotted border-slate-200 text-[11px]">
                            <div className="flex justify-between items-baseline">
                              <span className="font-bold text-zinc-900">Servicio Premium</span>
                              <span className="font-mono font-extrabold text-zinc-900">{invoiceSettings.currency} 150.00</span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-600 font-semibold bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 inline-block mt-0.5">2 × {invoiceSettings.currency} 75.00</span>
                            </div>
                          </div>
                        </div>

                        {/* Totales */}
                        <div className="space-y-1 my-2.5 text-[11px]">
                          <div className="flex justify-between text-slate-600">
                            <span>Subtotal:</span>
                            <span className="font-mono font-bold text-zinc-900">{invoiceSettings.currency} 250.00</span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span>ITBIS ({invoiceSettings.defaultTaxRate}%):</span>
                            <span className="font-mono font-bold text-zinc-900">{invoiceSettings.currency} {(250 * parseFloat(invoiceSettings.defaultTaxRate || '0') / 100).toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between items-center bg-zinc-950 text-white rounded-lg p-2.5 mt-2 font-bold shadow-md">
                            <span className="text-xs uppercase tracking-wider font-black">TOTAL</span>
                            <span className="font-mono text-base font-black">{invoiceSettings.currency} {(250 * (1 + parseFloat(invoiceSettings.defaultTaxRate || '0') / 100)).toFixed(2)}</span>
                          </div>
                        </div>

                        {/* Footer */}
                        {invoiceSettings.footerText && (
                          <div className="text-center border-t border-black/30 pt-3 mt-4" style={{ fontSize: '0.9em' }}>
                            <p className="font-medium italic">{invoiceSettings.footerText}</p>
                          </div>
                        )}

                        {/* Términos de pago */}
                        {invoiceSettings.paymentTerms && (
                          <div className="text-center pt-2 text-black/60" style={{ fontSize: '0.8em' }}>
                            <p>Términos de pago: {invoiceSettings.paymentTerms} días</p>
                          </div>
                        )}

                        {/* Código de Barras o QR */}
                        {invoiceSettings.showBarcode && (
                          <div className="text-center pt-4 mt-4 border-t-[1.5px] border-dashed border-black/40">
                            {localBillingMode === 'e-ncf' ? (
                              <div className="flex flex-col items-center justify-center">
                                <img src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent('https://dgii.gov.do/ecf/E310000000001')}`} alt="Código QR Fiscal" style={{ width: '110px', height: '110px', display: 'block', margin: '0 auto' }} className="opacity-90 mix-blend-multiply" />
                                <div style={{ fontSize: '10px', textAlign: 'left', margin: '10px auto 0 auto', width: 'fit-content', fontFamily: 'monospace', lineHeight: 1.4 }}>
                                  <div><strong>Código de seguridad:</strong> A1B2C3</div>
                                  <div>
                                    <strong>Firma digital:</strong> <br/> {new Date().toLocaleDateString('es-DO')} {new Date().toLocaleTimeString('es-DO', { hour12: false })}
                                  </div>
                                </div>
                                <div style={{ fontSize: '8px', fontWeight: 'bold', color: '#111', marginTop: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }} className="border border-black/20 px-2 py-1 rounded-sm bg-black/5">
                                  Comprobante Autorizado por la DGII
                                </div>
                              </div>
                            ) : (
                              <div className="bg-transparent inline-block">
                                <svg width="240" height="75" className="mx-auto opacity-90">
                                  {/* Simulación de código de barras */}
                                  {[...Array(26)].map((_, i) => (
                                    <rect
                                      key={i}
                                      x={5 + i * 9}
                                      y="0"
                                      width={Math.random() > 0.5 ? 4 : (Math.random() > 0.5 ? 2.5 : 4.5)}
                                      height="55"
                                      fill="black"
                                    />
                                  ))}
                                  <text x="120" y="70" fontSize="13" fontWeight="900" fontFamily="monospace" textAnchor="middle" fill="black">B0200000001</text>
                                </svg>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Marca de Agua CobroApp en grande */}
                        <div className="flex items-center justify-center gap-2 mt-5 pt-3 border-t border-dashed border-slate-300">
                          <img
                            src={`${window.location.origin}/cobro-logo.png`}
                            alt="CobroApp"
                            style={{ height: '20px', width: 'auto' }}
                            className="inline-block"
                          />
                          <span className="text-base font-black text-zinc-950 uppercase tracking-widest">
                            COBROAPP
                          </span>
                        </div>
                      </div>
                      
                      {/* Efecto de papel rasgado inferior (CSS puro) */}
                      <div className="absolute bottom-0 left-0 right-0 h-2 w-full bg-[radial-gradient(circle_at_10px_10px,#fcfcfc_10px,transparent_11px)]" style={{ backgroundSize: '20px 10px', marginBottom: '-10px', filter: 'drop-shadow(0 2px 2px rgba(0,0,0,0.1))' }}></div>
                    </div>
                  </div>


                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* Payment Settings */}
        <TabsContent value="payments" className="space-y-6 mt-0">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <CreditCard className="mr-2 h-5 w-5" />
                Métodos de Pago
              </CardTitle>
              <CardDescription>
                Configura los métodos de pago disponibles
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-4">
                {paymentMethods.map((method) => (
                  <div key={method.id} className="flex flex-col gap-4 p-4 border rounded-lg">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-medium">{method.name}</h4>
                        <p className="text-sm text-muted-foreground">
                          Método de pago {method.name.toLowerCase()}
                        </p>
                      </div>
                      <Switch
                        checked={method.enabled}
                        onCheckedChange={(checked) => {
                          setPaymentMethods(prev => prev.map(m =>
                            m.id === method.id ? { ...m, enabled: checked } : m
                          ));
                        }}
                      />
                    </div>
                    {method.id === 'card' && method.enabled && (
                      <div className="flex items-center gap-4 pl-4 border-l-2 border-primary/20">
                        <Label htmlFor={`surcharge-${method.id}`} className="min-w-fit">
                          Recargo por uso (%):
                        </Label>
                        <Input
                          id={`surcharge-${method.id}`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          className="w-24"
                          value={method.surcharge_percentage || 0}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setPaymentMethods(prev => prev.map(m =>
                              m.id === method.id ? { ...m, surcharge_percentage: val } : m
                            ));
                          }}
                        />
                        <span className="text-sm text-muted-foreground">
                          Se aplicará al total de la factura
                        </span>
                      </div>
                    )}
                    {(method.id === 'transfer' || method.id === 'bank') && method.enabled && (
                      <div className="pt-3 border-t border-border/60">
                        <BankAccountsList
                          allowEdit={true}
                          onAccountsChange={(accounts) => {
                            const applyAccounts = (methods: PaymentMethod[]) =>
                              methods.map(m =>
                                (m.id === 'transfer' || m.id === 'bank') ? { ...m, bank_accounts: accounts } : m
                              );
                            setPaymentMethods(applyAccounts);
                            setSavedSnapshot(prev => ({
                              ...prev,
                              paymentMethods: applyAccounts(prev.paymentMethods),
                            }));
                          }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <Button onClick={() => handleSaveSettings('pagos')} disabled={loading || isUpdatingStoreSettings}>
                <Save className="mr-2 h-4 w-4" />
                Guardar Métodos de Pago
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Print Settings */}
        <TabsContent value="print" className="space-y-6 mt-0">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center text-lg">
                <Printer className="mr-2 h-5 w-5 text-primary" />
                Configuración de Impresión
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="paper-size" className="text-sm font-medium">Tamaño de Papel</Label>
                  <Select
                    value={printSettings.paperSize}
                    onValueChange={(value) => setPrintSettings({ ...printSettings, paperSize: value })}
                  >
                    <SelectTrigger id="paper-size" className="max-w-md">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="80mm">80mm (Térmica Estándar)</SelectItem>
                      <SelectItem value="58mm">58mm (Térmica Pequeña)</SelectItem>
                      <SelectItem value="A4">A4</SelectItem>
                      <SelectItem value="carta">Carta</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <Separator />

                {/* Thermal Printer Section */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-medium flex items-center gap-2 cursor-pointer">
                      <Printer className="h-4 w-4 text-muted-foreground" />
                      Impresión Directa
                    </Label>
                    <Switch
                      checked={printSettings.useThermalPrinter}
                      onCheckedChange={(checked) => {
                        setPrintSettings({ ...printSettings, useThermalPrinter: checked });
                      }}
                      disabled={!printSettings.thermalPrinterConnected}
                    />
                  </div>

                  {printSettings.thermalPrinterConnected ? (
                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10">
                      <div className="flex items-center gap-2.5">
                        <div className="h-2 w-2 bg-emerald-500 rounded-full animate-pulse" />
                        <span className="text-sm font-medium text-emerald-400">
                          {printSettings.thermalPrinterName || 'Impresora Conectada'}
                        </span>
                      </div>
                      <Button
                        onClick={handleDisconnectThermalPrinter}
                        variant="ghost"
                        size="sm"
                        className="text-xs text-red-400 hover:text-red-300 hover:bg-red-500/10 h-8 px-3"
                      >
                        Desconectar
                      </Button>
                    </div>
                  ) : (
                    <div>
                      <Button
                        onClick={handleConnectThermalPrinter}
                        variant="outline"
                        size="sm"
                        className="gap-2"
                      >
                        <Printer className="h-4 w-4" />
                        Conectar Impresora
                      </Button>
                    </div>
                  )}
                </div>

                <Separator />

                <div className="flex flex-wrap gap-3 pt-1">
                  <Button onClick={handleSavePrintSettings} disabled={loading || isUpdatingStoreSettings}>
                    <Save className="mr-2 h-4 w-4" />
                    Guardar Configuración
                  </Button>
                  <Button onClick={handleTestPrint} variant="outline">
                    <Printer className="mr-2 h-4 w-4" />
                    Prueba de Impresión
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Notifications Settings */}
        <TabsContent value="notifications" className="space-y-6 mt-0">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <Bell className="mr-2 h-5 w-5" />
                Notificaciones
              </CardTitle>
              <CardDescription>
                Configura las alertas y sonidos del sistema
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Web Order Sound Settings */}
              <div className="space-y-4">
                <h4 className="font-medium flex items-center">
                  <Volume2 className="mr-2 h-4 w-4" />
                  Sonido de Pedidos Web
                </h4>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label>Sonido de Notificación</Label>
                    <p className="text-sm text-muted-foreground">
                      Reproducir sonido cuando llegue un nuevo pedido web
                    </p>
                  </div>
                  <Switch
                    checked={storeSettings?.web_order_sound_enabled ?? true}
                    onCheckedChange={(checked) => updateStoreSettings({ web_order_sound_enabled: checked })}
                  />
                </div>

                {(storeSettings?.web_order_sound_enabled ?? true) && (
                  <div className="space-y-4 pl-4 border-l-2 border-primary/20">
                    <div className="space-y-2">
                      <Label>Tipo de Sonido</Label>
                      <div className="flex gap-2">
                        <Select
                          value={storeSettings?.web_order_sound_type ?? 'chime'}
                          onValueChange={(value) => updateStoreSettings({ web_order_sound_type: value })}
                        >
                          <SelectTrigger className="flex-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="chime">🔔 Campanilla</SelectItem>
                            <SelectItem value="bell">🛎️ Campana</SelectItem>
                            <SelectItem value="ding">✨ Ding</SelectItem>
                            <SelectItem value="alert">⚠️ Alerta</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button
                          variant="outline"
                          size="icon"
                          onClick={() => {
                            import('@/utils/notificationSounds').then(({ playNotificationSound }) => {
                              playNotificationSound(
                                (storeSettings?.web_order_sound_type as any) ?? 'chime',
                                true,
                                storeSettings?.web_order_sound_volume ?? 0.7
                              );
                            });
                          }}
                        >
                          <Volume2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label>Volumen</Label>
                        <span className="text-sm text-muted-foreground">
                          {Math.round((storeSettings?.web_order_sound_volume ?? 0.7) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.1"
                        value={storeSettings?.web_order_sound_volume ?? 0.7}
                        onChange={(e) => updateStoreSettings({ web_order_sound_volume: parseFloat(e.target.value) })}
                        className="w-full h-2 bg-secondary rounded-full appearance-none cursor-pointer accent-primary"
                      />
                      <p className="text-xs text-muted-foreground">
                        Ajusta el volumen del sonido de notificación
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <Separator />

              {/* System Notifications */}
              <div className="space-y-4">
                <h4 className="font-medium flex items-center">
                  <Bell className="mr-2 h-4 w-4" />
                  Notificaciones del Sistema
                </h4>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label>Notificaciones</Label>
                    <p className="text-sm text-muted-foreground">
                      Recibir notificaciones del sistema
                    </p>
                  </div>
                  <Switch
                    checked={systemSettings.notifications}
                    onCheckedChange={(checked) => setSystemSettings({ ...systemSettings, notifications: checked })}
                  />
                </div>
              </div>

              <Separator />

              {/* Email Reports Section */}
              <div className="space-y-4">
                <h4 className="font-medium flex items-center">
                  <Mail className="mr-2 h-4 w-4" />
                  Informes por Correo
                </h4>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label>Habilitar Informes por Correo</Label>
                    <p className="text-sm text-muted-foreground">
                      Recibe informes automáticos con resumen de ventas, inventario bajo y pedidos pendientes
                    </p>
                  </div>
                  <Switch
                    checked={storeSettings?.email_reports_enabled ?? false}
                    onCheckedChange={(checked) => updateStoreSettings({ email_reports_enabled: checked })}
                  />
                </div>

                {(storeSettings?.email_reports_enabled ?? false) && (
                  <div className="space-y-4 pl-4 border-l-2 border-primary/20">
                    <div className="space-y-4">
                      {(() => {
                        const emails = (storeSettings?.email_reports_recipient || '').split(',').map(e => e.trim());
                        const email1 = emails[0] || '';
                        const email2 = emails[1] || '';
                        const email3 = emails[2] || '';
                        
                        const handleEmailChange = (index: number, val: string) => {
                          const newEmails = [email1, email2, email3];
                          newEmails[index] = val;
                          const filtered = newEmails.map(e => e.trim()).filter(Boolean);
                          updateStoreSettings({ email_reports_recipient: filtered.join(', ') });
                        };

                        return (
                          <div className="space-y-3.5">
                            <div className="space-y-1.5">
                              <Label htmlFor="email-recipient-1">Correo de destino principal</Label>
                              <Input
                                id="email-recipient-1"
                                type="email"
                                placeholder="principal@email.com"
                                value={email1}
                                onChange={(e) => handleEmailChange(0, e.target.value)}
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label htmlFor="email-recipient-2">Segundo correo (Opcional)</Label>
                              <Input
                                id="email-recipient-2"
                                type="email"
                                placeholder="adicional1@email.com"
                                value={email2}
                                onChange={(e) => handleEmailChange(1, e.target.value)}
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label htmlFor="email-recipient-3">Tercer correo (Opcional)</Label>
                              <Input
                                id="email-recipient-3"
                                type="email"
                                placeholder="adicional2@email.com"
                                value={email3}
                                onChange={(e) => handleEmailChange(2, e.target.value)}
                              />
                            </div>
                          </div>
                        );
                      })()}
                      <p className="text-xs text-muted-foreground">
                        Los informes se enviarán a estos correos configurados.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <Label>Frecuencia de Informes</Label>
                      <Select
                        value={storeSettings?.email_reports_frequency ?? 'daily'}
                        onValueChange={(value) => updateStoreSettings({ email_reports_frequency: value })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="daily">📅 Diario</SelectItem>
                          <SelectItem value="weekly">📆 Semanal</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        {storeSettings?.email_reports_frequency === 'weekly'
                          ? 'Recibirás un informe cada semana con el resumen de los últimos 7 días'
                          : 'Recibirás un informe cada día con el resumen del día anterior'}
                      </p>
                    </div>

                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        disabled={!storeSettings?.email_reports_recipient || isUpdatingStoreSettings}
                        onClick={async () => {
                          if (!storeSettings?.email_reports_recipient || !userStore?.id) {
                            toast({
                              title: "Error",
                              description: "Ingresa un correo de destino válido",
                              variant: "destructive",
                            });
                            return;
                          }
                          try {
                            const { error } = await supabase.functions.invoke('send-daily-report', {
                              body: {
                                store_id: userStore.id,
                                recipient_email: storeSettings.email_reports_recipient,
                                report_type: storeSettings.email_reports_frequency || 'daily'
                              }
                            });
                            if (error) throw error;
                            toast({
                              title: "Informe enviado",
                              description: `Se ha enviado el informe a ${storeSettings.email_reports_recipient}`,
                            });
                          } catch (err: any) {
                            console.error('Error sending report:', err);
                            toast({
                              title: "Error",
                              description: err.message || "No se pudo enviar el informe",
                              variant: "destructive",
                            });
                          }
                        }}
                      >
                        <Send className="mr-2 h-4 w-4" />
                        Enviar Informe de Prueba
                      </Button>
                    </div>

                    {storeSettings?.email_reports_last_sent && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Clock className="h-3 w-3" />
                        Último informe enviado: {new Date(storeSettings.email_reports_last_sent).toLocaleString('es-DO')}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <Separator className="my-6" />

              <div className="space-y-4">
                <div className="flex items-center justify-between mb-4">
                  <div className="space-y-0.5">
                    <Label className="text-base text-primary">Notificaciones de Suscripción</Label>
                    <p className="text-sm text-muted-foreground">
                      Recibe alertas cuando se reporte un pago de plan.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="subscription-email">Email de Notificación de Pagos</Label>
                  <Input
                    id="subscription-email"
                    type="email"
                    placeholder="Haroldrospa@gmail.com"
                    value={storeSettings?.subscription_notification_email || ''}
                    onChange={(e) => updateStoreSettings({ subscription_notification_email: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">
                    Este correo recibirá las notificaciones de nuevos pagos pendientes para revisión.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Kitchen Settings — only shown for restaurant type */}
        {(() => {
          const raw = shopType;
          const normalizedType = raw === 'store' ? 'store' : raw === 'supermarket' ? 'supermarket' : 'restaurant';
          if (normalizedType !== 'restaurant' && !useKitchen) return null;

          return (
            <TabsContent value="cocina" className="space-y-6 mt-0">
              <Card>
                <CardHeader>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <ChefHat className="h-5 w-5 text-orange-500" />
                        Configuración de Cocina (KDS)
                      </CardTitle>
                      <CardDescription>
                        Configura y activa la pantalla de cocina y los umbrales de tiempo para alertas visuales y sonoras.
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-3 self-start sm:self-center p-3 px-4 rounded-2xl border bg-muted/40">
                      <div className="text-right">
                        <p className="text-xs font-semibold leading-tight">
                          {useKitchen ? 'Módulo Activo' : 'Módulo Inactivo'}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {useKitchen ? 'Visible en menú' : 'Desactivado por defecto'}
                        </p>
                      </div>
                      <Switch
                        checked={useKitchen}
                        onCheckedChange={(checked) => setUseKitchen(checked)}
                      />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-8">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="space-y-4 p-4 border rounded-2xl bg-yellow-500/5 border-yellow-500/20">
                      <div className="flex items-center gap-2 text-yellow-600 dark:text-yellow-400 font-bold">
                        <Timer className="h-4 w-4" />
                        Umbral Amarillo
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="kitchen-yellow">Tiempo de espera (minutos)</Label>
                        <Input
                          id="kitchen-yellow"
                          type="number"
                          value={kitchenSettings.yellowThreshold}
                          onChange={(e) => setKitchenSettings({ ...kitchenSettings, yellowThreshold: parseInt(e.target.value) || 0 })}
                        />
                        <p className="text-xs text-muted-foreground">La orden cambiará a amarillo después de este tiempo.</p>
                      </div>
                    </div>

                    <div className="space-y-4 p-4 border rounded-2xl bg-red-500/5 border-red-500/20">
                      <div className="flex items-center gap-2 text-red-500 font-bold">
                        <Timer className="h-4 w-4" />
                        Umbral Rojo
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="kitchen-red">Tiempo de espera (minutos)</Label>
                        <Input
                          id="kitchen-red"
                          type="number"
                          value={kitchenSettings.redThreshold}
                          onChange={(e) => setKitchenSettings({ ...kitchenSettings, redThreshold: parseInt(e.target.value) || 0 })}
                        />
                        <p className="text-xs text-muted-foreground">La orden cambiará a rojo después de este tiempo.</p>
                      </div>
                    </div>

                    <div className="space-y-4 p-4 border rounded-2xl bg-red-600/10 border-red-600/30">
                      <div className="flex items-center gap-2 text-red-600 font-bold animate-pulse">
                        <Timer className="h-4 w-4" />
                        Super Alerta
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="kitchen-alert">Tiempo de espera (minutos)</Label>
                        <Input
                          id="kitchen-alert"
                          type="number"
                          value={kitchenSettings.alertThreshold}
                          onChange={(e) => setKitchenSettings({ ...kitchenSettings, alertThreshold: parseInt(e.target.value) || 0 })}
                        />
                        <p className="text-xs text-muted-foreground">Parpadeo visual y alerta sonora crítica.</p>
                      </div>
                    </div>
                  </div>

                  <div className="bg-muted/40 p-5 rounded-2xl border space-y-4">
                    <div className="space-y-1">
                      <h4 className="font-bold flex items-center gap-2 uppercase text-xs tracking-widest text-foreground">
                        <Volume2 className="h-4 w-4 text-primary" /> Alertas Sonoras (KDS)
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        Selecciona el tono que sonará cada 30 segundos cuando hayan órdenes en estado de <strong>Super Alerta</strong>.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-border/50">
                      {/* Selector de Sonido y Botón de Probar */}
                      <div className="space-y-2">
                        <Label className="text-xs font-semibold">Tono de Notificación</Label>
                        <div className="flex gap-2">
                          <Select
                            value={kitchenSettings.soundType}
                            onValueChange={(val: NotificationSoundType) => {
                              setKitchenSettings(prev => ({ ...prev, soundType: val }));
                              playNotificationSound(val, true, kitchenSettings.soundVolume);
                            }}
                          >
                            <SelectTrigger className="flex-1 rounded-xl bg-background">
                              <SelectValue placeholder="Seleccionar sonido" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="bell">🛎️ Campana (Recomendado)</SelectItem>
                              <SelectItem value="alert">⚠️ Alerta Urgente</SelectItem>
                              <SelectItem value="chime">🔔 Campanilla</SelectItem>
                              <SelectItem value="ding">✨ Ding</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button
                            type="button"
                            variant="outline"
                            className="rounded-xl px-3.5 gap-2 shrink-0 bg-background hover:bg-primary hover:text-primary-foreground transition-all font-semibold"
                            onClick={() => {
                              playNotificationSound(kitchenSettings.soundType, true, kitchenSettings.soundVolume);
                            }}
                            title="Escuchar sonido de prueba"
                          >
                            <Volume2 className="h-4 w-4" />
                            <span className="text-xs">Escuchar</span>
                          </Button>
                        </div>
                      </div>

                      {/* Control de Volumen */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-semibold">Volumen de Alerta</Label>
                          <span className="text-xs font-mono font-bold text-primary">
                            {Math.round(kitchenSettings.soundVolume * 100)}%
                          </span>
                        </div>
                        <div className="pt-2">
                          <input
                            type="range"
                            min="0.1"
                            max="1"
                            step="0.05"
                            value={kitchenSettings.soundVolume}
                            onChange={(e) => {
                              const vol = parseFloat(e.target.value);
                              setKitchenSettings(prev => ({ ...prev, soundVolume: vol }));
                            }}
                            className="w-full accent-primary h-2 bg-muted rounded-lg cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <Button onClick={() => handleSaveSettings('cocina')} disabled={loading || isUpdatingStoreSettings} className="h-12 px-8 rounded-2xl font-bold">
                    <Save className="mr-2 h-4 w-4" />
                    Guardar Configuración de Cocina
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>
          );
        })()}

        {/* AI & Vision Settings */}
        <TabsContent value="ai" className="space-y-6 mt-0">
          <AiSettingsSection
            initialApiKey={storeSettings?.ai_api_key || systemSettings.aiApiKey}
            onSaveApiKey={handleSaveAiApiKey}
            isLoading={isUpdatingStoreSettings}
          />
        </TabsContent>

        {/* System Settings */}
        <TabsContent value="system" className="space-y-6 mt-0">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center text-lg">
                <SettingsIcon className="mr-2 h-5 w-5 text-primary" />
                Configuración General
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Idioma</Label>
                  <Select value={systemSettings.language} onValueChange={(value) => setSystemSettings({ ...systemSettings, language: value })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="es">Español</SelectItem>
                      <SelectItem value="en">English</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Zona Horaria</Label>
                  <Select value={systemSettings.timezone} onValueChange={(value) => setSystemSettings({ ...systemSettings, timezone: value })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="America/Santo_Domingo">Santo Domingo</SelectItem>
                      <SelectItem value="America/New_York">New York</SelectItem>
                      <SelectItem value="America/Los_Angeles">Los Angeles</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="pt-2">
                <Button onClick={() => handleSaveSettings('sistema')} disabled={loading || isUpdatingStoreSettings} className="gap-2">
                  <Save className="h-4 w-4" />
                  Guardar Configuración
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center text-lg">
                <Palette className="mr-2 h-5 w-5 text-primary" />
                Apariencia
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <Label>Tema</Label>
                <Select
                  value={theme === 'system' ? 'auto' : theme}
                  onValueChange={(value) => {
                    const newTheme = value === 'auto' ? 'system' : value as "light" | "dark";
                    setTheme(newTheme);
                    setSystemSettings({ ...systemSettings, theme: value });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dark">Oscuro</SelectItem>
                    <SelectItem value="light">Claro</SelectItem>
                    <SelectItem value="auto">Automático</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <Label>Zoom / Tamaño del Sistema</Label>
                  <span className="text-xs font-mono text-muted-foreground">{Math.round(scale * 100)}%</span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-xs">A</span>
                  <input
                    type="range"
                    min="0.7"
                    max="1.3"
                    step="0.05"
                    value={scale}
                    onChange={(e) => setScale(parseFloat(e.target.value))}
                    className="w-full h-2 bg-secondary rounded-full appearance-none cursor-pointer accent-primary"
                  />
                  <span className="text-lg font-bold">A</span>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Columnas de Productos (Tablet/Móvil)</Label>
                <Select
                  value={systemSettings.posLayoutGridCols}
                  onValueChange={(value) => setSystemSettings({ ...systemSettings, posLayoutGridCols: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1 Columna (Lista)</SelectItem>
                    <SelectItem value="2">2 Columnas (Estándar)</SelectItem>
                    <SelectItem value="3">3 Columnas (Tablet)</SelectItem>
                    <SelectItem value="4">4 Columnas (Tablet Grande)</SelectItem>
                    <SelectItem value="5">5 Columnas</SelectItem>
                    <SelectItem value="6">6 Columnas</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Advanced Settings */}
        <TabsContent value="advanced" className="space-y-6 mt-0">
          <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Database className="mr-2 h-5 w-5" />
                  Gestión de Datos
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <Button variant="outline" className="h-24 flex-col" onClick={() => handleExportData(false)} disabled={loading}>
                    <Download className="mb-2 h-6 w-6" />
                    Exportar Mis Datos
                    <span className="text-xs text-muted-foreground">Backup de esta tienda</span>
                  </Button>

                  {profile?.role === 'admin' && (
                    <Button variant="outline" className="h-24 flex-col border-blue-500/50 hover:bg-blue-500/10" onClick={() => handleExportData(true)} disabled={loading}>
                      <Shield className="mb-2 h-6 w-6 text-blue-500" />
                      Backup Total (Admin)
                      <span className="text-xs text-muted-foreground">Toda la base de datos</span>
                    </Button>
                  )}

                  <div className="relative">
                    <Button variant="outline" className="h-24 flex-col w-full" onClick={() => document.getElementById('import-backup')?.click()} disabled={loading}>
                      <Upload className="mb-2 h-6 w-6" />
                      Importar Datos
                      <span className="text-xs text-muted-foreground">Restaurar desde backup</span>
                    </Button>
                    <input
                      id="import-backup"
                      type="file"
                      accept=".json"
                      onChange={handleImportData}
                      className="hidden"
                    />
                  </div>
                </div>

                <Separator />

                <div className="space-y-4">
                  <h4 className="font-medium text-destructive">Zona de Peligro</h4>
                  <div className="p-4 border border-destructive rounded-lg">
                    <h5 className="font-medium mb-2">Resetear Sistema</h5>
                    <p className="text-sm text-muted-foreground mb-4">
                      Esta acción eliminará todos los datos del sistema y no se puede deshacer.
                    </p>
                    <Button variant="destructive" size="sm" onClick={handleResetSystem} disabled={loading}>
                      Resetear Sistema
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Shield className="mr-2 h-5 w-5" />
                  Seguridad
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="backup-frequency">Frecuencia de Respaldo</Label>
                  <Select
                    value={systemSettings.backupFrequency}
                    onValueChange={(value) => setSystemSettings({ ...systemSettings, backupFrequency: value })}
                  >
                    <SelectTrigger id="backup-frequency">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="hourly">Cada Hora</SelectItem>
                      <SelectItem value="daily">Diario</SelectItem>
                      <SelectItem value="weekly">Semanal</SelectItem>
                      <SelectItem value="monthly">Mensual</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="retention-days">Días de Retención de Logs</Label>
                  <Input
                    id="retention-days"
                    type="number"
                    value={systemSettings.retentionDays}
                    onChange={(e) => setSystemSettings({ ...systemSettings, retentionDays: e.target.value })}
                  />
                </div>

                <div className="flex items-center justify-between border border-emerald-500/20 p-4 rounded-lg bg-emerald-500/5">
                  <div className="space-y-0.5">
                    <Label>Respaldo Automático</Label>
                    <p className="text-sm text-muted-foreground">
                      Crear respaldos automáticos de los datos
                    </p>
                  </div>
                  <Switch
                    checked={systemSettings.autoBackup}
                    onCheckedChange={(checked) => setSystemSettings({ ...systemSettings, autoBackup: checked })}
                  />
                </div>

                <Button onClick={() => handleSaveSettings('sistema')} disabled={loading || isUpdatingStoreSettings}>
                  <Save className="mr-2 h-4 w-4" />
                  Guardar Configuración de Seguridad
                </Button>
              </CardContent>
            </Card>
        </TabsContent>

        {/* PedidosYa Integration Tab */}
        {shopType !== 'services' && (
          <TabsContent value="pedidosya" className="space-y-6 mt-0">
            <PedidosYaSettingsSection userStore={userStore} />
          </TabsContent>
        )}

        {/* Recargas Telefónicas & Facturas (RecargameYa) */}
        <TabsContent value="recargas" className="space-y-6 mt-0">
          <RecargameyaSettingsSection />
        </TabsContent>
          </div>
        </Tabs>
      </div>

      <ThermalPrinterDialog
        open={showPrinterDialog}
        onOpenChange={setShowPrinterDialog}
        onConnect={handlePrinterConnected}
      />

      {/* Floating Save/Discard Bar (Desktop) */}
      {isDirty && (
        <div className="fixed bottom-6 inset-x-0 mx-auto z-50 max-w-xl px-4 pointer-events-none animate-in slide-in-from-bottom-5 fade-in duration-300">
          <div className="pointer-events-auto bg-zinc-950/95 dark:bg-zinc-900/95 backdrop-blur-xl border border-white/10 dark:border-zinc-700/60 shadow-[0_12px_40px_rgba(0,0,0,0.5)] rounded-2xl p-3 sm:px-5 sm:py-3.5 flex items-center justify-between gap-3 text-white ring-1 ring-primary/20">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <AlertCircle className="w-4 h-4 text-amber-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-zinc-100 truncate">
                  Tienes cambios sin guardar
                </p>
                <p className="text-[11px] text-zinc-400 hidden sm:block truncate">
                  Aplica o descarta las modificaciones en la configuración.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleDiscardChanges}
                disabled={loading}
                className="h-9 px-3 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-white/10 rounded-xl transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5 sm:mr-1.5" />
                <span className="hidden sm:inline">Descartar</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveAllChanges}
                disabled={loading}
                className="h-9 px-4 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-lg shadow-emerald-900/30 transition-all"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    Guardando...
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5 mr-1.5" />
                    <span>Guardar cambios</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Settings;