import React, { useState, useEffect, useMemo } from 'react';
import { Printer, FileText, Mail, Loader2, CheckCircle2, Pencil, Send, AlertCircle, WifiOff, RefreshCw } from 'lucide-react';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Card } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { usePrintSettings, PaperSize } from '@/hooks/usePrintSettings';
import { useStoreSettings } from '@/hooks/useStoreSettings';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';

import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import html2canvas from 'html2canvas';
import { generateCleanInvoiceHTML } from '@/utils/generateCleanInvoiceHTML';
import { generateCleanInvoicePDF } from '@/utils/generateCleanInvoicePDF';
import {
  isAndroidNative,
  thermalPaperWidthMm,
  buildTicketFromInvoice,
  printTicket as printBluetoothTicket,
  getPrinterStatus,
  fetchImageAsBase64,
} from '@/utils/bluetoothPrinter';
import appLogo from '@/assets/cobro-logo.png';
import { sendEvolutionWhatsAppMessage } from '@/utils/evolutionApi';
import { formatDateLocaleSafe, formatTimeLocaleSafe, formatDateTimeLocaleSafe } from '@/lib/dateUtils';

interface PrintOptionsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  saleData: {
    total: number;
    items: any[];
    paymentMethod: string;
    change?: number;
    customer?: any;
    previousDebt?: number;
    customerDebt?: number;
    pendingInvoicesCount?: number;
    invoice_number?: string;
    invoiceNumber?: string;
    invoiceType?: string;
    loyaltyPointsEarned?: number;
    loyaltyPoints?: number;
    profile?: {
      full_name: string;
    };
    is_electronic?: boolean;
    encf?: string;
    codigo_seguridad?: string;
    fecha_firma?: string;
    qrcode_url?: string;
    estado_fiscal?: string;
  };
}

