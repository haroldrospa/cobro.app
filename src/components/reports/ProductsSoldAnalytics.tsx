import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  Search,
  X,
  ArrowUpDown,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Package,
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

// Armonía monocromática esmeralda + neutros sobrios
const CATEGORY_PALETTE = [
  '#10b981', // emerald-500
  '#34d399', // emerald-400
  '#059669', // emerald-600
  '#6ee7b7', // emerald-300
  '#94a3b8', // slate-400
  '#64748b', // slate-500
  '#475569', // slate-600
  '#334155', // slate-700
];

const METRIC_CONFIG: Record<
  ProductMetricKey,
  {
    label: string;
    shortLabel: string;
    formatValue: (v: number) => string;
    formatCompact: (v: number) => string;
  }
> = {
  quantity: {
    label: 'Unidades',
    shortLabel: 'Consumo',
    formatValue: (v) => `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })} uds`,
    formatCompact: (v) =>
      v >= 1000000
        ? `${(v / 1000000).toFixed(1)}M`
        : v >= 1000
          ? `${(v / 1000).toFixed(1)}k`
          : `${Number(v.toFixed(0))}`,
  },
  revenue: {
    label: 'Ingresos',
    shortLabel: 'Ingresos',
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
    label: 'Ganancia',
    shortLabel: 'Ganancia',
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

const truncateLabel = (name: string, maxLen = 22) => {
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
  const [topN, setTopN] = useState<number>(8);
  const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>('desc');

  const activeMetric = METRIC_CONFIG[sortBy];

  const availableCategories = useMemo(() => {
    const map = new Map<string, number>();
    data.forEach((item) => {
      map.set(item.category, (map.get(item.category) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data]);

  const categoryScopedData = useMemo(() => {
    if (categoryFilter === 'all') return data;
    return data.filter((item) => item.category === categoryFilter);
  }, [data, categoryFilter]);

  const totals = useMemo(() => {
    return categoryScopedData.reduce(
      (acc, item) => {
        acc.quantity += item.quantity;
        acc.revenue += item.revenue;
        acc.profit += item.profit;
        return acc;
      },
      { quantity: 0, revenue: 0, profit: 0 }
    );
  }, [categoryScopedData]);

  const leaders = useMemo(() => {
    if (categoryScopedData.length === 0) {
      return { topConsumed: null, topRevenue: null };
    }
    let topConsumed = categoryScopedData[0];
    let topRevenue = categoryScopedData[0];

    for (const item of categoryScopedData) {
      if (item.quantity > topConsumed.quantity) topConsumed = item;
      if (item.revenue > topRevenue.revenue) topRevenue = item;
    }

    return { topConsumed, topRevenue };
  }, [categoryScopedData]);

  const sortedScopedData = useMemo(() => {
    const factor = sortDirection === 'desc' ? 1 : -1;
    return [...categoryScopedData].sort((a, b) => {
      const diff = (b[sortBy] - a[sortBy]) * factor;
      if (diff !== 0) return diff;
      return b.revenue - a.revenue;
    });
  }, [categoryScopedData, sortBy, sortDirection]);

  const chartProducts = useMemo(() => {
    return sortedScopedData.slice(0, topN).map((item, idx) => ({
      ...item,
      rank: idx + 1,
      shortName: truncateLabel(item.name, 22),
      metricValue: item[sortBy],
      qtyShare: totals.quantity > 0 ? (item.quantity / totals.quantity) * 100 : 0,
      revShare: totals.revenue > 0 ? (item.revenue / totals.revenue) * 100 : 0,
    }));
  }, [sortedScopedData, topN, sortBy, totals]);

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
      .map((cat) => ({ ...cat, value: Math.max(0, cat[sortBy]) }))
      .sort((a, b) => b.value - a.value);

    const grandTotal = allCats.reduce((sum, c) => sum + c.value, 0);

    const slices =
      allCats.length > 6
        ? [
            ...allCats.slice(0, 5),
            allCats.slice(5).reduce(
              (acc, c) => ({
                name: 'Otras',
                quantity: acc.quantity + c.quantity,
                revenue: acc.revenue + c.revenue,
                profit: acc.profit + c.profit,
                productCount: acc.productCount + c.productCount,
                value: acc.value + c.value,
              }),
              { name: 'Otras', quantity: 0, revenue: 0, profit: 0, productCount: 0, value: 0 }
            ),
          ]
        : allCats;

    return {
      slices: slices.map((s, idx) => ({
        ...s,
        color: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length],
        share: grandTotal > 0 ? (s.value / grandTotal) * 100 : 0,
      })),
      allCats: allCats.map((s, idx) => ({
        ...s,
        color: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length],
        share: grandTotal > 0 ? (s.value / grandTotal) * 100 : 0,
      })),
      grandTotal,
    };
  }, [data, sortBy]);

  const tableList = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    if (!query) return sortedScopedData;
    return sortedScopedData.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.category.toLowerCase().includes(query)
    );
  }, [sortedScopedData, productSearch]);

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

  const barChartHeight = Math.max(240, chartProducts.length * 34 + 28);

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
      <div className="space-y-5 animate-in fade-in duration-300">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-24 rounded-xl border border-border/40 bg-card/50 animate-pulse" />
          ))}
        </div>
        <div className="h-[340px] rounded-xl border border-border/40 bg-card/50 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* --- SUMMARY STRIP (Minimalist 3-column KPI bar) --- */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        {/* Más consumido */}
        <button
          type="button"
          disabled={!leaders.topConsumed}
          onClick={() => leaders.topConsumed && onSelectProduct(leaders.topConsumed)}
          className={cn(
            'text-left rounded-xl border border-border/50 bg-card/60 px-4 py-3.5 transition-colors',
            leaders.topConsumed && 'hover:border-primary/40 hover:bg-card cursor-pointer'
          )}
        >
          <p className="text-[11px] font-medium text-muted-foreground">Más consumido</p>
          {leaders.topConsumed ? (
            <>
              <p
                className="mt-1 text-sm font-semibold text-foreground truncate"
                title={leaders.topConsumed.name}
              >
                {leaders.topConsumed.name}
              </p>
              <p className="mt-0.5 text-lg font-bold font-mono text-primary">
                {leaders.topConsumed.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
                <span className="text-xs font-medium text-muted-foreground">uds</span>
              </p>
            </>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">Sin datos</p>
          )}
        </button>

        {/* Más dinero genera */}
        <button
          type="button"
          disabled={!leaders.topRevenue}
          onClick={() => leaders.topRevenue && onSelectProduct(leaders.topRevenue)}
          className={cn(
            'text-left rounded-xl border border-border/50 bg-card/60 px-4 py-3.5 transition-colors',
            leaders.topRevenue && 'hover:border-primary/40 hover:bg-card cursor-pointer'
          )}
        >
          <p className="text-[11px] font-medium text-muted-foreground">Más ingresos genera</p>
          {leaders.topRevenue ? (
            <>
              <p
                className="mt-1 text-sm font-semibold text-foreground truncate"
                title={leaders.topRevenue.name}
              >
                {leaders.topRevenue.name}
              </p>
              <p className="mt-0.5 text-lg font-bold font-mono text-foreground">
                {formatCurrency(leaders.topRevenue.revenue)}
              </p>
            </>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">Sin datos</p>
          )}
        </button>

        {/* Total del período */}
        <div className="rounded-xl border border-border/50 bg-card/60 px-4 py-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">
            Total vendido{categoryFilter !== 'all' ? ` · ${categoryFilter}` : ''}
          </p>
          <p className="mt-1 text-lg font-bold font-mono text-foreground">
            {formatCurrency(totals.revenue)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground font-mono">
            {totals.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })} uds ·{' '}
            {categoryScopedData.length} {categoryScopedData.length === 1 ? 'producto' : 'productos'}
          </p>
        </div>
      </div>

      {/* --- CHARTS SECTION (Clean 2-column layout) --- */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Horizontal Bar Chart */}
        <Card className="lg:col-span-8 rounded-xl border border-border/50 bg-card/60 shadow-none">
          <CardHeader className="px-5 py-4 border-b border-border/40">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <CardTitle className="text-sm font-semibold tracking-tight text-foreground">
                  {sortDirection === 'desc' ? `Top ${topN} productos` : `Menor rotación (${topN})`}
                </CardTitle>
                {categoryFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => onCategoryFilterChange('all')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                  >
                    {categoryFilter}
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* Minimal inline controls */}
              <div className="flex items-center gap-2 flex-wrap">
                {/* Quiet Segmented Metric Toggle */}
                <div className="inline-flex items-center rounded-lg bg-muted/40 p-0.5 border border-border/40">
                  {(['quantity', 'revenue', 'profit'] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onSortByChange(key)}
                      className={cn(
                        'px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
                        sortBy === key
                          ? 'bg-background text-primary shadow-2xs font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {METRIC_CONFIG[key].label}
                    </button>
                  ))}
                </div>

                {/* Top N compact toggle */}
                <div className="inline-flex items-center rounded-lg bg-muted/40 p-0.5 border border-border/40">
                  {[5, 8, 12].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setTopN(n)}
                      className={cn(
                        'px-2 py-1 rounded-md text-[11px] font-medium transition-colors',
                        topN === n
                          ? 'bg-background text-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {n}
                    </button>
                  ))}
                </div>

                {/* Sort Direction subtle icon button */}
                <button
                  type="button"
                  onClick={() => setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                  className="p-1.5 rounded-lg border border-border/40 bg-muted/30 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                  title={
                    sortDirection === 'desc'
                      ? 'Orden: mayor a menor (clic para ver menor rotación)'
                      : 'Orden: menor a mayor (clic para ver más altos)'
                  }
                >
                  {sortDirection === 'desc' ? (
                    <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowUpNarrowWide className="h-3.5 w-3.5 text-primary" />
                  )}
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="px-3 sm:px-5 py-4">
            {chartProducts.length === 0 ? (
              <div className="h-[240px] flex flex-col items-center justify-center text-muted-foreground gap-1.5">
                <Package className="h-6 w-6 opacity-35" />
                <p className="text-xs">Sin productos vendidos en este rango</p>
              </div>
            ) : (
              <div style={{ height: barChartHeight }} className="w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartProducts}
                    layout="vertical"
                    margin={{ top: 2, right: 16, left: 0, bottom: 2 }}
                  >
                    <XAxis
                      type="number"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11, fill: 'currentColor', opacity: 0.45 }}
                      tickFormatter={(v) => activeMetric.formatCompact(Number(v))}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortName"
                      width={142}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11, fill: 'currentColor', opacity: 0.8 }}
                    />
                    <RechartsTooltip
                      cursor={{ fill: 'currentColor', opacity: 0.04 }}
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const d = payload[0].payload as SoldProductStat & {
                            qtyShare: number;
                            revShare: number;
                          };
                          return (
                            <div className="bg-popover/95 backdrop-blur-md border border-border/70 px-3.5 py-2.5 rounded-xl shadow-lg space-y-1.5 min-w-[190px]">
                              <div>
                                <p className="text-xs font-semibold text-foreground leading-snug">
                                  {d.name}
                                </p>
                                <p className="text-[10px] uppercase text-muted-foreground">
                                  {d.category}
                                </p>
                              </div>
                              <div className="space-y-0.5 text-xs pt-1 border-t border-border/40">
                                <div className="flex justify-between gap-4">
                                  <span className="text-muted-foreground">Unidades</span>
                                  <span className="font-mono font-semibold text-primary">
                                    {d.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })} ({d.qtyShare.toFixed(0)}%)
                                  </span>
                                </div>
                                <div className="flex justify-between gap-4">
                                  <span className="text-muted-foreground">Ingresos</span>
                                  <span className="font-mono font-semibold text-foreground">
                                    {formatCurrency(d.revenue)} ({d.revShare.toFixed(0)}%)
                                  </span>
                                </div>
                                <div className="flex justify-between gap-4">
                                  <span className="text-muted-foreground">Ganancia est.</span>
                                  <span className="font-mono text-muted-foreground">
                                    {formatCurrency(d.profit)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar
                      dataKey="metricValue"
                      radius={[0, 6, 6, 0]}
                      barSize={15}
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
                          fill="#10b981"
                          fillOpacity={idx === 0 ? 1 : Math.max(0.32, 0.85 - idx * 0.06)}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right: Minimal Category Donut */}
        <Card className="lg:col-span-4 rounded-xl border border-border/50 bg-card/60 shadow-none flex flex-col">
          <CardHeader className="px-5 py-4 border-b border-border/40 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-sm font-semibold tracking-tight text-foreground">
              Categorías
            </CardTitle>
            {categoryFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => onCategoryFilterChange('all')}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                Ver todas
              </button>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                por {activeMetric.label.toLowerCase()}
              </span>
            )}
          </CardHeader>

          <CardContent className="p-4 flex-1 flex flex-col justify-between gap-3">
            {categoryBreakdown.slices.length === 0 ? (
              <div className="h-[190px] flex items-center justify-center text-xs text-muted-foreground">
                Sin categorías
              </div>
            ) : (
              <>
                <div className="relative h-[168px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryBreakdown.slices}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={72}
                        paddingAngle={2}
                        stroke="none"
                        className="cursor-pointer focus:outline-none"
                        onClick={(entry: any) => {
                          if (entry?.name && entry.name !== 'Otras') {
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
                              fillOpacity={isDimmed ? 0.2 : 0.95}
                            />
                          );
                        })}
                      </Pie>
                      <RechartsTooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const c = payload[0].payload;
                            return (
                              <div className="bg-popover/95 backdrop-blur-md border border-border/70 px-3 py-2 rounded-xl shadow-lg text-xs space-y-0.5">
                                <p className="font-semibold text-foreground uppercase">{c.name}</p>
                                <p className="font-mono text-primary font-semibold">
                                  {activeMetric.formatValue(c.value)} ({c.share.toFixed(1)}%)
                                </p>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                    <span className="text-[10px] text-muted-foreground">
                      {activeMetric.shortLabel}
                    </span>
                    <span className="text-sm font-bold font-mono text-foreground">
                      {activeMetric.formatCompact(categoryBreakdown.grandTotal)}
                    </span>
                  </div>
                </div>

                {/* Clean borderless category list */}
                <ScrollArea className="max-h-[160px] pr-1">
                  <div className="space-y-1">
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
                            'w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs transition-colors',
                            isSelected
                              ? 'bg-primary/10 text-primary font-semibold'
                              : 'hover:bg-muted/40 text-foreground/90'
                          )}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: cat.color }}
                            />
                            <span className="truncate uppercase text-[11px]">{cat.name}</span>
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground shrink-0">
                            {cat.share.toFixed(0)}%
                          </span>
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

      {/* --- MINIMAL RANKING TABLE --- */}
      <Card className="rounded-xl border border-border/50 bg-card/60 shadow-none overflow-hidden">
        <CardHeader className="px-5 py-3.5 border-b border-border/40">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CardTitle className="text-sm font-semibold tracking-tight text-foreground">
              Detalle de productos{' '}
              <span className="text-xs font-normal text-muted-foreground font-mono">
                ({tableList.length})
              </span>
            </CardTitle>

            <div className="flex items-center gap-2">
              {availableCategories.length > 1 && (
                <Select value={categoryFilter} onValueChange={onCategoryFilterChange}>
                  <SelectTrigger className="h-8 w-[150px] text-xs rounded-lg bg-background/50 border-border/50">
                    <SelectValue placeholder="Categoría" />
                  </SelectTrigger>
                  <SelectContent className="rounded-lg">
                    <SelectItem value="all">Todas</SelectItem>
                    {availableCategories.map((c) => (
                      <SelectItem key={c.name} value={c.name}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <div className="relative flex items-center flex-1 sm:w-[220px]">
                <Search className="absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  className="pl-8 pr-7 h-8 text-xs rounded-lg bg-background/50 border-border/50"
                  placeholder="Buscar producto..."
                  value={productSearch}
                  onChange={(e) => onProductSearchChange(e.target.value)}
                />
                {productSearch && (
                  <button
                    type="button"
                    onClick={() => onProductSearchChange('')}
                    className="absolute right-2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <ScrollArea className="h-[420px]">
            <div className="overflow-x-auto w-full">
              <Table className="min-w-full">
                <TableHeader className="sticky top-0 bg-background/95 backdrop-blur-sm z-10 border-b border-border/50">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-10 text-center text-[11px] font-medium text-muted-foreground">
                      #
                    </TableHead>
                    <TableHead className="text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                      Producto
                    </TableHead>
                    <TableHead className="text-[11px] font-medium text-muted-foreground whitespace-nowrap hidden sm:table-cell">
                      Categoría
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleColumnSort('quantity')}
                        className={cn(
                          'inline-flex items-center gap-1 hover:text-foreground transition-colors ml-auto',
                          sortBy === 'quantity' && 'text-primary font-semibold'
                        )}
                      >
                        Unidades
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleColumnSort('revenue')}
                        className={cn(
                          'inline-flex items-center gap-1 hover:text-foreground transition-colors ml-auto',
                          sortBy === 'revenue' && 'text-primary font-semibold'
                        )}
                      >
                        Ingresos
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-medium text-muted-foreground whitespace-nowrap hidden md:table-cell pr-5">
                      <button
                        type="button"
                        onClick={() => handleColumnSort('profit')}
                        className={cn(
                          'inline-flex items-center gap-1 hover:text-foreground transition-colors ml-auto',
                          sortBy === 'profit' && 'text-primary font-semibold'
                        )}
                      >
                        Ganancia
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {tableList.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-32 text-center text-xs text-muted-foreground">
                        No se encontraron productos con los filtros actuales.
                      </TableCell>
                    </TableRow>
                  ) : (
                    tableList.map((p, idx) => (
                      <TableRow
                        key={p.id || idx}
                        className="hover:bg-muted/30 transition-colors cursor-pointer border-b border-border/30"
                        onClick={() => onSelectProduct(p)}
                        title="Ver historial de ventas"
                      >
                        <TableCell className="text-center font-mono text-xs text-muted-foreground py-2.5">
                          {idx + 1}
                        </TableCell>
                        <TableCell
                          className="font-medium text-xs sm:text-sm text-primary max-w-[180px] sm:max-w-[300px] truncate py-2.5"
                          title={p.name}
                        >
                          {p.name}
                        </TableCell>
                        <TableCell className="text-[11px] text-muted-foreground uppercase whitespace-nowrap hidden sm:table-cell py-2.5">
                          {p.category}
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold text-xs sm:text-sm text-primary whitespace-nowrap py-2.5">
                          {p.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold text-xs sm:text-sm text-foreground whitespace-nowrap py-2.5">
                          {formatCurrency(p.revenue)}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs sm:text-sm text-muted-foreground whitespace-nowrap hidden md:table-cell pr-5 py-2.5">
                          {formatCurrency(p.profit)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>

                {tableList.length > 0 && (
                  <TableFooter className="bg-muted/30 border-t border-border/50 sticky bottom-0">
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={2}
                        className="text-xs font-semibold text-muted-foreground py-2.5 pl-4"
                      >
                        Total
                      </TableCell>
                      <TableCell className="hidden sm:table-cell" />
                      <TableCell className="text-right font-mono font-bold text-xs sm:text-sm text-primary whitespace-nowrap py-2.5">
                        {tableTotals.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold text-xs sm:text-sm text-foreground whitespace-nowrap py-2.5">
                        {formatCurrency(tableTotals.revenue)}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold text-xs sm:text-sm text-muted-foreground whitespace-nowrap hidden md:table-cell pr-5 py-2.5">
                        {formatCurrency(tableTotals.profit)}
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
