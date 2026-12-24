import React, { useMemo, useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import {
  FileText,
  Download,
  Loader2,
  ClipboardList,
  Tag,
  AlertTriangle,
  Layers,
  ArrowUpDown,
  RectangleVertical,
  RectangleHorizontal,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Product } from '@/hooks/useProducts';
import type { CompanySettings } from '@/hooks/useCompanySettings';
import { useToast } from '@/hooks/use-toast';
import {
  generateInventoryPDF,
  InventoryPdfColumns,
  InventoryPdfReportType,
  InventoryPdfSortBy,
} from '@/utils/inventoryPdfGenerator';

interface ExportInventoryPdfDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allProducts: Product[];
  filteredProducts: Product[];
  categories: Array<{ id: string; name: string }>;
  hasActiveFilter: boolean;
  activeFilterDescription: string;
  isLowStockFilterActive: boolean;
  companySettings?: CompanySettings | null;
}

type ExportScope = 'all' | 'filtered' | 'category';

const getPresetColumns = (type: InventoryPdfReportType): InventoryPdfColumns => {
  switch (type) {
    case 'price_list':
      return {
        showCode: true,
        showCategory: true,
        showStock: false,
        showCost: false,
        showPrice: true,
        showMargin: false,
        showTotalValue: false,
      };
    case 'low_stock':
      return {
        showCode: false,
        showCategory: true,
        showStock: true,
        showCost: true,
        showPrice: false,
        showMargin: false,
        showTotalValue: true,
      };
    case 'full':
    default:
      return {
        showCode: true,
        showCategory: true,
        showStock: true,
        showCost: true,
        showPrice: true,
        showMargin: false,
        showTotalValue: true,
      };
  }
};

