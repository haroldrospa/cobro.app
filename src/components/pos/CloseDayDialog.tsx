import React, { useState, useMemo, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Lock, Calculator, CheckCircle, Wallet, TrendingUp, TrendingDown, Clock, FileText, X, RefreshCcw, ShoppingCart, Trash2, ChevronDown, ArrowDownLeft, ArrowUpRight, Eye } from 'lucide-react';
import { useSales } from '@/hooks/useSalesManagement';
import { useProducts } from '@/hooks/useProducts';
import { useCashMovements } from '@/hooks/useCashMovements';
import { useActiveSession, useCloseSession, useSessionHistory, useOpenSessions } from '@/hooks/useCashSession';
import { useToast } from '@/hooks/use-toast';
import { formatSafe } from '@/lib/dateUtils';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import CashCountDialog from './CashCountDialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Checkbox } from '@/components/ui/checkbox';
import { usePrintSettings } from '@/hooks/usePrintSettings';
import { generateCloseDayPDF, CloseDayData, CloseDayMovementItem } from '@/utils/closeDayPdfGenerator';
import { fetchSessionMovements } from '@/hooks/useBankClosings';
import { CloseDayPreviewDialog } from './CloseDayPreviewDialog';
import { supabase } from '@/integrations/supabase/client';
import { useUserStore } from '@/hooks/useUserStore';
import { useUserProfile } from '@/hooks/useUserProfile';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { Badge } from '@/components/ui/badge';

interface CloseDayDialogProps {
    isOpen: boolean;
    onClose: () => void;
    onGoToPOS?: (orderId: string, customerName: string, orderNumber: string) => void;
}

