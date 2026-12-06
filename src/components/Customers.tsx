
import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Users, Plus, Search, Edit, CreditCard, Phone, Loader2, Trash2, Star, Copy, DollarSign, AlertCircle, TrendingUp, TrendingDown, Filter } from 'lucide-react';
import { LoadingLogo } from '@/components/ui/loading-logo';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useCustomers, Customer, useDeleteCustomer } from '@/hooks/useCustomers';
import { useAllCustomersBalances } from '@/hooks/useCustomerBalance';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { cn } from "@/lib/utils";
import EditCustomerDialog from '@/components/customers/EditCustomerDialog';
import CustomerCreditDialog from '@/components/customers/CustomerCreditDialog';
import AddCustomerDialog from '@/components/pos/AddCustomerDialog';
import { LimitReachedDialog } from './subscription/PlanRestrictions';
import { useToast } from '@/hooks/use-toast';

import { usePlanFeatures } from '@/hooks/usePlanFeatures';

const Customers: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialFilter = (searchParams.get('filter') as 'all' | 'debt' | 'overdue') || 'all';
  const [filterType, setFilterType] = useState<'all' | 'debt' | 'overdue'>(initialFilter);
  const [searchTerm, setSearchTerm] = useState('');
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [creditCustomer, setCreditCustomer] = useState<Customer | null>(null);
  const [creditDialogOpen, setCreditDialogOpen] = useState(false);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [showLimitDialog, setShowLimitDialog] = useState(false);

  useEffect(() => {
    const f = searchParams.get('filter');
    if (f === 'overdue' || f === 'debt' || f === 'all') {
      setFilterType(f as 'all' | 'debt' | 'overdue');
    }
  }, [searchParams]);

  // Feature Limits
  const { hasReachedLimit } = usePlanFeatures();

  const queryClient = useQueryClient();
  const { data: customers = [], isLoading } = useCustomers();
  const { data: creditData } = useAllCustomersBalances();
  const balances = creditData?.balances || {};
  const overdueSet = creditData?.overdueCustomers || new Set();

  const deleteCustomer = useDeleteCustomer();
  const { toast } = useToast();

  const filteredCustomers = useMemo(() => {
    return customers.filter(customer => {
      const matchesSearch =
        (customer.name && customer.name.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (customer.rnc && customer.rnc.includes(searchTerm)) ||
        (customer.email && customer.email.toLowerCase().includes(searchTerm.toLowerCase()));

      if (!matchesSearch) return false;

      if (filterType === 'overdue') {
        return overdueSet.has(customer.id);
      }
      if (filterType === 'debt') {
        return (balances[customer.id] || 0) > 0;
      }

      return true;
    });
  }, [customers, searchTerm, filterType, overdueSet, balances]);

  const stats = useMemo(() => {
    const totalCustomers = customers.length;

    // Calculate totals only for the customers currently available in the list
    // This ensures consistency between the list view and the summary cards.
    let totalCredit = 0;
    let totalOverdue = 0;

    customers.forEach(c => {
      const debt = balances[c.id] || 0;
      totalCredit += debt;
      if (overdueSet.has(c.id)) {
        totalOverdue++;
      }
    });

    return { totalCustomers, totalCredit, totalOverdue };
  }, [customers, balances, overdueSet]);

  // Real-time updates subscription
  useEffect(() => {
    const channel = supabase
      .channel('customers-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sales' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['allCustomersBalances'] });
          // Invalidate customers too as they might have aggregated fields
          queryClient.invalidateQueries({ queryKey: ['customers'] });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'customers' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['customers'] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const handleEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setEditDialogOpen(true);
  };

  const handleCredit = (customer: Customer) => {
    setCreditCustomer(customer);
    setCreditDialogOpen(true);
  };

  const handleDelete = async (customer: Customer) => {
    if (window.confirm(`¿Estás seguro de que quieres eliminar al cliente "${customer.name}"?`)) {
      try {
        await deleteCustomer.mutateAsync(customer.id);
        toast({
          title: "Cliente eliminado",
          description: "El cliente se ha eliminado correctamente.",
        });
      } catch (error: any) {
        console.error('Error al eliminar cliente:', error);

        let message = "No se pudo eliminar el cliente. Inténtalo de nuevo. Error: " + (error?.message || error?.details || "Desconocido");

        if (error?.message === 'FALTA_SQL_CLIENTE' || error === 'FALTA_SQL_CLIENTE') {
          message = "Por favor, ejecuta el script SQL '8_FIX_ELIMINAR_CLIENTES.sql' en Supabase para habilitar la eliminación de clientes con historial.";
        } else if (error?.message?.includes("foreign key") || error?.message?.includes("constraint") || error?.code === '23503') {
          message = "No se puede eliminar este cliente porque tiene historial asociado. Contacta a soporte para forzar la eliminación.";
        }

        toast({
          variant: "destructive",
          title: "Error al eliminar",
          description: message,
        });
      }
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <LoadingLogo text="Cargando clientes..." size="sm" />
      </div>
    );
  }

  return (
    <div className="space-y-12 animate-fade-in pb-20">
      {/* Centered Premium Header */}
      <div className="max-w-3xl mx-auto flex flex-col items-center text-center gap-8 py-6">
        <div className="space-y-3">
          <h1 className="text-4xl font-black tracking-tighter uppercase tracking-[0.15em] leading-normal py-1">
            Clientes
          </h1>
          <div className="flex items-center justify-center gap-4 text-primary/80">
            <div className="h-px w-10 bg-primary/30" />
            <p className="text-[10px] font-black uppercase tracking-[0.3em]">
              Directorio de Cartera y Créditos
            </p>
            <div className="h-px w-10 bg-primary/30" />
          </div>
        </div>

        <Button
          size="lg"
          className="bg-emerald-600 hover:bg-emerald-500 text-white font-black uppercase tracking-widest h-14 px-12 rounded-2xl shadow-xl shadow-emerald-500/20 gap-3 transition-all active:scale-95"
          onClick={() => {
            if (hasReachedLimit('customers', customers.length)) {
              setShowLimitDialog(true);
            } else {
              setAddDialogOpen(true);
            }
          }}
        >
          <Plus className="h-5 w-5" />
          Nuevo Cliente
        </Button>
      </div>

      {/* Impact Stats Grid - Clickable Filters */}
      <div className="max-w-5xl mx-auto w-full px-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card
          onClick={() => {
            setFilterType('all');
            setSearchParams({});
          }}
          className={cn(
            "bg-muted/5 border-border/30 overflow-hidden relative group hover:bg-muted/10 transition-all rounded-3xl cursor-pointer select-none",
            filterType === 'all' && "border-emerald-500/50 bg-emerald-500/10 ring-2 ring-emerald-500/40 shadow-lg shadow-emerald-500/10"
          )}
        >
          <CardContent className="p-6">
            <div className="flex flex-col items-center text-center gap-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/80">Total Clientes</span>
              <span className="text-4xl font-black tracking-tighter text-emerald-500">{stats.totalCustomers}</span>
              <div className="mt-2 p-1.5 bg-emerald-500/10 rounded-full">
                <Users className="h-3.5 w-3.5 text-emerald-500" />
              </div>
              <span className="text-[10px] text-muted-foreground mt-1 font-semibold">
                {filterType === 'all' ? '✓ Viendo todos' : 'Clic para ver todos'}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => {
            const next = filterType === 'debt' ? 'all' : 'debt';
            setFilterType(next);
            setSearchParams(next === 'all' ? {} : { filter: next });
          }}
          className={cn(
            "bg-muted/5 border-border/30 overflow-hidden relative group hover:bg-muted/10 transition-all rounded-3xl cursor-pointer select-none",
            filterType === 'debt' && "border-amber-500/50 bg-amber-500/10 ring-2 ring-amber-500/40 shadow-lg shadow-amber-500/10"
          )}
        >
          <CardContent className="p-6">
            <div className="flex flex-col items-center text-center gap-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/80">Deuda Total</span>
              <span className="text-4xl font-black tracking-tighter text-amber-500">${stats.totalCredit.toLocaleString()}</span>
              <div className="mt-2 p-1.5 bg-amber-500/10 rounded-full">
                <DollarSign className="h-3.5 w-3.5 text-amber-500" />
              </div>
              <span className="text-[10px] text-amber-500/90 mt-1 font-semibold">
                {filterType === 'debt' ? '✓ Filtrando con deuda' : 'Clic para filtrar por deuda'}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => {
            const next = filterType === 'overdue' ? 'all' : 'overdue';
            setFilterType(next);
            setSearchParams(next === 'all' ? {} : { filter: next });
          }}
          className={cn(
            "bg-muted/5 border-border/30 overflow-hidden relative group hover:bg-muted/10 transition-all rounded-3xl cursor-pointer select-none",
            filterType === 'overdue' && "border-red-500/50 bg-red-500/10 ring-2 ring-red-500/40 shadow-lg shadow-red-500/10"
          )}
        >
          <CardContent className="p-6">
            <div className="flex flex-col items-center text-center gap-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/80">Clientes con Mora</span>
              <span className="text-4xl font-black tracking-tighter text-red-500">{stats.totalOverdue}</span>
              <div className="mt-2 p-1.5 bg-red-500/10 rounded-full">
                <AlertCircle className="h-3.5 w-3.5 text-red-500" />
              </div>
              <span className="text-[10px] text-red-500/90 mt-1 font-semibold">
                {filterType === 'overdue' ? '✓ Filtrando con mora' : 'Clic para filtrar por mora'}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Centered Search & Quick Filter Pills */}
      <div className="max-w-2xl mx-auto w-full px-4 space-y-3">
        <div className="relative group">
          <Search className="absolute left-5 top-1/2 -translate-y-1/2 h-5 w-5 text-primary/40 group-focus-within:text-primary transition-colors" />
          <Input
            placeholder="Buscar por nombre, RNC o email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-14 h-14 bg-muted/20 border-border/50 rounded-2xl focus:ring-primary/20 text-sm font-medium transition-all"
          />
        </div>

        {/* Filter Pills */}
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant={filterType === 'all' ? 'default' : 'outline'}
            onClick={() => {
              setFilterType('all');
              setSearchParams({});
            }}
            className="rounded-full text-xs px-4"
          >
            Todos ({customers.length})
          </Button>
          <Button
            size="sm"
            variant={filterType === 'debt' ? 'default' : 'outline'}
            onClick={() => {
              const next = filterType === 'debt' ? 'all' : 'debt';
              setFilterType(next);
              setSearchParams(next === 'all' ? {} : { filter: next });
            }}
            className={cn("rounded-full text-xs px-4", filterType === 'debt' && "bg-amber-600 hover:bg-amber-500 text-white")}
          >
            Con Deuda ({customers.filter(c => (balances[c.id] || 0) > 0).length})
          </Button>
          <Button
            size="sm"
            variant={filterType === 'overdue' ? 'destructive' : 'outline'}
            onClick={() => {
              const next = filterType === 'overdue' ? 'all' : 'overdue';
              setFilterType(next);
              setSearchParams(next === 'all' ? {} : { filter: next });
            }}
            className="rounded-full text-xs px-4"
          >
            Con Mora ({stats.totalOverdue})
          </Button>

          {filterType !== 'all' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setFilterType('all');
                setSearchParams({});
              }}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Limpiar filtro ✕
            </Button>
          )}
        </div>
      </div>

      {/* Lista de clientes */}
      <div className="max-w-5xl mx-auto w-full px-0 sm:px-4 grid grid-cols-1 gap-3">
        {filteredCustomers.length === 0 ? (
          <div className="rounded-xl border border-border/60 bg-card p-8 text-center text-sm text-muted-foreground">
            {searchTerm ? 'No se encontraron clientes con ese criterio' : 'No hay clientes registrados'}
          </div>
        ) : (
          filteredCustomers.map((customer) => {
            const creditLimit = customer.credit_limit || 0;
            const creditUsed = balances[customer.id] || 0;
            const creditPercentage = creditLimit > 0 ? (creditUsed / creditLimit) * 100 : 0;
            const isOverdue = overdueSet.has(customer.id);
            const loyaltyPoints = (customer as any).loyalty_points ?? 0;
            const initials = (customer.name || 'C')
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map(part => part[0])
              .join('')
              .toUpperCase();

            return (
              <div
                key={customer.id}
                className="rounded-xl border border-border/60 bg-card hover:border-border transition-colors p-4 flex flex-col justify-between gap-3.5"
              >
                {/* Fila 1: Identidad + acciones rápidas */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="h-9 w-9 rounded-full bg-muted/80 border border-border/60 text-foreground font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      {initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="font-semibold text-sm sm:text-[15px] text-foreground truncate">
                          {customer.name}
                        </h3>
                        {customer.is_employee && (
                          <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-medium">
                            Empleado
                          </Badge>
                        )}
                        {isOverdue && (
                          <Badge variant="destructive" className="h-5 px-1.5 text-[10px] font-medium">
                            En mora
                          </Badge>
                        )}
                        {!isOverdue && creditPercentage >= 80 && (
                          <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-medium border-amber-500/40 text-amber-500">
                            Crédito alto
                          </Badge>
                        )}
                      </div>

                      {/* Solo mostrar datos reales que existan (sin N/A) */}
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                        {customer.phone && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Phone className="h-3 w-3 opacity-70 shrink-0" />
                            {customer.phone}
                          </span>
                        )}
                        {customer.rnc && (
                          <span className="tabular-nums">RNC {customer.rnc}</span>
                        )}
                        {customer.email && (
                          <span className="truncate max-w-[180px]">{customer.email}</span>
                        )}
                        {!customer.phone && !customer.rnc && !customer.email && (
                          <span className="text-muted-foreground/60">Sin contacto registrado</span>
                        )}
                      </div>

                      {customer.address && (
                        <p className="mt-0.5 text-[11px] text-muted-foreground/80 truncate">
                          {customer.address}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Acciones discretas arriba a la derecha */}
                  <div className="flex items-center gap-0.5 shrink-0 -mr-1 -mt-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                      onClick={() => handleEdit(customer)}
                      title="Editar cliente"
                    >
                      <Edit className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      onClick={() => handleDelete(customer)}
                      title="Eliminar cliente"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Fila 2: Deuda y progreso limpio */}
                <div className="rounded-lg bg-muted/25 border border-border/50 px-3 py-2.5 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span className="text-[11px] text-muted-foreground font-medium">Deuda</span>
                      <span
                        className={cn(
                          'text-base font-bold tabular-nums tracking-tight',
                          creditUsed > 0 ? 'text-red-500' : 'text-emerald-500'
                        )}
                      >
                        ${creditUsed.toLocaleString()}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {creditLimit > 0 ? `/ $${creditLimit.toLocaleString()}` : '· Sin límite'}
                      </span>
                    </div>

                    <div className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                      {customer.credit_due_date && creditUsed > 0
                        ? `Vence ${new Date(customer.credit_due_date).toLocaleDateString()}`
                        : (customer.total_purchases || 0) > 0
                          ? `Compras: $${(customer.total_purchases || 0).toLocaleString()}`
                          : customer.last_purchase_date
                            ? new Date(customer.last_purchase_date).toLocaleDateString()
                            : null}
                    </div>
                  </div>

                  {(creditLimit > 0 || creditUsed > 0) && (
                    <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all duration-300',
                          creditLimit > 0 && creditPercentage < 60
                            ? 'bg-emerald-500'
                            : creditLimit > 0 && creditPercentage < 80
                              ? 'bg-amber-500'
                              : 'bg-red-500'
                        )}
                        style={{
                          width: `${creditLimit > 0 ? Math.min(creditPercentage, 100) : 100}%`
                        }}
                      />
                    </div>
                  )}
                </div>

                {/* Fila 3: Puntos, código POS y botón de Crédito */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    {loyaltyPoints > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/20 text-xs font-semibold text-amber-500 tabular-nums">
                        <Star className="h-3 w-3 fill-amber-500 text-amber-500 shrink-0" />
                        {loyaltyPoints} {loyaltyPoints === 1 ? 'pt' : 'pts'}
                      </span>
                    )}

                    {customer.validation_code && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(customer.validation_code!);
                          toast({
                            title: 'Código copiado',
                            description: 'Código POS copiado al portapapeles.',
                          });
                        }}
                        title="Copiar código POS para puntos"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted/60 hover:bg-muted border border-border/60 text-xs font-mono font-semibold text-foreground transition-colors cursor-pointer"
                      >
                        <span>{customer.validation_code}</span>
                        <Copy className="h-3 w-3 text-muted-foreground" />
                      </button>
                    )}
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleCredit(customer)}
                    className="h-8 px-3 rounded-lg text-xs font-semibold gap-1.5 border-border/70 ml-auto"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    Crédito
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <EditCustomerDialog
        customer={editingCustomer}
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
      />

      <CustomerCreditDialog
        customer={creditCustomer}
        open={creditDialogOpen}
        onOpenChange={setCreditDialogOpen}
      />

      <AddCustomerDialog
        isOpen={addDialogOpen}
        onClose={() => setAddDialogOpen(false)}
        onCustomerAdded={() => { }}
      />

      <LimitReachedDialog
        isOpen={showLimitDialog}
        onClose={() => setShowLimitDialog(false)}
        title="Límite de Clientes Alcanzado"
        description="Has llegado al máximo de clientes permitidos en tu plan actual. Para seguir registrando clientes, necesitas un plan superior."
        limitType="customers"
      />
    </div>
  );
};

export default Customers;
