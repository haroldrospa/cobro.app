export const extractTableFromNotes = (notes?: string | null, customerName?: string | null): string | null => {
  if (notes) {
    const match = notes.match(/\[MESA:\s*([^\]]+)\]/i);
    if (match) return match[1].trim();
  }
  if (customerName) {
    const trimmed = customerName.trim();
    // Detect "Mesa X - Person" and extract only "Mesa X"
    const dashMatch = trimmed.match(/^([a-zA-ZÁ-ÿ0-9\s]+?)\s*[-–—:]\s*(.+)$/i);
    if (dashMatch && /^mesa\b/i.test(dashMatch[1].trim())) {
      return dashMatch[1].trim();
    }
    const match = trimmed.match(/^mesa[\s:-]*(.*)$/i);
    if (match && match[1]) {
      const rest = match[1].trim();
      if (!rest) return 'Mesa';
      return rest.toLowerCase().startsWith('mesa') ? rest : `Mesa ${rest}`;
    }
    if (/^mesa\b/i.test(trimmed)) {
      return trimmed;
    }
  }
  return null;
};

/**
 * Formats a table customer name as "Mesa X - Person" or simply "Mesa X" if no person is provided.
 * Avoids duplicating table prefixes like "Mesa 1 - Mesa 1 - Person".
 */
export const formatTableCustomerName = (tableName: string, personName?: string | null): string => {
  const cleanTable = tableName ? tableName.trim() : '';
  if (!personName) return cleanTable || 'Cliente';

  let cleanPerson = personName.trim();
  if (!cleanPerson) return cleanTable || 'Cliente';

  // If personName starts with cleanTable prefix, strip it
  if (cleanTable) {
    const prefixRegex = new RegExp(`^${cleanTable}\\s*[-–—:]\\s*`, 'i');
    cleanPerson = cleanPerson.replace(prefixRegex, '').trim();
    // Also strip generic "Mesa:" or "Mesa" prefix if it matches
    const mesaPrefixRegex = /^mesa[\s:-]*/i;
    if (cleanPerson.toLowerCase() === cleanTable.toLowerCase()) {
      return cleanTable;
    }
    if (!cleanPerson) return cleanTable;
    return `${cleanTable} - ${cleanPerson}`;
  }

  return cleanPerson;
};

/**
 * Extracts just the person name from "Mesa X - Person" or returns the name if it's already just a person
 */
export const extractPersonFromCustomerName = (customerName?: string | null, tableName?: string | null): string => {
  if (!customerName) return '';
  const trimmed = customerName.trim();
  const table = tableName ? tableName.trim() : extractTableFromNotes(null, trimmed);

  if (table) {
    const prefixRegex = new RegExp(`^${table}\\s*[-–—:]\\s*`, 'i');
    if (prefixRegex.test(trimmed)) {
      return trimmed.replace(prefixRegex, '').trim();
    }
    if (trimmed.toLowerCase() === table.toLowerCase()) {
      return '';
    }
  }

  // Try generic dash match
  const dashMatch = trimmed.match(/^mesa[\s0-9a-zA-Z]*\s*[-–—:]\s*(.+)$/i);
  if (dashMatch && dashMatch[1]) {
    return dashMatch[1].trim();
  }

  if (/^mesa\b/i.test(trimmed)) {
    return '';
  }

  return trimmed;
};

/**
 * Checks whether an open order came from a Table QR scan or an assigned Table Tablet.
 */
export const isTableQrOrder = (notes?: string | null): boolean => {
  if (!notes) return false;
  return /\[QR_MESA\]/i.test(notes) || /\[TABLET_MESA\]/i.test(notes);
};

/**
 * Checks whether an open order specifically came from an assigned Table Tablet (kiosk mode).
 */
export const isTableTabletOrder = (notes?: string | null): boolean => {
  if (!notes) return false;
  return /\[TABLET_MESA\]/i.test(notes);
};

/**
 * Removes technical order tags (table, QR/tablet, dine-in/takeout/delivery, etc.)
 * so staff only see the human-written order notes.
 */
export const stripOrderTechnicalTags = (notes?: string | null): string => {
  if (!notes) return '';
  return notes
    .replace(/\[MESA:[^\]]+\]/gi, '')
    .replace(/\[QR_MESA\]/gi, '')
    .replace(/\[TABLET_MESA\]/gi, '')
    .replace(/\[COMER AQUÍ\]/gi, '')
    .replace(/\[PARA LLEVAR\]/gi, '')
    .replace(/\[COMPRA AQUÍ\]/gi, '')
    .replace(/\[DELIVERY\]/gi, '')
    .replace(/\[DINE-IN\]/gi, '')
    .replace(/\[PICKUP\]/gi, '')
    .replace(/\[PENDING\]/gi, '')
    .replace(/\[10% LEY\]/gi, '')
    .replace(/\[VALIDA_DIAS:[^\]]+\]/gi, '')
    .replace(/\[ACTUALIZADO\]/gi, '')
    .trim();
};

/**
 * Builds structured notes for an order placed from a table QR code or table tablet.
 */
export const buildTableOrderNotes = (params: {
  tableName: string;
  isTablet?: boolean;
  customerNotes?: string;
}): string => {
  const cleanTable = params.tableName.trim();
  const tags = [
    `[MESA: ${cleanTable}]`,
    params.isTablet ? '[TABLET_MESA]' : '[QR_MESA]',
    '[COMER AQUÍ]',
  ];
  const userNote = params.customerNotes?.trim();
  return userNote ? `${userNote}\n${tags.join(' ')}` : tags.join(' ');
};

/**
 * Resolves a shareable public origin (falls back to https://cobroapp.app in packaged Electron/Capacitor builds).
 */
export const getPublicStoreOrigin = (): string => {
  if (typeof window === 'undefined') return 'https://cobroapp.app';
  const origin = window.location.origin;
  if (!origin || origin.startsWith('file://') || origin.startsWith('capacitor://') || origin === 'null') {
    return 'https://cobroapp.app';
  }
  return origin;
};

/**
 * Builds the unique public URL for a specific table's QR code or assigned tablet.
 */
export const buildTableOrderUrl = (
  origin: string,
  storeIdentifier: string,
  tableName: string,
  options?: { tabletMode?: boolean; sectionName?: string }
): string => {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const encodedStore = encodeURIComponent(storeIdentifier.trim());
  const encodedTable = encodeURIComponent(tableName.trim());
  const params = new URLSearchParams();
  if (options?.tabletMode) {
    params.set('modo', 'tablet');
  }
  if (options?.sectionName?.trim()) {
    params.set('zona', options.sectionName.trim());
  }
  const qs = params.toString();
  return `${cleanOrigin}/mesa/${encodedStore}/${encodedTable}${qs ? `?${qs}` : ''}`;
};


