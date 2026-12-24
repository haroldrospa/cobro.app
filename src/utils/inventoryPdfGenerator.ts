import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import type { Product } from '@/hooks/useProducts';
import { loadImageAsDataUrl } from './statementPdfGenerator';

export type InventoryPdfReportType = 'full' | 'price_list' | 'low_stock';
export type InventoryPdfSortBy = 'name_asc' | 'category_asc' | 'stock_asc' | 'stock_desc' | 'price_desc' | 'price_asc';

export interface InventoryPdfCompanyInfo {
  name?: string | null;
  logo?: string | null;
  rnc?: string | null;
  phone?: string | null;
  address?: string | null;
  email?: string | null;
}

export interface InventoryPdfColumns {
  showCode: boolean;
  showCategory: boolean;
  showStock: boolean;
  showCost: boolean;
  showPrice: boolean;
  showMargin: boolean;
  showTotalValue: boolean;
}

export interface InventoryPdfOptions {
  products: Product[];
  reportType: InventoryPdfReportType;
  companyInfo?: InventoryPdfCompanyInfo;
  filterSummary?: string;
  columns: InventoryPdfColumns;
  showFinancialSummary: boolean;
  groupByCategory: boolean;
  sortBy: InventoryPdfSortBy;
  orientation: 'p' | 'l';
}