const PrintOptionsDialog: React.FC<PrintOptionsDialogProps> = ({
  isOpen,
  onClose,
  saleData: propSaleData,
}) => {
  const [liveSaleData, setLiveSaleData] = useState<any>(propSaleData);

  useEffect(() => {
    if (propSaleData) {
      setLiveSaleData((prev: any) => {
        if (!prev || prev.id !== propSaleData.id) {
          return propSaleData;
        }
        return {
          ...prev,
          ...propSaleData,
          items: (propSaleData.items && propSaleData.items.length > 0)
            ? propSaleData.items
            : (propSaleData.sale_items && propSaleData.sale_items.length > 0)
              ? propSaleData.sale_items
              : prev.items,
        };
      });
    }
  }, [propSaleData]);

  useEffect(() => {
    if (!isOpen || !propSaleData?.id) return;

    // Start polling / real-time ONLY if this is an electronic invoice without a QR code yet
    const invoiceNum = propSaleData.encf || propSaleData.invoice_number || propSaleData.invoiceNumber || '';
    const isInternal = propSaleData.invoiceType === 'FAC' || invoiceNum.startsWith('FAC');
    const isElec = !isInternal && (invoiceNum.startsWith('E') || propSaleData.is_electronic || !!propSaleData.encf);
    const isAlreadyFinished = !!propSaleData.qrcode_url || propSaleData.estado_fiscal === 'RECHAZADO' || propSaleData.estado_fiscal === 'ERROR_CONEXION';

    const hasExistingItems = (propSaleData.items && propSaleData.items.length > 0) ||
                             (propSaleData.sale_items && propSaleData.sale_items.length > 0);

    let pollInterval: any = null;

    const fetchLatestSale = async () => {
      try {
        const { data, error } = await supabase
          .from('sales')
          .select(`
            *,
            customer:customers(name, rnc, phone, email),
            profile:profiles(full_name),
            sale_items:sale_items(
              id,
              product_id,
              quantity,
              unit_price,
              subtotal,
              total,
              tax_amount,
              product:products(name)
            )
          `)
          .eq('id', propSaleData.id)
          .maybeSingle();

        if (data) {
          console.log("🔄 Polling sale status, received:", data.estado_fiscal, !!data.qrcode_url);
          const hasDbItems = Array.isArray(data.sale_items) && data.sale_items.length > 0;
          setLiveSaleData((prev: any) => {
            const preservedItems = (prev?.items && prev.items.length > 0)
              ? prev.items
              : (propSaleData?.items && propSaleData.items.length > 0)
                ? propSaleData.items
                : (propSaleData?.sale_items && propSaleData.sale_items.length > 0)
                  ? propSaleData.sale_items
                  : [];
            return {
              ...prev,
              ...data,
              items: hasDbItems ? data.sale_items : preservedItems,
            };
          });

          // If the electronic QR code has loaded successfully or if finished/rejected, we stop polling!
          if (data.qrcode_url || data.estado_fiscal === 'RECHAZADO' || data.estado_fiscal === 'ERROR_CONEXION') {
            console.log("🎯 e-NCF signature status finalized (" + data.estado_fiscal + "). Stopping polling.");
            if (pollInterval) {
              clearInterval(pollInterval);
              pollInterval = null;
            }
          }
        }
      } catch (err) {
        console.warn("Error fetching latest sale status:", err);
      }
    };

    // Para facturas no electrónicas (B02, B01, etc.) o ventas ya finalizadas:
    // Solo cargamos la venta si le faltaban los artículos (items)
    if (!isElec || isAlreadyFinished) {
      if (!hasExistingItems) {
        fetchLatestSale();
      }
      return;
    }

    fetchLatestSale();

    const handleDirectSignature = (event: any) => {
      const detail = event?.detail;
      if (!detail || detail.saleId !== propSaleData.id) return;
      console.log("⚡ Direct Alanube signature update in memory:", detail.estado_fiscal, !!detail.qrcode_url);
      setLiveSaleData((prev: any) => ({
        ...prev,
        estado_fiscal: detail.estado_fiscal,
        ...(detail.encf ? { encf: detail.encf, invoice_number: detail.encf, invoiceNumber: detail.encf } : {}),
        ...(detail.codigo_seguridad ? { codigo_seguridad: detail.codigo_seguridad } : {}),
        ...(detail.fecha_firma ? { fecha_firma: detail.fecha_firma } : {}),
        ...(detail.qrcode_url ? { qrcode_url: detail.qrcode_url } : {}),
        items: (prev?.items && prev.items.length > 0)
          ? prev.items
          : (propSaleData?.items && propSaleData.items.length > 0)
            ? propSaleData.items
            : (propSaleData?.sale_items && propSaleData.sale_items.length > 0)
              ? propSaleData.sale_items
              : [],
      }));
      if ((detail.qrcode_url || detail.estado_fiscal === 'RECHAZADO' || detail.estado_fiscal === 'ERROR_CONEXION') && pollInterval) {
        clearInterval(pollInterval);
        pollInterval = null;
      }
    };
    window.addEventListener('alanube-signature-update', handleDirectSignature);

    import('@/services/alanube/AlanubeService')
      .then(({ AlanubeService }) => {
        AlanubeService.emitirFacturaElectronica(propSaleData.id, true);
      })
      .catch(err => console.warn("Error starting Alanube emission from dialog:", err));

    console.log("⏱️ e-NCF signature is pending. Starting polling safety loop...");
    let pollCount = 0;
    pollInterval = setInterval(async () => {
      pollCount++;
      if (pollCount > 8) { // Máximo 8 reintentos (12s) para no saturar Supabase
          if (pollInterval) {
            clearInterval(pollInterval);
            pollInterval = null;
          }
          return;
        }
        await fetchLatestSale();
      }, 1500);

    // Subscribe to changes in real-time as a second layer of reactivity
    const channel = supabase
      .channel(`sale-updates-${propSaleData.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'sales',
          filter: `id=eq.${propSaleData.id}`,
        },
        (payload) => {
          if (payload.new) {
            console.log("⚡ Real-time sale update received:", payload.new);
            setLiveSaleData(prev => ({
              ...prev,
              ...payload.new,
              items: (prev?.items && prev.items.length > 0)
                ? prev.items
                : (propSaleData?.items && propSaleData.items.length > 0)
                  ? propSaleData.items
                  : (propSaleData?.sale_items && propSaleData.sale_items.length > 0)
                    ? propSaleData.sale_items
                    : [],
            }));
            if ((payload.new.qrcode_url || payload.new.estado_fiscal === 'RECHAZADO' || payload.new.estado_fiscal === 'ERROR_CONEXION') && pollInterval) {
              console.log("🎯 Real-time event finished status. Stopping polling.");
              clearInterval(pollInterval);
              pollInterval = null;
            }
          }
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener('alanube-signature-update', handleDirectSignature);
      supabase.removeChannel(channel);
      if (pollInterval) {
        clearInterval(pollInterval);
      }
    };
  }, [propSaleData?.id, isOpen]);
  const [emailAddress, setEmailAddress] = useState('');
  const [isEmailLoading, setIsEmailLoading] = useState(false);
  const [isPdfGenerating, setIsPdfGenerating] = useState(false);
  const [showEmailInput, setShowEmailInput] = useState(false);
  const [whatsAppPhone, setWhatsAppPhone] = useState('');
  const [isSendingWhatsApp, setIsSendingWhatsApp] = useState(false);
  const [printStatus, setPrintStatus] = useState<'idle' | 'printing' | 'success' | 'error'>('idle');
  const [showWhatsAppInput, setShowWhatsAppInput] = useState(false);
  const [allowEmergencyPrint, setAllowEmergencyPrint] = useState(false);
  const [isRetryingSign, setIsRetryingSign] = useState(false);
  const [signTimedOut, setSignTimedOut] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setAllowEmergencyPrint(false);
      setSignTimedOut(false);
      return;
    }
    const timer = setTimeout(() => {
      setSignTimedOut(true);
    }, 7000);
    return () => clearTimeout(timer);
  }, [isOpen, propSaleData?.id]);

  const handleRetrySign = async () => {
    const saleId = saleData?.id || propSaleData?.id;
    if (!saleId) return;
    setIsRetryingSign(true);
    try {
      const { AlanubeService } = await import('@/services/alanube/AlanubeService');
      const ok = await AlanubeService.emitirFacturaElectronica(saleId, false);
      if (ok) {
        toast({
          title: "Firma completada",
          description: "Comprobante e-CF generado con éxito con la DGII.",
        });
      }
    } catch (err: any) {
      toast({
        title: "Error al firmar con Alanube",
        description: err?.message || "No se pudo completar la firma electrónica.",
        variant: "destructive"
      });
    } finally {
      setIsRetryingSign(false);
    }
  };
  const { toast } = useToast();
  const { printSettings, companyInfo: dbCompanyInfo } = usePrintSettings();
  const { settings: storeSettings } = useStoreSettings();

  const rawSaleData = liveSaleData || propSaleData;
  const saleData = useMemo(() => {
    if (!rawSaleData) return null;
    
    const rawItems = (rawSaleData.items && rawSaleData.items.length > 0)
      ? rawSaleData.items
      : (rawSaleData.sale_items && rawSaleData.sale_items.length > 0)
        ? rawSaleData.sale_items
        : (propSaleData?.items && propSaleData.items.length > 0)
          ? propSaleData.items
          : (propSaleData?.sale_items && propSaleData.sale_items.length > 0)
            ? propSaleData.sale_items
            : [];

    const normalizedItems = rawItems.map((item: any) => {
      const itemName = item.name || item.product_name || item.description || item.product?.name || 'Servicio / Concepto';
      const itemQty = Number(item.quantity) || 1;
      const itemPrice = Number(item.price ?? item.unit_price ?? 0);
      const itemTotal = Number(item.total ?? (itemQty * itemPrice));
      return {
        ...item,
        name: itemName,
        product_name: itemName,
        quantity: itemQty,
        price: itemPrice,
        unit_price: itemPrice,
        total: itemTotal,
        comment: item.comment || item.description || '',
        tax_amount: Number(item.tax_amount ?? item.tax ?? 0),
      };
    });

    const rawInvNum = rawSaleData.encf || rawSaleData.invoice_number || rawSaleData.invoiceNumber || '000001';
    const isInternal = rawSaleData.invoiceType === 'FAC' || rawSaleData.invoice_type_id === 'FAC' || rawInvNum.startsWith('FAC');
    const isElec = !isInternal && (rawInvNum.startsWith('E') || rawSaleData.is_electronic || !!rawSaleData.encf);
    
    // Normalizar a 13 caracteres estándar DGII para comprobantes electrónicos (ej: E310000000001)
    let invNum = rawInvNum;
    if (isElec && rawInvNum.startsWith('E') && rawInvNum.length < 13) {
      const typePart = rawInvNum.substring(0, 3);
      const digitsPart = rawInvNum.substring(3).replace(/\D/g, '');
      invNum = `${typePart}${digitsPart.padStart(10, '0')}`;
    }

    let qrUrl = isInternal ? undefined : rawSaleData.qrcode_url;
    let secCode = rawSaleData.codigo_seguridad || '';

    // Sanitizar QR existente en caso de traer MontoTotal=0 o dominios viejos
    if (qrUrl) {
      const saleTotalNum = Number(rawSaleData.total || 0);
      if (saleTotalNum > 0) {
        qrUrl = qrUrl.replace(/([?&]MontoTotal=)0(?:\.00)?(&|$)/, `$1${saleTotalNum.toFixed(2)}$2`);
      }
      qrUrl = qrUrl.replace('testecf.dgii.gov.do', 'ecf.dgii.gov.do/testecf')
                   .replace('testfc.dgii.gov.do', 'fc.dgii.gov.do/testfc');
    }

    if (!isInternal && isElec && !qrUrl) {
      let emisorRnc = dbCompanyInfo?.rnc?.replace(/[^0-9]/g, '') || '';
      if (!emisorRnc && typeof window !== 'undefined') {
        emisorRnc = (localStorage.getItem('alanube_rnc_emisor') || '').replace(/[^0-9]/g, '');
      }
      const receptorRnc = rawSaleData.customer?.rnc?.replace(/[^0-9]/g, '') || '';
      const rawDate = rawSaleData.fecha_firma || new Date().toISOString();
      let formattedDate = rawDate;
      try {
        const d = new Date(rawDate);
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        const hours = String(d.getHours()).padStart(2, '0');
        const minutes = String(d.getMinutes()).padStart(2, '0');
        const seconds = String(d.getSeconds()).padStart(2, '0');
        formattedDate = `${day}-${month}-${year} ${hours}:${minutes}:${seconds}`;
      } catch (_) {}
      
      if (!secCode) {
        let hash = 0;
        for (let i = 0; i < invNum.length; i++) {
          hash = invNum.charCodeAt(i) + ((hash << 5) - hash);
        }
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        for (let i = 0; i < 6; i++) {
          secCode += chars[Math.abs((hash + i * 13) % chars.length)];
        }
      }

      const isSandbox = typeof window !== 'undefined' && localStorage.getItem('alanube_environment') === 'SANDBOX';
      const ecfPath = isSandbox ? 'testecf' : 'ecf';
      const fcPath = isSandbox ? 'testfc' : 'ecf';

      const totalMonto = Number(rawSaleData.total || 0).toFixed(2);
      if (invNum.startsWith('E32') && !receptorRnc) {
        qrUrl = `https://fc.dgii.gov.do/${fcPath}/ConsultaTimbreFC?RncEmisor=${emisorRnc}&ENCF=${invNum}&MontoTotal=${totalMonto}&CodigoSeguridad=${secCode}`;
      } else {
        const fechaEmisionD = new Date(rawSaleData.created_at || rawDate);
        const day = String(fechaEmisionD.getDate()).padStart(2, '0');
        const month = String(fechaEmisionD.getMonth() + 1).padStart(2, '0');
        const year = fechaEmisionD.getFullYear();
        const fechaEmisionFormatted = `${day}-${month}-${year}`;

        qrUrl = `https://ecf.dgii.gov.do/${ecfPath}/ConsultaTimbre?RncEmisor=${emisorRnc}&RncComprador=${receptorRnc}&ENCF=${invNum}&FechaEmision=${fechaEmisionFormatted}&MontoTotal=${totalMonto}&FechaFirma=${encodeURIComponent(formattedDate)}&CodigoSeguridad=${secCode}`;
      }
    }

    return {
      ...rawSaleData,
      encf: invNum.startsWith('E') ? invNum : rawSaleData.encf,
      invoice_number: invNum.startsWith('E') ? invNum : rawSaleData.invoice_number,
      items: normalizedItems,
      codigo_seguridad: isInternal ? undefined : (rawSaleData.codigo_seguridad || secCode || undefined),
      qrcode_url: isInternal ? undefined : qrUrl,
    };
  }, [rawSaleData, dbCompanyInfo]);

  const invoiceNumber = saleData?.encf || saleData?.invoice_number || saleData?.invoiceNumber || '000001';

  // Sincronizar el título del documento con el número de factura para que "Guardar como PDF" use el número de factura
  useEffect(() => {
    if (isOpen && invoiceNumber) {
      document.title = invoiceNumber;
    }
  }, [isOpen, invoiceNumber]);

  useEffect(() => {
    if (saleData?.customer?.email && !emailAddress) {
      setEmailAddress(saleData.customer.email);
    }
  }, [saleData?.customer?.email]);
  const isServicesMode = storeSettings?.shop_type === 'services' || (saleData as any)?.is_service;

  const [selectedPaperSize, setSelectedPaperSize] = useState<PaperSize>(() => {
    // 1. Preferencia guardada en localStorage
    const saved = typeof window !== 'undefined' ? localStorage.getItem('cobro_preferred_paper_size') as PaperSize | null : null;
    if (saved && ['58mm', '80mm', 'carta', 'A4'].includes(saved)) {
      return saved;
    }
    // 2. Usar configuración de la tienda si está disponible
    if (printSettings.paperSize) {
      return printSettings.paperSize;
    }
    return 'carta';
  });

  // Sincronizar si printSettings carga después y el usuario no tiene preferencia local manual
  useEffect(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('cobro_preferred_paper_size') as PaperSize | null : null;
    if (!saved && printSettings.paperSize) {
      setSelectedPaperSize(printSettings.paperSize);
    }
  }, [printSettings.paperSize]);

  const effectivePaperSize: PaperSize = selectedPaperSize;

  const handlePaperSizeChange = (size: PaperSize) => {
    setSelectedPaperSize(size);
    if (typeof window !== 'undefined') {
      localStorage.setItem('cobro_preferred_paper_size', size);
    }
    if (updateStoreSettings) {
      updateStoreSettings({ paper_size: size }).catch(() => {});
    }
  };

  const customerPhoneToSend = useMemo(() => {
    return (
      saleData?.customer?.phone ||
      saleData?.customer_phone ||
      saleData?.customer?.celular ||
      saleData?.customer?.telefono ||
      saleData?.phone ||
      ''
    ).toString().trim();
  }, [saleData]);

  const handleMainWhatsAppClick = () => {
    const activePhone = (whatsAppPhone || customerPhoneToSend || '').trim();
    if (activePhone) {
      handleSendWhatsApp(activePhone, false, 'app');
    } else {
      setShowWhatsAppInput(true);
      toast({
        title: "Sin teléfono registrado",
        description: "Escribe el número del cliente o presiona 'Abrir app y elegir contacto'.",
      });
    }
  };

  const handleSendWhatsApp = async (customPhone?: string, isAutomatic: boolean = false, method: 'app' | 'web' | 'api' = 'app') => {
    const targetPhone = (customPhone !== undefined ? customPhone : (whatsAppPhone || customerPhoneToSend || '')).trim();

    // Si es automático y no está habilitado o no hay teléfono, salir
    if (isAutomatic) {
      if (!targetPhone || !storeSettings?.evolution_enabled) return;
    }

    let phone = targetPhone.replace(/\D/g, '');
    if (phone.length === 10) {
      phone = `1${phone}`;
    }

    if (targetPhone && phone.length < 8) {
      setShowWhatsAppInput(true);
      toast({
        title: "Número inválido",
        description: "El número debe contener al menos 8 dígitos (ej: 8091234567).",
        variant: "destructive"
      });
      return;
    }

    let itemsList = '';
    const items = saleData?.items || [];
    items.forEach((item: any) => {
      const name = item.name || item.product_name || item.description || item.product?.name || 'Servicio / Concepto';
      const qty = Number(item.quantity) || 1;
      const price = Number(item.price ?? item.unit_price ?? 0);
      itemsList += `• ${qty}x ${name} ($${(price * qty).toLocaleString('en-US', { minimumFractionDigits: 2 })})\n`;
    });

    const isCredit = saleData?.paymentMethod === 'credit';
    const formattedDueDate = saleData?.dueDate ? formatDateLocaleSafe(saleData.dueDate, 'es-DO', undefined, 'N/A') : 'N/A';
    const formattedInvoiceTotal = (saleData?.total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 });
    const totalDebtValue = saleData?.customerDebt || (isCredit ? (saleData?.total || 0) : 0);
    const formattedTotalDebt = totalDebtValue.toLocaleString('en-US', { minimumFractionDigits: 2 });

    const companyName = (dbCompanyInfo?.name || 'La Gerencia').toUpperCase();
    const isElec = invoiceNumber.startsWith('E') || saleData?.is_electronic || !!saleData?.encf;
    const electronicInfo = (isElec && saleData?.qrcode_url)
      ? `• *Consulta Fiscal DGII:* ${saleData.qrcode_url}\n\n`
      : '';

    const resolvedBankAccounts = storeSettings?.bank_accounts ||
      (Array.isArray((storeSettings as any)?.payment_methods)
        ? (storeSettings as any)?.payment_methods.find((m: any) => m.id === 'transfer' || m.id === 'bank')?.bank_accounts
        : []) || [];

    const pmText = (saleData?.paymentMethod || (saleData as any)?.payment_method || '').toLowerCase();
    const isTransferPayment = pmText.includes('transfer') || pmText.includes('banco');
    const shouldIncludeBankAccountsWhatsApp = Boolean(
      resolvedBankAccounts &&
      resolvedBankAccounts.length > 0 &&
      (isQuote || isTransferPayment)
    );

    const bankDetailsWhatsApp = shouldIncludeBankAccountsWhatsApp
      ? `*Cuentas para Transferencias / Depósitos:*\n` +
        resolvedBankAccounts.map((b: any) => `🏦 *${b.bank_name}*${b.account_type ? ` (${b.account_type})` : ''}\n   No: \`${b.account_number}\`${b.holder_name ? `\n   Titular: ${b.holder_name}` : ''}${b.rnc_cedula ? `\n   RNC/Céd: ${b.rnc_cedula}` : ''}`).join('\n\n') +
        `\n\n`
      : '';

    const plainMessage = isQuote
      ? `*${companyName}*\n` +
        `*Cotización de Servicios*\n` +
        `---------------------------------------------\n\n` +
        `Estimado/a *${saleData?.customer?.name || 'Cliente'}*,\n\n` +
        `Se ha generado la siguiente cotización de servicios para su solicitud:\n\n` +
        `• *Cotización:* #${invoiceNumber}\n` +
        `• *Monto Total:* $${formattedInvoiceTotal}\n\n` +
        `*Detalle de Servicios:*\n${itemsList}\n` +
        `*Nota:* Esta cotización tiene una validez de ${saleData?.paymentTerms || 30} días a partir de su emisión.\n\n` +
        bankDetailsWhatsApp +
        `Para cualquier consulta o aprobación, estamos a su entera disposición.\n\n` +
        `¡Gracias por su preferencia!\n\n` +
        `_(Mensaje enviado vía Cobroapp)_`
      : `*${companyName}*\n` +
        `*Notificación de Facturación*\n` +
        `---------------------------------------------\n\n` +
        `Estimado/a *${saleData?.customer?.name || 'Cliente'}*,\n\n` +
        `Se ha registrado una nueva factura ${isCredit ? 'a crédito' : 'de venta'} en su cuenta:\n\n` +
        `• *Factura:* #${invoiceNumber}\n` +
        `• *Monto:* $${formattedInvoiceTotal}\n` +
        (isCredit ? `• *Vencimiento:* ${formattedDueDate}\n\n` : '\n') +
        electronicInfo +
        `*Detalle de compra:*\n${itemsList}\n` +
        bankDetailsWhatsApp +
        (isCredit ? `*Balance Pendiente:*\nSu deuda total acumulada a la fecha es de *$${formattedTotalDebt}*.\n\nLe recordamos realizar sus pagos a tiempo para evitar recargos.\n\n` : '') +
        `Para cualquier consulta sobre este balance, estamos a su entera disposición.\n\n` +
        `¡Gracias por su preferencia!\n\n` +
        `_(Mensaje enviado vía Cobroapp)_`;

    const encodedMessage = encodeURIComponent(plainMessage);

    if (method === 'api' || (isAutomatic && storeSettings?.evolution_enabled)) {
      if (storeSettings?.evolution_enabled && storeSettings?.evolution_api_url && storeSettings?.evolution_instance_name && storeSettings?.evolution_api_key) {
        setIsSendingWhatsApp(true);
        toast({ title: 'Enviando WhatsApp...', description: 'El mensaje se está enviando en segundo plano.' });
        
        try {
          await sendEvolutionWhatsAppMessage(phone, plainMessage, {
            url: storeSettings.evolution_api_url,
            instanceName: storeSettings.evolution_instance_name,
            apiKey: storeSettings.evolution_api_key
          });
          toast({ title: 'WhatsApp Enviado', description: 'El mensaje fue entregado correctamente.', variant: 'default' });
          return;
        } catch (err: any) {
          if (!isAutomatic) {
            toast({ title: 'Aviso Evolution API', description: 'Abriendo WhatsApp directamente...', variant: 'default' });
          } else {
            toast({ title: 'Error al enviar WhatsApp automático', description: err.message || 'Verifica la conexión a la API.', variant: 'destructive' });
            return;
          }
        } finally {
          setIsSendingWhatsApp(false);
        }
      }
    }

    // Direct opening of customer WhatsApp (works globally across Android, iOS, Windows, Mac)
    const nativeAppUrl = phone 
      ? `whatsapp://send?phone=${phone}&text=${encodedMessage}`
      : `whatsapp://send?text=${encodedMessage}`;
    const webFallbackUrl = phone
      ? `https://web.whatsapp.com/send?phone=${phone}&text=${encodedMessage}`
      : `https://web.whatsapp.com/send?text=${encodedMessage}`;

    if (method === 'web') {
      const win = window.open(webFallbackUrl, '_blank', 'noopener,noreferrer');
      if (!win || win.closed || typeof win.closed === 'undefined') {
        const link = document.createElement('a');
        link.href = webFallbackUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
      toast({
        title: "Abriendo WhatsApp Web",
        description: `Conectando en el navegador con ${saleData?.customer?.name || 'cliente'}${phone ? ` (${phone})` : ''}...`,
      });
    } else {
      // 'app' (predeterminado): Abre directamente la aplicación instalada en PC (WhatsApp Desktop / Windows Store) o en Móvil (Android / iOS)
      try {
        const link = document.createElement('a');
        link.href = nativeAppUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch {
        window.location.href = nativeAppUrl;
      }

      toast({
        title: "Abriendo WhatsApp en la App",
        description: `Abriendo la aplicación instalada de WhatsApp para ${saleData?.customer?.name || 'cliente'}${phone ? ` (${phone})` : ''}.`,
        action: (
          <ToastAction
            altText="Abrir en Web"
            onClick={() => {
              window.open(webFallbackUrl, '_blank', 'noopener,noreferrer');
            }}
          >
            Abrir Web
          </ToastAction>
        )
      });
    }
  };

  useEffect(() => {
    if (customerPhoneToSend) {
      setWhatsAppPhone(customerPhoneToSend);
    } else {
      setWhatsAppPhone('');
    }
  }, [customerPhoneToSend]);

  useEffect(() => {
    if (isOpen && saleData?.paymentMethod === 'credit' && customerPhoneToSend) {
      const timer = setTimeout(() => {
        handleSendWhatsApp(undefined, true);
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [isOpen, saleData?.id, saleData?.paymentMethod, customerPhoneToSend]);

  const isQuote = saleData?.invoiceType === 'COT' || (saleData as any)?.is_quote || invoiceNumber.startsWith('COT');
  const isInternalInvoice = saleData?.invoiceType === 'FAC' || (saleData as any)?.invoice_type_id === 'FAC' || invoiceNumber.startsWith('FAC');
  const isElectronic = !isQuote && !isInternalInvoice && (invoiceNumber.startsWith('E') || Boolean(saleData?.is_electronic) || !!saleData?.encf);
  const isBlockedBySign = false;
  const displayInvoiceType = isQuote
    ? 'COT'
    : (isElectronic 
      ? (saleData.invoiceType === 'B01' ? 'E31' : saleData.invoiceType === 'B02' ? 'E32' : (saleData.invoiceType?.replace('B', 'E') || 'E32'))
      : (saleData.invoiceType || 'B02'));

  // Robust Security Code extraction from DGII/Alanube official response
  const securityCode = (() => {
    let code = saleData.codigo_seguridad;
    if (!code || code === 'undefined') {
      if (saleData.qrcode_url) {
        try {
          const urlObj = new URL(saleData.qrcode_url);
          const parsed = urlObj.searchParams.get('CodigoSeguridad');
          if (parsed && parsed !== 'undefined') code = parsed;
        } catch (_) {
          const match = saleData.qrcode_url.match(/[?&]CodigoSeguridad=([^&]+)/i);
          if (match && match[1] !== 'undefined') code = match[1];
        }
      }
    }
    return (code && code !== 'undefined' && code !== 'null') ? code : '';
  })();

  const translatePaymentMethod = (method?: string) => {
    const raw = (method || '').trim().toLowerCase();
    const map: Record<string, string> = {
      cash: 'Efectivo',
      efectivo: 'Efectivo',
      card: 'Tarjeta',
      tarjeta: 'Tarjeta',
      transfer: 'Transferencia',
      transferencia: 'Transferencia',
      credit: 'Crédito',
      credito: 'Crédito',
      crédito: 'Crédito',
      check: 'Cheque',
      cheque: 'Cheque',
      split: 'Pago Mixto',
      mixto: 'Pago Mixto',
      pending: 'Pendiente',
      pendiente: 'Pendiente',
    };
    return map[raw] || method || 'Efectivo';
  };

  const signatureDate = saleData.fecha_firma || new Date().toISOString();

  const generateBarcode = (text: string): string => {
    try {
      const canvas = document.createElement('canvas');
      JsBarcode(canvas, text, {
        format: "CODE128",
        width: 2.5,
        height: 65,
        displayValue: true,
        fontSize: 14,
        margin: 5
      });
      return canvas.toDataURL();
    } catch (error) {
      console.error('Error generating barcode:', error);
      return '';
    }
  };

  // Function to generate unified invoice HTML
  const generateInvoiceHTML = (companyInfo: any, logoDataUrl: string, barcodeDataUrl: string) => {
    const invoiceNum = invoiceNumber;
    const logoSize = companyInfo.logoInvoiceSize || companyInfo.logoSize || 120;

    // Get print settings from state or database hook
    const paperSize = effectivePaperSize || printSettings.paperSize || 'carta';

    // Define styles based on paper size
    const paperStyles = {
      '80mm': {
        width: '72mm', // Reduced slightly to account for non-printable areas
        height: 'auto',
        fontSize: '11px',
        logoSize: logoSize,
        pageMargin: '0mm', // Zero margin for @page, handling padding in body
        pageSize: '80mm auto' // Auto height for continuous roll
      },
      '58mm': {
        width: '45mm', // Reduced slightly
        height: 'auto',
        fontSize: '9px',
        logoSize: Math.floor(logoSize * 0.6),
        pageMargin: '0mm',
        pageSize: '58mm auto'
      },
      'A4': {
        width: '210mm',
        height: '297mm',
        fontSize: '14px',
        logoSize: Math.floor(logoSize * 1.5),
        pageMargin: '10mm',
        pageSize: 'A4 portrait'
      },
      'carta': {
        width: '215.9mm',
        height: '279.4mm',
        fontSize: '14px',
        logoSize: Math.floor(logoSize * 1.5),
        pageMargin: '10mm',
        pageSize: 'letter portrait'
      }
    };

    const styles = paperStyles[paperSize as keyof typeof paperStyles] || paperStyles['carta'];

    // Calculate Tax and Subtotal
    const items = saleData.items || [];
    let taxAmount = 0;
    if (saleData.tax_total !== undefined && saleData.tax_total !== null) {
      taxAmount = Number(saleData.tax_total) || 0;
    } else if ((saleData as any).tax !== undefined && (saleData as any).tax !== null) {
      taxAmount = Number((saleData as any).tax) || 0;
    } else if (items.length > 0) {
      const anyItemHasTaxDefined = items.some(
        it => it.tax_amount !== undefined || it.tax !== undefined || it.tax_percentage !== undefined
      );
      if (anyItemHasTaxDefined) {
        taxAmount = items.reduce((sum, it) => {
          if (it.tax_amount !== undefined && it.tax_amount !== null) {
            return sum + (Number(it.tax_amount) || 0);
          }
          const itemTaxRate = Number(it.tax_percentage) ? Number(it.tax_percentage) / 100 : (Number(it.tax) || 0);
          const itemGross = (Number(it.quantity) || 1) * (Number(it.price ?? it.unit_price) || 0);
          return sum + (itemGross * itemTaxRate);
        }, 0);
      } else {
        taxAmount = (saleData.total || 0) - ((saleData.total || 0) / 1.18);
      }
    }
    taxAmount = taxAmount > 0.005 ? taxAmount : 0;
    const subtotalAmount = saleData.subtotal !== undefined && saleData.subtotal !== null && taxAmount === 0
      ? Number(saleData.subtotal)
      : (saleData.total - taxAmount);

    const tipItem = items.find((it: any) => it.id === 'legal-tip-10' || it.name?.includes('10% de Ley'));
    let legalTipAmount = Number((saleData as any).totals?.legalTip || (saleData as any).legalTip || 0);
    if (!legalTipAmount && tipItem) {
      legalTipAmount = Number(tipItem.price || tipItem.total || 0);
    }
    if (!legalTipAmount && saleData.total) {
      const discount = Number(saleData.discount_total || (saleData as any).discount || 0);
      const expectedTip = Math.round((subtotalAmount - discount) * 0.10 * 100) / 100;
      const diff = Math.round(((Number(saleData.total) || 0) - (subtotalAmount - discount + taxAmount)) * 100) / 100;
      if (diff > 0 && Math.abs(diff - expectedTip) <= 0.05) {
        legalTipAmount = diff;
      }
    }

    return `
      <html>
        <head>
          <meta charset="UTF-8">
          <title>${invoiceNumber}</title>
          <style>
            * {
              box-sizing: border-box;
              margin: 0;
              padding: 0;
            }
            @page { 
              size: ${paperSize === '80mm' || paperSize === '58mm' ? 'auto' : styles.pageSize}; 
              margin: 0mm; 
            }
            @media print {
              html, body { 
                width: ${paperSize === 'A4' || paperSize === 'carta' ? '100%' : styles.width};
                margin: 0;
                padding: 0;
              }
              body {
                padding: ${paperSize === 'A4' || paperSize === 'carta' ? '10mm' : '0'};
                padding-bottom: ${paperSize === 'A4' || paperSize === 'carta' ? '10mm' : '5mm'};
              }
            }
            @media screen {
              body { background: #f0f0f0; padding: 20px; }
            }
            .invoice-container {
              font-family: 'Courier New', Courier, monospace; 
              width: ${styles.width}; 
              max-width: ${styles.width};
              margin: ${paperSize === 'A4' || paperSize === 'carta' ? '0 auto' : '0'}; 
              font-size: ${styles.fontSize}; 
              line-height: 1.2; 
              padding: ${paperSize === 'A4' || paperSize === 'carta' ? '5mm' : '2mm'};
              background: white;
            }
            .header-section {
              text-align: center; 
              margin-bottom: 3px;
              border-bottom: 1px solid #000;
              padding-bottom: 2px;
            }
            .logo-img {
              width: ${styles.logoSize}px; 
              height: auto; 
              display: block; 
              margin: 0 auto 2px auto; 
              object-fit: contain;
            }
            .company-name {
              font-size: ${paperSize === '58mm' ? '14px' : paperSize === 'A4' || paperSize === 'carta' ? '24px' : '18px'}; 
              font-weight: bold; 
              margin: 8px 0; 
              text-transform: uppercase; 
              letter-spacing: 1px;
            }
            .company-info {
              font-size: ${paperSize === '58mm' ? '8px' : paperSize === 'A4' || paperSize === 'carta' ? '12px' : '10px'};
              line-height: 1.2;
              margin-bottom: 8px;
            }
            .invoice-header {
              background: #f0f0f0;
              padding: ${paperSize === '58mm' ? '4px' : '8px'};
              margin: ${paperSize === '58mm' ? '5px 0' : '10px 0'};
              border: 1px solid #000;
              text-align: center;
              font-size: ${paperSize === 'A4' || paperSize === 'carta' ? '16px' : 'inherit'};
            }
            .items-table {
              width: 100%;
              margin: ${paperSize === '58mm' ? '5px 0' : '10px 0'};
              border-collapse: collapse;
              font-size: ${paperSize === '58mm' ? '8px' : 'inherit'};
            }
            .items-table th,
            .items-table td {
              padding: ${paperSize === '58mm' ? '2px' : paperSize === 'A4' || paperSize === 'carta' ? '8px 4px' : '4px 2px'};
              text-align: ${paperSize === 'A4' || paperSize === 'carta' ? 'left' : 'left'};
              border-bottom: 1px solid #ddd;
            }
            .totals-section {
              margin-top: ${paperSize === '58mm' ? '5px' : '10px'};
              padding-top: ${paperSize === '58mm' ? '5px' : '10px'};
              border-top: 2px solid #000;
              font-size: ${paperSize === '58mm' ? '9px' : paperSize === 'A4' || paperSize === 'carta' ? '14px' : 'inherit'};
            }
            .total-line {
              display: flex;
              justify-content: space-between;
              padding: ${paperSize === '58mm' ? '2px 0' : '4px 0'};
            }
            .total-final {
              font-weight: bold;
              font-size: ${paperSize === '58mm' ? '11px' : paperSize === 'A4' || paperSize === 'carta' ? '18px' : '14px'};
              margin-top: ${paperSize === '58mm' ? '3px' : '8px'};
              padding-top: ${paperSize === '58mm' ? '3px' : '8px'};
              border-top: 1px solid #000;
            }
            .barcode-section {
              text-align: center;
              margin-top: ${paperSize === '58mm' ? '8px' : '15px'};
              border-top: 1px dashed #000;
              padding-top: ${paperSize === '58mm' ? '5px' : '10px'};
            }
            .barcode-img {
              max-width: 100%;
              height: auto;
              transform: ${paperSize === '58mm' ? 'scale(0.7)' : 'scale(1)'};
            }
            .footer-text {
              text-align: center;
              margin-top: ${paperSize === '58mm' ? '5px' : '10px'};
              font-size: ${paperSize === '58mm' ? '7px' : paperSize === 'A4' || paperSize === 'carta' ? '12px' : '9px'};
              font-style: italic;
            }
          </style>
        </head>
        <body>
          <div class="invoice-container">
            <div class="header-section" style="border-bottom: 1px solid #1a1a1a; padding-bottom: 5px; margin-bottom: 5px; text-align: center;">
              ${logoDataUrl ? `<img src="${logoDataUrl}" alt="Logo" class="logo-img" style="margin: 0 auto -8px auto; display: block;" />` : ''}
              <div class="company-name" style="margin: 0; padding: 0; color: #1a1a1a; font-size: 22px; font-weight: 800; text-transform: uppercase; line-height: 1.0;">${companyInfo.name || 'MI EMPRESA'}</div>
              <div class="company-info" style="color: #4a5568; font-size: 11px; line-height: 1.2;">
                ${companyInfo.rnc ? `<div><strong>RNC:</strong> ${companyInfo.rnc}</div>` : ''}
                ${companyInfo.phone ? `<div><strong>Tel:</strong> ${companyInfo.phone}</div>` : ''}
                ${companyInfo.address ? `<div>${companyInfo.address}</div>` : ''}
              </div>
            </div>
            
            <div class="invoice-header" style="background: #fff; border: 2px solid #000; border-radius: 4px; padding: 10px; margin: 10px 0;">
              <div style="font-weight: 900; font-size: 22px; color: #000; line-height: 1.1;">${isElectronic ? 'e-CF' : 'NCF'}: ${invoiceNum}</div>
              <div style="font-size: 11px; margin-top: 6px; color: #333; border-top: 1px dashed #ccc; padding-top: 4px;">
                <strong>FECHA:</strong> ${new Date().toLocaleDateString('es-DO')} | <strong>HORA:</strong> ${new Date().toLocaleTimeString('es-DO')}
              </div>
              <div style="font-size: 11px; color: #333;"><strong>PAGO:</strong> ${translatePaymentMethod(saleData.paymentMethod).toUpperCase()}</div>
              ${saleData.profile?.full_name ? `<div style="font-size: 11px; color: #333; margin-top: 4px;"><strong>LE ATENDIÓ:</strong> ${saleData.profile.full_name.toUpperCase()}</div>` : ''}
            </div>
            
            <div style="margin-bottom: 12px; font-size: 11px;">
              ${saleData.customer ? `
                <div><strong>CLIENTE:</strong> ${saleData.customer.name}</div>
                ${saleData.customer.rnc ? `<div><strong>RNC/CÉDULA:</strong> ${saleData.customer.rnc}</div>` : ''}
              ` : ''}
              <div><strong>MÉTODO DE PAGO:</strong> ${translatePaymentMethod(saleData.paymentMethod).toUpperCase()}</div>
              ${saleData.customerDebt ? `
                <div style="margin-top: 8px; padding: 5px; background: #fff3cd; border: 1px solid #ffc107; border-radius: 3px;">
                  ${saleData.previousDebt && saleData.previousDebt > 0 ? `
                  <div style="display: flex; justify-content: space-between; font-size: 10px; color: #856404; margin-bottom: 2px;">
                    <span>Balance Anterior:</span>
                    <span>$${(saleData.previousDebt || 0).toFixed(2)}</span>
                  </div>
                  ` : ''}
                  <div style="display: flex; justify-content: space-between; font-weight: bold; color: #856404; border-top: 1px dashed #d6a306; padding-top: 2px;">
                    <span>DEUDA TOTAL:</span>
                    <span>$${(saleData.customerDebt || 0).toFixed(2)}</span>
                  </div>
                  ${saleData.pendingInvoicesCount ? `
                  <div style="color: #856404; font-size: 9px; margin-top: 2px; text-align: right;">
                    (${saleData.pendingInvoicesCount} Facturas Pendientes)
                  </div>
                  ` : ''}
                </div>
              ` : ''}
            </div>
            
            <div style="border: 1px solid #000; margin: 12px 0;">
              <div style="display: flex; background: #f0f0f0; font-weight: bold; font-size: 10px; border-bottom: 1px solid #000; padding: 5px;">
                <span style="flex: 3;">PRODUCTO</span>
                <span style="flex: 1; text-align: center;">CANT</span>
                <span style="flex: 1; text-align: right;">PRECIO</span>
                <span style="flex: 1; text-align: right;">TOTAL</span>
              </div>
              ${saleData.items.map(item => `
                <div style="display: flex; font-size: 10px; padding: 3px 5px; border-bottom: 1px dotted #ccc;">
                  <span style="flex: 3; overflow: hidden; text-overflow: ellipsis;">${item.name}</span>
                  <span style="flex: 1; text-align: center;">${item.quantity}</span>
                  <span style="flex: 1; text-align: right;">$${(item.price || 0).toFixed(2)}</span>
                  <span style="flex: 1; text-align: right; font-weight: bold;">$${((item.price || 0) * (item.quantity || 0)).toFixed(2)}</span>
                </div>
              `).join('')}
            </div>
            
            <div style="text-align: right; font-size: 14px; margin: 15px 0; border-top: 2px solid #000; padding-top: 10px;">
              ${taxAmount > 0.005 ? `
                <div style="font-size: 12px; margin-bottom: 2px;">
                  <strong>SUBTOTAL:</strong> $${(subtotalAmount || 0).toFixed(2)}
                </div>
                <div style="font-size: 12px; margin-bottom: 8px;">
                  <strong>ITBIS:</strong> $${(taxAmount || 0).toFixed(2)}
                </div>
                ${legalTipAmount > 0 ? `
                  <div style="font-size: 12px; margin-bottom: 8px;">
                    <strong>10% DE LEY:</strong> $${legalTipAmount.toFixed(2)}
                  </div>
                ` : ''}
              ` : ''}
              <div style="font-size: 16px; font-weight: bold; margin-bottom: 5px; border-top: 1px solid #ddd; padding-top: 5px;">
                TOTAL: $${(saleData.total || 0).toFixed(2)}
              </div>
              ${saleData.change ? `<div style="font-size: 12px;">CAMBIO: $${(saleData.change || 0).toFixed(2)}</div>` : ''}
            </div>
            
            ${barcodeDataUrl ? `
              <div class="barcode-section">
                <img src="${barcodeDataUrl}" alt="Código de barras" class="barcode-img" />
              </div>
            ` : ''}
            
            <div style="text-align: center; margin-top: 15px; font-size: 11px;">
              <div style="font-weight: bold;">¡GRACIAS POR SU COMPRA!</div>
              <div style="margin-top: 3px;">CONSERVE SU RECIBO</div>
            </div>
          </div>
        </body>
      </html >
  `;
  };

  // Datos compartidos de la factura/empresa — usados tanto por la plantilla
  // HTML (impresión navegador / PDF) como por el ticket nativo Bluetooth,
  // para no recalcularlos dos veces.
  const buildInvoiceAndCompanyData = () => {
    const items = saleData.items || [];
    const defaultTaxRate = parseFloat(storeSettings?.default_tax_rate?.toString() || '18');

    let taxAmount = 0;
    let taxRate = 0;

    if (saleData.tax_total !== undefined && saleData.tax_total !== null) {
      taxAmount = Number(saleData.tax_total) || 0;
    } else if ((saleData as any).tax !== undefined && (saleData as any).tax !== null) {
      taxAmount = Number((saleData as any).tax) || 0;
    } else if (items.length > 0) {
      const anyItemHasTaxDefined = items.some(
        it => it.tax_amount !== undefined || it.tax !== undefined || it.tax_percentage !== undefined
      );
      if (anyItemHasTaxDefined) {
        taxAmount = items.reduce((sum, it) => {
          if (it.tax_amount !== undefined && it.tax_amount !== null) {
            return sum + (Number(it.tax_amount) || 0);
          }
          const itemTaxRate = Number(it.tax_percentage) ? Number(it.tax_percentage) / 100 : (Number(it.tax) || 0);
          const itemGross = (Number(it.quantity) || 1) * (Number(it.price ?? it.unit_price) || 0);
          return sum + (itemGross * itemTaxRate);
        }, 0);
      } else {
        taxAmount = (saleData.total || 0) - ((saleData.total || 0) / (1 + defaultTaxRate / 100));
      }
    }

    if (taxAmount > 0.005) {
      if ((saleData as any).taxRate !== undefined && Number((saleData as any).taxRate) > 0) {
        taxRate = Number((saleData as any).taxRate);
      } else if ((saleData as any).tax_rate !== undefined && Number((saleData as any).tax_rate) > 0) {
        taxRate = Number((saleData as any).tax_rate);
      } else {
        taxRate = defaultTaxRate;
      }
    } else {
      taxAmount = 0;
      taxRate = 0;
    }

    const subtotalAmount = saleData.subtotal !== undefined && saleData.subtotal !== null && taxAmount === 0
      ? Number(saleData.subtotal)
      : ((saleData.total || 0) - taxAmount);

    const tipItem = items.find((it: any) => it.id === 'legal-tip-10' || it.name?.includes('10% de Ley'));
    let legalTipAmount = Number((saleData as any).totals?.legalTip || (saleData as any).legalTip || 0);
    if (!legalTipAmount && tipItem) {
      legalTipAmount = Number(tipItem.price || tipItem.total || 0);
    }
    if (!legalTipAmount && saleData.total) {
      const discount = Number(saleData.discount_total || (saleData as any).discount || 0);
      const expectedTip = Math.round((subtotalAmount - discount) * 0.10 * 100) / 100;
      const diff = Math.round(((Number(saleData.total) || 0) - (subtotalAmount - discount + taxAmount)) * 100) / 100;
      if (diff > 0 && Math.abs(diff - expectedTip) <= 0.05) {
        legalTipAmount = diff;
      }
    }

    // Generate barcode if needed
    const barcodeDataUrl = printSettings.showBarcode ? generateBarcode(invoiceNumber) : undefined;

    const companyData = {
      name: dbCompanyInfo.name || (storeSettings as any)?.store_name || 'Mi Empresa',
      logo: dbCompanyInfo.logo || (storeSettings as any)?.logo_url || (storeSettings as any)?.logo || '',
      logoSize: Math.max(dbCompanyInfo.logoInvoiceSize || dbCompanyInfo.logoSize || 100, 95),
      rnc: dbCompanyInfo.rnc || (storeSettings as any)?.rnc || '',
      phone: dbCompanyInfo.phone || (storeSettings as any)?.phone || '',
      address: dbCompanyInfo.address || (storeSettings as any)?.address || '',
      email: dbCompanyInfo.email || (storeSettings as any)?.email || '',
      pageMargin: printSettings.pageMargin || '0mm',
      containerPadding: printSettings.containerPadding || '4px',
      logoMarginBottom: printSettings.logoMarginBottom || '6px',
      fontSize: printSettings.fontSize,
      paperSize: effectivePaperSize,
    };

    const invoiceData = {
      invoiceNumber: invoiceNumber,
      invoicePrefix: storeSettings?.invoice_prefix || 'FAC-',
      date: (saleData as any)?.created_at ? new Date((saleData as any).created_at) : new Date(),
      items: items.map(item => ({
        name: item.name || item.product_name || item.description || item.product?.name || 'Servicio / Concepto',
        quantity: Number(item.quantity) || 1,
        price: Number(item.price ?? item.unit_price ?? 0),
        total: Number(item.total ?? ((item.quantity || 1) * (item.price ?? item.unit_price ?? 0))),
        comment: item.comment || item.description,
      })),
      subtotal: subtotalAmount,
      tax: taxAmount,
      taxRate: taxRate,
      legalTip: legalTipAmount,
      total: saleData.total,
      currency: (saleData as any)?.currency || storeSettings?.currency || 'DOP',
      paymentTerms: storeSettings?.payment_terms?.toString(),
      footerText: storeSettings?.invoice_footer_text,
      showBarcode: isElectronic ? false : (printSettings.showBarcode || false),
      barcodeDataUrl: barcodeDataUrl,
      loyaltyPointsEarned: saleData.loyaltyPointsEarned,
      loyaltyPoints: saleData.loyaltyPoints,
      customerName: saleData.customer?.name,
      customerRnc: saleData.customer?.rnc,
      customerPhone: saleData.customer?.phone,
      customerAddress: saleData.customer?.address,
      cashierName: (saleData as any).cashier_name || (saleData as any).profile?.full_name || (saleData as any).user?.full_name,
      paymentMethod: translatePaymentMethod((saleData as any).paymentMethod || (saleData as any).payment_method || 'Efectivo'),
      amountPaid: (saleData as any).cashReceived || (saleData as any).cash_received || (saleData as any).amountPaid || saleData.total,
      change: (saleData as any).change || 0,
      isElectronic: isElectronic,
      isQuotation: isQuote,
      encf: saleData.encf || (isElectronic ? invoiceNumber : undefined),
      securityCode: securityCode,
      signatureDate: signatureDate,
      qrCodeUrl: saleData.qrcode_url,
      paymentStatus: (saleData as any).payment_status || (saleData as any).paymentStatus || ((saleData as any).paymentMethod === 'credit' ? 'pending' : 'paid'),
      isPendingPayment: (saleData as any).is_pending_payment ?? ((saleData as any).payment_status === 'pending' || (saleData as any).paymentMethod === 'credit'),
      bankAccounts: (storeSettings?.bank_accounts ||
        (Array.isArray((storeSettings as any)?.payment_methods)
          ? (storeSettings as any)?.payment_methods.find((m: any) => m.id === 'transfer' || m.id === 'bank')?.bank_accounts
          : []) || []),
    };

    return { companyData, invoiceData };
  };

  // NEW: Function to generate clean, black & white invoice using Settings preview design
  const generateCleanInvoiceHTMLWrapper = () => {
    const { companyData, invoiceData } = buildInvoiceAndCompanyData();
    return generateCleanInvoiceHTML(companyData, invoiceData);
  };



  const handlePrintDirect = async () => {
    // En Android, imprimir directo a la impresora térmica Bluetooth
    // conectada al dispositivo (ver src/utils/bluetoothPrinter.ts).
    if (isAndroidNative()) {
      await handleBluetoothPrint();
      return;
    }

    // Web/Electron: se mantiene el flujo existente de impresión del
    // navegador. The browser will remember the last selected printer.
    onClose();

    // Brief delay to ensure dialog closes smoothly
    await new Promise(resolve => setTimeout(resolve, 100));

    try {
      // Import print utilities
      const { handlePrint, injectPrintStyles, markContentAsPrintable } = await import('@/utils/printHandler');

      // Ensure print styles are injected
      injectPrintStyles();

      // Generate the invoice content
      const htmlContent = generateCleanInvoiceHTMLWrapper();

      // Create a temporary container for printing
      let printContainer = document.getElementById('temp-print-container');
      if (!printContainer) {
        printContainer = document.createElement('div');
        printContainer.id = 'temp-print-container';
        document.body.appendChild(printContainer);
      }

      // Inject the HTML content
      printContainer.innerHTML = htmlContent;

      // Mark as printable (this is critical - hides everything else)
      markContentAsPrintable('temp-print-container');

      // Small delay to ensure content is rendered
      await new Promise(resolve => setTimeout(resolve, 50));

      // Determine format from effective paper size
      let format: '80mm' | '58mm' | 'A4' = '80mm';
      if (effectivePaperSize === '58mm') {
        format = '58mm';
      } else if (effectivePaperSize === 'A4' || effectivePaperSize === 'carta') {
        format = 'A4';
      }

      // Use handlePrint which properly hides all content except .printable-content
      await handlePrint(format, invoiceNumber);

      // Clean up after print
      setTimeout(() => {
        if (printContainer && printContainer.parentNode) {
          printContainer.parentNode.removeChild(printContainer);
        }
      }, 1000);

    } catch (error) {
      console.error('Error preparing print:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "No se pudo preparar la impresión. Intenta de nuevo.",
      });
    }
  };

  const generateProfessionalPDF = async (companyInfo: any) => {
    const doc = new jsPDF({
      orientation: 'p',
      unit: 'mm',
      format: (effectivePaperSize === 'carta' || isServicesMode) ? 'letter' : 'a4'
    });

    const translatePaymentMethod = (method?: string) => {
    const raw = (method || '').trim().toLowerCase();
    const map: Record<string, string> = {
      cash: 'Efectivo',
      efectivo: 'Efectivo',
      card: 'Tarjeta',
      tarjeta: 'Tarjeta',
      transfer: 'Transferencia',
      transferencia: 'Transferencia',
      credit: 'Crédito',
      credito: 'Crédito',
      crédito: 'Crédito',
      check: 'Cheque',
      cheque: 'Cheque',
      split: 'Pago Mixto',
      mixto: 'Pago Mixto',
      pending: 'Pendiente',
      pendiente: 'Pendiente',
    };
    return map[raw] || method || 'Efectivo';
  };

  const signatureDate = saleData.fecha_firma || new Date().toISOString();

    // --- 1. Top Header Area (Company Identity) ---
    if (companyInfo.logo) {
      try {
        const imgProps = doc.getImageProperties(companyInfo.logo);
        const maxWidth = 35;
        const maxHeight = 25;
        const ratio = imgProps.width / imgProps.height;

        let imgW = maxWidth;
        let imgH = maxWidth / ratio;

        if (imgH > maxHeight) {
          imgH = maxHeight;
          imgW = maxHeight * ratio;
        }

        const xPos = 15;
        const yPos = 10;
        doc.addImage(companyInfo.logo, 'PNG', xPos, yPos, imgW, imgH, undefined, 'FAST');
      } catch (e) {
        console.warn("Could not add logo to PDF:", e);
        doc.addImage(companyInfo.logo, 'PNG', 15, 10, 35, 25, undefined, 'FAST');
      }
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    doc.setTextColor(40, 40, 40);
    doc.text(String(companyInfo.name || 'MI EMPRESA'), 195, 25, { align: 'right' });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    let headerY = 32;
    if (companyInfo.rnc) {
      doc.text(`RNC: ${companyInfo.rnc}`, 195, headerY, { align: 'right' });
      headerY += 5;
    }
    if (companyInfo.phone) {
      doc.text(`Tel: ${companyInfo.phone}`, 195, headerY, { align: 'right' });
      headerY += 5;
    }
    if (companyInfo.address) {
      const addrLines = doc.splitTextToSize(String(companyInfo.address), 80);
      doc.text(addrLines, 195, headerY, { align: 'right' });
      headerY += (addrLines.length * 5);
    }

    // --- 2. Invoice Meta Info Box ---
    const customerStartY = 95;
    const tableStartY = 120;
    const boxHeight = 22;

    doc.setDrawColor(220, 220, 220);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(15, 65, 180, boxHeight, 2, 2, 'FD');

    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.setTextColor(26, 32, 44);
    doc.text(`${isElectronic ? 'e-CF' : 'NCF'}: ${invoiceNumber} `, 20, 80);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(113, 128, 150);
    doc.text(`FECHA: ${new Date().toLocaleDateString('es-DO')} ${new Date().toLocaleTimeString('es-DO')} `, 130, 75);
    doc.text(`PAGO: ${translatePaymentMethod(saleData.paymentMethod).toUpperCase()} `, 130, 81);

    // --- 3. Customer Section ---
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(40, 40, 40);
    doc.text('INFORMACIÓN DEL CLIENTE:', 15, customerStartY);
    doc.setDrawColor(200, 200, 200);
    doc.line(15, customerStartY + 2, 195, customerStartY + 2);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(saleData.customer ? String(saleData.customer.name) : 'CLIENTE FINAL / VENTA AL CONTADO', 15, customerStartY + 10);

    if (saleData.customer?.rnc) {
      // Mask RNC: show only last 4 digits for privacy (e.g. ****6656)
      const rnc = String(saleData.customer.rnc);
      const maskedRnc = rnc.length > 4
        ? '*'.repeat(rnc.length - 4) + rnc.slice(-4)
        : rnc;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`RNC / Cédula: ${maskedRnc} `, 15, customerStartY + 15);
    }

    if (saleData.customerDebt) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(180, 83, 9); // Amber/Yellowish

      let yOffset = customerStartY + 10;

      if (saleData.previousDebt && saleData.previousDebt > 0) {
        doc.setFontSize(9);
        doc.setFont("helvetica", "normal");
        doc.text(`Balance Ant.: ${(saleData.previousDebt || 0).toFixed(2)}`, 110, yOffset);
        yOffset += 5;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(`DEUDA TOTAL: ${(saleData.customerDebt || 0).toFixed(2)}`, 110, yOffset);

      if (saleData.pendingInvoicesCount) {
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.text(`(${saleData.pendingInvoicesCount} Facturas Pends.)`, 110, yOffset + 4);
      }
      doc.setTextColor(40, 40, 40); // Reset color
    }

    // --- 4. Products Table ---
    const tableData = (saleData.items || []).map((item: any) => {
      let description = String(item.name || item.product_name || item.description || item.product?.name || 'Servicio / Concepto');
      if (item.comment && item.comment !== description) {
        description += `\n(Nota: ${item.comment})`;
      }
      const qty = Number(item.quantity || 1);
      const unitPrice = Number(item.price ?? item.unit_price ?? 0);
      const total = Number(item.total ?? (qty * unitPrice));
      return [
        description,
        qty,
        `$${unitPrice.toLocaleString('en-US', { minimumFractionDigits: 2 })} `,
        `$${total.toLocaleString('en-US', { minimumFractionDigits: 2 })} `
      ];
    });

    autoTable(doc, {
      head: [['Descripción del Producto/Servicio', 'Cantidad', 'Precio Unitario', 'Valor Total']],
      body: tableData,
      startY: tableStartY,
      theme: 'striped',
      headStyles: { fillColor: [26, 32, 44], textColor: 255, fontSize: 10, fontStyle: 'bold', halign: 'center' },
      styles: { fontSize: 10, cellPadding: 4, textColor: [50, 50, 50] },
      columnStyles: { 0: { cellWidth: 'auto' }, 1: { halign: 'center', cellWidth: 25 }, 2: { halign: 'right', cellWidth: 35 }, 3: { halign: 'right', cellWidth: 35 } }
    });

    // --- 5. Summary Section ---
    const finalY = (doc as any).lastAutoTable?.finalY + 10;
    const summaryLeft = 130;

    // Bank Accounts info box on the left side of summary
    const pdfBankAccounts = storeSettings?.bank_accounts ||
      (Array.isArray((storeSettings as any)?.payment_methods)
        ? (storeSettings as any)?.payment_methods.find((m: any) => m.id === 'transfer' || m.id === 'bank')?.bank_accounts
        : []) || [];

    const pmPdfText = (saleData.paymentMethod || (saleData as any).payment_method || '').toLowerCase();
    const isTransferPdf = pmPdfText.includes('transfer') || pmPdfText.includes('banco') || translatePaymentMethod(saleData.paymentMethod) === 'Transferencia';
    const shouldShowPdfBankAccounts = Boolean(
      pdfBankAccounts && 
      pdfBankAccounts.length > 0 && 
      (isQuote || isTransferPdf)
    );

    if (shouldShowPdfBankAccounts) {
      let bankY = finalY;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(26, 32, 44);
      doc.text("DATOS PARA TRANSFERENCIAS:", 15, bankY);
      bankY += 4.5;

      pdfBankAccounts.slice(0, 3).forEach((acc: any) => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(15, 23, 42);
        doc.text(`${acc.bank_name}${acc.alias ? ` (${acc.alias})` : ''}`, 15, bankY);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);
        doc.text(`No: ${acc.account_number}${acc.account_type ? ` (${acc.account_type})` : ''}${acc.holder_name ? ` • ${acc.holder_name}` : ''}`, 15, bankY + 3.5);
        bankY += 8;
      });
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);

    doc.text('Subtotal:', summaryLeft, finalY);
    doc.text(`$${(Number(saleData.total || 0) / 1.18).toLocaleString('en-US', { minimumFractionDigits: 2 })} `, 195, finalY, { align: 'right' });

    doc.text('ITBIS (18%):', summaryLeft, finalY + 7);
    doc.text(`$${(Number(saleData.total || 0) - (Number(saleData.total || 0) / 1.18)).toLocaleString('en-US', { minimumFractionDigits: 2 })} `, 195, finalY + 7, { align: 'right' });

    doc.setDrawColor(200, 200, 200);
    doc.line(summaryLeft, finalY + 10, 195, finalY + 10);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(0, 0, 0);
    doc.text('TOTAL DOP:', summaryLeft, finalY + 18);
    doc.text(`$${Number(saleData.total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} `, 195, finalY + 18, { align: 'right' });

    // --- 5b. Loyalty Points Block (only if customer has points) ---
    if (saleData.customer && (saleData.loyaltyPointsEarned !== undefined || saleData.loyaltyPoints !== undefined)) {
      const hasQrCode = isElectronic && !isInternalInvoice && saleData.qrcode_url;
      const bottomOfSummaryAndQR = finalY + (hasQrCode ? 38 : (saleData.change && saleData.change > 0 ? 28 : 22));
      const loyaltyY = bottomOfSummaryAndQR + 6;

      doc.setDrawColor(220, 180, 0);
      doc.setFillColor(255, 249, 220);
      doc.roundedRect(15, loyaltyY, 180, saleData.loyaltyPointsEarned && saleData.loyaltyPoints !== undefined ? 16 : 10, 2, 2, 'FD');

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(130, 100, 0);
      doc.text('★ PUNTOS DE LEALTAD', 20, loyaltyY + 6);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      const pointsText: string[] = [];
      if (saleData.loyaltyPointsEarned !== undefined && saleData.loyaltyPointsEarned > 0) {
        pointsText.push(`Ganados: +${saleData.loyaltyPointsEarned} pts`);
      }
      if (saleData.loyaltyPoints !== undefined) {
        pointsText.push(`Saldo: ${saleData.loyaltyPoints} pts`);
      }
      if (pointsText.length > 0) {
        doc.text(pointsText.join('   |   '), 20, loyaltyY + 13);
      }
      doc.setTextColor(40, 40, 40);
    }

    // --- 6. Footer ---
    const pageHeight = doc.internal.pageSize.height;
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    // Move footer text up slightly to avoid collision with bottom watermark
    doc.text('Esta factura electrónica es un comprobante fiscal válido según las regulaciones locales.', 105, pageHeight - 20, { align: 'center' });
    doc.text('¡Gracias por su preferencia!', 105, pageHeight - 15, { align: 'center' });

    // --- 7. Cobro App Watermark (All Pages) ---
    try {
      // Load app logo
      const logoImg = new Image();
      logoImg.src = appLogo;
      await new Promise((resolve) => {
        logoImg.onload = resolve;
        logoImg.onerror = resolve; // Continue even if fails
        if (logoImg.complete) resolve(null);
      });

      const pageCount = doc.internal.getNumberOfPages();
      const pageWidth = doc.internal.pageSize.width; // A4 is 210mm usually

      const logoSize = 12; // Reduced size slightly
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16); // Reduced font size slightly
      const text = "COBRO";
      const textWidth = doc.getTextWidth(text);

      // Center the combination of Logo + Text
      const spacing = 3;
      const totalWidth = logoSize + spacing + textWidth;
      const startX = (pageWidth - totalWidth) / 2;
      const watermarkY = pageHeight - 8; // Keep at bottom

      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.addImage(logoImg, 'PNG', startX, watermarkY - 5, logoSize, logoSize, undefined, 'FAST');
        doc.setTextColor(150, 150, 150); // Light gray
        doc.text(text, startX + logoSize + spacing, watermarkY + 2); // Align text vertically with logo
      }
    } catch (e) {
      console.warn("Could not add app watermark:", e);
      // Fallback text only if image fails
      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(16);
        doc.setTextColor(150, 150, 150);
        doc.text("COBRO", doc.internal.pageSize.width / 2, doc.internal.pageSize.height - 8, { align: 'center' });
      }
    }

    // Add QR Code if electronic
    if (isElectronic && !isInternalInvoice && saleData.qrcode_url) {
      try {
        const qrImg = new Image();
        qrImg.crossOrigin = "anonymous";
        qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=1&data=${encodeURIComponent(saleData.qrcode_url)}`;
        await new Promise((resolve) => {
          qrImg.onload = resolve;
          qrImg.onerror = resolve;
        });
        if (qrImg.complete) {
          doc.addImage(qrImg, 'PNG', 15, finalY + 2, 34, 34);
          doc.setFontSize(7);
          doc.setFont("helvetica", "italic");
          doc.text("Comprobante Autorizado por la DGII", 15, finalY + 36);

          // Print Security Code and Signature Date next to the QR Code at the bottom of the page
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8);
          doc.setTextColor(50, 50, 50);
          
          let textY = finalY + 8;
          if (securityCode) {
            doc.text(`Cód. Seguridad: ${securityCode}`, 50, textY);
            textY += 5;
          }
          if (signatureDate) {
            doc.text(`Fecha Firma Digital: ${formatDateTimeLocaleSafe(signatureDate, 'es-DO')}`, 50, textY);
          }
        }
      } catch (qrErr) {
        console.warn("Could not add QR to PDF:", qrErr);
      }
    }

    return doc;
  };

  const handleGeneratePDF = async () => {
    if (isPdfGenerating) return;
    setIsPdfGenerating(true);
    try {
      const paperName = (effectivePaperSize === 'carta' || effectivePaperSize === 'letter')
        ? 'Carta'
        : (effectivePaperSize === 'A4' ? 'A4' : effectivePaperSize);

      toast({
        title: `Generando Factura (${paperName})`,
        description: "Creando PDF idéntico al formato de impresión...",
      });

      // Generar el mismo HTML exacto que se usa para imprimir
      const htmlContent = generateCleanInvoiceHTMLWrapper();
      const doc = await generateCleanInvoicePDF(htmlContent, effectivePaperSize);

      // Guardar PDF directamente con el nombre de la factura
      const fileName = `${invoiceNumber || 'Factura'}.pdf`;
      doc.save(fileName);

      toast({
        title: "Factura Descargada",
        description: `La factura ${invoiceNumber} se ha descargado correctamente en formato ${paperName}.`,
      });
    } catch (error: any) {
      console.error('CRITICAL Error generating PDF:', error);
      toast({
        variant: "destructive",
        title: "Error al generar PDF",
        description: `No se pudo generar el PDF: ${error.message || "Error desconocido"}`,
      });
    } finally {
      setIsPdfGenerating(false);
    }
  };

  const handleSendEmail = async () => {
    if (!emailAddress) {
      toast({
        variant: "destructive",
        title: "Email requerido",
        description: "Por favor ingrese una dirección de email.",
      });
      return;
    }

    setIsEmailLoading(true);
    toast({
      title: "Generando factura para envío",
      description: "Preparando el PDF oficial con el formato de impresión...",
    });

    try {
      const companyInfo = dbCompanyInfo;

      // 1. Generar el PDF y el HTML idénticos al formato de impresión y descarga
      const htmlContent = generateCleanInvoiceHTMLWrapper();
      const doc = await generateCleanInvoicePDF(htmlContent, effectivePaperSize);
      const pdfBlob = doc.output('blob');

      // 2. Convert Blob to base64 using Promise
      const base64data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(pdfBlob);
        reader.onloadend = () => {
          const base64 = reader.result?.toString().split(',')[1];
          if (base64) resolve(base64);
          else reject(new Error("No se pudo generar el contenido del PDF."));
        };
        reader.onerror = () => reject(new Error("Error leyendo el archivo PDF."));
      });

      // 3. Generate barcode for reference
      const barcodeDataUrl = generateBarcode(invoiceNumber);

      const companyInfoMerged = {
        ...companyInfo,
        name: companyInfo?.name || (storeSettings as any)?.store_name || 'Mi Empresa',
        logo: companyInfo?.logo || (storeSettings as any)?.logo_url || (storeSettings as any)?.logo || '',
        rnc: companyInfo?.rnc || (storeSettings as any)?.rnc || '',
        phone: companyInfo?.phone || (storeSettings as any)?.phone || '',
        address: companyInfo?.address || (storeSettings as any)?.address || '',
        email: companyInfo?.email || (storeSettings as any)?.email || '',
      };

      // 4. Send to Edge Function with invoiceHtml and pdfBase64 so email body and attachment match 100%
      const response = await fetch('https://hkzgxdmnvyoviwketxva.supabase.co/functions/v1/send-invoice-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: emailAddress,
          saleData: {
            ...saleData,
            invoiceNumber,
            companyInfo: companyInfoMerged
          },
          barcodeDataUrl,
          pdfBase64: base64data,
          invoiceHtml: htmlContent,
          emailGreeting: storeSettings?.email_greeting || '¡Hola!',
          emailMessage: storeSettings?.email_message || 'Le agradecemos sinceramente por elegirnos y por la confianza depositada en nosotros. Valoramos enormemente su preferencia y estamos comprometidos con brindarle siempre la mejor calidad y servicio.'
        }),
      });

      const result = await response.json();

      if (result.success) {
        toast({
          title: "Email enviado",
          description: `La factura profesional ${invoiceNumber} se ha enviado a ${emailAddress} con el PDF adjunto.`,
        });
        setEmailAddress('');
        setShowEmailInput(false);
      } else {
        toast({
          variant: "destructive",
          title: "Error",
          description: result.error || 'Error enviando email',
        });
      }
    } catch (error: any) {
      console.error('Error sending email:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "No se pudo enviar el email. Inténtelo de nuevo.",
      });
    } finally {
      setIsEmailLoading(false);
    }
  };

  // Imprime a la impresora térmica Bluetooth conectada al dispositivo,
  // usando el plugin nativo (ver src/utils/bluetoothPrinter.ts). Solo se usa
  // en Android — llamado desde handlePrintDirect.
  const handleBluetoothPrint = async () => {
    setPrintStatus('printing');
    try {
      const status = await getPrinterStatus();
      if (!status.address) {
        toast({
          title: "Sin impresora configurada",
          description: "Ve a Ajustes → Impresora Térmica para emparejar una impresora Bluetooth.",
          variant: "destructive",
        });
        setPrintStatus('error');
        return;
      }

      const { companyData, invoiceData } = buildInvoiceAndCompanyData();
      const paperWidthMm = thermalPaperWidthMm(companyData.paperSize);
      if (!paperWidthMm) {
        // A4/Carta no es un formato de impresora térmica Bluetooth.
        toast({
          title: "Formato no compatible con impresora térmica",
          description: "El tamaño de papel configurado (A4/Carta) no aplica a Bluetooth. Usa 'Generar PDF' para ese formato.",
          variant: "destructive",
        });
        setPrintStatus('error');
        return;
      }

      toast({
        title: "Imprimiendo...",
        description: `Enviando factura a ${status.printerName || 'la impresora térmica'}`,
      });

      const ticket = buildTicketFromInvoice(companyData, invoiceData, paperWidthMm);

      // Ticket de TEXTO nativo ESC/POS (no imagen completa) — a 58mm la
      // impresora tiene muy poca resolución real (~168 DPI) y cualquier
      // texto renderizado como bitmap sale borroso al convertirlo a
      // blanco/negro, aunque se ajusten tamaños/dithering; se probó a
      // fondo y el resultado nunca igualó la nitidez de la fuente propia
      // de la impresora. El texto nativo, en cambio, es nítido a
      // cualquier resolución y es el que ya estaba afinado para no
      // desperdiciar papel. Los recuadros con bordes reales de la vista
      // previa web quedan fuera de este camino (se simulan con líneas
      // "=" y "-"); el logo sí sigue siendo una imagen, que es la única
      // parte que consistentemente salió bien.
      if (companyData.logo) {
        const logoBase64 = await fetchImageAsBase64(companyData.logo);
        if (logoBase64) {
          ticket.logoBase64 = logoBase64;
        }
      }

      await printBluetoothTicket(ticket);

      toast({
        title: "Impresión exitosa",
        description: "La factura se envió a la impresora térmica",
      });
      setPrintStatus('success');
      onClose();
    } catch (error: any) {
      console.error('Error printing to Bluetooth thermal printer:', error);
      toast({
        title: "Error al imprimir",
        description: error.message || "No se pudo conectar con la impresora térmica",
        variant: "destructive",
      });
      setPrintStatus('error');
    }
  };

  return (
    <>
      <Dialog open={isOpen && !!saleData} onOpenChange={onClose}>
        <DialogContent 
          centerVertically
          className="w-[calc(100%-1.5rem)] sm:w-full max-w-[460px] p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-border/80 dark:border-white/10 shadow-2xl bg-card"
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogHeader className="space-y-1 pb-1.5 pr-8 sm:pr-9 text-left">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-full bg-emerald-500/15 border border-emerald-500/25 shrink-0">
                <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              </div>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                  {isQuote ? '¡Cotización generada!' : '¡Venta procesada exitosamente!'}
                </DialogTitle>
                <DialogDescription className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Total: ${(saleData?.total || 0).toFixed(2)}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {/* Cambio destacado */}
          {saleData?.change !== undefined && saleData.change > 0 && !isQuote && (
            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-center my-0.5">
              <p className="text-xs text-muted-foreground font-medium mb-0.5">Cambio a entregar</p>
              <p className="text-3xl font-black text-emerald-500">
                ${(saleData?.change || 0).toFixed(2)}
              </p>
            </div>
          )}

          <div className="space-y-2">
            {/* Invoice Info Card */}
            <Card className="bg-gradient-to-br from-primary/5 to-primary/10 border-primary/20 p-2.5 rounded-xl shadow-xs">
              <div className="text-center">
                <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">{isQuote ? 'Cotización' : `Factura ${displayInvoiceType}`}</p>
                <p className="text-lg sm:text-xl font-bold font-mono tracking-wider text-foreground">
                  {invoiceNumber}
                </p>
              </div>
            </Card>

            {isElectronic && !isInternalInvoice && saleData.qrcode_url && (
              <Card className="p-3 flex flex-col items-center justify-center border-emerald-500/20 bg-emerald-500/5">
                <p className="text-[10px] font-black text-emerald-500 uppercase tracking-widest mb-1.5">Comprobante Fiscal Electrónico (e-CF)</p>
                <div className="bg-white p-1.5 rounded-lg border shadow-sm flex items-center justify-center w-36 h-36 mb-2">
                  <QRCodeSVG value={saleData.qrcode_url} size={132} level="M" />
                </div>
                <div className="text-[9px] text-left font-mono text-muted-foreground leading-relaxed w-full border-t pt-1.5 border-dashed border-emerald-500/20 max-w-[200px]">
                  {securityCode && <div><strong>Cód. Seguridad:</strong> {securityCode}</div>}
                  {signatureDate && (
                    <div>
                      <strong>Firma:</strong> {(() => {
                        try {
                          const d = new Date(signatureDate);
                          const day = String(d.getDate()).padStart(2, '0');
                          const month = String(d.getMonth() + 1).padStart(2, '0');
                          const year = d.getFullYear();
                          const hours = String(d.getHours()).padStart(2, '0');
                          const minutes = String(d.getMinutes()).padStart(2, '0');
                          const seconds = String(d.getSeconds()).padStart(2, '0');
                          return `${day}-${month}-${year} ${hours}:${minutes}:${seconds}`;
                        } catch (_) {
                          return signatureDate;
                        }
                      })()}
                    </div>
                  )}
                </div>
                <p className="text-[9px] text-muted-foreground mt-1.5 text-center font-semibold">Autorizado por la DGII</p>
              </Card>
            )}

            {isElectronic && !isInternalInvoice && !saleData.qrcode_url && (
              <Card className="p-3 flex flex-col items-center justify-center border-amber-500/20 bg-amber-500/5 text-center">
                <div className="flex items-center gap-2 text-amber-600 mb-1 font-semibold text-xs">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Obteniendo timbre digital de DGII...</span>
                </div>
                <p className="text-[10px] text-muted-foreground max-w-[240px] leading-relaxed">
                  El comprobante está siendo firmado electrónicamente con la DGII. El código QR aparecerá automáticamente al completarse la firma.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2 text-[10px] h-7 border-amber-500/30 text-amber-700 hover:bg-amber-500/10"
                  onClick={() => {
                    import('@/services/alanube/AlanubeService').then(({ AlanubeService }) => {
                      AlanubeService.emitirFacturaElectronica(propSaleData.id, false, propSaleData);
                    });
                  }}
                >
                  <RefreshCw className="w-3 h-3 mr-1" />
                  Consultar timbre ahora
                </Button>
              </Card>
            )}

            {/* Selector de formato de impresión */}
            <div className="space-y-1.5 p-2.5 rounded-xl border border-border/60 bg-muted/20">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground flex items-center gap-1.5">
                  <Printer className="h-3.5 w-3.5 text-primary" />
                  Formato de impresión:
                </span>
                <span className="font-bold text-xs text-primary">
                  {effectivePaperSize === '80mm' ? 'Recibo 80mm' :
                   effectivePaperSize === '58mm' ? 'Recibo 58mm' :
                   effectivePaperSize === 'A4' ? 'Hoja A4' : 'Hoja Carta'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => handlePaperSizeChange('80mm')}
                  className={cn(
                    "py-1.5 px-1.5 rounded-lg text-xs font-semibold transition-all flex flex-col items-center justify-center gap-0.5 border cursor-pointer",
                    effectivePaperSize === '80mm'
                      ? "bg-primary text-primary-foreground border-primary shadow-xs font-bold"
                      : "bg-background/80 text-muted-foreground border-border/60 hover:text-foreground hover:bg-accent/40"
                  )}
                >
                  <span className="leading-tight">Recibo 80mm</span>
                  <span className={cn(
                    "text-[9px] leading-tight font-normal",
                    effectivePaperSize === '80mm' ? "text-primary-foreground/85" : "text-muted-foreground/70"
                  )}>Térmico grande</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePaperSizeChange('58mm')}
                  className={cn(
                    "py-1.5 px-1.5 rounded-lg text-xs font-semibold transition-all flex flex-col items-center justify-center gap-0.5 border cursor-pointer",
                    effectivePaperSize === '58mm'
                      ? "bg-primary text-primary-foreground border-primary shadow-xs font-bold"
                      : "bg-background/80 text-muted-foreground border-border/60 hover:text-foreground hover:bg-accent/40"
                  )}
                >
                  <span className="leading-tight">Recibo 58mm</span>
                  <span className={cn(
                    "text-[9px] leading-tight font-normal",
                    effectivePaperSize === '58mm' ? "text-primary-foreground/85" : "text-muted-foreground/70"
                  )}>Térmico chico</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePaperSizeChange('carta')}
                  className={cn(
                    "py-1.5 px-1.5 rounded-lg text-xs font-semibold transition-all flex flex-col items-center justify-center gap-0.5 border cursor-pointer",
                    effectivePaperSize === 'carta' || effectivePaperSize === 'A4'
                      ? "bg-primary text-primary-foreground border-primary shadow-xs font-bold"
                      : "bg-background/80 text-muted-foreground border-border/60 hover:text-foreground hover:bg-accent/40"
                  )}
                >
                  <span className="leading-tight">Hoja Carta</span>
                  <span className={cn(
                    "text-[9px] leading-tight font-normal",
                    effectivePaperSize === 'carta' || effectivePaperSize === 'A4' ? "text-primary-foreground/85" : "text-muted-foreground/70"
                  )}>Completa / A4</span>
                </button>
              </div>
            </div>

            {/* Print Options */}
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                Seleccione cómo desea imprimir la factura:
              </p>

              <Card className="group hover:shadow-sm transition-all duration-200 hover:border-primary/50 cursor-pointer">
                <Button
                  onClick={handlePrintDirect}
                  className="w-full justify-start h-auto py-2 px-3 hover:bg-transparent"
                  variant="ghost"
                  disabled={printStatus === 'printing'}
                >
                  <div className="p-1.5 rounded-md bg-green-500/10 group-hover:bg-green-500/20 transition-colors shrink-0">
                    {printStatus === 'printing' ? (
                      <Loader2 className="h-4 w-4 text-green-500 animate-spin" />
                    ) : (
                      <Printer className="h-4 w-4 text-green-500" />
                    )}
                  </div>
                  <span className="ml-2 font-semibold text-sm">
                    {printStatus === 'printing'
                      ? 'Imprimiendo...'
                      : (effectivePaperSize === 'carta' || effectivePaperSize === 'A4')
                        ? 'Imprimir Factura (Formato Carta)'
                        : effectivePaperSize === '58mm'
                          ? (isAndroidNative() ? 'Imprimir en térmica (58mm)' : 'Imprimir Recibo (58mm)')
                          : (isAndroidNative() ? 'Imprimir en térmica (80mm)' : 'Imprimir Recibo (80mm)')}
                  </span>
                </Button>
              </Card>

              <Card className="group hover:shadow-sm transition-all duration-200 hover:border-primary/50 cursor-pointer">
                <Button
                  onClick={handleGeneratePDF}
                  className="w-full justify-start h-auto py-2 px-3 hover:bg-transparent"
                  variant="ghost"
                  disabled={isPdfGenerating}
                >
                  <div className="p-1.5 rounded-md bg-blue-500/10 group-hover:bg-blue-500/20 transition-colors shrink-0">
                    {isPdfGenerating ? (
                      <Loader2 className="h-4 w-4 text-blue-500 animate-spin" />
                    ) : (
                      <FileText className="h-4 w-4 text-blue-500" />
                    )}
                  </div>
                  <span className="ml-2 font-semibold text-sm">
                    {isPdfGenerating
                      ? 'Generando PDF...'
                      : (effectivePaperSize === 'carta' || effectivePaperSize === 'A4')
                        ? 'Descargar PDF (Formato Carta)'
                        : `Descargar PDF (Recibo ${effectivePaperSize})`}
                  </span>
                </Button>
              </Card>

              <Card className="group hover:shadow-sm transition-all duration-200 hover:border-primary/50 cursor-pointer">
                <Button
                  onClick={() => setShowEmailInput(!showEmailInput)}
                  className="w-full justify-start h-auto py-2 px-3 hover:bg-transparent"
                  variant="ghost"
                >
                  <div className="p-1.5 rounded-md bg-purple-500/10 group-hover:bg-purple-500/20 transition-colors shrink-0">
                    <Mail className="h-4 w-4 text-purple-500" />
                  </div>
                  <span className="ml-2 font-semibold text-sm">Enviar por correo</span>
                </Button>
              </Card>

              <Card className="group hover:shadow-sm transition-all duration-200 hover:border-emerald-500/50 cursor-pointer">
                <div className="flex items-center w-full">
                  <Button
                    onClick={handleMainWhatsAppClick}
                    className="flex-1 justify-start h-auto py-2 px-3 hover:bg-transparent text-left"
                    variant="ghost"
                    disabled={isSendingWhatsApp}
                  >
                    <div className="p-1 rounded-md bg-[#25D366]/15 group-hover:bg-[#25D366]/25 transition-colors shrink-0 flex items-center justify-center">
                      <WhatsAppIcon className="h-5 w-5" />
                    </div>
                    <div className="ml-2.5 flex-1 min-w-0">
                      <div className="font-semibold text-sm flex items-center gap-1.5 leading-tight">
                        <span>Enviar por WhatsApp</span>
                        {isSendingWhatsApp && <Loader2 className="h-3 w-3 animate-spin text-emerald-500" />}
                      </div>
                      <span className="text-[11px] text-muted-foreground block truncate mt-0.5">
                        {customerPhoneToSend 
                          ? `${saleData?.customer?.name ? `${saleData.customer.name} • ` : ''}${customerPhoneToSend}`
                          : 'Sin teléfono (click para ingresar)'}
                      </span>
                    </div>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowWhatsAppInput(!showWhatsAppInput);
                    }}
                    className="h-8 w-8 mr-1 text-muted-foreground hover:text-foreground shrink-0"
                    title="Modificar número de WhatsApp"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Card>
            </div>

            {showEmailInput && (
              <Card className="p-2 bg-accent/10 border-accent">
                <div className="space-y-1.5">
                  <Input
                    type="email"
                    placeholder="ejemplo@correo.com"
                    value={emailAddress}
                    onChange={(e) => setEmailAddress(e.target.value)}
                    disabled={isEmailLoading}
                    className="h-8 text-sm"
                  />
                  <div className="flex gap-1.5">
                    <Button
                      onClick={handleSendEmail}
                      disabled={isEmailLoading}
                      className="flex-1 h-8 text-xs"
                    >
                      {isEmailLoading ? (
                        <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                      ) : (
                        <Mail className="mr-1.5 h-3 w-3" />
                      )}
                      {isEmailLoading ? 'Enviando...' : 'Enviar'}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setShowEmailInput(false)}
                      disabled={isEmailLoading}
                      className="h-8 text-xs px-3"
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              </Card>
            )}

            {showWhatsAppInput && (
              <Card className="p-2.5 bg-emerald-500/5 border-emerald-500/30">
                <div className="space-y-2">
                  <div className="text-[11px] text-muted-foreground font-medium flex items-center justify-between">
                    <span>Número de WhatsApp del cliente:</span>
                    <span className="text-[10px] text-muted-foreground">(con código de área, ej: 8091234567)</span>
                  </div>
                  <div className="flex gap-1.5">
                    <Input
                      type="tel"
                      placeholder="8091234567"
                      value={whatsAppPhone}
                      onChange={(e) => setWhatsAppPhone(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          handleSendWhatsApp(whatsAppPhone, false, 'app');
                        }
                      }}
                      className="h-8 text-sm"
                      autoFocus
                    />
                    <Button
                      onClick={() => handleSendWhatsApp(whatsAppPhone, false, 'app')}
                      disabled={isSendingWhatsApp}
                      className="h-8 text-xs px-3.5 bg-[#25D366] hover:bg-[#20ba5a] text-white font-medium shadow-sm gap-1"
                    >
                      {isSendingWhatsApp ? (
                        <Loader2 className="h-3 w-3 animate-spin mr-1" />
                      ) : (
                        <Send className="h-3 w-3 mr-1" />
                      )}
                      Enviar
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setShowWhatsAppInput(false)}
                      className="h-8 text-xs px-2.5"
                    >
                      Cerrar
                    </Button>
                  </div>
                  <div className="pt-1.5 border-t border-border/30 flex items-center justify-between">
                    <span className="text-[10px] text-muted-foreground">¿No tienes el número a mano?</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSendWhatsApp('', false, 'app')}
                      className="h-6 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 p-1"
                    >
                      Abrir app y elegir contacto →
                    </Button>
                  </div>
                </div>
              </Card>
            )}

            <Button
              variant="outline"
              onClick={onClose}
              className="w-full h-9 text-sm font-semibold mt-1.5 rounded-xl border-border/80 hover:bg-accent cursor-pointer"
            >
              Cerrar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default PrintOptionsDialog;