import React, { useState, useEffect } from 'react';
import { 
  Calculator, 
  CreditCard, 
  Plus, 
  ChevronDown, 
  ChevronUp, 
  Percent, 
  DollarSign, 
  AlertCircle,
  AlertTriangle, 
  Archive, 
  StickyNote, 
  Check, 
  ChevronsUpDown, 
  User, 
  GripVertical, 
  SlidersHorizontal, 
  RotateCcw,
  Star,
  Unlock,
  FileText,
  Utensils,
  UserPlus,
  X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useBusinessType } from '@/hooks/useBusinessType';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Customer } from '@/hooks/useCustomers';
import { InvoiceType } from '@/hooks/useInvoiceTypes';
import { useInvoiceSequences } from '@/hooks/useInvoiceSequences';
import { useIsMobile } from '@/hooks/use-mobile';
import { GlobalDiscount } from '@/types/pos';
import { cn } from '@/lib/utils';
import AddCustomerDialog from './AddCustomerDialog';
import { useCustomerBalance } from '@/hooks/useCustomerBalance';
import { usePrintSettings } from '@/hooks/usePrintSettings';
import { thermalPrinter } from '@/utils/thermalPrinter';
import { useToast } from '@/hooks/use-toast';
import { useActiveSession } from '@/hooks/useCashSession';
import LoyaltyPanel from './LoyaltyPanel';
import QuickNotesSection, { useQuickNotes } from './QuickNotes';

const DEFAULT_BLOCK_ORDER = ['totals', 'invoice', 'loyalty', 'notes'];
const STORAGE_KEY = 'cobro_pos_payment_blocks_order_v2';

interface PaymentSummaryProps {
  totals: {
    subtotal: string;
    discount: string;
    tax: string;
    legalTip?: string;
    total: string;
  };
  selectedCustomer: string;
  selectedInvoiceType: string;
  cartLength: number;
  customers: Customer[];
  invoiceTypes: InvoiceType[];
  globalDiscount: GlobalDiscount;
  onCustomerChange: (value: string) => void;
  onInvoiceTypeChange: (value: string) => void;
  onDiscountChange: (discount: GlobalDiscount) => void;
  onCheckout: () => void;
  fullscreenButton?: React.ReactNode;
  isInvoiceLimitReached?: boolean;
  onLoyaltyCustomerFound?: (customerId: string) => void;
  onLoyaltyPointsBalance?: (currentPoints: number) => void;
  onLoyaltyPointsRedeemed?: (discountAmount: number, pointsUsed: number) => void;
  onLoyaltyClearRedemption?: () => void;
  loyaltyRedeemedPoints?: number;
  isClassicMode?: boolean;
  isElectronic?: boolean;
  hasActiveSession?: boolean;
  onOpenRegister?: () => void;
  isWaiter?: boolean;
  onSaveOrder?: () => void;
  selectedTable?: string | null;
  applyLegalTip?: boolean;
  onToggleLegalTip?: (apply: boolean) => void;
}