const fmtCurrency = (val: number): string =>
  (Number.isFinite(val) ? val : 0).toLocaleString('es-DO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const fmtNumber = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return Number.isInteger(num)
    ? num.toLocaleString('es-DO')
    : num.toLocaleString('es-DO', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};

const sanitizeText = (text?: string | null): string => {
  if (!text) return '';
  // Reemplaza caracteres fuera de Latin-1 que Helvetica de jsPDF no dibuja bien
  return String(text)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .trim();
};

const getEffectiveTaxRate = (product: Product): number => {
  if (product.tax_percentage !== null && product.tax_percentage !== undefined) {
    return Number(product.tax_percentage) / 100;
  }
  return 0.18;
};

const isProductLowStock = (product: Product): boolean => {
  if (product.track_inventory === false) return false;
  return Number(product.stock || 0) <= Number(product.min_stock || 0);
};

const getSuggestedRestockQty = (product: Product): number => {
  const current = Number(product.stock || 0);
  const min = Number(product.min_stock || 0);
  const deficit = min - current;
  return deficit > 0 ? deficit : 1;
};

const sortProducts = (list: Product[], sortBy: InventoryPdfSortBy): Product[] => {
  return [...list].sort((a, b) => {
    switch (sortBy) {
      case 'category_asc': {
        const catA = a.category?.name || 'zzz';
        const catB = b.category?.name || 'zzz';
        const cmp = catA.localeCompare(catB, 'es', { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' });
      }
      case 'stock_asc':
        return (Number(a.stock) || 0) - (Number(b.stock) || 0);
      case 'stock_desc':
        return (Number(b.stock) || 0) - (Number(a.stock) || 0);
      case 'price_desc':
        return (Number(b.price) || 0) - (Number(a.price) || 0);
      case 'price_asc':
        return (Number(a.price) || 0) - (Number(b.price) || 0);
      case 'name_asc':
      default:
        return (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' });
    }
  });
};

export const generateInventoryPDF = async ({
  products,
  reportType,
  companyInfo,
  filterSummary,
  columns,
  showFinancialSummary,
  groupByCategory,
  sortBy,
  orientation,
}: InventoryPdfOptions): Promise<{ fileName: string; count: number }> => {
  const { jsPDF } = await import('jspdf');
  const { default: autoTable } = await import('jspdf-autotable');

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.width;
  const pageHeight = doc.internal.pageSize.height;
  const marginX = 12;
  const rightX = pageWidth - marginX;
  const contentWidth = pageWidth - marginX * 2;

  const sortedProducts = sortProducts(products, sortBy);
  const companyName = sanitizeText(companyInfo?.name) || 'MI NEGOCIO';
  const printDate = format(new Date(), 'dd/MM/yyyy hh:mm a', { locale: es });

  // ── 1. Carga de Logotipos (sin bloquear si fallan) ──
  const [companyLogoData, cobroLogoData] = await Promise.all([
    companyInfo?.logo?.trim() ? loadImageAsDataUrl(companyInfo.logo.trim(), 3000) : Promise.resolve(null),
    loadImageAsDataUrl('/cobro-logo.png', 2000),
  ]);

  // ── 2. Encabezado Corporativo ──
  let curY = 13;
  let companyTextStartX = marginX;

  if (companyLogoData) {
    try {
      const maxLogoW = 30;
      const maxLogoH = 17;
      const aspect = companyLogoData.width / (companyLogoData.height || 1);
      let logoW = maxLogoW;
      let logoH = maxLogoW / aspect;
      if (logoH > maxLogoH) {
        logoH = maxLogoH;
        logoW = maxLogoH * aspect;
      }
      doc.addImage(companyLogoData.dataUrl, companyLogoData.format, marginX, curY, logoW, logoH, undefined, 'FAST');
      companyTextStartX = marginX + logoW + 4.5;
    } catch (_e) {
      // Continuar sin logo si falla el renderizado
    }
  }

  // Info empresa (Izquierda)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(15, 23, 42); // Slate 900
  doc.text(companyName, companyTextStartX, curY + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139); // Slate 500
  let leftInfoY = curY + 8.8;

  const metaLineParts: string[] = [];
  if (companyInfo?.rnc) metaLineParts.push(`RNC: ${sanitizeText(companyInfo.rnc)}`);
  if (companyInfo?.phone) metaLineParts.push(`Tel: ${sanitizeText(companyInfo.phone)}`);
  if (metaLineParts.length > 0) {
    doc.text(metaLineParts.join('  |  '), companyTextStartX, leftInfoY);
    leftInfoY += 3.8;
  }
  if (companyInfo?.address) {
    const maxAddrW = Math.max(55, contentWidth * 0.45);
    const addrLines = doc.splitTextToSize(sanitizeText(companyInfo.address), maxAddrW);
    doc.text(addrLines.slice(0, 2), companyTextStartX, leftInfoY);
    leftInfoY += Math.min(addrLines.length, 2) * 3.5;
  }

  // Título y Badge del Documento (Derecha)
  const reportMeta: Record<
    InventoryPdfReportType,
    {
      title: string;
      badgeLabel: string;
      badgeColor: [number, number, number];
      badgeBg: [number, number, number];
      filePrefix: string;
    }
  > = {
    full: {
      title: 'REPORTE DE INVENTARIO',
      badgeLabel: `${sortedProducts.length} PRODUCTOS`,
      badgeColor: [16, 185, 129],
      badgeBg: [236, 253, 245],
      filePrefix: 'Inventario',
    },
    price_list: {
      title: 'CATALOGO DE PRECIOS',
      badgeLabel: `LISTA DE PRECIOS - ${sortedProducts.length} ITEMS`,
      badgeColor: [37, 99, 235],
      badgeBg: [239, 246, 255],
      filePrefix: 'Lista_Precios',
    },
    low_stock: {
      title: 'REPORTE DE STOCK BAJO',
      badgeLabel: `${sortedProducts.length} PRODUCTOS POR REPONER`,
      badgeColor: [220, 38, 38],
      badgeBg: [254, 242, 242],
      filePrefix: 'Stock_Bajo',
    },
  };

  const activeMeta = reportMeta[reportType];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(15, 23, 42);
  doc.text(activeMeta.title, rightX, curY + 4.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  const subtitle = sanitizeText(filterSummary) || 'Catálogo completo de productos';
  doc.text(subtitle, rightX, curY + 8.8, { align: 'right' });

  // Badge
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  const badgeW = doc.getTextWidth(activeMeta.badgeLabel) + 7;
  const badgeH = 5.2;
  const badgeX = rightX - badgeW;
  const badgeY = curY + 10.8;

  doc.setFillColor(...activeMeta.badgeBg);
  doc.setDrawColor(...activeMeta.badgeColor);
  doc.setLineWidth(0.25);
  doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.3, 1.3, 'FD');
  doc.setTextColor(...activeMeta.badgeColor);
  doc.text(activeMeta.badgeLabel, badgeX + 3.5, badgeY + 3.6);

  // Fecha de emisión debajo del badge
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(148, 163, 184);
  doc.text(`Emitido: ${printDate}`, rightX, badgeY + badgeH + 3.8, { align: 'right' });

  curY = Math.max(leftInfoY + 2, badgeY + badgeH + 6.5, curY + 20);

  // Línea separadora
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(marginX, curY, rightX, curY);
  curY += 4.5;

  // ── 3. Cálculos de Resumen ──
  const stats = sortedProducts.reduce(
    (acc, product) => {
      const stock = Number(product.stock || 0);
      const price = Number(product.price || 0);
      const cost = Number(product.cost || 0);
      const taxRate = getEffectiveTaxRate(product);

      let costNoTax = cost;
      let costWithTax = cost;
      if (product.cost_includes_tax) {
        costNoTax = cost / (1 + taxRate);
      } else {
        costWithTax = cost * (1 + taxRate);
      }

      if (product.track_inventory !== false) {
        acc.totalUnits += stock;
        if (stock <= 0) acc.outOfStockCount += 1;
        if (isProductLowStock(product)) acc.lowStockCount += 1;
      }

      if (stock > 0 || product.track_inventory === false) {
        acc.availableCount += 1;
      }

      acc.costoSinImpuesto += costNoTax * stock;
      acc.costoConImpuesto += costWithTax * stock;
      acc.valorEnPrecio += price * stock;
      acc.sumPrices += price;
      if (price > 0) {
        acc.minPrice = Math.min(acc.minPrice, price);
        acc.maxPrice = Math.max(acc.maxPrice, price);
      }

      if (reportType === 'low_stock') {
        const deficit = getSuggestedRestockQty(product);
        acc.totalDeficit += deficit;
        acc.estimatedRestockCost += deficit * cost;
      }

      const catName = product.category?.name || 'Sin categoría';
      acc.categoriesSet.add(catName);

      return acc;
    },
    {
      totalUnits: 0,
      lowStockCount: 0,
      outOfStockCount: 0,
      availableCount: 0,
      costoSinImpuesto: 0,
      costoConImpuesto: 0,
      valorEnPrecio: 0,
      sumPrices: 0,
      minPrice: Number.POSITIVE_INFINITY,
      maxPrice: 0,
      totalDeficit: 0,
      estimatedRestockCost: 0,
      categoriesSet: new Set<string>(),
    }
  );

  // ── 4. Tarjeta de Resumen / KPIs ──
  if (showFinancialSummary) {
    type KpiCard = { label: string; value: string; sub?: string; valueColor?: [number, number, number] };
    const kpis: KpiCard[] = [];

    if (reportType === 'price_list') {
      const avgPrice = sortedProducts.length > 0 ? stats.sumPrices / sortedProducts.length : 0;
      kpis.push({
        label: 'PRODUCTOS',
        value: `${fmtNumber(sortedProducts.length)}`,
        sub: `${stats.categoriesSet.size} categoría${stats.categoriesSet.size === 1 ? '' : 's'}`,
      });
      kpis.push({
        label: 'DISPONIBLES',
        value: `${fmtNumber(stats.availableCount)}`,
        sub: 'Con existencia o servicio',
        valueColor: [16, 185, 129],
      });
      kpis.push({
        label: 'PRECIO PROMEDIO',
        value: `RD$ ${fmtCurrency(avgPrice)}`,
        sub:
          stats.minPrice < Number.POSITIVE_INFINITY
            ? `Desde $${fmtCurrency(stats.minPrice)} hasta $${fmtCurrency(stats.maxPrice)}`
            : 'Sin precios definidos',
      });
    } else if (reportType === 'low_stock') {
      kpis.push({
        label: 'PRODUCTOS EN ALERTA',
        value: `${fmtNumber(sortedProducts.length)}`,
        sub: 'Stock igual o menor al mínimo',
        valueColor: [220, 38, 38],
      });
      kpis.push({
        label: 'AGOTADOS (STOCK 0)',
        value: `${fmtNumber(stats.outOfStockCount)}`,
        sub: 'Requieren reposición urgente',
        valueColor: [220, 38, 38],
      });
      kpis.push({
        label: 'UNIDADES A PEDIR',
        value: `${fmtNumber(stats.totalDeficit)} uds`,
        sub: 'Sugerido para stock mínimo',
        valueColor: [217, 119, 6],
      });
      if (columns.showCost) {
        kpis.push({
          label: 'INVERSIÓN ESTIMADA',
          value: `RD$ ${fmtCurrency(stats.estimatedRestockCost)}`,
          sub: 'Basado en costo unitario',
          valueColor: [15, 23, 42],
        });
      }
    } else {
      kpis.push({
        label: 'TOTAL PRODUCTOS',
        value: `${fmtNumber(sortedProducts.length)}`,
        sub: `${fmtNumber(stats.totalUnits)} uds en inventario`,
        valueColor: [37, 99, 235],
      });
      kpis.push({
        label: 'STOCK BAJO',
        value: `${fmtNumber(stats.lowStockCount)}`,
        sub: `${fmtNumber(stats.outOfStockCount)} agotado${stats.outOfStockCount === 1 ? '' : 's'}`,
        valueColor: stats.lowStockCount > 0 ? [220, 38, 38] : [16, 185, 129],
      });
      if (columns.showCost) {
        kpis.push({
          label: 'COSTO INVENTARIO',
          value: `RD$ ${fmtCurrency(stats.costoSinImpuesto)}`,
          sub: `Con imp: RD$ ${fmtCurrency(stats.costoConImpuesto)}`,
        });
      }
      if (columns.showPrice) {
        const estProfit = stats.valorEnPrecio - stats.costoConImpuesto;
        kpis.push({
          label: 'PREVISIÓN DE VENTA',
          value: `RD$ ${fmtCurrency(stats.valorEnPrecio)}`,
          sub: columns.showCost ? `Utilidad est: RD$ ${fmtCurrency(estProfit)}` : 'Valor total a precio venta',
          valueColor: [5, 150, 105],
        });
      }
    }

    const boxH = 14.5;
    doc.setFillColor(248, 250, 252); // Slate 50
    doc.setDrawColor(226, 232, 240); // Slate 200
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, curY, contentWidth, boxH, 2, 2, 'FD');

    const colW = contentWidth / kpis.length;
    kpis.forEach((kpi, idx) => {
      const itemX = marginX + colW * idx + 3.5;

      if (idx > 0) {
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.2);
        doc.line(marginX + colW * idx, curY + 2.5, marginX + colW * idx, curY + boxH - 2.5);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text(kpi.label, itemX, curY + 4.3);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      const valColor = kpi.valueColor || [15, 23, 42];
      doc.setTextColor(...valColor);
      doc.text(kpi.value, itemX, curY + 9);

      if (kpi.sub) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(148, 163, 184);
        doc.text(kpi.sub, itemX, curY + 12.6);
      }
    });

    curY += boxH + 5;
  }

  // ── 5. Definición Dinámica de Columnas ──
  type ColKey =
    | 'idx'
    | 'code'
    | 'name'
    | 'category'
    | 'stock'
    | 'min_stock'
    | 'restock'
    | 'cost'
    | 'price'
    | 'margin'
    | 'total';

  interface ColDef {
    key: ColKey;
    label: string;
    halign: 'left' | 'center' | 'right';
    cellWidth?: number;
  }

  const colDefs: ColDef[] = [{ key: 'idx', label: '#', halign: 'center', cellWidth: 9 }];

  if (columns.showCode) {
    colDefs.push({ key: 'code', label: 'Código', halign: 'left', cellWidth: orientation === 'l' ? 32 : 24 });
  }

  colDefs.push({ key: 'name', label: 'Producto', halign: 'left' });

  // Si agrupamos por categoría, la categoría ya va como subencabezado de sección
  if (columns.showCategory && !groupByCategory) {
    colDefs.push({
      key: 'category',
      label: 'Categoría',
      halign: 'left',
      cellWidth: orientation === 'l' ? 34 : 26,
    });
  }

  if (reportType === 'low_stock') {
    colDefs.push({ key: 'stock', label: 'Stock', halign: 'center', cellWidth: 15 });
    colDefs.push({ key: 'min_stock', label: 'Mín.', halign: 'center', cellWidth: 14 });
    colDefs.push({ key: 'restock', label: 'Pedir', halign: 'center', cellWidth: 15 });
    if (columns.showCost) {
      colDefs.push({ key: 'cost', label: 'Costo', halign: 'right', cellWidth: 22 });
    }
    if (columns.showPrice) {
      colDefs.push({ key: 'price', label: 'Precio', halign: 'right', cellWidth: 22 });
    }
    if (columns.showTotalValue && columns.showCost) {
      colDefs.push({ key: 'total', label: 'Est. Compra', halign: 'right', cellWidth: 25 });
    }
  } else {
    if (columns.showStock) {
      colDefs.push({ key: 'stock', label: 'Stock', halign: 'center', cellWidth: 17 });
    }
    if (columns.showCost) {
      colDefs.push({ key: 'cost', label: 'Costo', halign: 'right', cellWidth: 22 });
    }
    if (columns.showPrice) {
      colDefs.push({ key: 'price', label: 'Precio', halign: 'right', cellWidth: 22 });
    }
    if (columns.showMargin && columns.showCost && columns.showPrice) {
      colDefs.push({ key: 'margin', label: 'Margen', halign: 'right', cellWidth: 22 });
    }
    if (columns.showTotalValue && (columns.showPrice || columns.showCost)) {
      colDefs.push({
        key: 'total',
        label: columns.showPrice ? 'Valor Venta' : 'Valor Costo',
        halign: 'right',
        cellWidth: 25,
      });
    }
  }

  const colIndexByKey = new Map<ColKey, number>();
  colDefs.forEach((col, i) => colIndexByKey.set(col.key, i));

  // ── 6. Construcción de Filas ──
  const buildProductRow = (product: Product, rowNum: number): any[] => {
    const stock = Number(product.stock || 0);
    const minStock = Number(product.min_stock || 0);
    const cost = Number(product.cost || 0);
    const price = Number(product.price || 0);
    const lowStock = isProductLowStock(product);
    const deficit = getSuggestedRestockQty(product);

    return colDefs.map((col) => {
      switch (col.key) {
        case 'idx':
          return String(rowNum);
        case 'code':
          return sanitizeText(product.barcode || product.internal_code) || '-';
        case 'name':
          return sanitizeText(product.name) || 'Sin nombre';
        case 'category':
          return sanitizeText(product.category?.name) || 'Sin categoría';
        case 'stock': {
          if (product.track_inventory === false) {
            return {
              content: 'Sin ctrl.',
              styles: { textColor: [148, 163, 184], fontStyle: 'italic' },
            };
          }
          return {
            content: fmtNumber(stock),
            styles: lowStock
              ? { textColor: [220, 38, 38], fontStyle: 'bold' }
              : { textColor: [15, 23, 42] },
          };
        }
        case 'min_stock':
          return fmtNumber(minStock);
        case 'restock':
          return {
            content: `+${fmtNumber(deficit)}`,
            styles: { textColor: [180, 83, 9], fontStyle: 'bold' },
          };
        case 'cost':
          return `$${fmtCurrency(cost)}`;
        case 'price':
          return {
            content: `$${fmtCurrency(price)}`,
            styles: { fontStyle: 'bold', textColor: [15, 23, 42] },
          };
        case 'margin': {
          const diff = price - cost;
          const pct = cost > 0 ? (diff / cost) * 100 : price > 0 ? 100 : 0;
          return {
            content: `${diff >= 0 ? '+' : ''}${pct.toFixed(0)}%`,
            styles: {
              textColor: diff >= 0 ? [5, 150, 105] : [220, 38, 38],
              fontStyle: 'bold',
            },
          };
        }
        case 'total': {
          if (reportType === 'low_stock') {
            return `$${fmtCurrency(deficit * cost)}`;
          }
          const unitVal = columns.showPrice ? price : cost;
          const qty = product.track_inventory === false ? 0 : stock;
          return `$${fmtCurrency(unitVal * qty)}`;
        }
        default:
          return '';
      }
    });
  };

  const tableBody: any[] = [];

  if (groupByCategory) {
    const groups = new Map<string, Product[]>();
    sortedProducts.forEach((p) => {
      const cat = sanitizeText(p.category?.name) || 'Sin categoría';
      const arr = groups.get(cat) || [];
      arr.push(p);
      groups.set(cat, arr);
    });

    const sortedCategoryNames = Array.from(groups.keys()).sort((a, b) => {
      if (a === 'Sin categoría') return 1;
      if (b === 'Sin categoría') return -1;
      return a.localeCompare(b, 'es', { sensitivity: 'base' });
    });

    let globalIdx = 1;
    sortedCategoryNames.forEach((catName) => {
      const items = groups.get(catName) || [];
      const catSubtotalUnits = items.reduce(
        (s, p) => s + (p.track_inventory === false ? 0 : Number(p.stock || 0)),
        0
      );
      const catLabel =
        columns.showStock || reportType === 'low_stock'
          ? `${catName.toUpperCase()}  (${items.length} prod.  |  ${fmtNumber(catSubtotalUnits)} uds)`
          : `${catName.toUpperCase()}  (${items.length} ${items.length === 1 ? 'producto' : 'productos'})`;

      tableBody.push([
        {
          content: catLabel,
          colSpan: colDefs.length,
          styles: {
            fillColor: [241, 245, 249],
            textColor: [15, 23, 42],
            fontStyle: 'bold',
            fontSize: 7.5,
            halign: 'left',
            cellPadding: { top: 2.4, right: 2.5, bottom: 2.4, left: 2.5 },
          },
        },
      ]);

      items.forEach((p) => {
        tableBody.push(buildProductRow(p, globalIdx++));
      });
    });
  } else {
    sortedProducts.forEach((p, idx) => {
      tableBody.push(buildProductRow(p, idx + 1));
    });
  }

  // ── 7. Fila de Totales (solo si hay columnas sumables) ──
  const hasSummableColumn =
    colIndexByKey.has('stock') ||
    colIndexByKey.has('restock') ||
    colIndexByKey.has('total');

  const footRows: any[][] = [];
  if (hasSummableColumn && sortedProducts.length > 0) {
    const footRow = colDefs.map((col) => {
      if (col.key === 'idx') return '';
      if (col.key === 'name') return `TOTALES (${fmtNumber(sortedProducts.length)} productos)`;
      if (col.key === 'stock') return fmtNumber(stats.totalUnits);
      if (col.key === 'restock') return `+${fmtNumber(stats.totalDeficit)}`;
      if (col.key === 'total') {
        if (reportType === 'low_stock') {
          return `$${fmtCurrency(stats.estimatedRestockCost)}`;
        }
        return `$${fmtCurrency(columns.showPrice ? stats.valorEnPrecio : stats.costoSinImpuesto)}`;
      }
      return '';
    });
    footRows.push(footRow);
  }

  // Estilos por columna
  const columnStyles: Record<number, any> = {};
  colDefs.forEach((col, i) => {
    columnStyles[i] = {
      halign: col.halign,
      ...(col.cellWidth ? { cellWidth: col.cellWidth } : {}),
      ...(col.key === 'idx' ? { textColor: [148, 163, 184] } : {}),
      ...(col.key === 'code' ? { textColor: [71, 85, 105], fontSize: 6.8 } : {}),
    };
  });

  // ── 8. Renderizar Tabla con AutoTable ──
  autoTable(doc, {
    head: [colDefs.map((c) => c.label)],
    body: tableBody,
    foot: footRows.length > 0 ? footRows : undefined,
    startY: curY,
    showHead: 'everyPage',
    showFoot: 'lastPage',
    margin: { top: 14, left: marginX, right: marginX, bottom: 16 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: colDefs.length >= 8 && orientation === 'p' ? 6.8 : 7.5,
      cellPadding: { top: 2, right: 2, bottom: 2, left: 2 },
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.15,
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 23, 42], // Slate 900
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: colDefs.length >= 8 && orientation === 'p' ? 7 : 7.5,
      halign: 'left',
      cellPadding: { top: 2.5, right: 2, bottom: 2.5, left: 2 },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    columnStyles,
    didParseCell: (data) => {
      if (data.section === 'head' || data.section === 'foot') {
        const col = colDefs[data.column.index];
        if (col) {
          data.cell.styles.halign = col.halign;
        }
      }
    },
  });

  // ── 9. Pie de Página en Todas las Páginas ──
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    const footerY = pageHeight - 8.5;

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, footerY - 4.5, rightX, footerY - 4.5);

    // Izquierda: Empresa y título
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    const leftFooter = `${companyName} - ${activeMeta.title}`;
    doc.text(leftFooter.length > 52 ? `${leftFooter.slice(0, 49)}...` : leftFooter, marginX, footerY);

    // Centro: Branding Cobro App
    const logoSize = 4;
    const brandText = 'Generado con Cobro App | ';
    const urlText = 'www.cobroapp.app';

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    const wBrand = doc.getTextWidth(brandText);
    doc.setFont('helvetica', 'bold');
    const wUrl = doc.getTextWidth(urlText);

    const totalCenterW = (cobroLogoData ? logoSize + 1.5 : 0) + wBrand + wUrl;
    let centerX = (pageWidth - totalCenterW) / 2;

    if (cobroLogoData) {
      try {
        doc.addImage(cobroLogoData.dataUrl, 'PNG', centerX, footerY - 3, logoSize, logoSize, undefined, 'FAST');
        centerX += logoSize + 1.5;
      } catch (_e) {
        // Ignorar fallo de imagen
      }
    }

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(brandText, centerX, footerY);
    centerX += wBrand;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 185, 129);
    doc.text(urlText, centerX, footerY);

    // Derecha: Paginación
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(`Página ${i} de ${totalPages}`, rightX, footerY, { align: 'right' });
  }

  // ── 10. Descargar PDF ──
  const safeCompany = companyName.replace(/[^a-zA-Z0-9]/g, '_').replace(/_+/g, '_').slice(0, 25) || 'Negocio';
  const dateSuffix = format(new Date(), 'yyyy-MM-dd');
  const fileName = `${activeMeta.filePrefix}_${safeCompany}_${dateSuffix}.pdf`;
  doc.save(fileName);

  return { fileName, count: sortedProducts.length };
};
