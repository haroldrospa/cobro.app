import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  Package,
  DollarSign,
  TrendingUp,
  Flame,
  Crown,
  Layers,
  Search,
  XCircle,
  ArrowUpDown,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BarChart3,
  PieChart as PieChartIcon,
  ChevronRight,
  Sparkles,
  Receipt,
} from 'lucide-react';

export interface SoldProductStat {
  id: string;
  name: string;
  quantity: number;
  revenue: number;
  cost: number;
  profit: number;
  margin: number;
  avgPrice: number;
  salesCount: number;
  hasCost: boolean;
  category: string;
  categoryId: string;
}

export type ProductMetricKey = 'quantity' | 'revenue' | 'profit';

interface ProductsSoldAnalyticsProps {
  data: SoldProductStat[];
  isLoading: boolean;
  productSearch: string;
  onProductSearchChange: (value: string) => void;
  categoryFilter: string;
  onCategoryFilterChange: (value: string) => void;
  sortBy: ProductMetricKey;
  onSortByChange: (value: ProductMetricKey) => void;
  onSelectProduct: (product: SoldProductStat) => void;
}

const CATEGORY_COLORS = [
  '#10b981', // emerald
  '#f59e0b', // amber
  '#06b6d4', // cyan
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#3b82f6', // blue
  '#f97316', // orange
  '#14b8a6', // teal
  '#84cc16', // lime
  '#64748b', // slate
];

const METRIC_META: Record<
  ProductMetricKey,
  {
    label: string;
    shortLabel: string;
    description: string;
    color: string;
    colorSecondary: string;
    badgeClass: string;
    textClass: string;
    formatValue: (v: number) => string;
    formatCompact: (v: number) => string;
  }
> = {
  quantity: {
    label: 'Más Consumidos',
    shortLabel: 'Unidades',
    description: 'Productos con mayor volumen de unidades vendidas',
    color: '#10b981',
    colorSecondary: '#34d399',
    badgeClass: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    formatValue: (v) =>
      `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })} uds`,
    formatCompact: (v) =>
      v >= 1000000
        ? `${(v / 1000000).toFixed(1)}M`
        : v >= 1000
          ? `${(v / 1000).toFixed(1)}k`
          : `${Number(v.toFixed(0))}`,
  },
  revenue: {
    label: 'Más Dinero',
    shortLabel: 'Ingresos',
    description: 'Productos que generan mayor volumen de facturación',
    color: '#f59e0b',
    colorSecondary: '#fbbf24',
    badgeClass: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
    textClass: 'text-amber-600 dark:text-amber-400',
    formatValue: (v) =>
      `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    formatCompact: (v) =>
      v >= 1000000
        ? `$${(v / 1000000).toFixed(1)}M`
        : v >= 1000
          ? `$${(v / 1000).toFixed(0)}k`
          : `$${Number(v.toFixed(0))}`,
  },
  profit: {
    label: 'Mayor Ganancia',
    shortLabel: 'Utilidad',
    description: 'Productos que aportan mayor utilidad estimada (Ingresos - Costo)',
    color: '#06b6d4',
    colorSecondary: '#22d3ee',
    badgeClass: 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30',
    textClass: 'text-cyan-600 dark:text-cyan-400',
    formatValue: (v) =>
      `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    formatCompact: (v) =>
      v >= 1000000
        ? `$${(v / 1000000).toFixed(1)}M`
        : v >= 1000
          ? `$${(v / 1000).toFixed(0)}k`
          : `$${Number(v.toFixed(0))}`,
  },
};