const PaymentSummary: React.FC<PaymentSummaryProps> = ({
  totals,
  selectedCustomer,
  selectedInvoiceType,
  cartLength,
  customers,
  invoiceTypes,
  globalDiscount,
  onCustomerChange,
  onInvoiceTypeChange,
  onDiscountChange,
  onCheckout,
  fullscreenButton,
  isInvoiceLimitReached = false,
  onLoyaltyCustomerFound,
  onLoyaltyPointsBalance,
  onLoyaltyPointsRedeemed,
  onLoyaltyClearRedemption,
  loyaltyRedeemedPoints = 0,
  isClassicMode = false,
  isElectronic = false,
  hasActiveSession,
  onOpenRegister,
  isWaiter = false,
  onSaveOrder,
  selectedTable = null,
  applyLegalTip = false,
  onToggleLegalTip,
}) => {
  const { data: sessionData } = useActiveSession();
  const sessionActive = isWaiter ? true : (hasActiveSession !== undefined ? hasActiveSession : !!sessionData);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [isCustomerOpen, setIsCustomerOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [isInvoiceTypeOpen, setIsInvoiceTypeOpen] = useState(false);
  const isMobile = useIsMobile();
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  // En modo Catálogo, Carrito y Resumen comparten la misma columna vertical.
  // En iPads y pantallas con altura < 920px, colapsamos las opciones secundarias por defecto
  // para que el Carrito siempre tenga espacio amplio y visible.
  const isShortHeight = viewport.height < 600;
  const isLandscapeOrTablet = viewport.width >= 640 && viewport.height >= 600;
  const shouldCollapseMobile = (isMobile && !isLandscapeOrTablet) || isShortHeight;
  const isCompactCatalog = !isClassicMode && viewport.height < 920;
  const canCollapse = shouldCollapseMobile || !isClassicMode;
  const [isExpanded, setIsExpanded] = useState(() => !(shouldCollapseMobile || isCompactCatalog));

  useEffect(() => {
    if (shouldCollapseMobile || isCompactCatalog) {
      setIsExpanded(false);
    } else {
      setIsExpanded(true);
    }
  }, [shouldCollapseMobile, isCompactCatalog, isClassicMode]);
  const [showNotesDialog, setShowNotesDialog] = useState(false);
  const [showReorderDialog, setShowReorderDialog] = useState(false);
  const [blockOrder, setBlockOrder] = useState<string[]>(DEFAULT_BLOCK_ORDER);
  const [draggedBlock, setDraggedBlock] = useState<string | null>(null);
  const [dragOverBlock, setDragOverBlock] = useState<string | null>(null);
  const { isServices } = useBusinessType();
  const [quoteValidityDays, setQuoteValidityDays] = useState<number>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('cobro_quote_validity_days') : null;
    const parsed = saved ? parseInt(saved, 10) : 30;
    return !isNaN(parsed) && parsed > 0 ? parsed : 30;
  });
  const handleQuoteValidityChange = (days: number) => {
    const valid = Math.max(1, Math.min(365, days || 30));
    setQuoteValidityDays(valid);
    if (typeof window !== 'undefined') {
      localStorage.setItem('cobro_quote_validity_days', String(valid));
    }
  };

  const filteredCustomers = React.useMemo(() => {
    if (!customerSearch) return customers.slice(0, 30);
    const q = customerSearch.toLowerCase();
    return customers
      .filter(c => c.name?.toLowerCase().includes(q) || c.rnc?.includes(q) || c.phone?.includes(q))
      .slice(0, 30);
  }, [customers, customerSearch]);

  // Load saved block order from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Ensure all standard blocks are included
          const valid = DEFAULT_BLOCK_ORDER.every(b => parsed.includes(b));
          if (valid) {
            setBlockOrder(parsed);
          }
        }
      }
    } catch (e) {
      console.error('Error loading block order:', e);
    }
  }, []);

  const saveBlockOrder = (newOrder: string[]) => {
    setBlockOrder(newOrder);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(newOrder));
    } catch (e) {
      console.error('Error saving block order:', e);
    }
  };

  const moveBlock = (id: string, direction: 'up' | 'down') => {
    const currentIndex = blockOrder.indexOf(id);
    if (currentIndex === -1) return;
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= blockOrder.length) return;

    const newOrder = [...blockOrder];
    const [moved] = newOrder.splice(currentIndex, 1);
    newOrder.splice(targetIndex, 0, moved);
    saveBlockOrder(newOrder);
  };

  const resetBlockOrder = () => {
    saveBlockOrder(DEFAULT_BLOCK_ORDER);
    toast({
      title: "Orden restablecido",
      description: "Los bloques han vuelto a su posición predeterminada.",
    });
  };

  // Drag and Drop handlers
  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDraggedBlock(id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    if (draggedBlock && draggedBlock !== id) {
      setDragOverBlock(id);
    }
  };

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedBlock || draggedBlock === targetId) {
      setDraggedBlock(null);
      setDragOverBlock(null);
      return;
    }
    const fromIndex = blockOrder.indexOf(draggedBlock);
    const toIndex = blockOrder.indexOf(targetId);
    if (fromIndex !== -1 && toIndex !== -1) {
      const newOrder = [...blockOrder];
      const [moved] = newOrder.splice(fromIndex, 1);
      newOrder.splice(toIndex, 0, moved);
      saveBlockOrder(newOrder);
    }
    setDraggedBlock(null);
    setDragOverBlock(null);
  };

  const handleDragEnd = () => {
    setDraggedBlock(null);
    setDragOverBlock(null);
  };

  const { totalNotes } = useQuickNotes();
  const { companyInfo } = usePrintSettings();
  const { toast } = useToast();

  const mappedInvoiceTypes = React.useMemo(() => {
    const cotType = { id: 'COT', code: 'COT', name: 'Cotización' };
    if (isElectronic) {
      const eTypes = invoiceTypes.filter(t => t.code.startsWith('E') || t.id.startsWith('E'));
      if (eTypes.length > 0) {
        return [{ id: 'FAC', code: 'FAC', name: 'Factura Interna' }, cotType, ...eTypes];
      }
      const baseTypes = invoiceTypes.filter(t => t.id !== 'FAC' && t.code !== 'FAC' && t.id !== 'COT' && t.code !== 'COT');
      const mapped = baseTypes.map(type => {
        let electronicCode = type.code;
        let electronicName = type.name;
        
        if (type.code === 'B01') { electronicCode = 'E31'; electronicName = 'Crédito Fiscal Electrónico'; }
        else if (type.code === 'B02') { electronicCode = 'E32'; electronicName = 'Consumidor Final Electrónico'; }
        else if (type.code === 'B03') { electronicCode = 'E33'; electronicName = 'Nota de Débito Electrónica'; }
        else if (type.code === 'B04') { electronicCode = 'E34'; electronicName = 'Nota de Crédito Electrónica'; }
        else if (type.code === 'B11') { electronicCode = 'E41'; electronicName = 'Comprobante de Compras Electrónico'; }
        else if (type.code === 'B14') { electronicCode = 'E44'; electronicName = 'Regímenes Especiales Electrónico'; }
        else if (type.code === 'B15') { electronicCode = 'E45'; electronicName = 'Comprobante Gubernamental Electrónico'; }
        else if (type.code === 'B16') { electronicCode = 'E46'; electronicName = 'Comprobante de Exportación Electrónico'; }
        else if (type.code.startsWith('B')) {
          electronicCode = 'E' + type.code.substring(1);
          electronicName = type.name + ' Electrónico';
        }
        
        return { id: electronicCode, code: electronicCode, name: electronicName };
      });
      return [{ id: 'FAC', code: 'FAC', name: 'Factura Interna' }, cotType, ...mapped];
    }
    const ncfTypes = invoiceTypes.filter(t => t.code.startsWith('B') || t.id.startsWith('B'));
    return [cotType, ...ncfTypes];
  }, [invoiceTypes, isElectronic]);

  const selectedType = mappedInvoiceTypes.find(type => type.id === selectedInvoiceType);
  const { data: invoiceSequences = [] } = useInvoiceSequences();
  const activeTypeCode = selectedType?.code || selectedInvoiceType;
  const activeSequence = invoiceSequences.find(s => s.invoice_type_id === activeTypeCode || s.invoice_type_id === selectedInvoiceType);
  const activeEndNumber = activeSequence?.end_number ?? null;
  const activeRemaining = activeEndNumber !== null && activeEndNumber > 0
    ? Math.max(0, activeEndNumber - (activeSequence?.current_number || 0))
    : null;
  const numericTotal = React.useMemo(() => {
    const raw = typeof totals.total === 'string' ? totals.total.replace(/[^0-9.-]+/g, '') : totals.total;
    return parseFloat(String(raw)) || 0;
  }, [totals.total]);

  const requiresCustomer = React.useMemo(() => {
    if (!selectedType?.code) return false;
    const code = selectedType.code.toUpperCase().trim();
    if (code === 'FAC' || code === 'COT') return false;
    if (code === 'B02' || code === 'E32') {
      return numericTotal >= 250000;
    }
    if (['B12', 'E43', 'B13'].includes(code)) return false;
    return true;
  }, [selectedType, numericTotal]);

  const selectedCustomerData = customers.find(c => c.id === selectedCustomer);
  const isCheckoutDisabled = cartLength === 0 || (requiresCustomer && !selectedCustomer);

  const handleCustomerAdded = (customerId: string) => {
    onCustomerChange(customerId);
    setCustomerSearch('');
    setIsCustomerOpen(false);
  };

  const handleDiscountTypeChange = (type: 'percentage' | 'amount') => {
    onDiscountChange({ value: 0, type });
  };

  const handleDiscountValueChange = (value: number) => {
    const maxValue = globalDiscount.type === 'percentage' ? 100 : parseFloat(totals.subtotal);
    onDiscountChange({
      ...globalDiscount,
      value: Math.max(0, Math.min(maxValue, value))
    });
  };

  const handleOpenDrawer = async () => {
    const success = await thermalPrinter.openDrawer();
    if (success) {
      toast({
        title: "Caja Abierta",
        description: "Se envió el comando al cajón de dinero",
      });
    } else {
      toast({
        title: "Error",
        description: "No se pudo conectar a la impresora",
        variant: "destructive",
      });
    }
  };

  // Shortcut F9
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F9') {
        e.preventDefault();
        handleOpenDrawer();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const BLOCK_LABELS: Record<string, { label: string; icon: any }> = {
    invoice: { label: 'Factura y Comprobante', icon: CreditCard },
    loyalty: { label: 'Puntos de Lealtad', icon: Star },
    totals: { label: 'Desglose y Total', icon: Calculator },
    notes: { label: 'Notas y Pendientes', icon: StickyNote },
  };

  // Render individual block content
  const renderBlockContent = (blockId: string) => {
    switch (blockId) {
      case 'invoice':
        return (
          <Collapsible open={isExpanded || !shouldCollapseMobile || isInvoiceTypeOpen} onOpenChange={setIsInvoiceTypeOpen} className="w-full">
            <CollapsibleTrigger asChild>
              <Button
                variant="ghost"
                className="w-full justify-between p-1 h-6 lg:pointer-events-none hover:bg-accent/50"
              >
                <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                  <CreditCard className="h-3 w-3" /> Factura {selectedType?.code && <span className="text-[10px] font-bold text-foreground opacity-80">({selectedType.code})</span>}
                </label>
                {shouldCollapseMobile && !isExpanded && <ChevronDown className={`h-3 w-3 transition-transform ${isInvoiceTypeOpen ? 'rotate-180' : ''}`} />}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-1 px-1">
              <Select value={selectedInvoiceType} onValueChange={onInvoiceTypeChange}>
                <SelectTrigger className="h-7 text-xs w-full">
                  <SelectValue placeholder="Seleccionar Factura" />
                </SelectTrigger>
                <SelectContent className="bg-popover border border-border z-50">
                  {mappedInvoiceTypes
                    .filter(type => !['B03', 'E33', 'B04', 'E34'].includes(type.code))
                    .map((type) => (
                      <SelectItem key={type.id} value={type.id} className="text-xs">
                        {type.code} - {type.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>

              {activeRemaining !== null && (
                activeRemaining <= 0 ? (
                  <div className="mt-1.5 p-2 rounded-lg bg-destructive/15 border border-destructive/40 text-destructive text-[11px] flex items-center gap-1.5 font-medium animate-pulse">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>🚨 Secuencia {activeTypeCode} agotada (0 disponibles). Solicita comprobantes a la DGII.</span>
                  </div>
                ) : activeRemaining <= 50 ? (
                  <div className="mt-1.5 p-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-500 text-[11px] flex items-center gap-1.5 font-medium">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>⚠️ Quedan solo {activeRemaining} comprobantes ({activeTypeCode}). Solicita comprobantes a la DGII.</span>
                  </div>
                ) : null
              )}

              <div className={cn(
                "mt-2 space-y-1.5 rounded-lg p-2 transition-all",
                requiresCustomer 
                  ? (!selectedCustomer 
                      ? "border border-amber-500/60 bg-amber-500/10 dark:bg-amber-500/15 ring-1 ring-amber-500/30" 
                      : "border border-primary/40 bg-primary/5")
                  : "border border-border/70 bg-muted/20"
              )}>
                <div className="flex items-center justify-between">
                  <label className={cn(
                    "text-[10px] uppercase font-bold tracking-wider flex items-center gap-1",
                    requiresCustomer 
                      ? (!selectedCustomer ? "text-amber-500 font-extrabold" : "text-primary") 
                      : "text-foreground/80"
                  )}>
                    <User className="h-3 w-3" />
                    {requiresCustomer 
                      ? (selectedType?.code === 'E44' 
                          ? 'Cliente Requerido (Régimen Especial)' 
                          : selectedType?.code === 'E31' || selectedType?.code === 'B01'
                            ? 'Cliente Requerido (Crédito Fiscal)'
                            : 'Cliente Requerido (*)')
                      : selectedType?.code === 'COT' 
                        ? 'Cliente (Opcional para Cotización)' 
                        : 'Cliente (Opcional)'}
                  </label>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 text-primary hover:text-primary hover:bg-primary/10 rounded-full"
                    onClick={() => setShowAddCustomer(true)}
                    title="Agregar nuevo cliente"
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                </div>
                  <Popover open={isCustomerOpen} onOpenChange={setIsCustomerOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        role="combobox"
                        aria-expanded={isCustomerOpen}
                        className="w-full justify-between h-7 text-xs bg-background border-border font-normal"
                      >
                        {selectedCustomer ? (
                          <span className="truncate">
                            {(() => {
                              const c = customers.find(c => c.id === selectedCustomer);
                              return c ? `${c.name} ${c.rnc ? `(RNC: ${c.rnc})` : ''}` : "Seleccionar Cliente...";
                            })()}
                          </span>
                        ) : (
                          <span className="text-muted-foreground truncate">Seleccionar Cliente...</span>
                        )}
                        <ChevronsUpDown className="ml-2 h-3 w-3 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent 
                      side="bottom" 
                      sideOffset={6} 
                      collisionPadding={12} 
                      className="w-[calc(100vw-2.5rem)] sm:w-[300px] max-w-[340px] p-0 bg-popover border border-border rounded-xl shadow-2xl z-50 overflow-hidden" 
                      align="start"
                    >
                      <Command className="bg-transparent border-none">
                        <CommandInput 
                          placeholder="Buscar por nombre o RNC..." 
                          value={customerSearch}
                          onValueChange={setCustomerSearch}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && filteredCustomers.length === 0 && customerSearch.trim()) {
                              e.preventDefault();
                              setIsCustomerOpen(false);
                              setShowAddCustomer(true);
                            }
                          }}
                          className="h-10 text-xs font-bold text-foreground placeholder:text-muted-foreground bg-muted/30 border-b border-border" 
                        />
                        <CommandList className="max-h-[35vh] sm:max-h-[200px] overflow-y-auto p-1.5 scrollbar-thin">
                          <CommandEmpty className="p-4 text-xs text-center text-muted-foreground font-bold uppercase tracking-widest">
                            <p className="text-[11px] text-muted-foreground font-bold uppercase tracking-wider mb-2">
                              No se encontraron clientes
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              className="w-full h-8 text-xs font-bold gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg shadow-sm"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                setIsCustomerOpen(false);
                                setShowAddCustomer(true);
                              }}
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              <span className="truncate">
                                {customerSearch.trim() ? `Crear "${customerSearch.trim()}"` : 'Crear nuevo cliente'}
                              </span>
                            </Button>
                          </CommandEmpty>
                          <CommandGroup>
                            <CommandItem
                              value="none-customer-item-placeholder"
                              onSelect={() => {
                                onCustomerChange("");
                                setIsCustomerOpen(false);
                                setCustomerSearch('');
                              }}
                              className={cn(
                                "p-2.5 cursor-pointer rounded-xl mx-0.5 my-1 text-xs transition-all flex items-center justify-between",
                                !selectedCustomer 
                                  ? "bg-primary/20 text-primary border border-primary/30 font-black" 
                                  : "hover:bg-accent text-foreground font-medium"
                              )}
                            >
                              <div className="flex items-center gap-2">
                                <User className="h-3.5 w-3.5 shrink-0 opacity-70" />
                                <span className="truncate">Seleccionar Cliente...</span>
                              </div>
                              {!selectedCustomer && <Check className="h-4 w-4 text-primary shrink-0" />}
                            </CommandItem>
                            {filteredCustomers.map((c) => {
                              const isSelected = selectedCustomer === c.id;
                              return (
                                <CommandItem
                                  key={c.id}
                                  value={`${c.name} ${c.rnc || ''} ${c.id}`}
                                  onSelect={() => {
                                    onCustomerChange(c.id);
                                    setIsCustomerOpen(false);
                                    setCustomerSearch('');
                                  }}
                                  className={cn(
                                    "p-2.5 cursor-pointer rounded-xl mx-0.5 my-1 text-xs transition-all flex items-center justify-between",
                                    isSelected 
                                      ? "bg-primary/20 text-primary border border-primary/30 font-black" 
                                      : "hover:bg-accent text-foreground font-medium"
                                  )}
                                >
                                  <div className="flex flex-col min-w-0 flex-1 pr-2 text-left">
                                    <span className="truncate text-xs">{c.name}</span>
                                    {c.rnc && (
                                      <span className="text-[10px] font-mono text-muted-foreground font-semibold mt-0.5">
                                        RNC: {c.rnc}
                                      </span>
                                    )}
                                  </div>
                                  {isSelected && <Check className="h-4 w-4 text-primary shrink-0" />}
                                </CommandItem>
                              );
                            })}
                          </CommandGroup>
                        </CommandList>
                        <div className="p-1.5 border-t border-border bg-muted/30">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="w-full h-7 text-xs font-bold gap-1 text-primary hover:text-primary hover:bg-primary/10 rounded-lg justify-center"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setIsCustomerOpen(false);
                              setShowAddCustomer(true);
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span className="truncate">
                              {customerSearch.trim() ? `Crear cliente "${customerSearch.trim()}"` : 'Crear nuevo cliente'}
                            </span>
                          </Button>
                        </div>
                      </Command>
                    </PopoverContent>
                  </Popover>
                  {selectedType?.code === 'COT' && (
                    <div className="pt-1.5 border-t border-primary/15 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Guardar por (días):
                        </span>
                        <div className="flex items-center gap-1">
                          {[15, 30, 60].map(d => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => handleQuoteValidityChange(d)}
                              className={cn(
                                "px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors",
                                quoteValidityDays === d
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "bg-background text-muted-foreground border-border hover:text-foreground"
                              )}
                            >
                              {d}d
                            </button>
                          ))}
                          <Input
                            type="number"
                            min={1}
                            max={365}
                            value={quoteValidityDays}
                            onChange={(e) => handleQuoteValidityChange(parseInt(e.target.value, 10) || 30)}
                            className="h-6 w-14 px-1.5 text-center text-xs font-mono font-bold bg-background"
                          />
                        </div>
                      </div>
                      <p className="text-[9.5px] text-muted-foreground leading-tight">
                        Se guardará en <strong>Cuentas</strong> por {quoteValidityDays} días para cargarla al POS y facturarla luego.
                      </p>
                    </div>
                  )}
                  {selectedCustomerData && (
                    <div className="text-[10px] text-muted-foreground flex items-center justify-between bg-background/50 p-1.5 rounded border border-border/50">
                      <div className="flex flex-col gap-0.5 min-w-0 flex-1 pr-1">
                      <span className="font-semibold text-foreground">{selectedCustomerData.name}</span>
                      {selectedCustomerData.rnc ? (
                        <span className="text-primary font-mono font-semibold">RNC: {selectedCustomerData.rnc}</span>
                      ) : (
                        <span className="text-destructive font-semibold">⚠️ Sin RNC registrado</span>
                      )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-destructive rounded-md shrink-0"
                        onClick={() => onCustomerChange("")}
                        title="Quitar cliente seleccionado"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
            </CollapsibleContent>
          </Collapsible>
        );

      case 'loyalty':
        return (
          <LoyaltyPanel
            cartTotal={parseFloat(totals.total)}
            onCustomerFound={onLoyaltyCustomerFound}
            onLoyaltyPointsBalance={onLoyaltyPointsBalance}
            onPointsRedeemed={onLoyaltyPointsRedeemed}
            onClearRedemption={onLoyaltyClearRedemption}
            redeemedPoints={loyaltyRedeemedPoints}
          />
        );

      case 'totals':
        return (
          <div className="border border-border/80 rounded-xl p-2 sm:p-2.5 w-full bg-card/60 shadow-xs space-y-0.5 sm:space-y-1">
            <div className="flex justify-between text-[11px] sm:text-xs font-medium text-muted-foreground">
              <span>Subtotal:</span>
              <span className="font-semibold text-foreground">${totals.subtotal}</span>
            </div>

            {parseFloat(totals.discount) > 0 && (
              <div className="flex justify-between text-[11px] sm:text-xs font-medium text-destructive">
                <span>Desc.:</span>
                <span className="font-semibold">-${totals.discount}</span>
              </div>
            )}

            <div className="flex justify-between text-[11px] sm:text-xs font-medium text-muted-foreground">
              <span>ITBIS:</span>
              <span className="font-semibold text-foreground">${totals.tax}</span>
            </div>

            {!isServices && (
              <div className="flex items-center justify-between pt-1 pb-0.5 border-t border-border/40 text-[11px] sm:text-xs">
                <div className="flex items-center gap-1">
                  <span className="font-medium text-muted-foreground">10% de Ley:</span>
                  {parseFloat(totals.legalTip || '0') > 0 && (
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      +${totals.legalTip}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onToggleLegalTip?.(!applyLegalTip)}
                  className={cn(
                    "px-2 py-0.5 rounded-full text-[10px] font-black transition-all border cursor-pointer",
                    applyLegalTip
                      ? "bg-emerald-600 text-white border-emerald-500 shadow-xs hover:bg-emerald-700"
                      : "bg-muted/80 text-muted-foreground border-border/70 hover:text-foreground hover:bg-muted"
                  )}
                  title={applyLegalTip ? "Quitar 10% de Ley de esta venta" : "Aplicar 10% de Ley por servicio"}
                >
                  {applyLegalTip ? "10% Activo" : "Aplicar 10%"}
                </button>
              </div>
            )}

            <div className="flex justify-between text-sm sm:text-base md:text-lg font-black text-foreground border-t border-border/60 pt-1 mt-0.5">
              <span>Total:</span>
              <span className="text-emerald-600 dark:text-emerald-400">${totals.total}</span>
            </div>
          </div>
        );

      case 'notes':
        return isClassicMode ? (
          <QuickNotesSection />
        ) : (
          <div>
            <Button
              variant="outline"
              className="w-full flex justify-between items-center group hover:border-primary/50 transition-all border-dashed"
              onClick={() => setShowNotesDialog(true)}
            >
              <div className="flex items-center gap-2">
                <StickyNote className="h-4 w-4 text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Notas y Pendientes</span>
              </div>
              {totalNotes > 0 && (
                <span className="bg-primary/10 text-primary text-[10px] px-1.5 rounded-full font-black border border-primary/20">
                  ${totalNotes.toLocaleString()}
                </span>
              )}
            </Button>

            <Dialog open={showNotesDialog} onOpenChange={setShowNotesDialog}>
              <DialogContent className="sm:max-w-md bg-card">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <StickyNote className="h-5 w-5 text-primary" />
                    Control de Notas y Pendientes
                  </DialogTitle>
                </DialogHeader>
                <div className="max-h-[80vh] overflow-y-auto">
                  <QuickNotesSection />
                </div>
              </DialogContent>
            </Dialog>
          </div>
        );

      default:
        return null;
    }
  };

  const showFullBlocks = !canCollapse || isExpanded;
  const showCompactCatalogFooter = !isClassicMode && !showFullBlocks;
  const showCompactMobileBar = isClassicMode && shouldCollapseMobile && !isExpanded;

  return (
    <div
      className={cn(
        "bg-card border border-border rounded-xl flex flex-col transition-all",
        isClassicMode
          ? "p-2 sm:p-2.5 md:p-4 h-fit md:h-full"
          : showFullBlocks
            ? "p-2.5 sm:p-3 flex-1 min-h-0 max-h-full overflow-hidden"
            : "p-2 sm:p-2.5 h-fit"
      )}
    >
      {/* Header con herramientas */}
      <div className={cn("flex flex-col items-center gap-1 flex-shrink-0", showFullBlocks ? "mb-2" : "mb-1.5")}>
        <div className="flex items-center gap-1 w-full justify-between min-w-0">
          <div className="flex items-center gap-1 min-w-0">
            <Calculator className="h-3 w-3 md:h-3.5 md:w-3.5 shrink-0" />
            <h2 className="text-[11px] md:text-xs font-bold shrink-0">Resumen</h2>

            {showCompactCatalogFooter && selectedType?.code && (
              <button
                type="button"
                onClick={() => setIsExpanded(true)}
                className={cn(
                  "px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors shrink-0",
                  requiresCustomer && !selectedCustomer
                    ? "bg-amber-500/15 text-amber-500 border-amber-500/40"
                    : "bg-muted/70 text-muted-foreground border-border/60 hover:text-foreground"
                )}
                title="Cambiar comprobante, cliente, lealtad o notas"
              >
                {selectedType.code}
              </button>
            )}

            {showCompactCatalogFooter && selectedCustomerData && (
              <button
                type="button"
                onClick={() => setIsExpanded(true)}
                className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-primary/10 text-primary border border-primary/25 truncate max-w-[95px]"
                title={`Cliente: ${selectedCustomerData.name}`}
              >
                {selectedCustomerData.name}
              </button>
            )}

            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-muted-foreground hover:text-foreground shrink-0"
              onClick={handleOpenDrawer}
              title="Abrir Caja (F9)"
            >
              <Archive className="h-3.5 w-3.5" />
            </Button>

            {/* Reorganizar bloques button (visible cuando está expandido) */}
            {showFullBlocks && (
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-foreground shrink-0"
                onClick={() => setShowReorderDialog(true)}
                title="Reorganizar bloques del resumen"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {canCollapse && (
              !isClassicMode ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsExpanded(!isExpanded)}
                  className={cn(
                    "h-6 px-2 text-[10px] font-bold rounded-md gap-1 border transition-colors",
                    isExpanded
                      ? "bg-muted/70 text-foreground border-border/60 hover:bg-muted"
                      : "bg-primary/10 text-primary border-primary/25 hover:bg-primary/20"
                  )}
                  title={isExpanded ? "Ocultar opciones para ver más carrito" : "Ver factura, cliente, lealtad y notas"}
                >
                  <span>{isExpanded ? 'Ocultar' : 'Opciones'}</span>
                  {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsExpanded(!isExpanded)}
                  className="h-6 w-6"
                >
                  {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </Button>
              )
            )}
            {fullscreenButton && <div className="shrink-0">{fullscreenButton}</div>}
          </div>
        </div>
      </div>

      {/* Resumen compacto en modo Catálogo (iPad / tablets / pantallas compactas) */}
      {showCompactCatalogFooter && (
        <div className="space-y-1.5 mb-1.5 flex-shrink-0">
          {requiresCustomer && !selectedCustomer && (
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className="w-full px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-500 text-[10px] font-bold flex items-center justify-between gap-1.5 hover:bg-amber-500/20 transition-colors"
            >
              <span className="flex items-center gap-1 truncate">
                <AlertCircle className="h-3 w-3 shrink-0" />
                Cliente requerido ({selectedType?.code})
              </span>
              <span className="underline shrink-0">Elegir</span>
            </button>
          )}

          {activeRemaining !== null && activeRemaining <= 0 && (
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className="w-full px-2 py-1 rounded-lg bg-destructive/15 border border-destructive/40 text-destructive text-[10px] font-bold flex items-center gap-1.5 text-left"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span className="truncate">Secuencia {activeTypeCode} agotada</span>
            </button>
          )}

          <div className="border border-border/75 rounded-lg px-2.5 py-1.5 bg-muted/20 space-y-1">
            <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted-foreground flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span>Sub: <strong className="text-foreground tabular-nums">${totals.subtotal}</strong></span>
                <span>ITBIS: <strong className="text-foreground tabular-nums">${totals.tax}</strong></span>
                {parseFloat(totals.discount) > 0 && (
                  <span className="text-destructive">Desc: <strong className="tabular-nums">-${totals.discount}</strong></span>
                )}
              </div>
              {!isServices && (
                <button
                  type="button"
                  onClick={() => onToggleLegalTip?.(!applyLegalTip)}
                  className={cn(
                    "px-1.5 py-0.5 rounded-full text-[10px] font-black transition-all border cursor-pointer shrink-0",
                    applyLegalTip
                      ? "bg-emerald-600 text-white border-emerald-500 shadow-xs hover:bg-emerald-700"
                      : "bg-muted/80 text-muted-foreground border-border/70 hover:text-foreground hover:bg-muted"
                  )}
                  title={applyLegalTip ? "Quitar 10% de Ley de esta venta" : "Aplicar 10% de Ley por servicio"}
                >
                  {applyLegalTip ? "10% Activo" : "+10% Ley"}
                </button>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-border/50 pt-1">
              <span className="text-xs sm:text-sm font-black text-foreground">Total:</span>
              <span className="text-base sm:text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums leading-none">
                ${totals.total}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Contenido expandido con bloques reorganizables */}
      {showFullBlocks && (
        <div className="flex-1 overflow-y-auto min-h-0 pr-1 pb-1.5 space-y-1.5 sm:space-y-2 md:space-y-2.5 scrollbar-thin">
          {blockOrder.map((blockId, index) => (
            <div
              key={blockId}
              draggable
              onDragStart={(e) => handleDragStart(e, blockId)}
              onDragOver={(e) => handleDragOver(e, blockId)}
              onDrop={(e) => handleDrop(e, blockId)}
              onDragEnd={handleDragEnd}
              className={cn(
                "relative group/block transition-all duration-150 rounded-lg",
                dragOverBlock === blockId && "ring-2 ring-primary ring-offset-2 scale-[1.01] bg-accent/20",
                draggedBlock === blockId && "opacity-40"
              )}
            >
              {/* Floating reorder handles visible on hover */}
              <div className="opacity-0 group-hover/block:opacity-100 transition-opacity absolute -top-2.5 right-2 z-20 bg-background/95 backdrop-blur border border-border/80 shadow-md rounded-md px-1 py-0.5 flex items-center gap-0.5 text-muted-foreground">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    moveBlock(blockId, 'up');
                  }}
                  disabled={index === 0}
                  className="hover:text-foreground p-0.5 disabled:opacity-20 transition-colors"
                  title="Mover arriba"
                >
                  <ChevronUp className="h-3 w-3" />
                </button>
                <div 
                  className="cursor-grab active:cursor-grabbing p-0.5 hover:text-foreground text-muted-foreground/80 flex items-center" 
                  title="Arrastrar para reordenar bloque"
                >
                  <GripVertical className="h-3 w-3" />
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    moveBlock(blockId, 'down');
                  }}
                  disabled={index === blockOrder.length - 1}
                  className="hover:text-foreground p-0.5 disabled:opacity-20 transition-colors"
                  title="Mover abajo"
                >
                  <ChevronDown className="h-3 w-3" />
                </button>
              </div>

              {renderBlockContent(blockId)}
            </div>
          ))}
        </div>
      )}

      {/* Modal para reorganizar bloques */}
      <Dialog open={showReorderDialog} onOpenChange={setShowReorderDialog}>
        <DialogContent className="sm:max-w-xs bg-card p-4">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-primary" />
              Reorganizar Bloques
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Ajusta el orden de las secciones en el panel de cobro según tu comodidad:
          </p>
          <div className="space-y-1.5 my-2">
            {blockOrder.map((blockId, idx) => {
              const info = BLOCK_LABELS[blockId] || { label: blockId, icon: CreditCard };
              const IconComp = info.icon;
              return (
                <div
                  key={blockId}
                  className="flex items-center justify-between p-2 rounded-md border border-border/70 bg-accent/20 text-xs"
                >
                  <div className="flex items-center gap-2 font-medium">
                    <IconComp className="h-3.5 w-3.5 text-primary" />
                    <span>{info.label}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 p-0"
                      disabled={idx === 0}
                      onClick={() => moveBlock(blockId, 'up')}
                      title="Subir"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 p-0"
                      disabled={idx === blockOrder.length - 1}
                      onClick={() => moveBlock(blockId, 'down')}
                      title="Bajar"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-between items-center pt-2 border-t border-border/50">
            <Button
              variant="outline"
              size="sm"
              className="text-xs h-7 gap-1"
              onClick={resetBlockOrder}
            >
              <RotateCcw className="h-3 w-3" />
              Restablecer
            </Button>
            <Button
              size="sm"
              className="text-xs h-7"
              onClick={() => setShowReorderDialog(false)}
            >
              Listo
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Botón de procesar venta - FUERA del scroll para que siempre sea visible */}
      {(showFullBlocks || showCompactCatalogFooter) && (
        <div className="mt-auto flex-shrink-0 pt-1 border-t border-transparent space-y-1.5 sm:space-y-2">
          {isInvoiceLimitReached && (
            <div className="text-xs text-destructive font-medium text-center bg-destructive/10 p-1.5 rounded border border-destructive/20">
              Límite de facturas alcanzado
            </div>
          )}
          {!sessionActive && selectedType?.code !== 'COT' ? (
            <Button
              onClick={onOpenRegister || onCheckout}
              className="w-full h-9 md:h-10 text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-all"
            >
              <Unlock className="mr-1.5 h-4 w-4" />
              Abrir Turno
              {!isMobile && <span className="ml-2 text-[10px] opacity-80 font-normal border border-current rounded px-1">F10</span>}
            </Button>
          ) : isWaiter ? (
            <Button
              onClick={onSaveOrder || onCheckout}
              className="w-full h-9 md:h-10 text-sm font-semibold bg-amber-600 hover:bg-amber-500 text-white shadow-sm transition-all"
              disabled={isCheckoutDisabled}
            >
              <Utensils className="mr-1.5 h-4 w-4" />
              {selectedTable ? `Comandar (${selectedTable})` : 'Comandar / Guardar en Mesa'}
              {!isMobile && <span className="ml-2 text-[10px] opacity-80 font-normal border border-current rounded px-1">F9</span>}
            </Button>
          ) : selectedTable ? (
            <div className={cn("w-full", showCompactCatalogFooter ? "flex flex-row gap-1.5" : "flex flex-col gap-2")}>
              <Button
                type="button"
                onClick={onSaveOrder || onCheckout}
                className={cn(
                  "h-9 md:h-10 text-sm font-semibold bg-amber-600 hover:bg-amber-500 text-white shadow-sm transition-all",
                  showCompactCatalogFooter ? "flex-1 px-2 text-xs truncate" : "w-full"
                )}
                disabled={isCheckoutDisabled}
              >
                <Utensils className="mr-1.5 h-4 w-4 shrink-0" />
                <span className="truncate">{showCompactCatalogFooter ? 'Guardar' : `Guardar en ${selectedTable}`}</span>
                {!isMobile && !showCompactCatalogFooter && <span className="ml-2 text-[10px] opacity-80 font-normal border border-current rounded px-1">F9</span>}
              </Button>
              <Button
                type="button"
                onClick={onCheckout}
                className={cn(
                  "h-9 md:h-10 text-sm font-semibold",
                  showCompactCatalogFooter ? "flex-1 px-2 text-xs truncate" : "w-full",
                  isInvoiceLimitReached && "opacity-80"
                )}
                variant={isInvoiceLimitReached ? "destructive" : "outline"}
                disabled={isCheckoutDisabled || isInvoiceLimitReached}
              >
                {isInvoiceLimitReached ? (
                  <>
                    <AlertCircle className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Límite</span>
                  </>
                ) : (
                  <>
                    <CreditCard className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{showCompactCatalogFooter ? 'Cobrar' : 'Cobrar Mesa'}</span>
                    {!isMobile && !showCompactCatalogFooter && <span className="ml-2 text-[10px] opacity-70 font-normal border border-current rounded px-1">F10</span>}
                  </>
                )}
              </Button>
            </div>
          ) : (
            <Button
              onClick={onCheckout}
              className={cn(
                "w-full h-9 md:h-10 text-sm font-semibold",
                isInvoiceLimitReached && "opacity-80",
                selectedType?.code === "COT" ? "bg-amber-600 hover:bg-amber-500 text-white shadow-amber-900/20" : (isServices && !isInvoiceLimitReached && "bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-700/20")
              )}
              variant={isInvoiceLimitReached ? "destructive" : "default"}
              disabled={isCheckoutDisabled || isInvoiceLimitReached}
            >
              {isInvoiceLimitReached ? (
                <>
                  <AlertCircle className="mr-1.5 h-3.5 w-3.5" />
                  Límite Alcanzado
                </>
              ) : selectedType?.code === 'COT' ? (
                <>
                  <FileText className="mr-1.5 h-3.5 w-3.5" />
                  Guardar Cotización en POS
                  {!isMobile && <span className="ml-2 text-[10px] opacity-80 font-normal border border-current rounded px-1">F10</span>}
                </>
              ) : isServices ? (
                <>
                  <FileText className="mr-1.5 h-3.5 w-3.5" />
                  Emitir Factura (Carta)
                  {!isMobile && <span className="ml-2 text-[10px] opacity-80 font-normal border border-current rounded px-1">F10</span>}
                </>
              ) : (
                <>
                  <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                  {selectedType?.code === 'COT' ? 'Emitir Cotización' : 'Procesar'}
                  {!isMobile && <span className="ml-2 text-[10px] opacity-70 font-normal border border-current rounded px-1">F10</span>}
                </>
              )}
            </Button>
          )}
        </div>
      )}

      {/* Versión compacta cuando está colapsado en móvil (modo clásico) */}
      {showCompactMobileBar && (
        <div className="flex items-center justify-between py-2 border-t border-border mt-1 gap-2">
          <div className="flex flex-col">
            <div className="text-[10px] text-muted-foreground">Total a Pagar</div>
            <div className="text-base font-bold leading-none">${totals.total}</div>
          </div>
          {!sessionActive && selectedType?.code !== 'COT' ? (
            <Button
              onClick={onOpenRegister || onCheckout}
              className="h-9 px-4 text-xs font-semibold flex-1 max-w-[150px] bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <Unlock className="mr-1.5 h-3.5 w-3.5" />
              Abrir Turno
            </Button>
          ) : isWaiter ? (
            <Button
              onClick={onSaveOrder || onCheckout}
              className="h-9 px-4 text-xs font-semibold flex-1 max-w-[170px] bg-amber-600 hover:bg-amber-500 text-white"
              disabled={isCheckoutDisabled}
            >
              <Utensils className="mr-1.5 h-3.5 w-3.5" />
              {selectedTable ? `Comandar (${selectedTable})` : 'Comandar Mesa'}
            </Button>
          ) : selectedTable ? (
            <div className="flex items-center gap-1.5 flex-1 max-w-[220px]">
              <Button
                type="button"
                onClick={onSaveOrder || onCheckout}
                className="h-9 px-2 text-xs font-semibold flex-1 bg-amber-600 hover:bg-amber-500 text-white truncate"
                disabled={isCheckoutDisabled}
                title={`Guardar en ${selectedTable}`}
              >
                <Utensils className="mr-1 h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Guardar</span>
              </Button>
              <Button
                type="button"
                onClick={onCheckout}
                variant="outline"
                className="h-9 px-2 text-xs font-semibold flex-1 truncate"
                disabled={isCheckoutDisabled}
                title="Cobrar Mesa"
              >
                <CreditCard className="mr-1 h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Cobrar</span>
              </Button>
            </div>
          ) : (
            <Button
              onClick={onCheckout}
              className={cn(
                "h-9 px-4 text-xs font-semibold flex-1 max-w-[150px]",
                selectedType?.code === "COT" ? "bg-amber-600 hover:bg-amber-500 text-white shadow-amber-900/20" : (isServices && "bg-emerald-600 hover:bg-emerald-500 text-white")
              )}
              disabled={isCheckoutDisabled}
            >
              {selectedType?.code === 'COT' ? (
                <>
                  <FileText className="mr-1.5 h-3.5 w-3.5" />
                  Guardar Cotización
                </>
              ) : isServices ? (
                <>
                  <FileText className="mr-1.5 h-3.5 w-3.5" />
                  Facturar (Carta)
                </>
              ) : (
                <>
                  <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                  Cobrar
                </>
              )}
            </Button>
          )}
        </div>
      )}

      <AddCustomerDialog
        isOpen={showAddCustomer}
        onClose={() => setShowAddCustomer(false)}
        onCustomerAdded={handleCustomerAdded}
        initialSearch={customerSearch}
      />
    </div>
  );
};

export default React.memo(PaymentSummary);
