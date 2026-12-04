// jsPDF/html2canvas se importan dinámicamente dentro de cada función —
// este módulo se importa desde varios diálogos del POS solo por sus tipos,
// y no queremos arrastrar esas libs a cada uno de ellos.

export interface InvoiceItem {
    name: string;
    quantity: number;
    price: number;
    unit_price?: number;
    tax_amount?: number;
    comment?: string;
}

export interface Customer {
    name: string;
    rnc?: string;
    phone?: string;
    address?: string;
    email?: string;
}

export interface SaleData {
    items?: InvoiceItem[];
    sale_items?: any[];
    total: number;
    subtotal?: number;
    tax_total?: number;
    paymentMethod?: string;
    payment_method?: string;
    payment_status?: string;
    paymentStatus?: string;
    change?: number;
    customer?: Customer;
    customerDebt?: number;
    invoiceNumber?: string;
    invoice_number?: string;
    isElectronic?: boolean;
    is_electronic?: boolean;
    encf?: string;
    codigo_seguridad?: string;
    fecha_firma?: string;
    qrcode_url?: string;
    qrcodeUrl?: string;
    securityCode?: string;
    signatureDate?: string;
    created_at?: string;
    profile?: { full_name?: string };
}

export interface CompanyInfo {
    name: string;
    logo?: string | null;
    logoSize?: number;
    logoInvoiceSize?: number;
    rnc?: string | null;
    phone?: string | null;
    address?: string | null;
    email?: string | null;
    website?: string | null;
}

export interface GenerateProfessionalPDFOptions {
    paperSize?: string;
    storeSettings?: any;
    printSettings?: any;
    barcodeDataUrl?: string;
}

