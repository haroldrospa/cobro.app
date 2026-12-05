import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Input } from '@/components/ui/input';
import {
  QrCode,
  Download,
  Printer,
  Copy,
  Check,
  ExternalLink,
  Smartphone,
  Tablet,
  Search,
  Utensils,
  Sparkles,
  Share2,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useTableConfig } from '@/hooks/useTableConfig';
import { useUserStore } from '@/hooks/useUserStore';
import { useCompanySettings } from '@/hooks/useCompanySettings';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { buildTableOrderUrl, getPublicStoreOrigin } from '@/utils/tableUtils';

interface TableQRDialogProps {
  isOpen: boolean;
  onClose: () => void;
  initialTableName?: string | null;
  initialSectionId?: string | null;
}

interface FlatTableItem {
  tableName: string;
  sectionId: string;
  sectionName: string;
}

const escapeHtml = (str: string) =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const TableQRDialog: React.FC<TableQRDialogProps> = ({
  isOpen,
  onClose,
  initialTableName = null,
  initialSectionId = null,
}) => {
  const { sections } = useTableConfig();
  const { data: userStore } = useUserStore();
  const { settings: companySettings } = useCompanySettings();
  const { toast } = useToast();

  const [selectedSectionId, setSelectedSectionId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTable, setSelectedTable] = useState<FlatTableItem | null>(null);
  const [qrMode, setQrMode] = useState<'qr' | 'tablet'>('qr');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const singleQrContainerRef = useRef<HTMLDivElement>(null);
  const batchQrContainerRef = useRef<HTMLDivElement>(null);

  const storeIdentifier = userStore?.slug || userStore?.store_code || '';
  const storeName = companySettings?.company_name || userStore?.store_name || 'Mi Negocio';
  const logoUrl = companySettings?.logo_url || null;
  const origin = getPublicStoreOrigin();

  const allTables = useMemo<FlatTableItem[]>(() => {
    return sections.flatMap((sec) =>
      sec.tables.map((t) => ({
        tableName: t,
        sectionId: sec.id,
        sectionName: sec.name,
      }))
    );
  }, [sections]);

  // Sync initial selection whenever dialog opens or initial props change
  useEffect(() => {
    if (!isOpen) return;

    if (initialSectionId && sections.some((s) => s.id === initialSectionId)) {
      setSelectedSectionId(initialSectionId);
    } else {
      setSelectedSectionId('all');
    }

    if (initialTableName) {
      const found = allTables.find(
        (t) => t.tableName.toLowerCase().trim() === initialTableName.toLowerCase().trim()
      );
      if (found) {
        setSelectedTable(found);
        return;
      }
      // Custom table not in configured list
      setSelectedTable({
        tableName: initialTableName,
        sectionId: 'custom',
        sectionName: 'Mesa Personalizada',
      });
      return;
    }

    if (allTables.length > 0) {
      setSelectedTable((prev) => {
        if (prev && allTables.some((t) => t.tableName === prev.tableName)) return prev;
        return allTables[0];
      });
    }
  }, [isOpen, initialTableName, initialSectionId, allTables, sections]);

  const filteredTables = useMemo(() => {
    let list = allTables;
    if (selectedSectionId !== 'all') {
      list = list.filter((t) => t.sectionId === selectedSectionId);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (t) =>
          t.tableName.toLowerCase().includes(q) ||
          t.sectionName.toLowerCase().includes(q)
      );
    }
    return list;
  }, [allTables, selectedSectionId, searchQuery]);

  const activeTable = selectedTable || filteredTables[0] || allTables[0] || null;

  const activeUrl = useMemo(() => {
    if (!storeIdentifier || !activeTable) return '';
    return buildTableOrderUrl(origin, storeIdentifier, activeTable.tableName, {
      tabletMode: qrMode === 'tablet',
      sectionName: activeTable.sectionName !== 'Mesa Personalizada' ? activeTable.sectionName : undefined,
    });
  }, [origin, storeIdentifier, activeTable, qrMode]);

  const handleCopyUrl = async () => {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopiedUrl(true);
      toast({
        title: qrMode === 'tablet' ? 'Enlace de Tablet copiado' : 'Enlace de Mesa copiado',
        description:
          qrMode === 'tablet'
            ? `Ábrelo en el navegador de la tablet asignada a ${activeTable?.tableName}.`
            : `Enlace directo para ordenar desde ${activeTable?.tableName}.`,
      });
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      toast({
        variant: 'destructive',
        title: 'No se pudo copiar',
        description: 'Copia el enlace manualmente desde el recuadro.',
      });
    }
  };

  const handleOpenPreview = () => {
    if (!activeUrl) return;
    window.open(activeUrl, '_blank', 'noopener,noreferrer');
  };

  const handleShareWhatsApp = () => {
    if (!activeUrl || !activeTable) return;
    const text =
      qrMode === 'tablet'
        ? `Enlace de Tablet para *${activeTable.tableName}* en *${storeName}*:\n${activeUrl}`
        : `Ordena rápido desde *${activeTable.tableName}* en *${storeName}*:\n${activeUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const serializeSvgWithEmbeddedImages = async (svg: SVGElement): Promise<string> => {
    const svgClone = svg.cloneNode(true) as SVGElement;
    const images = svgClone.querySelectorAll('image');
    for (const imgEl of Array.from(images)) {
      const href = imgEl.getAttribute('href') || imgEl.getAttribute('xlink:href');
      if (!href || href.startsWith('data:')) continue;
      try {
        const res = await fetch(href);
        const blob = await res.blob();
        const base64 = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.readAsDataURL(blob);
        });
        imgEl.setAttribute('href', base64);
        imgEl.removeAttribute('xlink:href');
      } catch {
        imgEl.remove();
      }
    }
    return new XMLSerializer().serializeToString(svgClone);
  };

  // Download a high-resolution ready-to-print PNG card for the selected table
  const handleDownloadSingleCard = async () => {
    if (!singleQrContainerRef.current || !activeTable) return;
    const svg = singleQrContainerRef.current.querySelector('svg');
    if (!svg) return;

    setIsDownloading(true);
    try {
      const svgData = await serializeSvgWithEmbeddedImages(svg);
      const qrImage = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
      });

      const width = 900;
      const height = 1180;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not supported');

      // White card background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);

      // Top dark banner
      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, width, 250);

      // Emerald accent strip
      ctx.fillStyle = '#10b981';
      ctx.fillRect(0, 242, width, 12);

      // Store Name
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 44px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(storeName.toUpperCase().slice(0, 28), width / 2, 110);

      // Subtitle
      ctx.fillStyle = '#a1a1aa';
      ctx.font = '700 24px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText(
        qrMode === 'tablet' ? 'TABLET DE AUTO-PEDIDO' : 'MENÚ DIGITAL • PEDIDO RÁPIDO',
        width / 2,
        165
      );

      // Section pill
      ctx.fillStyle = '#10b981';
      ctx.font = '800 22px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText(activeTable.sectionName.toUpperCase(), width / 2, 215);

      // Big Table Name
      ctx.fillStyle = '#09090b';
      ctx.font = '900 76px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText(activeTable.tableName.toUpperCase(), width / 2, 355);

      // QR frame
      const qrSize = 540;
      const qrX = (width - qrSize) / 2;
      const qrY = 405;

      ctx.strokeStyle = '#e4e4e7';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(qrX - 30, qrY - 30, qrSize + 60, qrSize + 60, 36);
      ctx.stroke();

      ctx.drawImage(qrImage, qrX, qrY, qrSize, qrSize);

      // Scan instructions
      ctx.fillStyle = '#059669';
      ctx.font = '900 34px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText('ESCANEA Y ORDENA AL INSTANTE', width / 2, 1055);

      ctx.fillStyle = '#52525b';
      ctx.font = '600 24px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText('Apunta con la cámara de tu celular • Sin descargas', width / 2, 1105);

      // Outer border
      ctx.strokeStyle = '#d4d4d8';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, width - 4, height - 4);

      const safeFile = activeTable.tableName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-');
      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `qr-${safeFile}${qrMode === 'tablet' ? '-tablet' : ''}.png`;
      link.href = pngUrl;
      link.click();

      toast({
        title: 'Tarjeta QR descargada',
        description: `Lista para imprimir y colocar en ${activeTable.tableName}.`,
      });
    } catch (err) {
      console.error('Error generating QR card PNG:', err);
      toast({
        variant: 'destructive',
        title: 'Error al descargar',
        description: 'No se pudo generar la imagen del código QR.',
      });
    } finally {
      setIsDownloading(false);
    }
  };

  // Print one or multiple table QR cards in a clean print sheet
  const handlePrintCards = (tablesToPrint: FlatTableItem[]) => {
    if (!batchQrContainerRef.current || tablesToPrint.length === 0) return;

    const cardsHtml: string[] = [];
    tablesToPrint.forEach((item) => {
      const el = batchQrContainerRef.current?.querySelector(
        `[data-qr-table="${CSS.escape(item.tableName)}"] svg`
      );
      if (!el) return;
      const svgMarkup = new XMLSerializer().serializeToString(el);
      cardsHtml.push(`
        <div class="qr-card">
          <div class="card-top">
            <div class="store-name">${escapeHtml(storeName)}</div>
            <div class="zone-pill">${escapeHtml(item.sectionName)}</div>
          </div>
          <div class="table-title">${escapeHtml(item.tableName)}</div>
          <div class="qr-box">${svgMarkup}</div>
          <div class="cta-main">${qrMode === 'tablet' ? 'TABLET DE MESA' : 'ESCANEA PARA ORDENAR'}</div>
          <div class="cta-sub">Apunta con la cámara • Tu pedido llega directo a esta mesa</div>
        </div>
      `);
    });

    if (cardsHtml.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Error al imprimir',
        description: 'No se encontraron códigos QR para imprimir.',
      });
      return;
    }

    const isSingle = cardsHtml.length === 1;
    const printWin = window.open('', '_blank', 'width=920,height=720');
    if (!printWin) {
      toast({
        variant: 'destructive',
        title: 'Ventana bloqueada',
        description: 'Permite ventanas emergentes para imprimir las tarjetas QR.',
      });
      return;
    }

    printWin.document.write(`
      <!doctype html>
      <html lang="es">
      <head>
        <meta charset="utf-8" />
        <title>Códigos QR de Mesas - ${escapeHtml(storeName)}</title>
        <style>
          @page { size: letter; margin: 10mm; }
          * { box-sizing: border-box; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
          body { margin: 0; padding: 12px; background: #fff; color: #09090b; }
          .toolbar {
            display: flex; align-items: center; justify-content: space-between;
            margin-bottom: 16px; padding: 12px 16px; border-radius: 12px;
            background: #f4f4f5; border: 1px solid #e4e4e7;
          }
          .toolbar button {
            background: #059669; color: #fff; border: none; border-radius: 10px;
            padding: 10px 18px; font-weight: 800; font-size: 13px; cursor: pointer;
          }
          .grid {
            display: grid;
            grid-template-columns: ${isSingle ? 'minmax(280px, 380px)' : 'repeat(2, 1fr)'};
            gap: 14mm 10mm;
            justify-content: center;
          }
          .qr-card {
            border: 1.5px dashed #a1a1aa;
            border-radius: 18px;
            overflow: hidden;
            text-align: center;
            padding-bottom: 16px;
            page-break-inside: avoid;
            break-inside: avoid;
            background: #fff;
          }
          .card-top {
            background: #09090b;
            color: #fff;
            padding: 14px 12px 12px;
            border-bottom: 4px solid #10b981;
          }
          .store-name {
            font-size: 16px; font-weight: 900; letter-spacing: 0.04em; text-transform: uppercase;
            white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
          }
          .zone-pill {
            display: inline-block; margin-top: 5px; font-size: 10px; font-weight: 800;
            text-transform: uppercase; letter-spacing: 0.1em; color: #34d399;
          }
          .table-title {
            font-size: 28px; font-weight: 900; margin: 14px 8px 10px; color: #09090b;
            text-transform: uppercase; letter-spacing: -0.02em;
          }
          .qr-box {
            display: inline-flex; padding: 12px; border: 2px solid #e4e4e7; border-radius: 16px;
            background: #fff;
          }
          .qr-box svg { width: 170px; height: 170px; display: block; }
          .cta-main {
            margin-top: 12px; font-size: 13px; font-weight: 900; color: #059669;
            letter-spacing: 0.04em;
          }
          .cta-sub {
            margin-top: 4px; font-size: 10.5px; color: #52525b; padding: 0 14px; font-weight: 600;
          }
          @media print {
            body { padding: 0; }
            .toolbar { display: none !important; }
          }
        </style>
      </head>
      <body>
        <div class="toolbar">
          <div>
            <strong>${escapeHtml(storeName)}</strong> — ${cardsHtml.length} ${cardsHtml.length === 1 ? 'tarjeta QR' : 'tarjetas QR'} listas para imprimir y recortar
          </div>
          <button onclick="window.print()">Imprimir Ahora</button>
        </div>
        <div class="grid">${cardsHtml.join('')}</div>
      </body>
      </html>
    `);
    printWin.document.close();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[96vw] sm:max-w-4xl w-full p-0 overflow-hidden bg-background border-border rounded-2xl shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <DialogHeader className="p-4 sm:p-5 border-b border-border/60 bg-gradient-to-r from-emerald-500/10 via-amber-500/5 to-transparent flex flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-left min-w-0">
            <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
              <QrCode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base sm:text-xl font-black text-foreground flex items-center gap-2 flex-wrap">
                Códigos QR y Tablets por Mesa
                <Badge variant="outline" className="text-[10px] font-bold border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  {allTables.length} mesas
                </Badge>
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Cada mesa tiene un QR y enlace único. Todo lo que pidan los clientes llegará identificado con esa mesa.
              </DialogDescription>
            </div>
          </div>

          {filteredTables.length > 0 && storeIdentifier && (
            <Button
              type="button"
              size="sm"
              onClick={() => handlePrintCards(filteredTables)}
              className="h-9 text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shrink-0 shadow-sm mr-6 sm:mr-8"
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                Imprimir {selectedSectionId === 'all' ? 'Todos' : 'Zona'} ({filteredTables.length})
              </span>
              <span className="sm:hidden">Imprimir ({filteredTables.length})</span>
            </Button>
          )}
        </DialogHeader>

        {!storeIdentifier ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto">
              <QrCode className="h-7 w-7" />
            </div>
            <h3 className="text-base font-bold text-foreground">Activa tu tienda online primero</h3>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Para generar los códigos QR únicos de tus mesas necesitas tener tu tienda configurada en{' '}
              <strong>Configuración → Mi Tienda Online</strong>.
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
            {/* Left Sidebar: Zone filter + Table List */}
            <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-border/60 flex flex-col min-h-0 max-h-[210px] md:max-h-none bg-muted/20">
              <div className="p-3 space-y-2.5 border-b border-border/50 shrink-0">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Buscar mesa o zona..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-8 pl-8 text-xs bg-background rounded-xl"
                  />
                </div>

                {/* Zone Pills */}
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setSelectedSectionId('all')}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all border shrink-0',
                      selectedSectionId === 'all'
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background border-border/60 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Todas ({allTables.length})
                  </button>
                  {sections.map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setSelectedSectionId(sec.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all border shrink-0',
                        selectedSectionId === sec.id
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background border-border/60 text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {sec.name} ({sec.tables.length})
                    </button>
                  ))}
                </div>
              </div>

              <ScrollArea className="flex-1 p-2.5">
                {filteredTables.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    No hay mesas que coincidan con tu búsqueda.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 gap-1.5">
                    {filteredTables.map((item) => {
                      const isActive =
                        activeTable?.tableName.toLowerCase() === item.tableName.toLowerCase();
                      return (
                        <button
                          key={`${item.sectionId}-${item.tableName}`}
                          type="button"
                          onClick={() => setSelectedTable(item)}
                          className={cn(
                            'flex items-center gap-2 p-2.5 rounded-xl border text-left transition-all',
                            isActive
                              ? 'bg-emerald-500/10 border-emerald-500 text-foreground shadow-xs ring-1 ring-emerald-500/30'
                              : 'bg-card border-border/60 text-foreground hover:border-border hover:bg-muted/50'
                          )}
                        >
                          <div
                            className={cn(
                              'h-7 w-7 rounded-lg flex items-center justify-center shrink-0',
                              isActive
                                ? 'bg-emerald-600 text-white'
                                : 'bg-muted text-muted-foreground'
                            )}
                          >
                            <Utensils className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold truncate">{item.tableName}</p>
                            <p className="text-[10px] text-muted-foreground truncate">
                              {item.sectionName}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </ScrollArea>
            </div>

            {/* Right Pane: Selected Table QR & Tablet Link */}
            <div className="md:col-span-7 flex flex-col min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">
              {activeTable && (
                <>
                  {/* Mode Switcher: QR on Table vs Tablet assigned to Table */}
                  <div className="grid grid-cols-2 gap-2 p-1 bg-muted/60 rounded-xl border border-border/60">
                    <button
                      type="button"
                      onClick={() => setQrMode('qr')}
                      className={cn(
                        'flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition-all',
                        qrMode === 'qr'
                          ? 'bg-background text-foreground shadow-xs border border-border/60'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <Smartphone className="h-3.5 w-3.5 text-emerald-500" />
                      <span>QR en Mesa (Celular)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrMode('tablet')}
                      className={cn(
                        'flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition-all',
                        qrMode === 'tablet'
                          ? 'bg-background text-foreground shadow-xs border border-border/60'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <Tablet className="h-3.5 w-3.5 text-amber-500" />
                      <span>Tablet Asignada (Kiosco)</span>
                    </button>
                  </div>

                  {/* Visual Table QR Card Preview */}
                  <div className="flex flex-col items-center">
                    <div className="w-full max-w-[300px] rounded-3xl overflow-hidden border border-border shadow-lg bg-white text-zinc-950">
                      <div className="bg-zinc-950 text-white px-4 py-3 text-center border-b-4 border-emerald-500">
                        <p className="text-xs font-black tracking-wider uppercase truncate">
                          {storeName}
                        </p>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400 mt-0.5">
                          {activeTable.sectionName}
                        </p>
                      </div>

                      <div className="p-5 flex flex-col items-center text-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-2xl font-black tracking-tight uppercase text-zinc-950">
                            {activeTable.tableName}
                          </span>
                          {qrMode === 'tablet' && (
                            <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 border border-amber-500/30">
                              Tablet
                            </span>
                          )}
                        </div>

                        <div
                          ref={singleQrContainerRef}
                          className="p-3 bg-white rounded-2xl border-2 border-zinc-200 shadow-inner"
                        >
                          <QRCodeSVG
                            value={activeUrl}
                            size={185}
                            level="H"
                            includeMargin={false}
                            imageSettings={
                              logoUrl
                                ? {
                                    src: logoUrl,
                                    x: undefined,
                                    y: undefined,
                                    height: 36,
                                    width: 36,
                                    excavate: true,
                                  }
                                : undefined
                            }
                          />
                        </div>

                        <div className="space-y-0.5">
                          <p className="text-xs font-black text-emerald-600 uppercase tracking-wide flex items-center justify-center gap-1">
                            <Sparkles className="h-3 w-3" />
                            {qrMode === 'tablet'
                              ? 'Escanea en la Tablet para abrir'
                              : 'Escanea para ordenar rápido'}
                          </p>
                          <p className="text-[10px] text-zinc-500 font-medium">
                            {qrMode === 'tablet'
                              ? 'Bloquea la tablet en esta mesa para pedidos continuos'
                              : 'Sin registros • El pedido sale directo a esta mesa'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Unique Link Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground">
                      <span>
                        {qrMode === 'tablet'
                          ? `Enlace único para Tablet (${activeTable.tableName})`
                          : `Enlace único de ${activeTable.tableName}`}
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Sin inicio de sesión
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 p-2 rounded-xl bg-muted/50 border border-border/70">
                      <code className="flex-1 text-[11px] font-mono text-foreground truncate px-1 select-all">
                        {activeUrl}
                      </code>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={handleCopyUrl}
                        className="h-7 px-2.5 text-xs font-bold gap-1 shrink-0"
                      >
                        {copiedUrl ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                            <span className="text-emerald-600">Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copiar</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={handleDownloadSingleCard}
                      disabled={isDownloading}
                      className="h-9 text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {isDownloading ? 'Generando...' : 'Descargar PNG'}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handlePrintCards([activeTable])}
                      className="h-9 text-xs font-bold gap-1.5 rounded-xl"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Imprimir
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleOpenPreview}
                      className="h-9 text-xs font-bold gap-1.5 rounded-xl"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Probar Menú
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleShareWhatsApp}
                      className="h-9 text-xs font-bold gap-1.5 rounded-xl text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      Enviar Link
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Hidden batch SVG container used for crisp vector multi-card printing */}
        {storeIdentifier && (
          <div ref={batchQrContainerRef} className="hidden" aria-hidden="true">
            {filteredTables.map((item) => {
              const url = buildTableOrderUrl(origin, storeIdentifier, item.tableName, {
                tabletMode: qrMode === 'tablet',
                sectionName: item.sectionName,
              });
              return (
                <div key={`batch-${item.sectionId}-${item.tableName}`} data-qr-table={item.tableName}>
                  <QRCodeSVG value={url} size={200} level="M" includeMargin={false} />
                </div>
              );
            })}
            {activeTable &&
              !filteredTables.some((t) => t.tableName === activeTable.tableName) && (
                <div data-qr-table={activeTable.tableName}>
                  <QRCodeSVG value={activeUrl} size={200} level="M" includeMargin={false} />
                </div>
              )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default TableQRDialog;
