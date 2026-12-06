import React, { useState } from 'react';
import { Minus, Plus, Trash2, Package, MessageSquare, Percent, PlusCircle, X, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CartItem, CartItemExtra } from '@/types/pos';
import QuantityDialog from './QuantityDialog';
import SelectExtraDialog from './SelectExtraDialog';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useBusinessType } from '@/hooks/useBusinessType';

interface MobileCartItemProps {
    item: CartItem;
    onUpdateQuantity: (id: string, q: number) => void;
    onRemoveFromCart: (id: string) => void;
    calculateItemTotal: (item: CartItem) => number;
    onUpdateComment?: (id: string, c: string) => void;
    onUpdateDiscount?: (id: string, value: number, type: 'percentage' | 'amount') => void;
    onAddExtra?: (cartItemId: string, extra: CartItemExtra) => void;
    onRemoveExtra?: (cartItemId: string, extraId: string) => void;
}

/**
 * RENDIMIENTO: framer-motion eliminado por completo.
 * - `motion.div layout` forzaba un costosísimo recálculo de layout en TODOS
 *   los ítems del carrito cada vez que se agregaba uno nuevo.
 * - Reemplazado por `animate-in fade-in` de Tailwind (CSS puro, GPU-friendly).
 * - El componente queda envuelto en React.memo para evitar re-renders innecesarios.
 */