const CloseDayDialog: React.FC<CloseDayDialogProps> = ({ isOpen, onClose, onGoToPOS }) => {
    const [activeTab, setActiveTab] = useState<'close' | 'history'>('close');
    const [detailTab, setDetailTab] = useState<'movements' | 'invoices' | 'breakdown' | 'shifts'>('movements');
    const [actualCash, setActualCash] = useState<string>('');
    const [notes, setNotes] = useState('');
    const [showCashCount, setShowCashCount] = useState(false);

    // States for blocking orders
    const [blockingOrders, setBlockingOrders] = useState<any[]>([]);
    const [loadingBlockingOrders, setLoadingBlockingOrders] = useState(false);

    // Options
    const [downloadPdf, setDownloadPdf] = useState(true);
    const [sendEmail, setSendEmail] = useState(true);
    const [printReport, setPrintReport] = useState(false);

    // States for close day preview
    const [previewData, setPreviewData] = useState<CloseDayData | null>(null);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [isPreviewFinalized, setIsPreviewFinalized] = useState(false);

    // Hooks
    const queryClient = useQueryClient();
    const { data: activeSessionCached } = useActiveSession();
    const { profile: currentUserProfile } = useUserProfile();
    const { data: userData } = useUserStore();
    const { data: openSessionsData, isLoading: isLoadingOpenSessions, isPending: isPendingOpenSessions } = useOpenSessions({ enabled: isOpen });
    const { data: historyData, isLoading: isLoadingHistory, isPending: isPendingHistory } = useSessionHistory({ enabled: isOpen && activeTab === 'history' });
    const history = historyData || [];
    const isLoading = isLoadingHistory || isPendingHistory || isLoadingOpenSessions || isPendingOpenSessions;

    const openSessionsDataRaw = openSessionsData || [];
    
    // Ensure active session is included in the open sessions list
    // (It might be excluded from openSessionsData if it's older than 24h)
    const openSessions = useMemo(() => {
        const list = [...openSessionsDataRaw];
        if (activeSessionCached && !list.find(s => s.id === activeSessionCached.id)) {
            list.unshift(activeSessionCached);
        }
        return list;
    }, [openSessionsDataRaw, activeSessionCached]);

    // Resolve the TRUE active session for the current user.
    // Prefer the most recent open session from the live DB list (openSessions)
    // over the potentially stale localStorage-seeded activeSessionCached.
    const activeSession = useMemo(() => {
        const currentUserId = currentUserProfile?.id;
        if (!currentUserId) return activeSessionCached ?? null;

        // Find the most recent open session belonging to this user in the live list
        const myLiveSessions = openSessions.filter(
            (s: any) => {
                const uid = typeof s.opened_by === 'object' && s.opened_by !== null 
                    ? s.opened_by.id 
                    : (s.opened_by || s.user_id || s.opener?.id);
                return uid === currentUserId;
            }
        );

        if (myLiveSessions.length > 0) {
            // Sort descending by opened_at and pick the newest
            const newest = myLiveSessions.sort(
                (a: any, b: any) => new Date(b.opened_at).getTime() - new Date(a.opened_at).getTime()
            )[0];

            // Only prefer live session if it is newer than the cached one
            if (!activeSessionCached || new Date(newest.opened_at) >= new Date(activeSessionCached.opened_at)) {
                return newest;
            }
        }

        return activeSessionCached ?? null;
    }, [openSessions, activeSessionCached, currentUserProfile]);

    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

    // Reset selected session when dialog opens or closes
    useEffect(() => {
        if (!isOpen) {
            setSelectedSessionId(null);
        }
    }, [isOpen]);

    const displayedSession = useMemo(() => {
        if (selectedSessionId) {
            const found = openSessions.find((s: any) => s.id === selectedSessionId);
            if (found) return found;
        }
        return activeSession;
    }, [selectedSessionId, openSessions, activeSession]);

    const activeSessionUserId = useMemo(() => {
        if (!displayedSession) return null;
        return typeof displayedSession.opened_by === 'object' && displayedSession.opened_by !== null 
            ? displayedSession.opened_by.id 
            : (displayedSession.opened_by || displayedSession.user_id || displayedSession.opener?.id);
    }, [displayedSession]);

    // Fetch blocking orders when dialog opens or activeSessionUserId updates
    React.useEffect(() => {
        if (!isOpen || !userData?.id || !activeSessionUserId) {
            setBlockingOrders([]);
            return;
        }
        
        const fetchBlockingOrders = async () => {
            setLoadingBlockingOrders(true);
            try {
                const { data, error: fetchErr } = await supabase
                    .from('open_orders')
                    .select('id, total, order_number, customer_name, notes')
                    .eq('store_id', userData.id)
                    .eq('profile_id', activeSessionUserId)
                    .eq('payment_status', 'pending')
                    .eq('source', 'pos')
                    .or('notes.is.null,notes.not.ilike.[ACTUALIZADO]%');
                if (!fetchErr && data) {
                    setBlockingOrders(data);
                } else if (fetchErr) {
                    console.error('Error fetching blocking orders:', fetchErr);
                }
            } catch (err) {
                console.error('Exception fetching blocking orders:', err);
            } finally {
                setLoadingBlockingOrders(false);
            }
        };
        
        fetchBlockingOrders();
    }, [isOpen, userData?.id, activeSessionUserId]);

    // Realtime synchronization & fast refresh while CloseDayDialog is open
    useEffect(() => {
        if (!isOpen || !userData?.id) return;

        // Invalidate immediately upon dialog opening for instant fresh state
        queryClient.invalidateQueries({ queryKey: ['cash-movements'] });
        queryClient.invalidateQueries({ queryKey: ['sales'] });
        queryClient.invalidateQueries({ queryKey: ['store-open-sessions'] });
        queryClient.invalidateQueries({ queryKey: ['active-cash-session'] });

        const channel = supabase
            .channel(`close-day-realtime-${userData.id}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'cash_movements',
                    filter: `store_id=eq.${userData.id}`,
                },
                () => {
                    queryClient.invalidateQueries({ queryKey: ['cash-movements'] });
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'sales',
                    filter: `store_id=eq.${userData.id}`,
                },
                () => {
                    queryClient.invalidateQueries({ queryKey: ['sales'] });
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'cash_sessions',
                    filter: `store_id=eq.${userData.id}`,
                },
                () => {
                    queryClient.invalidateQueries({ queryKey: ['store-open-sessions'] });
                    queryClient.invalidateQueries({ queryKey: ['active-cash-session'] });
                    queryClient.invalidateQueries({ queryKey: ['cash-session-history'] });
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [isOpen, userData?.id, queryClient]);

    const effectiveStart = useMemo(() => {
        if (!displayedSession) {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            return today;
        }
        return new Date(displayedSession.opened_at);
    }, [displayedSession]);

    const earliestStart = useMemo(() => {
        let baseDate: Date = effectiveStart;
        if (openSessions.length > 0) {
            const timestamps = openSessions
                .map((s: any) => s.opened_at ? new Date(s.opened_at).getTime() : null)
                .filter((t): t is number => t !== null && !isNaN(t));
            if (timestamps.length > 0) {
                const minTime = Math.min(...timestamps);
                const minDate = new Date(minTime);
                if (minDate < baseDate) {
                    baseDate = minDate;
                }
            }
        }
        return baseDate;
    }, [openSessions, effectiveStart]);

    const { data: allStoreSales = [] } = useSales({ 
        dateFrom: earliestStart,
        userId: currentUserProfile?.role === 'admin' ? 'all' : (currentUserProfile?.id || 'all'),
        includeItems: true
    });
    const { data: products = [] } = useProducts();
    const productsMap = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
    
    const { data: movements = [] } = useCashMovements(
        earliestStart, 
        'all',
        { enabled: isOpen, refetchInterval: isOpen ? 3000 : false }
    );
    const { companyInfo } = usePrintSettings();
    const closeSession = useCloseSession();
    const { toast } = useToast();

    // Filter sales for the current session
    const sessionSales = useMemo(() => {
        if (!displayedSession) return [];
        // Buffer de 1 minuto para absorber desincronización menor de relojes
        const bufferStart = new Date(displayedSession.opened_at);
        bufferStart.setMinutes(bufferStart.getMinutes() - 1);

        return allStoreSales.filter(sale => {
            const saleDate = new Date(sale.created_at);
            const saleUserId = sale.profile_id || sale.user_id;
            const isWithinTime = saleDate >= bufferStart;
            const isNotCancelled = sale.status !== 'cancelled';
            const isFromUser = !activeSessionUserId || saleUserId === activeSessionUserId || (!saleUserId && openSessions.length === 1);
            return isWithinTime && isNotCancelled && isFromUser;
        });
    }, [allStoreSales, displayedSession, activeSessionUserId, openSessions.length]);

    // Helper to calculate sales for any open session
    const getSessionTotal = (session: any) => {
        const sessionStart = new Date(session.opened_at);
        sessionStart.setMinutes(sessionStart.getMinutes() - 1);

        const sessionUserId = session.opener?.id
            || (typeof session.opened_by === 'object' && session.opened_by !== null
                ? session.opened_by.id
                : session.opened_by)
            || session.user_id;

        const sSales = allStoreSales.filter(sale => {
            const saleDate = new Date(sale.created_at);
            const saleUserId = sale.profile_id || sale.user_id;
            const isNotCancelled = sale.status !== 'cancelled';
            const isWithinSession = saleDate >= sessionStart;
            const isFromUser = !sessionUserId || !saleUserId || saleUserId === sessionUserId;
            return isWithinSession && isNotCancelled && isFromUser;
        });

        return sSales.reduce((acc, sale) => acc + (Number(sale.total) || 0), 0);
    };

    // Filter movements for the current session
    const sessionMovements = useMemo(() => {
        if (!displayedSession) return [];
        const bufferStart = new Date(displayedSession.opened_at);
        bufferStart.setMinutes(bufferStart.getMinutes() - 2);

        return movements.filter(m => {
            const mDate = new Date(m.created_at);
            const isAfterStart = mDate >= bufferStart;
            const isBeforeEnd = !displayedSession.closed_at || mDate <= new Date(displayedSession.closed_at);
            // Solo incluir movimientos pertenecientes al cajero/a del turno actual
            const isFromUser = !activeSessionUserId || m.profile_id === activeSessionUserId || (!m.profile_id && openSessions.length === 1);
            return isAfterStart && isBeforeEnd && isFromUser;
        });
    }, [movements, displayedSession, activeSessionUserId, openSessions.length]);

    // Calculate Financials
    const stats = useMemo(() => {
        let cashSales = 0;
        let cardSales = 0;
        let transferSales = 0;
        let otherSales = 0;
        let totalRefunds = 0;
        let calculatedCost = 0;

        sessionSales.forEach(sale => {
            const amount = sale.total || 0;

            if (amount < 0) {
                totalRefunds += Math.abs(amount);
                if (sale.payment_method === 'cash') cashSales -= Math.abs(amount);
                else if (sale.payment_method === 'card') cardSales -= Math.abs(amount);
                else if (sale.payment_method === 'transfer') transferSales -= Math.abs(amount);
                else otherSales -= Math.abs(amount);
            } else {
                if (sale.payment_method === 'cash') cashSales += amount;
                else if (sale.payment_method === 'card') cardSales += amount;
                else if (sale.payment_method === 'transfer') transferSales += amount;
                else if (sale.payment_method === 'split') {
                    const cS = Number(sale.split_cash || 0);
                    cashSales += cS;
                    const diff = amount - cS;
                    if (sale.split_method === 'card') cardSales += diff;
                    else if (sale.split_method === 'transfer') transferSales += diff;
                    else otherSales += diff;
                }
                else otherSales += amount;

                // Calcular costo de productos vendidos en este turno
                sale.sale_items?.forEach((item: any) => {
                    const product = item.product || productsMap.get(item.product_id);
                    if (product && product.cost) {
                        if (product.is_variable_price) {
                            calculatedCost += ((Number(product.cost) || 0) / 100) * (Number(item.total) || 0);
                        } else {
                            calculatedCost += (Number(product.cost) || 0) * (Number(item.quantity) || 0);
                        }
                    }
                });
            }
        });

        const deposits = sessionMovements.filter(m => m.type === 'deposit').reduce((acc, m) => acc + Number(m.amount), 0);
        const withdrawals = sessionMovements.filter(m => m.type === 'withdrawal').reduce((acc, m) => acc + Number(m.amount), 0);

        const initialCash = Number(displayedSession?.initial_cash || 0);
        const expectedCash = cashSales + deposits - withdrawals;
        const totalSales = cashSales + cardSales + transferSales + otherSales;
        const totalCost = Math.min(calculatedCost, Math.max(0, totalSales));
        const netProfit = Math.max(0, totalSales - totalCost);
        const profitMargin = totalSales > 0 ? (netProfit / totalSales) * 100 : 0;

        return {
            salesCount: sessionSales.length,
            cashSales,
            cardSales,
            transferSales,
            otherSales,
            totalRefunds,
            deposits,
            withdrawals,
            initialCash,
            cashToWithdraw: Math.max(0, expectedCash),
            expectedCash,
            totalSales,
            totalCost,
            netProfit,
            profitMargin
        };
    }, [sessionSales, sessionMovements, displayedSession, productsMap]);

    const difference = (parseFloat(actualCash) || 0) - stats.expectedCash;

    const handleCloseDay = async () => {
        if (!displayedSession) return;

        try {
            // 1. Eliminar automáticamente tickets delta de cocina (ventas fantasmas)
            try {
                if (userData?.id && activeSessionUserId) {
                    await supabase
                        .from('open_orders')
                        .delete()
                        .eq('store_id', userData.id)
                        .eq('profile_id', activeSessionUserId)
                        .ilike('notes', '[ACTUALIZADO]%');
                }
            } catch (cleanupErr) {
                console.error('Error cleaning up delta tickets:', cleanupErr);
            }

            // Verificación de ventas abiertas (excluyendo tickets delta)
            let count = 0;
            let countError = null;

            if (userData?.id && activeSessionUserId) {
                const result = await supabase
                    .from('open_orders')
                    .select('id', { count: 'exact', head: true })
                    .eq('store_id', userData.id)
                    .eq('profile_id', activeSessionUserId)
                    .eq('payment_status', 'pending')
                    .eq('source', 'pos')
                    .or('notes.is.null,notes.not.ilike.[ACTUALIZADO]%');
                count = result.count || 0;
                countError = result.error;
            }

            if (countError) throw countError;

            if (count && count > 0) {
                toast({ 
                    variant: 'destructive', 
                    title: 'Ventas abiertas pendientes', 
                    description: `Debes cobrar o cancelar tus ${count} venta(s) abierta(s) antes de cerrar la caja.` 
                });
                return;
            }

            if (!confirm('¿Estás seguro de que deseas cerrar el turno de caja y finalizar el día?')) {
                return;
            }

            await closeSession.mutateAsync({
                sessionId: displayedSession.id,
                closingData: {
                    total_sales_cash: stats.cashSales,
                    total_sales_card: stats.cardSales,
                    total_sales_transfer: stats.transferSales,
                    total_sales_other: stats.otherSales,
                    total_refunds: stats.totalRefunds,
                    total_cash_in: stats.deposits,
                    total_cash_out: stats.withdrawals,
                    expected_cash: stats.expectedCash,
                    actual_cash: parseFloat(actualCash) || 0,
                    difference: difference,
                    notes: notes
                }
            });

            toast({ title: 'Cierre Exitoso', description: 'La caja se ha cerrado correctamente.' });

            const openerName = history.find((h: any) => h.id === displayedSession.id)?.opener?.full_name 
                || (typeof displayedSession.opened_by === 'object' ? (displayedSession.opened_by as any)?.full_name : null) 
                || (displayedSession as any).opener?.full_name 
                || currentUserProfile?.full_name 
                || 'Desconocido';

            const mappedSessionMovements: CloseDayMovementItem[] = (sessionMovements || []).map(m => ({
                id: m.id,
                type: m.type as 'deposit' | 'withdrawal',
                amount: Number(m.amount) || 0,
                reason: m.reason || '',
                created_at: m.created_at,
                cashier_name: m.profile?.full_name || ''
            }));

            const closedData: CloseDayData = {
                stats,
                actualCash: parseFloat(actualCash) || 0,
                difference,
                notes,
                openedAt: displayedSession.opened_at,
                closedAt: new Date().toISOString(),
                openedBy: openerName,
                closedBy: userData?.full_name || 'Usuario Actual',
                movements: mappedSessionMovements
            };

            if (downloadPdf) {
                try {
                    const doc = await generateCloseDayPDF(companyInfo, closedData);
                    doc.save(`Cierre_Caja_${format(new Date(), 'yyyy-MM-dd')}.pdf`);
                } catch (pdfErr) {
                    console.error('Error auto-saving PDF:', pdfErr);
                }
            }

            if (sendEmail && userData?.id) {
                try {
                    const { error } = await supabase.functions.invoke('send-daily-report', {
                        body: { store_id: userData.id, report_type: 'daily', session_id: displayedSession.id }
                    });
                    if (error) toast({ variant: 'destructive', title: 'Error enviando correo', description: 'No se pudo enviar el reporte.' });
                    else toast({ title: 'Reporte enviado', description: 'Se ha enviado el reporte por correo electrónico.' });
                } catch (e) {
                    toast({ variant: 'destructive', title: 'Error enviando correo', description: 'Error de red.' });
                }
            }

            // Mostrar la vista previa interactiva del cierre finalizado
            setPreviewData(closedData);
            setIsPreviewFinalized(true);
            setIsPreviewOpen(true);
        } catch (error: any) {
            console.error("Cierre caja error:", error);
            const errorStr = error?.message || error?.error_description || (typeof error === 'object' ? JSON.stringify(error) : String(error));
            toast({ variant: 'destructive', title: 'Error al cerrar caja', description: errorStr || 'Error desconocido.' });
        }
    };

    const handleOpenPreviewBeforeClose = () => {
        if (!displayedSession) return;
        const openerName = history.find((h: any) => h.id === displayedSession.id)?.opener?.full_name 
            || (typeof displayedSession.opened_by === 'object' ? (displayedSession.opened_by as any)?.full_name : null) 
            || (displayedSession as any).opener?.full_name 
            || currentUserProfile?.full_name 
            || 'Desconocido';

        const mappedSessionMovements: CloseDayMovementItem[] = (sessionMovements || []).map(m => ({
            id: m.id,
            type: m.type as 'deposit' | 'withdrawal',
            amount: Number(m.amount) || 0,
            reason: m.reason || '',
            created_at: m.created_at,
            cashier_name: m.profile?.full_name || ''
        }));

        setPreviewData({
            stats,
            actualCash: parseFloat(actualCash) || 0,
            difference,
            notes,
            openedAt: displayedSession.opened_at,
            closedAt: new Date().toISOString(),
            openedBy: openerName,
            closedBy: userData?.full_name || 'Usuario Actual',
            movements: mappedSessionMovements
        });
        setIsPreviewFinalized(false);
        setIsPreviewOpen(true);
    };

    const handleClosePreview = () => {
        setIsPreviewOpen(false);
        if (isPreviewFinalized) {
            onClose();
            setActualCash('');
            setNotes('');
        }
    };

    const handleConfirmCloseFromPreview = async () => {
        setIsPreviewOpen(false);
        await handleCloseDay();
    };

    const handlePreviewHistoryClosing = async (closing: any) => {
        let historyMovements: CloseDayMovementItem[] = [];
        const storeId = userData?.id || closing.store_id;
        if (storeId && closing.opened_at) {
            try {
                const rawMovements = await fetchSessionMovements(storeId, closing.opened_at, closing.closed_at);
                historyMovements = (rawMovements || []).map((m: any) => ({
                    id: m.id,
                    type: m.type as 'deposit' | 'withdrawal',
                    amount: Number(m.amount) || 0,
                    reason: m.reason || m.description || '',
                    created_at: m.created_at,
                    cashier_name: m.profile?.full_name || m.cashier_name || ''
                }));
            } catch (err) {
                console.error('Error fetching movements for history closing preview:', err);
            }
        }

        const totalSales = (closing.total_sales_cash || 0) + (closing.total_sales_card || 0) + (closing.total_sales_transfer || 0) + (closing.total_sales_other || 0);
        const historyStats = {
            salesCount: 0,
            cashSales: closing.total_sales_cash || 0,
            cardSales: closing.total_sales_card || 0,
            transferSales: closing.total_sales_transfer || 0,
            otherSales: closing.total_sales_other || 0,
            totalRefunds: closing.total_refunds || 0,
            deposits: closing.total_cash_in || 0,
            withdrawals: closing.total_cash_out || 0,
            initialCash: Number(closing.initial_cash || 0),
            cashToWithdraw: 0,
            expectedCash: closing.expected_cash || 0,
            totalSales,
            totalCost: closing.total_cost !== undefined ? closing.total_cost : undefined,
            netProfit: closing.net_profit !== undefined ? closing.net_profit : undefined,
            profitMargin: closing.profit_margin !== undefined ? closing.profit_margin : undefined
        };

        setPreviewData({
            stats: historyStats,
            actualCash: closing.actual_cash || 0,
            difference: closing.difference || 0,
            notes: closing.notes,
            openedAt: closing.opened_at,
            closedAt: closing.closed_at || closing.opened_at,
            openedBy: closing.opener?.full_name || 'N/A',
            closedBy: closing.closer?.full_name || closing.opener?.full_name || 'N/A',
            movements: historyMovements
        });
        setIsPreviewFinalized(true);
        setIsPreviewOpen(true);
    };

    return (
        <>
        <Dialog open={isOpen} onOpenChange={onClose}>
            <CashCountDialog
                isOpen={showCashCount}
                onClose={() => setShowCashCount(false)}
                onConfirm={(total) => setActualCash(total.toString())}
            />
            <DialogContent 
                hideCloseButton 
                className="max-w-[96vw] sm:max-w-4xl lg:max-w-5xl w-full max-h-[94vh] sm:max-h-[90vh] lg:h-[88vh] lg:max-h-[740px] p-0 overflow-hidden bg-background/95 backdrop-blur-2xl border border-border/50 flex flex-col rounded-2xl sm:rounded-3xl shadow-2xl"
                centerOnMobile={true}
            >
                {/* Responsive Header with integrated tabs */}
                <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-border/40 bg-gradient-to-r from-green-500/10 via-transparent to-transparent shrink-0">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="bg-green-500/20 p-2 rounded-xl text-green-500 shrink-0">
                                <Lock className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                                <DialogTitle className="text-base sm:text-lg font-black text-foreground tracking-tight truncate">
                                    Control de Caja
                                </DialogTitle>
                                {displayedSession && (
                                    <p className="text-[10px] text-muted-foreground flex items-center gap-1 sm:hidden">
                                        <Clock className="h-2.5 w-2.5 text-green-500 shrink-0" />
                                        <span>{formatSafe(displayedSession.opened_at, 'dd/MM/yyyy hh:mm a', { fallback: '--/--/----' })}</span>
                                    </p>
                                )}
                            </div>
                            {displayedSession && (
                                <Badge variant="outline" className="hidden sm:inline-flex text-[10px] font-semibold text-muted-foreground border-border/40 py-0 h-5 gap-1 shrink-0">
                                    <Clock className="h-2.5 w-2.5 text-green-500" />
                                    {formatSafe(displayedSession.opened_at, 'dd/MM/yyyy hh:mm a', { fallback: '--/--/----' })}
                                </Badge>
                            )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            <div className="hidden sm:block">
                                <Tabs value={activeTab} onValueChange={(val: any) => setActiveTab(val)}>
                                    <TabsList className="bg-muted/80 p-0.5 rounded-xl h-8">
                                        <TabsTrigger value="close" className="rounded-lg text-xs font-bold px-3 h-7 data-[state=active]:bg-green-600 data-[state=active]:text-white transition-all">
                                            Cierre de Sesión
                                        </TabsTrigger>
                                        <TabsTrigger value="history" className="rounded-lg text-xs font-bold px-3 h-7 data-[state=active]:bg-green-600 data-[state=active]:text-white transition-all">
                                            Historial
                                        </TabsTrigger>
                                    </TabsList>
                                </Tabs>
                            </div>

                            <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8 rounded-full bg-black/40 hover:bg-black/60 dark:bg-black/50 dark:hover:bg-black/70 text-white backdrop-blur-md border border-white/10 shadow-sm flex items-center justify-center transition-all duration-150 active:scale-95 shrink-0" title="Cerrar">
                                <X className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                            </Button>
                        </div>
                    </div>

                    {/* Mobile tabs bar */}
                    <div className="sm:hidden mt-2 pt-2 border-t border-border/20">
                        <Tabs value={activeTab} onValueChange={(val: any) => setActiveTab(val)}>
                            <TabsList className="bg-muted/80 p-0.5 rounded-xl h-8 w-full grid grid-cols-2">
                                <TabsTrigger value="close" className="rounded-lg text-xs font-bold h-7 data-[state=active]:bg-green-600 data-[state=active]:text-white transition-all">
                                    Cierre de Sesión
                                </TabsTrigger>
                                <TabsTrigger value="history" className="rounded-lg text-xs font-bold h-7 data-[state=active]:bg-green-600 data-[state=active]:text-white transition-all">
                                    Historial
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>
                    </div>
                </div>

                <Tabs value={activeTab} onValueChange={(val: any) => setActiveTab(val)} className="flex-1 flex flex-col min-h-0 overflow-hidden w-full max-w-full">
                    <TabsContent value="close" className="m-0 p-3 sm:p-4 lg:p-5 flex-1 min-h-0 h-full overflow-y-auto overflow-x-hidden grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-4 outline-none w-full max-w-full">
                        {/* Left Column: Financial Overview */}
                        <div className="lg:col-span-7 flex flex-col gap-3 min-h-0 h-full min-w-0 w-full">
                            {/* 4 Stats Cards in 2x2 grid on mobile, 4x1 on desktop */}
                            <div className="order-1 grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setDetailTab('breakdown')}
                                    className={cn(
                                        "bg-card/70 border p-2.5 sm:p-3 rounded-xl flex flex-col justify-between min-h-[64px] backdrop-blur-sm transition-all text-left cursor-pointer active:scale-[0.98]",
                                        detailTab === 'breakdown' ? "border-muted-foreground/40 ring-2 ring-muted-foreground/20" : "border-border/50 hover:bg-card"
                                    )}
                                    title="Ver desglose por métodos"
                                >
                                    <div className="flex items-center justify-between w-full">
                                        <div className="flex items-center gap-1.5 text-muted-foreground">
                                            <Wallet className="h-3.5 w-3.5 text-muted-foreground/80" />
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">Fondo</span>
                                        </div>
                                    </div>
                                    <p className="text-xs sm:text-sm font-black text-foreground truncate">
                                        RD$ {stats.initialCash.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setDetailTab('invoices')}
                                    className={cn(
                                        "bg-card/70 border p-2.5 sm:p-3 rounded-xl flex flex-col justify-between min-h-[64px] backdrop-blur-sm transition-all text-left cursor-pointer active:scale-[0.98]",
                                        detailTab === 'invoices' ? "border-primary/50 ring-2 ring-primary/20 bg-primary/5" : "border-border/50 hover:bg-card"
                                    )}
                                    title="Ver facturas emitidas"
                                >
                                    <div className="flex items-center justify-between w-full">
                                        <div className="flex items-center gap-1.5 text-muted-foreground">
                                            <Calculator className="h-3.5 w-3.5 text-muted-foreground/80" />
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">Ventas</span>
                                        </div>
                                        <span className="text-[8px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded-full">
                                            {stats.salesCount}
                                        </span>
                                    </div>
                                    <p className="text-xs sm:text-sm font-black text-foreground truncate">
                                        RD$ {stats.totalSales.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setDetailTab('movements')}
                                    className={cn(
                                        "p-2.5 sm:p-3 rounded-xl flex flex-col justify-between min-h-[64px] backdrop-blur-sm transition-all text-left cursor-pointer active:scale-[0.98]",
                                        detailTab === 'movements'
                                            ? "bg-emerald-500/15 border-2 border-emerald-500 ring-2 ring-emerald-500/20"
                                            : "bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/15"
                                    )}
                                    title="Ver movimientos de caja"
                                >
                                    <div className="flex items-center justify-between w-full">
                                        <div className="flex items-center gap-1.5 text-emerald-500 font-bold">
                                            <TrendingUp className="h-3.5 w-3.5" />
                                            <span className="text-[10px] uppercase tracking-wider">Entradas</span>
                                        </div>
                                        <span className="text-[8px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 px-1.5 py-0.5 rounded-full">
                                            Ver
                                        </span>
                                    </div>
                                    <p className="text-xs sm:text-sm font-black text-emerald-500 truncate">
                                        RD$ {stats.deposits.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setDetailTab('movements')}
                                    className={cn(
                                        "p-2.5 sm:p-3 rounded-xl flex flex-col justify-between min-h-[64px] backdrop-blur-sm transition-all text-left cursor-pointer active:scale-[0.98]",
                                        detailTab === 'movements'
                                            ? "bg-red-500/15 border-2 border-red-500 ring-2 ring-red-500/20"
                                            : "bg-red-500/10 border border-red-500/30 hover:bg-red-500/15"
                                    )}
                                    title="Ver movimientos de caja"
                                >
                                    <div className="flex items-center justify-between w-full">
                                        <div className="flex items-center gap-1.5 text-red-500 font-bold">
                                            <TrendingDown className="h-3.5 w-3.5" />
                                            <span className="text-[10px] uppercase tracking-wider">Salidas</span>
                                        </div>
                                        <span className="text-[8px] font-bold text-red-600 dark:text-red-400 bg-red-500/15 px-1.5 py-0.5 rounded-full">
                                            Ver
                                        </span>
                                    </div>
                                    <p className="text-xs sm:text-sm font-black text-red-500 truncate">
                                        RD$ {stats.withdrawals.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                    </p>
                                </button>
                            </div>

                            {/* Middle Details: Movimientos de Caja, Facturas Emitidas, Desglose & Turnos */}
                            <div className="order-2 bg-card/70 border border-border/50 p-3 sm:p-3.5 rounded-2xl flex flex-col flex-1 min-h-[280px] overflow-hidden backdrop-blur-sm shadow-sm">
                                <Tabs value={detailTab} onValueChange={(val: any) => setDetailTab(val)} className="flex-1 flex flex-col min-h-0 h-full w-full">
                                    <TabsList className={cn(
                                        "grid w-full mb-2.5 bg-muted/70 p-1 rounded-xl h-9 shrink-0 gap-1",
                                        openSessions.length > 1 ? "grid-cols-4" : "grid-cols-3"
                                    )}>
                                        <TabsTrigger 
                                            value="movements" 
                                            title="Movimientos de Caja"
                                            className="rounded-lg text-[11px] sm:text-xs font-bold px-1.5 sm:px-2 min-w-0 overflow-hidden data-[state=active]:bg-background data-[state=active]:text-foreground shadow-sm transition-all"
                                        >
                                            <span className="truncate">Movimientos</span>
                                            <span className="ml-1 opacity-75 shrink-0 text-[10px] sm:text-xs">({sessionMovements.length})</span>
                                        </TabsTrigger>
                                        <TabsTrigger 
                                            value="invoices" 
                                            title="Facturas Emitidas"
                                            className="rounded-lg text-[11px] sm:text-xs font-bold px-1.5 sm:px-2 min-w-0 overflow-hidden data-[state=active]:bg-background data-[state=active]:text-foreground shadow-sm transition-all"
                                        >
                                            <span className="truncate">Facturas</span>
                                            <span className="ml-1 opacity-75 shrink-0 text-[10px] sm:text-xs">({sessionSales.length})</span>
                                        </TabsTrigger>
                                        <TabsTrigger 
                                            value="breakdown" 
                                            title="Desglose por Métodos"
                                            className="rounded-lg text-[11px] sm:text-xs font-bold px-1.5 sm:px-2 min-w-0 overflow-hidden data-[state=active]:bg-background data-[state=active]:text-foreground shadow-sm transition-all"
                                        >
                                            <span className="truncate">Desglose</span>
                                        </TabsTrigger>
                                        {openSessions.length > 1 && (
                                            <TabsTrigger 
                                                value="shifts" 
                                                title="Turnos Abiertos"
                                                className="rounded-lg text-[11px] sm:text-xs font-bold px-1.5 sm:px-2 min-w-0 overflow-hidden data-[state=active]:bg-background data-[state=active]:text-foreground shadow-sm transition-all text-amber-500"
                                            >
                                                <span className="truncate">Turnos</span>
                                                <span className="ml-1 opacity-75 shrink-0 text-[10px] sm:text-xs">({openSessions.length})</span>
                                            </TabsTrigger>
                                        )}
                                    </TabsList>

                                    {/* Tab 1: Movimientos de Caja */}
                                    <TabsContent value="movements" className="m-0 flex-1 h-full flex flex-col min-h-0 outline-none data-[state=active]:flex data-[state=active]:flex-col data-[state=active]:flex-1">
                                        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-1.5 pr-0.5">
                                            {sessionMovements.length === 0 ? (
                                                <div className="flex flex-col items-center justify-center py-10 text-muted-foreground space-y-1">
                                                    <Wallet className="h-7 w-7 opacity-30 mb-1" />
                                                    <p className="text-xs font-bold">Sin movimientos de caja en este turno</p>
                                                    <p className="text-[10px] opacity-70">Las entradas y salidas extraordinarias aparecerán aquí.</p>
                                                </div>
                                            ) : (
                                                sessionMovements.map((m: any) => {
                                                    const isDeposit = m.type === 'deposit' || m.type === 'income';
                                                    return (
                                                        <div 
                                                            key={m.id}
                                                            className={cn(
                                                                "flex items-center justify-between p-2.5 rounded-xl border text-xs transition-colors",
                                                                isDeposit 
                                                                    ? "border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10" 
                                                                    : "border-red-500/20 bg-red-500/5 hover:bg-red-500/10"
                                                            )}
                                                        >
                                                            <div className="flex items-center gap-2.5 min-w-0">
                                                                <span className={cn(
                                                                    "inline-flex items-center gap-1 font-bold text-[10px] sm:text-[11px] px-2 py-0.5 rounded-lg shrink-0",
                                                                    isDeposit 
                                                                        ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20" 
                                                                        : "bg-red-500/10 text-red-500 border border-red-500/20"
                                                                )}>
                                                                    {isDeposit ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                                                                    {isDeposit ? 'Entrada' : 'Salida'}
                                                                </span>
                                                                <div className="min-w-0 flex flex-col">
                                                                    <span className="font-semibold text-xs text-foreground truncate">
                                                                        {m.reason || (isDeposit ? 'Entrada de caja' : 'Salida de caja')}
                                                                    </span>
                                                                    {m.profile?.full_name && (
                                                                        <span className="text-[9px] text-muted-foreground truncate">
                                                                            {m.profile.full_name}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            <div className="flex items-center gap-2.5 sm:gap-4 shrink-0 text-right">
                                                                <span className="text-[11px] text-muted-foreground font-mono">
                                                                    {formatSafe(m.created_at, 'hh:mm a', { fallback: '--:--' })}
                                                                </span>
                                                                <span className={cn(
                                                                    "font-mono font-black text-xs sm:text-sm min-w-[80px]",
                                                                    isDeposit ? "text-emerald-500" : "text-red-500"
                                                                )}>
                                                                    {isDeposit ? '+' : '-'} RD$ {Number(m.amount).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                })
                                            )}
                                        </div>
                                        {sessionMovements.length > 0 && (
                                            <div className="pt-2 mt-auto border-t border-border/30 flex items-center justify-between text-[10px] sm:text-xs text-muted-foreground shrink-0 px-1">
                                                <span className="text-emerald-500 font-bold">
                                                    Entradas: +RD$ {stats.deposits.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                                </span>
                                                <span className="text-red-500 font-bold">
                                                    Salidas: -RD$ {stats.withdrawals.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                        )}
                                    </TabsContent>

                                    {/* Tab 2: Facturas Emitidas */}
                                    <TabsContent value="invoices" className="m-0 flex-1 h-full flex flex-col min-h-0 outline-none data-[state=active]:flex data-[state=active]:flex-col data-[state=active]:flex-1">
                                        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-1.5 pr-0.5">
                                            {sessionSales.length === 0 ? (
                                                <div className="flex flex-col items-center justify-center py-10 text-muted-foreground space-y-1">
                                                    <FileText className="h-7 w-7 opacity-30 mb-1" />
                                                    <p className="text-xs font-bold">No hay facturas registradas en este turno</p>
                                                </div>
                                            ) : (
                                                sessionSales.map((s: any) => (
                                                    <div key={s.id} className="flex items-center justify-between p-2 rounded-xl border border-border/30 bg-muted/20 hover:bg-muted/40 text-xs transition-colors">
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <span className="font-bold text-foreground text-xs shrink-0">
                                                                {s.invoice_number || 'S/N'}
                                                            </span>
                                                            <span className="text-muted-foreground text-[11px] truncate">
                                                                {s.customer?.name || (s as any).customer_name || 'Consumidor Final'}
                                                            </span>
                                                            <Badge variant="outline" className="capitalize text-[8px] font-semibold border-border/40 py-0 h-4 shrink-0">
                                                                {s.payment_method}
                                                            </Badge>
                                                        </div>
                                                        <div className="flex items-center gap-2.5 sm:gap-4 shrink-0 text-right">
                                                            <span className="text-[10px] text-muted-foreground font-mono">
                                                                {formatSafe(s.created_at, 'hh:mm a', { fallback: '--:--' })}
                                                            </span>
                                                            <span className="font-mono font-bold text-xs text-foreground min-w-[70px]">
                                                                RD$ {Number(s.total || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                                            </span>
                                                        </div>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                        {sessionSales.length > 0 && (
                                            <div className="pt-2 mt-auto border-t border-border/30 flex items-center justify-between text-[10px] sm:text-xs text-muted-foreground shrink-0 px-1">
                                                <span>Total Facturas: <strong className="text-foreground">{stats.salesCount}</strong></span>
                                                <span>Total: <strong className="text-foreground font-mono">RD$ {stats.totalSales.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong></span>
                                            </div>
                                        )}
                                    </TabsContent>

                                    {/* Tab 3: Desglose por Método & Separación de Fondos */}
                                    <TabsContent value="breakdown" className="m-0 flex-1 h-full flex flex-col justify-between min-h-0 outline-none data-[state=active]:flex data-[state=active]:flex-col data-[state=active]:flex-1 overflow-y-auto no-scrollbar">
                                        <div className="space-y-2 py-1">
                                            <div className="flex justify-between items-center text-xs p-2 rounded-xl bg-muted/20 border border-border/20">
                                                <span className="text-muted-foreground font-medium">Efectivo</span>
                                                <span className="font-bold text-foreground font-mono">RD$ {stats.cashSales.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</span>
                                            </div>
                                            <div className="flex justify-between items-center text-xs p-2 rounded-xl bg-muted/20 border border-border/20">
                                                <span className="text-muted-foreground font-medium">Tarjeta</span>
                                                <span className="font-bold text-foreground font-mono">RD$ {stats.cardSales.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</span>
                                            </div>
                                            <div className="flex justify-between items-center text-xs p-2 rounded-xl bg-muted/20 border border-border/20">
                                                <span className="text-muted-foreground font-medium">Transferencia</span>
                                                <span className="font-bold text-foreground font-mono">RD$ {stats.transferSales.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</span>
                                            </div>
                                            <div className="flex justify-between items-center text-xs p-2 rounded-xl bg-muted/20 border border-border/20">
                                                <span className="text-muted-foreground font-medium">Crédito / Otros</span>
                                                <span className="font-bold text-foreground font-mono">RD$ {stats.otherSales.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</span>
                                            </div>

                                            {/* Separación de Fondos: Reinversión vs Ganancia */}
                                            <div className="mt-2.5 p-2.5 rounded-xl border border-border/40 bg-card/60 space-y-2">
                                                <div className="flex items-center justify-between text-[11px] font-bold pb-1.5 border-b border-border/20">
                                                    <span className="text-foreground uppercase tracking-wider">Separación de Fondos</span>
                                                    <span className="text-[10px] text-emerald-500 font-bold">{stats.profitMargin.toFixed(1)}% margen</span>
                                                </div>
                                                <div className="flex items-center justify-between text-xs">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0"></span>
                                                        <span className="text-muted-foreground">Capital Reinversión (Costo)</span>
                                                    </div>
                                                    <span className="font-bold text-blue-500 font-mono">RD$ {stats.totalCost.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</span>
                                                </div>
                                                <div className="flex items-center justify-between text-xs">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                                                        <span className="text-muted-foreground">Ganancia Neta Estimada</span>
                                                    </div>
                                                    <span className="font-bold text-emerald-500 font-mono">RD$ {stats.netProfit.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="pt-2 mt-auto border-t border-border/30 flex justify-between items-center text-xs text-muted-foreground shrink-0 px-1">
                                            <span>Total Facturas: <strong className="text-foreground">{stats.salesCount}</strong></span>
                                            <span>Ventas Totales: <strong className="text-foreground font-mono">RD$ {stats.totalSales.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong></span>
                                        </div>
                                    </TabsContent>

                                    {/* Tab 4: Turnos Activos (solo si hay más de 1 turno) */}
                                    {openSessions.length > 1 && (
                                        <TabsContent value="shifts" className="m-0 flex-1 h-full flex flex-col min-h-0 outline-none data-[state=active]:flex data-[state=active]:flex-col data-[state=active]:flex-1">
                                            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-1.5 pr-0.5">
                                                {isLoading ? (
                                                    <div className="flex items-center justify-center py-6 text-muted-foreground">
                                                        <RefreshCcw className="h-4 w-4 animate-spin mr-1.5 opacity-50 text-green-500" />
                                                        <span className="text-xs">Cargando turnos...</span>
                                                    </div>
                                                ) : openSessions.map((session: any) => {
                                                    const isSelected = session.id === displayedSession?.id;
                                                    const isMyTurn = session.id === activeSession?.id;
                                                    return (
                                                        <div 
                                                            key={session.id} 
                                                            onClick={() => setSelectedSessionId(session.id)}
                                                            className={cn(
                                                                "flex items-center justify-between p-2 rounded-xl border text-xs transition-all cursor-pointer hover:bg-muted/50",
                                                                isSelected ? "border-green-500/50 bg-green-500/10 ring-1 ring-green-500/30" : "border-border/30 bg-muted/30"
                                                            )}
                                                            title={`Haz clic para ver los datos del turno de ${session.opener?.full_name || 'este cajero'}`}
                                                        >
                                                            <div className="flex items-center gap-2 min-w-0">
                                                                <div className={cn(
                                                                    "h-6 w-6 rounded-full flex items-center justify-center font-bold text-[9px] shrink-0",
                                                                    isSelected ? "bg-green-500 text-white" : "bg-muted text-muted-foreground"
                                                                )}>
                                                                    {(session.opener?.full_name || 'U').charAt(0)}
                                                                </div>
                                                                <div className="truncate flex flex-col">
                                                                    <div className="flex items-center gap-1.5">
                                                                        <span className="font-bold truncate text-[11px]">{session.opener?.full_name || 'Cajero'}</span>
                                                                        {isMyTurn && (
                                                                            <span className="text-[9px] leading-none bg-green-500 text-white px-1.5 py-0.5 rounded-full font-bold shrink-0">
                                                                                TÚ
                                                                            </span>
                                                                        )}
                                                                        {isSelected && !isMyTurn && (
                                                                            <span className="text-[9px] leading-none bg-blue-500/20 text-blue-400 border border-blue-500/30 px-1.5 py-0.5 rounded-full font-bold shrink-0">
                                                                                Viendo
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <span className="text-[8px] text-muted-foreground">
                                                                        {Math.floor((new Date().getTime() - new Date(session.opened_at).getTime()) / (1000 * 60 * 60))}h {Math.floor(((new Date().getTime() - new Date(session.opened_at).getTime()) / (1000 * 60)) % 60)}m
                                                                    </span>
                                                                </div>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                <span className="text-[10px] font-bold text-foreground font-mono">
                                                                    RD$ {getSessionTotal(session).toLocaleString('es-DO', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                                                                </span>
                                                                {session.id !== activeSession?.id && (
                                                                    <Button 
                                                                        variant="ghost" 
                                                                        size="sm" 
                                                                        className="h-5 px-1.5 text-[8px] font-bold text-red-400 hover:text-red-300 hover:bg-red-500/10"
                                                                        onClick={async (e) => {
                                                                            e.stopPropagation();
                                                                            if (!confirm(`¿Cerrar forzosamente el turno de ${session.opener?.full_name || 'este cajero'}?`)) return;
                                                                            try {
                                                                                const { error } = await supabase
                                                                                    .from('cash_sessions')
                                                                                    .update({ status: 'closed', closed_at: new Date().toISOString(), closed_by: currentUserProfile?.id })
                                                                                    .eq('id', session.id);
                                                                                if (error) throw error;
                                                                                if (selectedSessionId === session.id) {
                                                                                    setSelectedSessionId(null);
                                                                                }
                                                                                queryClient.invalidateQueries({ queryKey: ['cash-session-history'] });
                                                                                queryClient.invalidateQueries({ queryKey: ['store-open-sessions'] });
                                                                                toast({ title: 'Turno cerrado' });
                                                                            } catch (err: any) {
                                                                                toast({ variant: 'destructive', title: 'Error', description: err.message });
                                                                            }
                                                                        }}
                                                                    >
                                                                        Cerrar
                                                                    </Button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </TabsContent>
                                    )}
                                </Tabs>
                            </div>

                            {/* Bottom Hero: Expected Cash */}
                            <div className="order-2 lg:order-3 bg-gradient-to-r from-green-500/15 via-green-500/10 to-transparent border border-green-500/25 p-3 sm:p-3.5 rounded-xl sm:rounded-2xl flex items-center justify-between shrink-0 shadow-sm min-w-0 w-full">
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="bg-green-500/20 p-2 rounded-xl text-green-500 shrink-0">
                                        <CheckCircle className="h-4 w-4 sm:h-5 sm:w-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[9px] sm:text-[10px] font-black uppercase text-green-600 dark:text-green-400 tracking-wider">
                                            Efectivo Esperado en Caja
                                        </p>
                                        <p className="text-[10px] sm:text-[11px] text-muted-foreground truncate">
                                            Ventas + Entradas - Salidas (Sin fondo)
                                        </p>
                                    </div>
                                </div>
                                <p className="text-xl sm:text-2xl font-black text-green-500 tracking-tight shrink-0">
                                    RD$ {stats.expectedCash.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                </p>
                            </div>
                        </div>

                        {/* Right Column: Declaration & Closing Actions */}
                        <div className="lg:col-span-5 bg-card/50 border border-border/50 p-3.5 sm:p-4 rounded-2xl flex flex-col justify-between gap-3 min-h-0 min-w-0 w-full">
                            {/* Declaration Header & Input */}
                            <div className="space-y-2 shrink-0">
                                <div className="flex justify-between items-center">
                                    <Label className="text-xs font-black text-foreground uppercase tracking-wider">Declaración de Efectivo</Label>
                                    <Button variant="outline" size="sm" onClick={() => setShowCashCount(true)} className="h-7 gap-1 bg-background/80 border-border/60 text-[10px] font-bold rounded-lg active:scale-95 transition-all px-2.5">
                                        <Calculator className="h-3 w-3 text-green-500" /> Conteo
                                    </Button>
                                </div>

                                <div className="relative">
                                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-green-500 text-sm font-black pointer-events-none">
                                        RD$
                                    </span>
                                    <Input
                                        id="actualCash"
                                        type="number"
                                        inputMode="decimal"
                                        step="any"
                                        placeholder="0.00"
                                        className="pl-12 h-11 text-lg sm:text-xl font-black bg-background/80 border-border/60 rounded-xl focus-visible:ring-green-500/30 text-foreground placeholder:text-muted-foreground/40"
                                        value={actualCash}
                                        onChange={(e) => setActualCash(e.target.value)}
                                    />
                                </div>

                                {/* Difference Indicator */}
                                {actualCash ? (
                                    <div className={cn(
                                        "p-2.5 rounded-xl border flex items-center justify-between text-xs transition-all",
                                        difference === 0 ? "bg-green-500/10 border-green-500/20 text-green-500" :
                                        difference > 0 ? "bg-blue-500/10 border-blue-500/20 text-blue-500" :
                                        "bg-red-500/10 border-red-500/20 text-red-500"
                                    )}>
                                        <div className="flex items-center gap-1.5 font-bold text-xs">
                                            {difference === 0 ? <CheckCircle className="h-4 w-4" /> : difference < 0 ? <TrendingDown className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
                                            <span>{difference === 0 ? '¡Cuadre Perfecto!' : difference < 0 ? 'Faltante en Caja:' : 'Sobrante en Caja:'}</span>
                                        </div>
                                        <span className="font-black text-sm sm:text-base">
                                            {difference > 0 ? '+' : ''}RD$ {Math.abs(difference).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                ) : (
                                    <p className="text-[10px] text-muted-foreground text-center italic py-0.5">
                                        Ingresa el monto físico contado para calcular la diferencia.
                                    </p>
                                )}
                                {/* Separación de Fondos Preview Badge */}
                                <div className="grid grid-cols-2 gap-2 pt-0.5 min-w-0 w-full">
                                    <div className="p-2 rounded-xl border border-blue-500/20 bg-blue-500/5 flex flex-col justify-between min-w-0">
                                        <span className="text-[9px] font-bold text-blue-500/80 uppercase tracking-wider flex items-center gap-1 truncate">
                                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></span> Reinversión
                                        </span>
                                        <span className="font-mono font-black text-xs sm:text-sm text-blue-600 dark:text-blue-400 mt-0.5 truncate">
                                            RD$ {stats.totalCost.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                    <div className="p-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 flex flex-col justify-between min-w-0">
                                        <div className="flex items-center justify-between min-w-0">
                                            <span className="text-[9px] font-bold text-emerald-500/80 uppercase tracking-wider flex items-center gap-1 truncate">
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span> Ganancia Neta
                                            </span>
                                            <span className="text-[8px] font-bold text-emerald-500 shrink-0">{stats.profitMargin.toFixed(0)}%</span>
                                        </div>
                                        <span className="font-mono font-black text-xs sm:text-sm text-emerald-600 dark:text-emerald-400 mt-0.5 truncate">
                                            RD$ {stats.netProfit.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Middle section: Blocking Orders or Notes */}
                            <div className="flex-1 min-h-0 flex flex-col gap-2.5">
                                {blockingOrders.length > 0 ? (
                                    <div className="bg-red-500/10 border border-red-500/25 p-3 rounded-2xl flex-1 min-h-0 flex flex-col gap-2 shadow-sm">
                                        <div className="flex items-center justify-between text-red-500 pb-1.5 border-b border-red-500/20 shrink-0">
                                            <div className="flex items-center gap-1.5">
                                                <Lock className="h-3.5 w-3.5 shrink-0" />
                                                <span className="text-xs font-black uppercase tracking-wider">Ventas Pendientes ({blockingOrders.length})</span>
                                            </div>
                                            <Button
                                                size="sm"
                                                variant="destructive"
                                                className="h-6 px-2 text-[10px] font-bold gap-1 rounded-lg shadow-sm"
                                                onClick={async () => {
                                                    if (!confirm(`¿Eliminar los ${blockingOrders.length} pedidos pendientes?`)) return;
                                                    try {
                                                        const ids = blockingOrders.map(o => o.id);
                                                        await supabase.from('open_order_items').delete().in('order_id', ids);
                                                        await supabase.from('open_orders').delete().in('id', ids);
                                                        setBlockingOrders([]);
                                                        toast({ title: 'Pedidos eliminados' });
                                                    } catch (err: any) {
                                                        toast({ variant: 'destructive', title: 'Error', description: err.message });
                                                    }
                                                }}
                                            >
                                                <Trash2 className="h-3 w-3" /> Cancelar Todos
                                            </Button>
                                        </div>
                                        <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5 no-scrollbar">
                                            {blockingOrders.map(order => (
                                                <div key={order.id} className="flex justify-between items-center bg-background/80 hover:bg-background border border-border/40 p-2 sm:p-2.5 rounded-xl text-xs transition-colors shadow-sm">
                                                    <div className="min-w-0 flex-1 mr-2">
                                                        <span className="font-bold truncate text-foreground text-xs block">{order.customer_name || 'Sin nombre'}</span>
                                                        {order.order_number && (
                                                            <span className="text-[10px] text-muted-foreground font-mono">Orden #{order.order_number}</span>
                                                        )}
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className="text-foreground font-mono font-black text-xs">RD$ {Number(order.total || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</span>
                                                        {onGoToPOS && (
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                className="h-6 px-2 text-[10px] font-bold text-green-500 hover:text-green-400 hover:bg-green-500/10 rounded-md"
                                                                onClick={() => {
                                                                    onClose();
                                                                    onGoToPOS(order.id, order.customer_name, order.order_number);
                                                                }}
                                                            >
                                                                Cobrar
                                                            </Button>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : null}

                                <div className="space-y-1">
                                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                                        <FileText className="h-3 w-3" /> Observaciones / Notas
                                    </Label>
                                    <Input 
                                        placeholder="Escribe aquí observaciones del cierre (opcional)..." 
                                        className="h-9 bg-background/60 border-border/40 rounded-lg text-xs" 
                                        value={notes} 
                                        onChange={(e) => setNotes(e.target.value)} 
                                    />
                                </div>
                            </div>

                            {/* Bottom: Options and Action Buttons */}
                            <div className="space-y-2.5 shrink-0 pt-2 border-t border-border/30 min-w-0 w-full">
                                <div className="flex items-center justify-between bg-muted/40 px-3 py-1.5 rounded-xl border border-border/30 min-w-0 w-full">
                                    <div className="flex items-center gap-4">
                                        <div className="flex items-center gap-1.5 cursor-pointer" onClick={() => setDownloadPdf(!downloadPdf)}>
                                            <Checkbox id="pdf-opt" checked={downloadPdf} onCheckedChange={(c) => setDownloadPdf(!!c)} className="w-3.5 h-3.5 border-border data-[state=checked]:bg-green-600" />
                                            <Label htmlFor="pdf-opt" className="text-[10px] font-bold text-muted-foreground cursor-pointer">PDF</Label>
                                        </div>
                                        <div className="flex items-center gap-1.5 cursor-pointer" onClick={() => setSendEmail(!sendEmail)}>
                                            <Checkbox id="email-opt" checked={sendEmail} onCheckedChange={(c) => setSendEmail(!!c)} className="w-3.5 h-3.5 border-border data-[state=checked]:bg-green-600" />
                                            <Label htmlFor="email-opt" className="text-[10px] font-bold text-muted-foreground cursor-pointer">Email</Label>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 cursor-pointer" onClick={() => setPrintReport(!printReport)}>
                                        <Checkbox id="print-opt" checked={printReport} onCheckedChange={(c) => setPrintReport(!!c)} className="w-3.5 h-3.5 border-border data-[state=checked]:bg-green-600" />
                                        <Label htmlFor="print-opt" className="text-[10px] font-bold text-muted-foreground cursor-pointer">Ticket</Label>
                                    </div>
                                </div>

                                <div className="flex gap-2 min-w-0 w-full">
                                    <Button variant="ghost" className="flex-1 min-w-0 px-2 h-10 rounded-xl font-bold text-muted-foreground hover:text-foreground text-[11px] sm:text-xs uppercase tracking-wider truncate" onClick={onClose}>
                                        Cancelar
                                    </Button>
                                    <Button 
                                        type="button"
                                        variant="outline"
                                        className="flex-1 min-w-0 px-2 h-10 rounded-xl font-bold border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted/50 text-[11px] sm:text-xs tracking-wider uppercase gap-1 shrink-0"
                                        onClick={handleOpenPreviewBeforeClose}
                                    >
                                        <Eye className="h-3.5 w-3.5 shrink-0" />
                                        <span className="truncate">Vista Previa</span>
                                    </Button>
                                    <Button 
                                        className="flex-[1.4] min-w-0 px-2 h-10 rounded-xl font-black bg-green-600 hover:bg-green-700 text-white active:scale-95 transition-all text-[11px] sm:text-xs tracking-wider uppercase shadow-md shadow-green-600/20 truncate" 
                                        disabled={!actualCash || closeSession.isPending} 
                                        onClick={handleCloseDay}
                                    >
                                        {closeSession.isPending ? 'Cerrando...' : 'FINALIZAR DÍA'}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </TabsContent>

                    {/* History Tab */}
                    <TabsContent value="history" className="m-0 p-4 flex-1 min-h-0 overflow-hidden outline-none w-full max-w-full overflow-x-hidden">
                        <div className="bg-card/40 border border-border/40 rounded-2xl overflow-hidden h-full flex flex-col">
                            <ScrollArea className="flex-1 h-full px-4 py-2">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="border-border/40 hover:bg-transparent">
                                            <TableHead className="text-muted-foreground font-black uppercase text-[9px] tracking-wider">Fecha & Hora</TableHead>
                                            <TableHead className="text-muted-foreground font-black uppercase text-[9px] tracking-wider">Responsable</TableHead>
                                            <TableHead className="text-muted-foreground font-black uppercase text-[9px] tracking-wider text-right">Fondo</TableHead>
                                            <TableHead className="text-muted-foreground font-black uppercase text-[9px] tracking-wider text-right">Real</TableHead>
                                            <TableHead className="text-muted-foreground font-black uppercase text-[9px] tracking-wider text-right">Diferencia</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {history.filter(h => h.status === 'closed').length === 0 ? (
                                            <TableRow className="border-transparent">
                                                <TableCell colSpan={5} className="text-center py-16">
                                                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                                                        <FileText className="h-8 w-8 opacity-30" />
                                                        <p className="font-bold text-sm">No hay cierres registrados aún</p>
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            history.filter(h => h.status === 'closed').map((closing: any) => (
                                                <TableRow 
                                                    key={closing.id} 
                                                    className="border-border/30 hover:bg-muted/30 transition-colors cursor-pointer"
                                                    onClick={() => handlePreviewHistoryClosing(closing)}
                                                >
                                                    <TableCell className="py-2.5">
                                                        <div className="flex flex-col">
                                                            <span className="text-foreground font-bold text-xs">{closing.closed_at ? formatSafe(closing.closed_at, 'dd MMM, yyyy', { fallback: '-' }) : '-'}</span>
                                                            <span className="text-muted-foreground text-[9px] uppercase font-semibold">{closing.closed_at ? formatSafe(closing.closed_at, 'hh:mm a', { fallback: '-' }) : '-'}</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex items-center gap-2">
                                                            <div className="h-6 w-6 rounded-full bg-muted flex items-center justify-center font-bold text-[9px] text-muted-foreground">
                                                                {(closing.opener?.full_name || 'N').charAt(0)}
                                                            </div>
                                                            <span className="text-foreground font-medium text-xs">{closing.opener?.full_name || 'N/A'}</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="text-right text-muted-foreground font-bold text-xs">RD$ {(closing.initial_cash || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</TableCell>
                                                    <TableCell className="text-right text-foreground font-black text-xs">RD$ {(closing.actual_cash || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</TableCell>
                                                    <TableCell className="text-right">
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            <Badge className={cn("rounded-md px-1.5 h-5 font-bold text-[10px]", (closing.difference || 0) === 0 ? "bg-green-500/10 text-green-500 border-green-500/20" : (closing.difference || 0) > 0 ? "bg-blue-500/10 text-blue-500 border-blue-500/20" : "bg-red-500/10 text-red-500 border-red-500/20")}>
                                                                {(closing.difference || 0) > 0 ? '+' : ''}RD$ {(closing.difference || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                                            </Badge>
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-6 w-6 rounded-md text-muted-foreground/60 hover:text-foreground"
                                                                title="Ver reporte del cierre"
                                                                onClick={() => handlePreviewHistoryClosing(closing)}
                                                            >
                                                                <Eye className="h-3.5 w-3.5" />
                                                            </Button>
                                                        </div>
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                        )}
                                    </TableBody>
                                </Table>
                            </ScrollArea>
                        </div>
                    </TabsContent>
                </Tabs>
            </DialogContent>
        </Dialog>

        {previewData && (
            <CloseDayPreviewDialog
                isOpen={isPreviewOpen}
                onClose={handleClosePreview}
                data={previewData}
                companyInfo={companyInfo}
                isFinalized={isPreviewFinalized}
                onConfirmClose={handleConfirmCloseFromPreview}
                isClosingPending={closeSession.isPending}
            />
        )}
        </>
    );
};



export default CloseDayDialog;