const formatCurrency = (val: number) =>
  `$${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const truncateLabel = (name: string, maxLen = 20) => {
  if (!name) return '';
  return name.length > maxLen ? `${name.slice(0, maxLen - 1)}…` : name;
};

export const ProductsSoldAnalytics: React.FC<ProductsSoldAnalyticsProps> = ({
  data,
  isLoading,
  productSearch,
  onProductSearchChange,
  categoryFilter,
  onCategoryFilterChange,
  sortBy,
  onSortByChange,
  onSelectProduct,
}) => {
  const [topN, setTopN] = useState<number>(10);
  const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>('desc');

  const activeMetric = METRIC_META[sortBy];

  // Unique categories present in the sold products
  const availableCategories = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    data.forEach((item) => {
      const existing = map.get(item.category);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(item.category, { id: item.category, name: item.category, count: 1 });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [data]);

  // Filter by selected category (applies to KPIs, bar chart, and table)
  const categoryScopedData = useMemo(() => {
    if (categoryFilter === 'all') return data;
    return data.filter((item) => item.category === categoryFilter);
  }, [data, categoryFilter]);

  // Totals for the scoped dataset
  const totals = useMemo(() => {
    return categoryScopedData.reduce(
      (acc, item) => {
        acc.quantity += item.quantity;
        acc.revenue += item.revenue;
        acc.cost += item.cost;
        acc.profit += item.profit;
        return acc;
      },
      { quantity: 0, revenue: 0, cost: 0, profit: 0 }
    );
  }, [categoryScopedData]);

  // KPI Leaders
  const leaders = useMemo(() => {
    if (categoryScopedData.length === 0) {
      return { topConsumed: null, topRevenue: null, topProfit: null };
    }
    let topConsumed = categoryScopedData[0];
    let topRevenue = categoryScopedData[0];
    let topProfit = categoryScopedData[0];

    for (const item of categoryScopedData) {
      if (item.quantity > topConsumed.quantity) topConsumed = item;
      if (item.revenue > topRevenue.revenue) topRevenue = item;
      if (item.profit > topProfit.profit) topProfit = item;
    }

    return { topConsumed, topRevenue, topProfit };
  }, [categoryScopedData]);

  // Sorted list (for charts and table)
  const sortedScopedData = useMemo(() => {
    const factor = sortDirection === 'desc' ? 1 : -1;
    return [...categoryScopedData].sort((a, b) => {
      const diff = (b[sortBy] - a[sortBy]) * factor;
      if (diff !== 0) return diff;
      return b.revenue - a.revenue;
    });
  }, [categoryScopedData, sortBy, sortDirection]);

  // Bar Chart data (Top N or Bottom N depending on sortDirection)
  const chartProducts = useMemo(() => {
    return sortedScopedData.slice(0, topN).map((item, idx) => ({
      ...item,
      rank: idx + 1,
      shortName: truncateLabel(item.name, 20),
      metricValue: item[sortBy],
      qtyShare: totals.quantity > 0 ? (item.quantity / totals.quantity) * 100 : 0,
      revShare: totals.revenue > 0 ? (item.revenue / totals.revenue) * 100 : 0,
    }));
  }, [sortedScopedData, topN, sortBy, totals]);

  // Pareto / concentration insight for top 5
  const top5Share = useMemo(() => {
    if (categoryScopedData.length === 0) return 0;
    const totalForMetric = totals[sortBy];
    if (totalForMetric <= 0) return 0;
    const top5Sum = [...categoryScopedData]
      .sort((a, b) => b[sortBy] - a[sortBy])
      .slice(0, 5)
      .reduce((sum, item) => sum + Math.max(0, item[sortBy]), 0);
    return (top5Sum / totalForMetric) * 100;
  }, [categoryScopedData, sortBy, totals]);

  // Category Distribution (always computed from full `data` so user can switch categories easily from the donut!)
  const categoryBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { name: string; quantity: number; revenue: number; profit: number; productCount: number }
    >();

    data.forEach((item) => {
      const existing = map.get(item.category);
      if (existing) {
        existing.quantity += item.quantity;
        existing.revenue += item.revenue;
        existing.profit += item.profit;
        existing.productCount += 1;
      } else {
        map.set(item.category, {
          name: item.category,
          quantity: item.quantity,
          revenue: item.revenue,
          profit: item.profit,
          productCount: 1,
        });
      }
    });

    const allCats = Array.from(map.values())
      .map((cat) => ({
        ...cat,
        value: Math.max(0, cat[sortBy]),
      }))
      .sort((a, b) => b.value - a.value);

    const grandTotal = allCats.reduce((sum, c) => sum + c.value, 0);

    // Group tail categories into "Otras" only for the donut slices if > 7 categories
    const slices =
      allCats.length > 7
        ? [
            ...allCats.slice(0, 6),
            allCats.slice(6).reduce(
              (acc, c) => ({
                name: 'Otras categorías',
                quantity: acc.quantity + c.quantity,
                revenue: acc.revenue + c.revenue,
                profit: acc.profit + c.profit,
                productCount: acc.productCount + c.productCount,
                value: acc.value + c.value,
              }),
              { name: 'Otras categorías', quantity: 0, revenue: 0, profit: 0, productCount: 0, value: 0 }
            ),
          ]
        : allCats;

    return {
      slices: slices.map((s, idx) => ({
        ...s,
        color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
        share: grandTotal > 0 ? (s.value / grandTotal) * 100 : 0,
      })),
      allCats: allCats.map((s, idx) => ({
        ...s,
        color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
        share: grandTotal > 0 ? (s.value / grandTotal) * 100 : 0,
      })),
      grandTotal,
    };
  }, [data, sortBy]);

  // Final filtered ranking list for the table (includes search query)
  const tableList = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    if (!query) return sortedScopedData;
    return sortedScopedData.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.category.toLowerCase().includes(query)
    );
  }, [sortedScopedData, productSearch]);

  const maxMetricInTable = useMemo(() => {
    if (tableList.length === 0) return 1;
    return Math.max(...tableList.map((p) => Math.max(0, p[sortBy])), 1);
  }, [tableList, sortBy]);

  const tableTotals = useMemo(() => {
    return tableList.reduce(
      (acc, p) => {
        acc.quantity += p.quantity;
        acc.revenue += p.revenue;
        acc.profit += p.profit;
        return acc;
      },
      { quantity: 0, revenue: 0, profit: 0 }
    );
  }, [tableList]);

  const barChartHeight = Math.max(270, chartProducts.length * 38 + 44);

  const handleColumnSort = (metric: ProductMetricKey) => {
    if (sortBy === metric) {
      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      onSortByChange(metric);
      setSortDirection('desc');
    }
  };

  if (isLoading && data.length === 0) {
    return (
      <div className="space-y-6 animate-in fade-in duration-500">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="rounded-2xl border border-border/60 bg-card/80 p-5 space-y-3"
            >
              <div className="h-3 w-28 bg-muted/50 rounded animate-pulse" />
              <div className="h-7 w-40 bg-muted/60 rounded-lg animate-pulse" />
              <div className="h-3 w-24 bg-muted/40 rounded animate-pulse" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 h-[380px] rounded-2xl border border-border/60 bg-card/80 animate-pulse" />
          <div className="lg:col-span-4 h-[380px] rounded-2xl border border-border/60 bg-card/80 animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* --- TOP KPI INSIGHT CARDS --- */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Más Consumido */}
        <button
          type="button"
          disabled={!leaders.topConsumed}
          onClick={() => leaders.topConsumed && onSelectProduct(leaders.topConsumed)}
          className={cn(
            'text-left relative overflow-hidden rounded-2xl border border-border/60 bg-card/80 p-5 shadow-2xs transition-all group',
            leaders.topConsumed && 'hover:border-emerald-500/50 hover:bg-card cursor-pointer'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Más Consumido
            </span>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 group-hover:scale-105 transition-transform">
              <Flame className="h-4 w-4" />
            </div>
          </div>
          {leaders.topConsumed ? (
            <div className="mt-3 space-y-1">
              <p
                className="text-sm font-black text-foreground truncate"
                title={leaders.topConsumed.name}
              >
                {leaders.topConsumed.name}
              </p>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono text-emerald-500">
                  {leaders.topConsumed.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </span>
                <span className="text-xs font-bold text-muted-foreground">uds</span>
              </div>
              <p className="text-[11px] text-muted-foreground font-medium flex items-center justify-between pt-0.5">
                <span>
                  {totals.quantity > 0
                    ? `${((leaders.topConsumed.quantity / totals.quantity) * 100).toFixed(1)}% del consumo`
                    : '—'}
                </span>
                <span className="font-mono text-foreground/80">
                  {formatCurrency(leaders.topConsumed.revenue)}
                </span>
              </p>
            </div>
          ) : (
            <p className="mt-4 text-xs text-muted-foreground">Sin ventas en el período</p>
          )}
        </button>

        {/* 2. Más Dinero Genera */}
        <button
          type="button"
          disabled={!leaders.topRevenue}
          onClick={() => leaders.topRevenue && onSelectProduct(leaders.topRevenue)}
          className={cn(
            'text-left relative overflow-hidden rounded-2xl border border-border/60 bg-card/80 p-5 shadow-2xs transition-all group',
            leaders.topRevenue && 'hover:border-amber-500/50 hover:bg-card cursor-pointer'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Más Dinero Genera
            </span>
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-500 border border-amber-500/20 group-hover:scale-105 transition-transform">
              <Crown className="h-4 w-4" />
            </div>
          </div>
          {leaders.topRevenue ? (
            <div className="mt-3 space-y-1">
              <p
                className="text-sm font-black text-foreground truncate"
                title={leaders.topRevenue.name}
              >
                {leaders.topRevenue.name}
              </p>
              <div className="text-2xl font-black font-mono text-amber-500 truncate">
                {formatCurrency(leaders.topRevenue.revenue)}
              </div>
              <p className="text-[11px] text-muted-foreground font-medium flex items-center justify-between pt-0.5">
                <span>
                  {totals.revenue > 0
                    ? `${((leaders.topRevenue.revenue / totals.revenue) * 100).toFixed(1)}% de ingresos`
                    : '—'}
                </span>
                <span className="font-mono text-foreground/80">
                  {leaders.topRevenue.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })} uds
                </span>
              </p>
            </div>
          ) : (
            <p className="mt-4 text-xs text-muted-foreground">Sin ventas en el período</p>
          )}
        </button>

        {/* 3. Mayor Ganancia Estimada */}
        <button
          type="button"
          disabled={!leaders.topProfit}
          onClick={() => leaders.topProfit && onSelectProduct(leaders.topProfit)}
          className={cn(
            'text-left relative overflow-hidden rounded-2xl border border-border/60 bg-card/80 p-5 shadow-2xs transition-all group',
            leaders.topProfit && 'hover:border-cyan-500/50 hover:bg-card cursor-pointer'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Mayor Ganancia
            </span>
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-500 border border-cyan-500/20 group-hover:scale-105 transition-transform">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          {leaders.topProfit ? (
            <div className="mt-3 space-y-1">
              <p
                className="text-sm font-black text-foreground truncate"
                title={leaders.topProfit.name}
              >
                {leaders.topProfit.name}
              </p>
              <div className="text-2xl font-black font-mono text-cyan-500 truncate">
                {formatCurrency(leaders.topProfit.profit)}
              </div>
              <p className="text-[11px] text-muted-foreground font-medium flex items-center justify-between pt-0.5">
                <span>
                  {leaders.topProfit.hasCost
                    ? `${leaders.topProfit.margin.toFixed(1)}% margen`
                    : 'Costo no registrado'}
                </span>
                <span className="font-mono text-foreground/80">
                  {leaders.topProfit.salesCount} {leaders.topProfit.salesCount === 1 ? 'venta' : 'ventas'}
                </span>
              </p>
            </div>
          ) : (
            <p className="mt-4 text-xs text-muted-foreground">Sin ventas en el período</p>
          )}
        </button>

        {/* 4. Resumen del Período */}
        <div className="relative overflow-hidden rounded-2xl border border-border/60 bg-card/80 p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Total Facturado
            </span>
            <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
              <Package className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 space-y-1">
            <div className="text-2xl font-black font-mono text-foreground truncate">
              {formatCurrency(totals.revenue)}
            </div>
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-500">
              <span>{totals.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })} unidades</span>
            </div>
            <p className="text-[11px] text-muted-foreground font-medium pt-0.5">
              {categoryScopedData.length} {categoryScopedData.length === 1 ? 'producto distinto' : 'productos distintos'}
              {categoryFilter !== 'all' ? ` en ${categoryFilter}` : ''}
            </p>
          </div>
        </div>
      </div>

      {/* --- METRIC SWITCHER & ACTIVE CATEGORY BAR --- */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card/60 border border-border/60 rounded-2xl p-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-2 hidden md:inline">
            Analizar por:
          </span>
          <div className="flex items-center gap-1 bg-muted/40 p-1 rounded-xl border border-border/50 w-full sm:w-auto">
            {(
              [
                { key: 'quantity', label: 'Más Consumidos', icon: Flame },
                { key: 'revenue', label: 'Más Dinero', icon: DollarSign },
                { key: 'profit', label: 'Mayor Ganancia', icon: TrendingUp },
              ] as const
            ).map(({ key, label, icon: Icon }) => {
              const isActive = sortBy === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSortByChange(key)}
                  className={cn(
                    'flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                    isActive
                      ? key === 'quantity'
                        ? 'bg-emerald-500 text-white shadow-sm'
                        : key === 'revenue'
                          ? 'bg-amber-500 text-zinc-950 shadow-sm'
                          : 'bg-cyan-500 text-zinc-950 shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-background/60'
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="whitespace-nowrap">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {categoryFilter !== 'all' && (
            <Badge
              variant="outline"
              className="gap-1.5 px-2.5 py-1 text-xs font-bold bg-primary/10 text-primary border-primary/30 cursor-pointer hover:bg-primary/20"
              onClick={() => onCategoryFilterChange('all')}
            >
              <Layers className="h-3 w-3" />
              {categoryFilter}
              <XCircle className="h-3.5 w-3.5 ml-0.5" />
            </Badge>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            className="h-8 rounded-xl text-xs font-bold gap-1.5 border-border/60 bg-background/60"
            title="Invertir orden para ver los más altos o los de menor rotación"
          >
            {sortDirection === 'desc' ? (
              <>
                <ArrowDownWideNarrow className="h-3.5 w-3.5 text-primary" />
                <span>Mayor a menor</span>
              </>
            ) : (
              <>
                <ArrowUpNarrowWide className="h-3.5 w-3.5 text-amber-500" />
                <span>Menor rotación</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* --- INTERACTIVE CHARTS ROW --- */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Main Horizontal Bar Chart: Top Products */}
        <Card className="lg:col-span-8 rounded-2xl border border-border/60 shadow-2xs overflow-hidden bg-card/85 backdrop-blur-md">
          <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border/40">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    'p-2 rounded-xl border shrink-0',
                    activeMetric.badgeClass
                  )}
                >
                  <BarChart3 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <CardTitle className="text-sm sm:text-base font-black tracking-tight truncate">
                    {sortDirection === 'desc' ? `Top ${topN}` : `${topN} de Menor Rotación`} · {activeMetric.label}
                  </CardTitle>
                  <CardDescription className="text-xs truncate">
                    {activeMetric.description}. Haz clic en una barra para ver su historial.
                  </CardDescription>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {top5Share > 0 && sortDirection === 'desc' && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-muted/40 border border-border/50 text-[11px] font-semibold">
                    <Sparkles className="h-3 w-3 text-primary" />
                    <span className="text-muted-foreground">Top 5:</span>
                    <span className="font-mono font-black text-foreground">
                      {top5Share.toFixed(1)}%
                    </span>
                  </div>
                )}

                <div className="flex items-center bg-muted/40 p-0.5 rounded-lg border border-border/50">
                  {[5, 10, 15].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setTopN(n)}
                      className={cn(
                        'px-2 py-1 rounded-md text-[11px] font-bold transition-all',
                        topN === n
                          ? 'bg-background text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      Top {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-3 sm:p-5">
            {chartProducts.length === 0 ? (
              <div className="h-[280px] flex flex-col items-center justify-center text-muted-foreground gap-2">
                <Package className="h-8 w-8 opacity-40" />
                <p className="text-xs font-medium">No hay productos vendidos en este rango de fechas.</p>
              </div>
            ) : (
              <div style={{ height: barChartHeight }} className="w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartProducts}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      horizontal={false}
                      stroke="currentColor"
                      className="opacity-10"
                    />
                    <XAxis
                      type="number"
                      tickLine={false}
                      axisLine={{ stroke: 'currentColor', opacity: 0.15 }}
                      tick={{ fontSize: 11, fill: 'currentColor', opacity: 0.7 }}
                      tickFormatter={(v) => activeMetric.formatCompact(Number(v))}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortName"
                      width={138}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11, fill: 'currentColor', opacity: 0.85, fontWeight: 600 }}
                    />
                    <RechartsTooltip
                      cursor={{ fill: 'currentColor', opacity: 0.06 }}
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const d = payload[0].payload as SoldProductStat & {
                            rank: number;
                            qtyShare: number;
                            revShare: number;
                          };
                          return (
                            <div className="bg-popover/95 backdrop-blur-xl border border-border/80 p-3.5 rounded-2xl shadow-2xl space-y-2.5 min-w-[220px] max-w-[290px]">
                              <div className="border-b border-border/40 pb-2">
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <Badge variant="secondary" className="text-[10px] font-bold uppercase px-1.5 py-0">
                                    #{d.rank} · {d.category}
                                  </Badge>
                                  <span className="text-[10px] text-muted-foreground font-medium flex items-center gap-1">
                                    <Receipt className="h-3 w-3" />
                                    {d.salesCount} {d.salesCount === 1 ? 'factura' : 'facturas'}
                                  </span>
                                </div>
                                <p className="text-xs font-black text-foreground leading-snug">
                                  {d.name}
                                </p>
                              </div>

                              <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                  <p className="text-[10px] font-bold text-muted-foreground uppercase">
                                    Unidades
                                  </p>
                                  <p className="text-sm font-black font-mono text-emerald-500">
                                    {d.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground">
                                    {d.qtyShare.toFixed(1)}% del total
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] font-bold text-muted-foreground uppercase">
                                    Ingresos
                                  </p>
                                  <p className="text-sm font-black font-mono text-amber-500">
                                    {formatCurrency(d.revenue)}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground">
                                    {d.revShare.toFixed(1)}% del total
                                  </p>
                                </div>
                              </div>

                              <div className="pt-2 border-t border-border/30 flex items-center justify-between text-[11px]">
                                <span className="text-muted-foreground">Ganancia est.:</span>
                                <span className="font-mono font-bold text-cyan-500">
                                  {formatCurrency(d.profit)}
                                  {d.hasCost && (
                                    <span className="text-[10px] text-muted-foreground ml-1">
                                      ({d.margin.toFixed(0)}%)
                                    </span>
                                  )}
                                </span>
                              </div>

                              <p className="text-[10px] text-primary/80 font-semibold text-center pt-0.5">
                                Clic para ver historial de ventas
                              </p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar
                      dataKey="metricValue"
                      radius={[0, 8, 8, 0]}
                      barSize={22}
                      className="cursor-pointer"
                      onClick={(barData: any) => {
                        if (barData?.payload) {
                          onSelectProduct(barData.payload as SoldProductStat);
                        }
                      }}
                    >
                      {chartProducts.map((entry, idx) => (
                        <Cell
                          key={entry.id || idx}
                          fill={activeMetric.color}
                          fillOpacity={
                            idx === 0 ? 1 : Math.max(0.45, 0.92 - idx * 0.045)
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right Donut Chart: Category Distribution */}
        <Card className="lg:col-span-4 rounded-2xl border border-border/60 shadow-2xs overflow-hidden bg-card/85 backdrop-blur-md flex flex-col">
          <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
                  <PieChartIcon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <CardTitle className="text-sm sm:text-base font-black tracking-tight truncate">
                    Por Categoría
                  </CardTitle>
                  <CardDescription className="text-xs truncate">
                    Participación en {activeMetric.shortLabel.toLowerCase()} (clic para filtrar)
                  </CardDescription>
                </div>
              </div>
              {categoryFilter !== 'all' && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onCategoryFilterChange('all')}
                  className="h-7 px-2 text-[11px] font-bold text-primary shrink-0"
                >
                  Ver todas
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
            {categoryBreakdown.slices.length === 0 ? (
              <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">
                Sin datos de categorías
              </div>
            ) : (
              <>
                <div className="relative h-[200px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryBreakdown.slices}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={84}
                        paddingAngle={3}
                        stroke="none"
                        className="cursor-pointer focus:outline-none"
                        onClick={(entry: any) => {
                          if (entry?.name && entry.name !== 'Otras categorías') {
                            onCategoryFilterChange(
                              categoryFilter === entry.name ? 'all' : entry.name
                            );
                          }
                        }}
                      >
                        {categoryBreakdown.slices.map((slice, idx) => {
                          const isDimmed =
                            categoryFilter !== 'all' && slice.name !== categoryFilter;
                          return (
                            <Cell
                              key={slice.name + idx}
                              fill={slice.color}
                              fillOpacity={isDimmed ? 0.25 : 0.95}
                            />
                          );
                        })}
                      </Pie>
                      <RechartsTooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const c = payload[0].payload;
                            return (
                              <div className="bg-popover/95 backdrop-blur-xl border border-border/80 p-3 rounded-xl shadow-2xl space-y-1 min-w-[165px]">
                                <p className="text-xs font-black text-foreground uppercase">
                                  {c.name}
                                </p>
                                <p className={cn('text-sm font-black font-mono', activeMetric.textClass)}>
                                  {activeMetric.formatValue(c.value)}
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                  {c.share.toFixed(1)}% · {c.productCount}{' '}
                                  {c.productCount === 1 ? 'producto' : 'productos'}
                                </p>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  {/* Center Total Label */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      {activeMetric.shortLabel}
                    </span>
                    <span className="text-base font-black font-mono text-foreground leading-tight mt-0.5">
                      {activeMetric.formatCompact(categoryBreakdown.grandTotal)}
                    </span>
                  </div>
                </div>

                {/* Interactive Category Legend List */}
                <ScrollArea className="max-h-[210px] pr-2">
                  <div className="space-y-2">
                    {categoryBreakdown.allCats.map((cat) => {
                      const isSelected = categoryFilter === cat.name;
                      return (
                        <button
                          key={cat.name}
                          type="button"
                          onClick={() =>
                            onCategoryFilterChange(isSelected ? 'all' : cat.name)
                          }
                          className={cn(
                            'w-full text-left p-2 rounded-xl border transition-all',
                            isSelected
                              ? 'bg-primary/10 border-primary/40 shadow-2xs'
                              : 'bg-muted/20 border-transparent hover:bg-muted/40 hover:border-border/50'
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: cat.color }}
                              />
                              <span className="font-bold text-foreground uppercase truncate text-[11px]">
                                {cat.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 font-mono">
                              <span className="text-[11px] font-black text-foreground">
                                {activeMetric.formatCompact(cat.value)}
                              </span>
                              <span className="text-[10px] font-bold text-muted-foreground w-10 text-right">
                                {cat.share.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full rounded-full bg-muted/60 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{
                                width: `${Math.max(2, Math.min(100, cat.share))}%`,
                                backgroundColor: cat.color,
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </ScrollArea>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* --- FULL RANKING TABLE --- */}
      <Card className="rounded-2xl border border-border/60 shadow-2xs overflow-hidden bg-card/85 backdrop-blur-md">
        <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border/40">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2">
                <span>Ranking Completo de Productos</span>
                <Badge variant="secondary" className="font-mono text-xs font-bold">
                  {tableList.length}
                </Badge>
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Haz clic en las columnas para ordenar o en un producto para ver su historial detallado de ventas.
              </CardDescription>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              {/* Category Select */}
              <Select value={categoryFilter} onValueChange={onCategoryFilterChange}>
                <SelectTrigger className="h-9 w-full sm:w-[180px] text-xs font-semibold rounded-xl bg-muted/30 border-border/50">
                  <SelectValue placeholder="Todas las categorías" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all">Todas las categorías</SelectItem>
                  {availableCategories.map((c) => (
                    <SelectItem key={c.id} value={c.name}>
                      {c.name} ({c.count})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Search Input */}
              <div className="relative flex items-center sm:w-[260px]">
                <Search className="absolute left-3 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  className="pl-8 pr-8 h-9 text-xs rounded-xl bg-muted/30 border-border/50"
                  placeholder="Buscar producto o categoría..."
                  value={productSearch}
                  onChange={(e) => onProductSearchChange(e.target.value)}
                />
                {productSearch && (
                  <button
                    type="button"
                    onClick={() => onProductSearchChange('')}
                    className="absolute right-2.5 p-0.5 hover:bg-muted rounded-full"
                    title="Limpiar búsqueda"
                  >
                    <XCircle className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <ScrollArea className="h-[480px]">
            <div className="overflow-x-auto w-full">
              <Table className="min-w-full">
                <TableHeader className="sticky top-0 bg-background/95 backdrop-blur-md z-20 shadow-xs border-b">
                  <TableRow>
                    <TableHead className="w-12 text-center text-[11px] font-black uppercase tracking-wider">
                      #
                    </TableHead>
                    <TableHead className="text-[11px] font-black uppercase tracking-wider whitespace-nowrap">
                      Producto
                    </TableHead>
                    <TableHead className="text-[11px] font-black uppercase tracking-wider whitespace-nowrap hidden sm:table-cell">
                      Categoría
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-black uppercase tracking-wider whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleColumnSort('quantity')}
                        className={cn(
                          'inline-flex items-center gap-1 hover:text-foreground transition-colors ml-auto',
                          sortBy === 'quantity' && 'text-emerald-500'
                        )}
                      >
                        <span>Unidades</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-black uppercase tracking-wider whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleColumnSort('revenue')}
                        className={cn(
                          'inline-flex items-center gap-1 hover:text-foreground transition-colors ml-auto',
                          sortBy === 'revenue' && 'text-amber-500'
                        )}
                      >
                        <span>Ingresos</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-black uppercase tracking-wider whitespace-nowrap hidden md:table-cell">
                      <button
                        type="button"
                        onClick={() => handleColumnSort('profit')}
                        className={cn(
                          'inline-flex items-center gap-1 hover:text-foreground transition-colors ml-auto',
                          sortBy === 'profit' && 'text-cyan-500'
                        )}
                      >
                        <span>Ganancia Est.</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-black uppercase tracking-wider whitespace-nowrap hidden lg:table-cell pr-5">
                      % Ingresos
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tableList.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-40 text-center text-muted-foreground">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Package className="h-8 w-8 opacity-40" />
                          <p className="text-sm font-semibold text-foreground">
                            No se encontraron productos vendidos
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Prueba cambiando el rango de fechas, categoría o búsqueda.
                          </p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    tableList.map((p, idx) => {
                      const barPct =
                        maxMetricInTable > 0
                          ? Math.max(3, (Math.max(0, p[sortBy]) / maxMetricInTable) * 100)
                          : 0;
                      const revShare =
                        totals.revenue > 0 ? (p.revenue / totals.revenue) * 100 : 0;

                      return (
                        <TableRow
                          key={p.id || idx}
                          className="hover:bg-muted/40 transition-colors cursor-pointer group border-b border-border/30"
                          onClick={() => onSelectProduct(p)}
                          title="Haz clic para ver el historial de ventas de este producto"
                        >
                          <TableCell className="text-center font-mono text-xs font-bold">
                            {idx === 0 && sortDirection === 'desc' ? (
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/20 text-amber-500 border border-amber-500/40 font-black text-[11px]">
                                1
                              </span>
                            ) : idx === 1 && sortDirection === 'desc' ? (
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-400/20 text-slate-300 border border-slate-400/30 font-black text-[11px]">
                                2
                              </span>
                            ) : idx === 2 && sortDirection === 'desc' ? (
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-orange-500/20 text-orange-400 border border-orange-500/30 font-black text-[11px]">
                                3
                              </span>
                            ) : (
                              <span className="text-muted-foreground">{idx + 1}</span>
                            )}
                          </TableCell>

                          <TableCell className="py-3 max-w-[220px] sm:max-w-[300px]">
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="font-bold text-xs sm:text-sm text-primary group-hover:underline truncate"
                                  title={p.name}
                                >
                                  {p.name}
                                </span>
                                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                              </div>
                              {/* Subtle visual intensity bar for active metric */}
                              <div className="h-1.5 w-full max-w-[200px] rounded-full bg-muted/50 overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-all duration-300"
                                  style={{
                                    width: `${barPct}%`,
                                    backgroundColor: activeMetric.color,
                                  }}
                                />
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="hidden sm:table-cell whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className="text-[10px] font-bold uppercase tracking-wide bg-muted/30 text-muted-foreground border-border/50"
                            >
                              {p.category}
                            </Badge>
                          </TableCell>

                          <TableCell className="text-right whitespace-nowrap">
                            <span
                              className={cn(
                                'font-mono font-black text-xs sm:text-sm',
                                sortBy === 'quantity'
                                  ? 'text-emerald-500'
                                  : 'text-emerald-600/90 dark:text-emerald-400/90'
                              )}
                            >
                              {p.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                            </span>
                            <div className="text-[10px] text-muted-foreground font-medium">
                              {p.salesCount} {p.salesCount === 1 ? 'vta' : 'vtas'}
                            </div>
                          </TableCell>

                          <TableCell className="text-right whitespace-nowrap">
                            <span
                              className={cn(
                                'font-mono font-black text-xs sm:text-sm',
                                sortBy === 'revenue' ? 'text-amber-500' : 'text-foreground'
                              )}
                            >
                              {formatCurrency(p.revenue)}
                            </span>
                            <div className="text-[10px] text-muted-foreground font-mono">
                              Prom: {formatCurrency(p.avgPrice)}
                            </div>
                          </TableCell>

                          <TableCell className="text-right whitespace-nowrap hidden md:table-cell">
                            <span
                              className={cn(
                                'font-mono font-bold text-xs sm:text-sm',
                                sortBy === 'profit'
                                  ? 'text-cyan-500 font-black'
                                  : p.profit < 0
                                    ? 'text-destructive'
                                    : 'text-foreground/90'
                              )}
                            >
                              {formatCurrency(p.profit)}
                            </span>
                            <div className="text-[10px] text-muted-foreground font-medium">
                              {p.hasCost ? `${p.margin.toFixed(1)}% margen` : 'Sin costo'}
                            </div>
                          </TableCell>

                          <TableCell className="text-right whitespace-nowrap hidden lg:table-cell pr-5">
                            <Badge
                              variant="secondary"
                              className="font-mono text-[11px] font-bold px-2 py-0.5"
                            >
                              {revShare.toFixed(1)}%
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
                {tableList.length > 0 && (
                  <TableFooter className="bg-muted/40 border-t-2 border-border/70 sticky bottom-0 z-10">
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={2}
                        className="text-xs font-black uppercase tracking-wider text-muted-foreground py-3.5 pl-4"
                      >
                        TOTAL ({tableList.length} productos)
                      </TableCell>
                      <TableCell className="hidden sm:table-cell" />
                      <TableCell className="text-right font-mono font-black text-sm text-emerald-500 whitespace-nowrap">
                        {tableTotals.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                      </TableCell>
                      <TableCell className="text-right font-mono font-black text-sm text-amber-500 whitespace-nowrap">
                        {formatCurrency(tableTotals.revenue)}
                      </TableCell>
                      <TableCell className="text-right font-mono font-black text-sm text-cyan-500 whitespace-nowrap hidden md:table-cell">
                        {formatCurrency(tableTotals.profit)}
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold text-xs text-muted-foreground hidden lg:table-cell pr-5">
                        {totals.revenue > 0
                          ? `${((tableTotals.revenue / totals.revenue) * 100).toFixed(1)}%`
                          : '100%'}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </div>
          </ScrollArea>
        </CardContent>
      </Card>
    </div>
  );
};
