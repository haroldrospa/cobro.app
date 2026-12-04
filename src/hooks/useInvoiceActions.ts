import { useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { useStoreSettings } from '@/hooks/useStoreSettings';
import { usePrintSettings } from '@/hooks/usePrintSettings';
import { generateProfessionalPDF, buildCleanInvoiceHtmlFromSale, CompanyInfo, SaleData } from '@/utils/invoicePdfGenerator';
import JsBarcode from 'jsbarcode';

export const useInvoiceActions = () => {
    const { toast } = useToast();
    const { settings: storeSettings } = useStoreSettings();
    const { printSettings, companyInfo: printCompanyInfo } = usePrintSettings();
    const [isEmailLoading, setIsEmailLoading] = useState(false);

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

    const resolveEffectiveCompanyInfo = (companyInfo: CompanyInfo): CompanyInfo => ({
        ...printCompanyInfo,
        ...companyInfo,
        name: companyInfo?.name || printCompanyInfo?.name || (storeSettings as any)?.store_name || 'Mi Empresa',
        logo: companyInfo?.logo || printCompanyInfo?.logo || (storeSettings as any)?.logo_url || '',
        rnc: companyInfo?.rnc || printCompanyInfo?.rnc || (storeSettings as any)?.rnc || '',
        phone: companyInfo?.phone || printCompanyInfo?.phone || (storeSettings as any)?.phone || '',
        address: companyInfo?.address || printCompanyInfo?.address || (storeSettings as any)?.address || '',
        email: companyInfo?.email || printCompanyInfo?.email || (storeSettings as any)?.email || '',
    });

    const handleDownloadPDF = async (companyInfo: CompanyInfo, saleData: SaleData, invoiceNumber: string) => {
        try {
            toast({
                title: "Generando Factura",
                description: "Creando PDF idéntico al formato de impresión...",
            });

            const effectiveCompany = resolveEffectiveCompanyInfo(companyInfo);
            const barcodeDataUrl = printSettings?.showBarcode ? generateBarcode(invoiceNumber) : undefined;
            const doc = await generateProfessionalPDF(effectiveCompany, saleData, invoiceNumber, {
                storeSettings,
                printSettings,
                barcodeDataUrl,
            });
            doc.save(`${invoiceNumber}.pdf`);

            toast({
                title: "PDF Descargado",
                description: `Factura ${invoiceNumber} descargada correctamente.`,
            });
        } catch (error: any) {
            console.error('Error generating PDF:', error);
            toast({
                variant: "destructive",
                title: "Error",
                description: "No se pudo generar el PDF.",
            });
        }
    };

    const handleSendEmail = async (
        companyInfo: CompanyInfo,
        saleData: SaleData,
        invoiceNumber: string,
        emailAddress: string,
        onSuccess?: () => void
    ) => {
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
            title: "Enviando correo",
            description: "Preparando factura y enviando...",
        });

        try {
            const effectiveCompany = resolveEffectiveCompanyInfo(companyInfo);
            const barcodeDataUrl = generateBarcode(invoiceNumber);
            const pdfOptions = {
                storeSettings,
                printSettings,
                barcodeDataUrl: printSettings?.showBarcode ? barcodeDataUrl : undefined,
            };
            const { htmlContent } = await buildCleanInvoiceHtmlFromSale(effectiveCompany, saleData, invoiceNumber, pdfOptions);
            const doc = await generateProfessionalPDF(effectiveCompany, saleData, invoiceNumber, pdfOptions);
            const pdfBlob = doc.output('blob');

            const base64data = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.readAsDataURL(pdfBlob);
                reader.onloadend = () => {
                    const base64 = reader.result?.toString().split(',')[1];
                    if (base64) resolve(base64);
                    else reject(new Error("Error converting PDF to base64"));
                };
                reader.onerror = reject;
            });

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
                        companyInfo: effectiveCompany
                    },
                    invoiceHtml: htmlContent,
                    barcodeDataUrl,
                    pdfBase64: base64data,
                    emailGreeting: storeSettings?.email_greeting || '¡Hola!',
                    emailMessage: storeSettings?.email_message || 'Le agradecemos sinceramente por elegirnos y por la confianza depositada en nosotros. Valoramos enormemente su preferencia y estamos comprometidos con brindarle siempre la mejor calidad y servicio.'
                }),
            });

            const result = await response.json();

            if (result.success) {
                toast({
                    title: "Email enviado",
                    description: `Factura enviada a ${emailAddress}`,
                });
                if (onSuccess) onSuccess();
            } else {
                throw new Error(result.error || 'Error desconocido al enviar');
            }
        } catch (error: any) {
            console.error('Error sending email:', error);
            toast({
                variant: "destructive",
                title: "Error envío",
                description: error.message || "No se pudo enviar el correo.",
            });
        } finally {
            setIsEmailLoading(false);
        }
    };

    return {
        handleDownloadPDF,
        handleSendEmail,
        isEmailLoading
    };
};