const MobileCartItem: React.FC<MobileCartItemProps> = ({
    item,
    onUpdateQuantity,
    onRemoveFromCart,
    calculateItemTotal,
    onUpdateComment,
    onUpdateDiscount,
    onAddExtra,
    onRemoveExtra
}) => {
    const { isRestaurant } = useBusinessType();
    const [isEditingComment, setIsEditingComment] = useState(false);
    const [isQuantityDialogOpen, setIsQuantityDialogOpen] = useState(false);
    const [isEditingDiscount, setIsEditingDiscount] = useState(false);
    const [isSelectExtraOpen, setIsSelectExtraOpen] = useState(false);
    const [tempDiscountValue, setTempDiscountValue] = useState(item.discount?.value ? String(item.discount.value) : '');
    const [tempDiscountType, setTempDiscountType] = useState<'percentage' | 'amount'>(item.discount?.type || 'percentage');

    const handleOpenDiscount = () => {
        if (!isEditingDiscount) {
            setTempDiscountValue(item.discount?.value ? String(item.discount.value) : '');
            setTempDiscountType(item.discount?.type || 'percentage');
        }
        setIsEditingDiscount(!isEditingDiscount);
    };

    const handleApplyDiscount = () => {
        const parsed = parseFloat(tempDiscountValue);
        if (!isNaN(parsed) && parsed > 0) {
            const val = tempDiscountType === 'percentage' ? Math.min(100, parsed) : parsed;
            onUpdateDiscount?.(item.id, val, tempDiscountType);
            setIsEditingDiscount(false);
        } else {
            onUpdateDiscount?.(item.id, 0, 'percentage');
            setIsEditingDiscount(false);
        }
    };

    const handleRemoveDiscount = () => {
        onUpdateDiscount?.(item.id, 0, 'percentage');
        setTempDiscountValue('');
        setIsEditingDiscount(false);
    };

    return (
        <div className="mb-2 animate-in fade-in duration-200">
            <div className="overflow-hidden border border-border bg-card rounded-xl">
                <div className="flex flex-col p-2.5 gap-2">
                    {/* Top Row: Image, Name + price per unit, and Delete button */}
                    <div className="flex items-start gap-2.5 min-w-0 w-full">
                        {/* Image Container */}
                        <div className="w-12 h-12 bg-muted flex-shrink-0 flex items-center justify-center relative overflow-hidden rounded-lg border border-border/40">
                            {item.image_url ? (
                                <img
                                    src={item.image_url}
                                    alt={item.name}
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                <Package className="h-5 w-5 text-muted-foreground/30" />
                            )}
                        </div>

                        {/* Name and Price */}
                        <div className="min-w-0 flex-1 flex flex-col justify-center min-h-[48px]">
                            <h4 className="font-bold text-xs uppercase tracking-tight leading-tight text-foreground break-words" title={item.name}>
                                {item.name}
                            </h4>
                            <div className="flex items-center gap-2 mt-1">
                                <span className="text-[10px] text-muted-foreground font-medium">
                                    ${(item.price || 0).toFixed(2)} c/u
                                </span>
                                {item.offerApplied && (
                                    <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[8px] font-black uppercase tracking-widest px-1 py-0 h-3.5">
                                        PROMO
                                    </Badge>
                                )}
                            </div>
                        </div>

                        {/* Delete Button */}
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive transition-colors shrink-0 rounded-full"
                            onClick={() => onRemoveFromCart(item.id)}
                        >
                            <Trash2 className="h-4 w-4" />
                        </Button>
                    </div>

                    {/* Selected Extras List */}
                    {item.selectedExtras && item.selectedExtras.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                            {item.selectedExtras.map((extra, idx) => (
                                <Badge
                                    key={`${extra.id}-${idx}`}
                                    variant="outline"
                                    className="bg-emerald-500/10 border-emerald-500/30 text-emerald-400 text-[10px] py-0 px-1.5 gap-1 font-bold"
                                >
                                    <span>+ {extra.quantity > 1 ? `${extra.quantity}x ` : ''}{extra.name} (${extra.price.toFixed(2)} c/u = +${(extra.price * (extra.quantity || 1)).toFixed(2)})</span>
                                    {onRemoveExtra && (
                                        <X
                                            className="h-3 w-3 cursor-pointer hover:text-destructive text-emerald-400/70"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onRemoveExtra(item.cartItemId || item.id, extra.id);
                                            }}
                                        />
                                    )}
                                </Badge>
                            ))}
                        </div>
                    )}

                    {/* Subtle Divider */}
                    <div className="h-px bg-border/50 w-full" />

                    {/* Bottom Row: Quantity Controls & Action Buttons on left, Total Price on right */}
                    <div className="flex items-center justify-between gap-2 w-full pt-0.5">
                        <div className="flex items-center gap-2">
                            {/* Quantity Controls */}
                            <div className="flex items-center bg-muted rounded-lg p-0.5 border border-border">
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                    onClick={() => onUpdateQuantity(item.id, item.quantity - 1)}
                                >
                                    <Minus className="h-3.5 w-3.5" />
                                </Button>
                                <div
                                    className="w-8 text-center text-xs font-black text-emerald-500 cursor-pointer"
                                    onClick={() => setIsQuantityDialogOpen(true)}
                                >
                                    {item.quantity}
                                </div>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-emerald-500 hover:text-emerald-400"
                                    onClick={() => onUpdateQuantity(item.id, item.quantity + 1)}
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                </Button>
                            </div>

                            {/* Extra Button [➕] - Solo visible para restaurantes */}
                            {isRestaurant && (
                                <>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        title="Adicionar ingrediente extra"
                                        onClick={() => setIsSelectExtraOpen(true)}
                                        className="h-7 px-2 text-[10px] font-bold border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/20 bg-emerald-500/10 rounded-lg gap-1 shrink-0"
                                    >
                                        <PlusCircle className="h-3.5 w-3.5" />
                                        <span>+ Extra</span>
                                    </Button>

                                    {/* Select Extra Dialog */}
                                    {isSelectExtraOpen && (
                                        <SelectExtraDialog
                                            isOpen={isSelectExtraOpen}
                                            onClose={() => setIsSelectExtraOpen(false)}
                                            onAddExtra={(extra) => onAddExtra?.(item.cartItemId || item.id, extra)}
                                            itemName={item.name}
                                        />
                                    )}
                                </>
                            )}

                            {/* Comment Trigger */}
                            {onUpdateComment && (
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className={cn(
                                        "h-8 w-8 rounded-lg transition-colors shrink-0",
                                        item.comment ? "bg-green-500/20 text-green-500" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                    )}
                                    onClick={() => setIsEditingComment(!isEditingComment)}
                                >
                                    <MessageSquare className="h-4 w-4" />
                                </Button>
                            )}

                            {/* Discount Trigger */}
                            {onUpdateDiscount && (
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className={cn(
                                        "h-8 w-8 rounded-lg transition-colors shrink-0",
                                        (item.discount && item.discount.value > 0) || isEditingDiscount
                                            ? "bg-emerald-500/20 text-emerald-400"
                                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                    )}
                                    onClick={handleOpenDiscount}
                                >
                                    <Percent className="h-4 w-4" />
                                </Button>
                            )}
                        </div>

                        {/* Total Price */}
                        <div className="text-right">
                            <p className="text-[9px] uppercase tracking-wider font-bold text-muted-foreground">Subtotal</p>
                            <p className="font-black text-sm text-emerald-500">
                                ${(calculateItemTotal(item) || 0).toFixed(2)}
                            </p>
                        </div>
                    </div>

                    {/* Comment Section */}
                    {(isEditingComment || item.comment) && (
                        <div className="p-2 pt-0 animate-in fade-in slide-in-from-top-1 duration-150">
                            {isEditingComment ? (
                                <div className="relative">
                                    <MessageSquare className="absolute left-3 top-1/2 -translate-y-1/2 h-3 w-3 text-green-500" />
                                    <Input
                                        value={item.comment || ''}
                                        onChange={(e) => onUpdateComment?.(item.id, e.target.value)}
                                        placeholder="Nota para la orden..."
                                        className="h-8 pl-8 pr-4 text-[10px] bg-background border-border rounded-lg focus:ring-green-500/20 focus:border-green-500 text-foreground"
                                        autoFocus
                                        onBlur={() => !item.comment && setIsEditingComment(false)}
                                        onKeyDown={(e) => e.key === 'Enter' && setIsEditingComment(false)}
                                    />
                                </div>
                            ) : item.comment && (
                                <div
                                    className="text-[9px] font-bold uppercase tracking-wider text-green-600 dark:text-green-500 bg-green-500/5 px-2 py-1 rounded-lg flex items-center gap-1.5 border border-green-600/10 cursor-pointer hover:bg-green-600/10 transition-colors"
                                    onClick={() => setIsEditingComment(true)}
                                >
                                    <MessageSquare className="h-2.5 w-2.5" />
                                    <span>Nota: {item.comment}</span>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Discount Section */}
                    {(isEditingDiscount || (item.discount && item.discount.value > 0)) && (
                        <div className="p-2 pt-0 animate-in fade-in slide-in-from-top-1 duration-150">
                            {isEditingDiscount ? (
                                <div className="flex items-center gap-1.5 bg-muted/35 dark:bg-white/[0.03] p-1 rounded-xl border border-border/60 w-full min-w-0 overflow-hidden">
                                    {/* Toggle segmentado % / $ */}
                                    <div className="flex items-center bg-muted/80 dark:bg-white/[0.05] rounded-lg p-0.5 border border-border/40 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => setTempDiscountType('percentage')}
                                            className={cn(
                                                "h-7 w-7 rounded-md text-xs font-bold transition-all flex items-center justify-center",
                                                tempDiscountType === 'percentage'
                                                    ? "bg-emerald-500 text-zinc-950 shadow-xs"
                                                    : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            %
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTempDiscountType('amount')}
                                            className={cn(
                                                "h-7 w-7 rounded-md text-xs font-bold transition-all flex items-center justify-center",
                                                tempDiscountType === 'amount'
                                                    ? "bg-emerald-500 text-zinc-950 shadow-xs"
                                                    : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            $
                                        </button>
                                    </div>

                                    {/* Input numérico limpio */}
                                    <input
                                        type="text"
                                        size={1}
                                        inputMode="decimal"
                                        value={tempDiscountValue}
                                        onChange={(e) => {
                                            const raw = e.target.value.replace(/[^0-9.]/g, '');
                                            const parts = raw.split('.');
                                            const sanitized = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : raw;
                                            setTempDiscountValue(sanitized);
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleApplyDiscount();
                                            } else if (e.key === 'Escape') {
                                                setIsEditingDiscount(false);
                                            }
                                        }}
                                        placeholder={tempDiscountType === 'percentage' ? '0 %' : '0.00'}
                                        className="w-0 flex-1 min-w-0 h-8 px-2 text-xs font-semibold tabular-nums bg-background/90 text-foreground border border-border/60 rounded-lg focus:outline-none focus:border-emerald-500/70 transition-colors placeholder:text-muted-foreground/50"
                                        autoFocus
                                    />

                                    {/* Quitar si existe */}
                                    {item.discount && item.discount.value > 0 && (
                                        <button
                                            type="button"
                                            onClick={handleRemoveDiscount}
                                            title="Quitar descuento"
                                            className="h-8 w-7 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 flex items-center justify-center shrink-0 transition-colors"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                    )}

                                    {/* Aplicar */}
                                    <button
                                        type="button"
                                        onClick={handleApplyDiscount}
                                        className="h-8 px-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold rounded-lg text-[11px] flex items-center gap-1 shrink-0 transition-all active:scale-95"
                                    >
                                        <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                                        <span>Aplicar</span>
                                    </button>

                                    {/* Cerrar */}
                                    <button
                                        type="button"
                                        onClick={() => setIsEditingDiscount(false)}
                                        title="Cancelar"
                                        className="h-8 w-7 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/80 flex items-center justify-center shrink-0 transition-colors"
                                    >
                                        <X className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            ) : item.discount && item.discount.value > 0 && (
                                <div
                                    className="text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-500 bg-emerald-500/10 px-2 py-1 rounded-lg flex items-center justify-between border border-emerald-500/20 cursor-pointer hover:bg-emerald-500/20 transition-colors"
                                    onClick={() => {
                                        setTempDiscountValue(String(item.discount?.value || ''));
                                        setTempDiscountType(item.discount?.type || 'percentage');
                                        setIsEditingDiscount(true);
                                    }}
                                >
                                    <span className="flex items-center gap-1">
                                        <Percent className="h-2.5 w-2.5" />
                                        <span>Descuento: {item.discount.type === 'percentage' ? `${item.discount.value}%` : `$${item.discount.value}`}</span>
                                    </span>
                                    <span 
                                        className="text-[8px] text-muted-foreground font-bold hover:text-red-400" 
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onUpdateDiscount?.(item.id, 0, 'percentage');
                                            setTempDiscountValue('');
                                        }}
                                    >
                                        Quitar
                                    </span>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

// React.memo: no re-renderizar si el item no cambió
export default React.memo(MobileCartItem, (prev, next) => {
    return (
        prev.item.id === next.item.id &&
        prev.item.quantity === next.item.quantity &&
        prev.item.price === next.item.price &&
        prev.item.comment === next.item.comment &&
        prev.item.discount?.value === next.item.discount?.value &&
        prev.item.discount?.type === next.item.discount?.type &&
        prev.item.offerApplied?.id === next.item.offerApplied?.id &&
        JSON.stringify(prev.item.selectedExtras || []) === JSON.stringify(next.item.selectedExtras || [])
    );
});