export const buildCleanInvoiceHtmlFromSale = async (
    companyInfo: CompanyInfo,
    saleData: SaleData,
    invoiceNumber: string,
    options?: GenerateProfessionalPDFOptions
): Promise<{ htmlContent: string; paperSize: string }> => {
    const { generateCleanInvoiceHTML } = await import('./generateCleanInvoiceHTML');
    const s = saleData as any;
    const storeSettings = options?.storeSettings;
    const printSettings = options?.printSettings;

    const savedPaper = typeof window !== 'undefined'
        ? localStorage.getItem('cobro_preferred_paper_size')
        : null;
    const validPaperSizes = ['58mm', '80mm', 'carta', 'A4', 'letter'];
    const paperSize = options?.paperSize
        || (savedPaper && validPaperSizes.includes(savedPaper) ? savedPaper : null)
        || printSettings?.paperSize
        || 'carta';

    const rawItems = (Array.isArray(s.items) && s.items.length > 0)
        ? s.items
        : (Array.isArray(s.sale_items) ? s.sale_items : []);

    const normalizedItems = rawItems.map((item: any) => {
        const qty = Number(item.quantity) || 1;
        const unitPrice = Number(item.price ?? item.unit_price ?? 0);
        const total = Number(item.total ?? (qty * unitPrice));
        const name = item.name || item.product?.name || item.product_name || item.description || 'Servicio / Concepto';
        return {
            name,
            quantity: qty,
            price: unitPrice,
            total,
            comment: item.comment || (item.description && item.description !== name ? item.description : undefined),
        };
    });

    const rawInvNum = String(invoiceNumber || s.encf || s.invoice_number || s.invoiceNumber || '000001');
    const isQuote = Boolean(s.isQuotation || s.is_quotation || rawInvNum.startsWith('COT'));
    const isInternal = !isQuote && (rawInvNum.startsWith('FAC') || s.invoiceType === 'FAC');
    const isElectronic = !isInternal && !isQuote && Boolean(
        s.isElectronic || s.is_electronic || (s.encf && String(s.encf).startsWith('E')) || rawInvNum.startsWith('E')
    );

    const totalNum = Number(s.total) || normalizedItems.reduce((acc: number, it: any) => acc + it.total, 0);
    const defaultTaxRate = Number(storeSettings?.default_tax_rate ?? 18);

    let taxAmount = 0;
    if (s.tax_total !== undefined && s.tax_total !== null) {
        taxAmount = Number(s.tax_total) || 0;
    } else if (s.tax !== undefined && s.tax !== null) {
        taxAmount = Number(s.tax) || 0;
    } else if (rawItems.some((it: any) => it.tax_amount !== undefined && it.tax_amount !== null)) {
        taxAmount = rawItems.reduce((acc: number, it: any) => acc + (Number(it.tax_amount) || 0), 0);
    }

    const taxRate = taxAmount > 0.005
        ? Number(s.taxRate ?? s.tax_rate ?? defaultTaxRate)
        : 0;
    if (taxAmount <= 0.005) taxAmount = 0;

    const subtotalAmount = s.subtotal !== undefined && s.subtotal !== null && taxAmount === 0
        ? Number(s.subtotal)
        : Math.max(0, totalNum - taxAmount);

    const tipItem = rawItems.find((it: any) =>
        it.id === 'legal-tip-10' || String(it.name || it.product?.name || '').toLowerCase().includes('10% de ley')
    );
    let legalTipAmount = Number(s.totals?.legalTip ?? s.legalTip ?? s.legal_tip ?? 0);
    if (!legalTipAmount && tipItem) {
        legalTipAmount = Number(tipItem.total ?? tipItem.price ?? tipItem.unit_price ?? 0);
    }

    const rawPaymentMethod = s.paymentMethod || s.payment_method || 'Efectivo';
    const isCredit = String(rawPaymentMethod).toLowerCase().includes('credit') || String(rawPaymentMethod).toLowerCase().includes('crédito');
    const paymentStatus = s.payment_status || s.paymentStatus || (isCredit ? 'pending' : 'paid');
    const isPendingPayment = s.is_pending_payment ?? (paymentStatus === 'pending' || isCredit);

    const bankAccounts = storeSettings?.bank_accounts
        || (Array.isArray(storeSettings?.payment_methods)
            ? storeSettings.payment_methods.find((m: any) => m.id === 'transfer' || m.id === 'bank')?.bank_accounts
            : [])
        || [];

    const companyData = {
        name: companyInfo?.name || storeSettings?.store_name || 'Mi Empresa',
        logo: companyInfo?.logo || storeSettings?.logo_url || storeSettings?.logo || '',
        logoSize: Math.max(companyInfo?.logoInvoiceSize || companyInfo?.logoSize || 100, 95),
        rnc: companyInfo?.rnc || storeSettings?.rnc || '',
        phone: companyInfo?.phone || storeSettings?.phone || '',
        address: companyInfo?.address || storeSettings?.address || '',
        email: companyInfo?.email || storeSettings?.email || '',
        pageMargin: printSettings?.pageMargin || '0mm',
        containerPadding: printSettings?.containerPadding || '4px',
        logoMarginBottom: printSettings?.logoMarginBottom || '6px',
        fontSize: printSettings?.fontSize,
        paperSize,
    };

    const invoiceData = {
        invoiceNumber: rawInvNum,
        invoicePrefix: storeSettings?.invoice_prefix || 'FAC-',
        date: s.created_at ? new Date(s.created_at) : new Date(),
        items: normalizedItems,
        subtotal: subtotalAmount,
        tax: taxAmount,
        taxRate,
        legalTip: legalTipAmount,
        total: totalNum,
        currency: s.currency || storeSettings?.currency || 'DOP',
        paymentTerms: storeSettings?.payment_terms?.toString(),
        footerText: storeSettings?.invoice_footer_text,
        showBarcode: isElectronic ? false : Boolean(printSettings?.showBarcode && options?.barcodeDataUrl),
        barcodeDataUrl: options?.barcodeDataUrl,
        loyaltyPointsEarned: s.loyaltyPointsEarned,
        loyaltyPoints: s.loyaltyPoints,
        customerName: s.customer?.name || s.customer_name,
        customerRnc: s.customer?.rnc || s.customer_rnc,
        customerPhone: s.customer?.phone || s.customer_phone,
        customerAddress: s.customer?.address || s.customer_address,
        cashierName: s.cashier_name || s.profile?.full_name || s.user?.full_name,
        paymentMethod: rawPaymentMethod,
        amountPaid: Number(s.cashReceived ?? s.cash_received ?? s.amount_paid ?? s.amountPaid ?? totalNum),
        change: Number(s.change ?? 0),
        isElectronic,
        isQuotation: isQuote,
        encf: s.encf || (isElectronic ? rawInvNum : undefined),
        securityCode: isInternal ? undefined : (s.codigo_seguridad || s.securityCode || undefined),
        signatureDate: isInternal ? undefined : (s.fecha_firma || s.signatureDate || undefined),
        qrCodeUrl: isInternal ? undefined : (s.qrcode_url || s.qrcodeUrl || undefined),
        paymentStatus,
        isPendingPayment,
        bankAccounts,
    };

    return {
        htmlContent: generateCleanInvoiceHTML(companyData, invoiceData),
        paperSize,
    };
};

export const generateProfessionalPDF = async (
    companyInfo: CompanyInfo,
    saleData: SaleData,
    invoiceNumber: string,
    options?: GenerateProfessionalPDFOptions
) => {
    const { generateCleanInvoicePDF } = await import('./generateCleanInvoicePDF');
    const { htmlContent, paperSize } = await buildCleanInvoiceHtmlFromSale(
        companyInfo,
        saleData,
        invoiceNumber,
        options
    );
    return generateCleanInvoicePDF(htmlContent, paperSize);
};