export const ExportInventoryPdfDialog: React.FC<ExportInventoryPdfDialogProps> = ({
  open,
  onOpenChange,
  allProducts,
  filteredProducts,
  categories,
  hasActiveFilter,
  activeFilterDescription,
  isLowStockFilterActive,
  companySettings,
}) => {
  const { toast } = useToast();

  const [reportType, setReportType] = useState<InventoryPdfReportType>(() =>
    isLowStockFilterActive ? 'low_stock' : 'full'
  );
  const [scope, setScope] = useState<ExportScope>(() => (hasActiveFilter ? 'filtered' : 'all'));
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [columns, setColumns] = useState<InventoryPdfColumns>(() =>
    getPresetColumns(isLowStockFilterActive ? 'low_stock' : 'full')
  );
  const [showFinancialSummary, setShowFinancialSummary] = useState(true);
  const [groupByCategory, setGroupByCategory] = useState(false);
  const [sortBy, setSortBy] = useState<InventoryPdfSortBy>('name_asc');
  const [orientation, setOrientation] = useState<'p' | 'l'>(() =>
    isLowStockFilterActive ? 'p' : 'l'
  );
  const [isGenerating, setIsGenerating] = useState(false);

  // Sincronizar defaults al abrir
  useEffect(() => {
    if (open) {
      const initialType: InventoryPdfReportType = isLowStockFilterActive ? 'low_stock' : 'full';
      setReportType(initialType);
      setColumns(getPresetColumns(initialType));
      setScope(hasActiveFilter ? 'filtered' : 'all');
      setOrientation(initialType === 'full' ? 'l' : 'p');
      setShowFinancialSummary(true);
    }
  }, [open, hasActiveFilter, isLowStockFilterActive]);

  const handleSelectReportType = (type: InventoryPdfReportType) => {
    setReportType(type);
    setColumns(getPresetColumns(type));
    setOrientation(type === 'full' ? 'l' : 'p');
    if (type === 'low_stock') {
      setSortBy('stock_asc');
    } else if (sortBy === 'stock_asc') {
      setSortBy('name_asc');
    }
  };

  const toggleColumn = (key: keyof InventoryPdfColumns) => {
    setColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Productos efectivos a exportar
  const targetProducts = useMemo(() => {
    let base: Product[];
    if (scope === 'filtered' && hasActiveFilter) {
      base = filteredProducts;
    } else if (scope === 'category') {
      if (selectedCategoryId === 'uncategorized') {
        base = allProducts.filter((p) => !p.category_id);
      } else if (selectedCategoryId === 'all') {
        base = allProducts;
      } else {
        base = allProducts.filter((p) => p.category_id === selectedCategoryId);
      }
    } else {
      base = allProducts;
    }

    if (reportType === 'low_stock') {
      return base.filter((p) => {
        if (p.track_inventory === false) return false;
        return Number(p.stock || 0) <= Number(p.min_stock || 0);
      });
    }

    return base;
  }, [allProducts, filteredProducts, scope, selectedCategoryId, hasActiveFilter, reportType]);

  const filterSummaryText = useMemo(() => {
    if (scope === 'filtered' && hasActiveFilter) {
      return activeFilterDescription || 'Vista filtrada actual';
    }
    if (scope === 'category') {
      if (selectedCategoryId === 'uncategorized') return 'Categoría: Sin categoría';
      if (selectedCategoryId !== 'all') {
        const cat = categories.find((c) => c.id === selectedCategoryId);
        return `Categoría: ${cat?.name || 'Seleccionada'}`;
      }
    }
    if (reportType === 'low_stock') return 'Productos con stock bajo o agotado';
    if (reportType === 'price_list') return 'Catálogo completo de precios';
    return 'Inventario completo';
  }, [scope, hasActiveFilter, activeFilterDescription, selectedCategoryId, categories, reportType]);

  const handleGenerate = async () => {
    if (targetProducts.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Sin productos para exportar',
        description: 'No hay productos que coincidan con la selección actual.',
      });
      return;
    }

    setIsGenerating(true);
    try {
      // Ceder un tick al navegador para que pinte el spinner antes del cálculo PDF
      await new Promise((resolve) => setTimeout(resolve, 60));

      const { fileName, count } = await generateInventoryPDF({
        products: targetProducts,
        reportType,
        companyInfo: {
          name: companySettings?.company_name,
          logo: companySettings?.logo_url,
          rnc: companySettings?.rnc,
          phone: companySettings?.phone,
          address: companySettings?.address,
          email: companySettings?.email,
        },
        filterSummary: filterSummaryText,
        columns,
        showFinancialSummary,
        groupByCategory,
        sortBy,
        orientation,
      });

      toast({
        title: 'PDF generado correctamente',
        description: `Se exportaron ${count.toLocaleString('es-DO')} productos en "${fileName}".`,
      });
      onOpenChange(false);
    } catch (error: any) {
      console.error('Error generando PDF de inventario:', error);
      toast({
        variant: 'destructive',
        title: 'Error al generar PDF',
        description: error?.message || 'Ocurrió un problema al crear el archivo PDF.',
      });
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isGenerating && onOpenChange(next)}>
      <DialogContent className="sm:max-w-[580px] max-h-[90vh] overflow-y-auto rounded-2xl p-5 sm:p-6 gap-5">
        <DialogHeader className="space-y-1">
          <DialogTitle className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <FileText className="h-5 w-5 text-emerald-500" />
            </div>
            Exportar Inventario a PDF
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            Elige el formato y los datos que deseas incluir en tu reporte descargable.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* 1. Tipo de Reporte */}
          <div className="space-y-2">
            <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Tipo de Reporte
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                {
                  id: 'full' as const,
                  title: 'Inventario Completo',
                  desc: 'Stock, costos y valoración',
                  icon: ClipboardList,
                  activeClass: 'border-emerald-500/60 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
                },
                {
                  id: 'price_list' as const,
                  title: 'Lista de Precios',
                  desc: 'Sin costos, para clientes',
                  icon: Tag,
                  activeClass: 'border-blue-500/60 bg-blue-500/10 text-blue-600 dark:text-blue-400',
                },
                {
                  id: 'low_stock' as const,
                  title: 'Stock Bajo',
                  desc: 'Lista de reposición',
                  icon: AlertTriangle,
                  activeClass: 'border-destructive/60 bg-destructive/10 text-destructive',
                },
              ].map((preset) => {
                const Icon = preset.icon;
                const active = reportType === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectReportType(preset.id)}
                    className={cn(
                      'flex flex-col items-start text-left p-3 rounded-xl border transition-all active:scale-[0.98]',
                      active
                        ? preset.activeClass
                        : 'border-border/60 bg-muted/30 hover:bg-muted/60 text-foreground'
                    )}
                  >
                    <Icon className="h-4 w-4 mb-1.5" />
                    <span className="text-xs font-bold leading-tight">{preset.title}</span>
                    <span className="text-[10px] opacity-75 mt-0.5 leading-snug">{preset.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Alcance de Productos */}
          <div className="space-y-2">
            <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Productos a Incluir
            </Label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={cn(
                  'px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors',
                  scope === 'all'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-muted/40 border-border/60 text-muted-foreground hover:text-foreground'
                )}
              >
                Todo el inventario ({allProducts.length.toLocaleString('es-DO')})
              </button>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => setScope('filtered')}
                  className={cn(
                    'px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors',
                    scope === 'filtered'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-muted/40 border-border/60 text-muted-foreground hover:text-foreground'
                  )}
                >
                  Vista filtrada ({filteredProducts.length.toLocaleString('es-DO')})
                </button>
              )}

              <button
                type="button"
                onClick={() => setScope('category')}
                className={cn(
                  'px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors',
                  scope === 'category'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-muted/40 border-border/60 text-muted-foreground hover:text-foreground'
                )}
              >
                Por categoría
              </button>
            </div>

            {scope === 'category' && (
              <div className="pt-1">
                <Select value={selectedCategoryId} onValueChange={setSelectedCategoryId}>
                  <SelectTrigger className="rounded-xl bg-muted/40 border-border/60 h-9 text-xs">
                    <SelectValue placeholder="Seleccionar categoría" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas las categorías</SelectItem>
                    <SelectItem value="uncategorized">Sin categoría</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {/* 3. Columnas a Mostrar */}
          <div className="space-y-2">
            <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Columnas y Secciones
            </Label>
            <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-muted/25 border border-border/50">
              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1 px-1.5 rounded-lg hover:bg-muted/40">
                <span>Código (barras/int.)</span>
                <Switch checked={columns.showCode} onCheckedChange={() => toggleColumn('showCode')} />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1 px-1.5 rounded-lg hover:bg-muted/40">
                <span>Categoría</span>
                <Switch
                  checked={columns.showCategory}
                  onCheckedChange={() => toggleColumn('showCategory')}
                  disabled={groupByCategory}
                />
              </label>

              {reportType !== 'low_stock' && (
                <label className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1 px-1.5 rounded-lg hover:bg-muted/40">
                  <span>Stock actual</span>
                  <Switch checked={columns.showStock} onCheckedChange={() => toggleColumn('showStock')} />
                </label>
              )}

              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1 px-1.5 rounded-lg hover:bg-muted/40">
                <span>Precio de venta</span>
                <Switch checked={columns.showPrice} onCheckedChange={() => toggleColumn('showPrice')} />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1 px-1.5 rounded-lg hover:bg-muted/40">
                <span>Costo unitario</span>
                <Switch checked={columns.showCost} onCheckedChange={() => toggleColumn('showCost')} />
              </label>

              {reportType !== 'low_stock' && (
                <label className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1 px-1.5 rounded-lg hover:bg-muted/40">
                  <span className={cn(!(columns.showCost && columns.showPrice) && 'opacity-50')}>
                    Margen (%)
                  </span>
                  <Switch
                    checked={columns.showMargin && columns.showCost && columns.showPrice}
                    onCheckedChange={() => toggleColumn('showMargin')}
                    disabled={!(columns.showCost && columns.showPrice)}
                  />
                </label>
              )}

              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1 px-1.5 rounded-lg hover:bg-muted/40">
                <span className={cn(!(columns.showPrice || columns.showCost) && 'opacity-50')}>
                  {reportType === 'low_stock' ? 'Costo est. compra' : 'Valor total'}
                </span>
                <Switch
                  checked={columns.showTotalValue && (columns.showPrice || columns.showCost)}
                  onCheckedChange={() => toggleColumn('showTotalValue')}
                  disabled={!(columns.showPrice || columns.showCost)}
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1 px-1.5 rounded-lg hover:bg-muted/40">
                <span>Resumen superior</span>
                <Switch checked={showFinancialSummary} onCheckedChange={setShowFinancialSummary} />
              </label>
            </div>
          </div>

          {/* 4. Organización y Orientación */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <ArrowUpDown className="h-3.5 w-3.5" />
                Ordenar por
              </Label>
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as InventoryPdfSortBy)}>
                <SelectTrigger className="rounded-xl bg-muted/40 border-border/60 h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name_asc">Nombre (A - Z)</SelectItem>
                  <SelectItem value="category_asc">Categoría (A - Z)</SelectItem>
                  <SelectItem value="stock_asc">Stock (menor a mayor)</SelectItem>
                  <SelectItem value="stock_desc">Stock (mayor a menor)</SelectItem>
                  <SelectItem value="price_desc">Precio (mayor a menor)</SelectItem>
                  <SelectItem value="price_asc">Precio (menor a mayor)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Orientación de Hoja
              </Label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setOrientation('p')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 h-9 rounded-xl border text-xs font-semibold transition-colors',
                    orientation === 'p'
                      ? 'bg-emerald-600/15 border-emerald-500/60 text-emerald-600 dark:text-emerald-400'
                      : 'bg-muted/40 border-border/60 text-muted-foreground hover:text-foreground'
                  )}
                >
                  <RectangleVertical className="h-3.5 w-3.5" />
                  Vertical
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('l')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 h-9 rounded-xl border text-xs font-semibold transition-colors',
                    orientation === 'l'
                      ? 'bg-emerald-600/15 border-emerald-500/60 text-emerald-600 dark:text-emerald-400'
                      : 'bg-muted/40 border-border/60 text-muted-foreground hover:text-foreground'
                  )}
                >
                  <RectangleHorizontal className="h-3.5 w-3.5" />
                  Horizontal
                </button>
              </div>
            </div>
          </div>

          {/* Agrupar por categoría */}
          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/25 border border-border/50 cursor-pointer hover:bg-muted/40 transition-colors">
            <div className="flex items-center gap-2.5">
              <Layers className="h-4 w-4 text-emerald-500 shrink-0" />
              <div>
                <p className="text-xs font-semibold">Agrupar productos por categoría</p>
                <p className="text-[11px] text-muted-foreground">
                  Separa el documento en secciones con subtítulos y conteo por cada categoría
                </p>
              </div>
            </div>
            <Switch checked={groupByCategory} onCheckedChange={setGroupByCategory} />
          </label>
        </div>

        <DialogFooter className="flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-border/50">
          <div className="flex items-center justify-center sm:justify-start gap-2">
            <Badge
              variant="secondary"
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-bold',
                targetProducts.length === 0 && 'bg-destructive/15 text-destructive'
              )}
            >
              {targetProducts.length.toLocaleString('es-DO')}{' '}
              {targetProducts.length === 1 ? 'producto' : 'productos'}
            </Badge>
            <span className="text-[11px] text-muted-foreground truncate max-w-[200px]">
              {orientation === 'l' ? 'A4 Horizontal' : 'A4 Vertical'}
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isGenerating}
              className="flex-1 sm:flex-none rounded-xl"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating || targetProducts.length === 0}
              className="flex-1 sm:flex-none bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl gap-2 shadow-md shadow-emerald-600/20"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generando...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  Descargar PDF
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