export const generatePreCheckPDF = async (companyInfo: CompanyInfo, order: any, paperSize: string = '80mm') => {
    const { jsPDF } = await import('jspdf');
    // Detect paper settings
    const isSmall = paperSize === '58mm' || paperSize === '58mm';
    const width = isSmall ? 58 : 80;
    const margin = isSmall ? 3 : 5;
    const contentWidth = width - (margin * 2);
    const centerX = width / 2;

    // Height is arbitrary long; for thermal printers usually handled by the driver cutting the paper
    const doc = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: [width, 300]
    });

    let y = 5;

    const logoUrl = companyInfo.logo || null;

    if (logoUrl) {
        try {
            const logoW = 25; // Smaller for 80mm/58mm paper
            const logoH = 25;
            const logoX = (width - logoW) / 2;
            doc.addImage(logoUrl, 'PNG', logoX, y, logoW, logoH, undefined, 'FAST');
            y += logoH + 2;
        } catch (e) {
            console.warn("Could not add logo to PreCheck PDF:", e);
        }
    }

    // Helper for centering text
    const centerText = (text: string, font: string, style: string, size: number) => {
        doc.setFont(font, style);
        doc.setFontSize(size);
        const textWidth = doc.getTextWidth(text);
        const x = (width - textWidth) / 2;
        doc.text(text, x, y);
        y += (size * 0.4) + 2;
    };

    // Header - Centered properly
    centerText(String(companyInfo.name || 'PRE-CUENTA'), "helvetica", "bold", isSmall ? 12 : 14);

    if (companyInfo.phone) {
        centerText(`Tel: ${companyInfo.phone}`, "helvetica", "normal", isSmall ? 8 : 9);
    }

    const dateStr = new Date(order.created_at).toLocaleString('es-DO', {
        year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', hour12: true
    });

    centerText(`Fecha: ${dateStr}`, "helvetica", "normal", isSmall ? 7 : 8);
    y += 2;
    centerText(`ORDEN #${order.order_number || 'N/A'}`, "helvetica", "bold", isSmall ? 11 : 13);
    y += 2;

    if (order.customer_name) {
        centerText(`Cliente: ${order.customer_name}`, "helvetica", "normal", isSmall ? 8 : 9);
    }

    // Separator
    doc.setLineWidth(0.3);
    doc.line(margin, y, width - margin, y);
    y += 5;

    // Columns Configuration - Adjusted for better spacing
    // CANT | DESC | TOT
    const qtyWidth = isSmall ? 8 : 10;
    const totalWidth = isSmall ? 18 : 22; // Increased for full price display
    const descWidth = contentWidth - qtyWidth - totalWidth - 4; // More padding

    const colQtyX = margin;
    const colDescX = margin + qtyWidth + 2;
    const colTotalX = width - margin; // right aligned

    // Headers
    doc.setFontSize(isSmall ? 7 : 9);
    doc.setFont("helvetica", "bold");
    doc.text("CANT", colQtyX, y);
    doc.text("DESC", colDescX, y);
    doc.text("TOT", colTotalX, y, { align: 'right' });
    y += 4;

    doc.setLineWidth(0.2);
    doc.line(margin, y, width - margin, y);
    y += 4;

    // Items
    doc.setFont("helvetica", "normal");
    doc.setFontSize(isSmall ? 8 : 9);
    const items = order.open_order_items || [];

    items.forEach((item: any) => {
        const qty = String(item.quantity);
        let nameRaw = String(item.product_name || item.name || 'Item'); // Fallback to item.name if product_name is missing

        if (item.comment) {
            nameRaw += `\n(${item.comment})`;
        }

        // Display the base price (unit_price * quantity) - what the customer expects to see
        // This is the "list price" before any tax calculations
        const itemPrice = (item.unit_price || 0) * (item.quantity || 1);
        const total = `$${itemPrice.toFixed(2)}`;

        // Wrap description to fit in column
        const nameLines = doc.splitTextToSize(nameRaw, descWidth);

        // Quantity
        doc.text(qty, colQtyX, y);

        // Description (multiline)
        doc.text(nameLines, colDescX, y);

        // Total - aligned right
        doc.text(total, colTotalX, y, { align: 'right' });

        // Advance y by number of lines (with proper spacing)
        y += (nameLines.length * 4) + 1;
    });

    y += 2;
    doc.setLineWidth(0.3);
    doc.line(margin, y, width - margin, y);
    y += 5;

    // Totals - Centered layout
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isSmall ? 12 : 14);

    const totalLabel = "TOTAL:";
    const totalValue = `$${(order.total || 0).toFixed(2)}`;

    // Center the total line
    const totalLabelWidth = doc.getTextWidth(totalLabel);
    const totalValueWidth = doc.getTextWidth(totalValue);
    const totalLineWidth = totalLabelWidth + totalValueWidth + 5;
    const totalStartX = (width - totalLineWidth) / 2;

    doc.text(totalLabel, totalStartX, y);
    doc.text(totalValue, totalStartX + totalLabelWidth + 5, y);

    y += 8;

    // Footer
    doc.setLineWidth(0.2);
    doc.line(margin, y, width - margin, y);
    y += 5;

    centerText("*** NO ES FACTURA FISCAL ***", "helvetica", "italic", isSmall ? 7 : 8);

    // Auto print script
    doc.autoPrint();

    return doc;
};
