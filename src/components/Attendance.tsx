import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Smartphone,
  ScanFace,
  UserCheck,
  Calendar,
  Download,
  LogIn,
  LogOut,
  Trash2,
  Camera,
  Monitor,
  CheckCircle2,
  AlertTriangle,
  Search,
  RefreshCw,
  User,
  Plus,
} from 'lucide-react';
import { format, startOfDay, endOfDay, startOfWeek, startOfMonth, subDays } from 'date-fns';
import { es } from 'date-fns/locale';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { LoadingLogo } from '@/components/ui/loading-logo';
import { useEmployees, Employee } from '@/hooks/useEmployees';
import {
  useAttendanceRecords,
  useEmployeeFaceProfiles,
  useSaveFaceProfile,
  useDeleteFaceProfile,
  useManualAttendanceAction,
  buildEmployeeAttendanceSummaries,
  formatMinutesToHours,
  getLiveDurationMinutes,
  AttendanceSource,
} from '@/hooks/useAttendance';
import { FaceEnrollmentDialog } from '@/components/attendance/FaceEnrollmentDialog';
import { AttendanceKioskDialog } from '@/components/attendance/AttendanceKioskDialog';
import { FacePunchScannerDialog } from '@/components/attendance/FacePunchScannerDialog';
import { preloadFaceModels } from '@/services/faceRecognitionService';
import { cn } from '@/lib/utils';

type DatePreset = 'today' | 'week' | 'biweekly' | 'month' | 'custom';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  manager: 'Gerente',
  cashier: 'Cajero',
  staff: 'Cajero',
  waiter: 'Mesero/a',
  kitchen: 'Cocinero',
  delivery: 'Delivery',
  accountant: 'Contador',
};

const SOURCE_BADGES: Record<AttendanceSource, { label: string; className: string }> = {
  cash_session: {
    label: 'Caja',
    className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25',
  },
  face_kiosk: {
    label: 'Facial',
    className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
  },
  manual: {
    label: 'Manual',
    className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25',
  },
};

const Attendance: React.FC = () => {
  const [preset, setPreset] = useState<DatePreset>('biweekly');
  const [customStart, setCustomStart] = useState(() => format(subDays(new Date(), 14), 'yyyy-MM-dd'));
  const [customEnd, setCustomEnd] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [searchTerm, setSearchTerm] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | AttendanceSource>('all');
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [activeTab, setActiveTab] = useState('summary');

  // Dialog states
  const [kioskDialogOpen, setKioskDialogOpen] = useState(false);
  const [facePunchOpen, setFacePunchOpen] = useState(false);
  const [enrollingEmployee, setEnrollingEmployee] = useState<Employee | null>(null);
  const [manualDialogOpen, setManualDialogOpen] = useState(false);
  const [manualEmployeeId, setManualEmployeeId] = useState<string>('');
  const [manualNotes, setManualNotes] = useState('');

  // Live ticker every 30s so active shifts increment cleanly
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // Pre-cargar modelos de IA facial en segundo plano para que "Registrar Rostro" sea instantáneo
  useEffect(() => {
    const t = setTimeout(() => preloadFaceModels(), 700);
    return () => clearTimeout(t);
  }, []);

  // Compute selected date range
  const { startIso, endIso, rangeLabel } = useMemo(() => {
    const now = new Date();
    let start: Date;
    let end: Date = endOfDay(now);
    let label = '';

    switch (preset) {
      case 'today':
        start = startOfDay(now);
        label = 'Hoy';
        break;
      case 'week':
        start = startOfWeek(now, { weekStartsOn: 1 });
        label = 'Esta semana';
        break;
      case 'biweekly':
        start = startOfDay(subDays(now, 14));
        label = 'Últimos 15 días';
        break;
      case 'month':
        start = startOfMonth(now);
        label = 'Este mes';
        break;
      case 'custom':
        start = startOfDay(new Date(`${customStart}T00:00:00`));
        end = endOfDay(new Date(`${customEnd}T23:59:59`));
        label = `${customStart} a ${customEnd}`;
        break;
    }

    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      rangeLabel: label,
    };
  }, [preset, customStart, customEnd]);

  const { data: employees = [], isLoading: loadingEmployees } = useEmployees();
  const {
    data: attendanceResult,
    isLoading: loadingAttendance,
    refetch: refetchAttendance,
  } = useAttendanceRecords(startIso, endIso);
  const { data: faceProfiles = [] } = useEmployeeFaceProfiles();

  const saveFaceMutation = useSaveFaceProfile();
  const deleteFaceMutation = useDeleteFaceProfile();
  const manualPunch = useManualAttendanceAction();

  const records = attendanceResult?.records || [];
  const migrationNeeded = attendanceResult?.migrationNeeded || false;

  const employeeMap = useMemo(() => {
    const m = new Map<string, Employee>();
    employees.forEach((e) => m.set(e.id, e));
    return m;
  }, [employees]);

  const summaries = useMemo(
    () => buildEmployeeAttendanceSummaries(employees, records, faceProfiles, nowMs),
    [employees, records, faceProfiles, nowMs]
  );

  const filteredSummaries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return summaries;
    return summaries.filter(
      (s) =>
        s.employee.full_name?.toLowerCase().includes(q) ||
        s.employee.email?.toLowerCase().includes(q)
    );
  }, [summaries, searchTerm]);

  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (sourceFilter !== 'all' && r.source !== sourceFilter) return false;
      if (employeeFilter !== 'all' && r.profile_id !== employeeFilter) return false;
      if (searchTerm.trim()) {
        const emp = employeeMap.get(r.profile_id);
        const q = searchTerm.trim().toLowerCase();
        const matchName = emp?.full_name?.toLowerCase().includes(q);
        const matchNote = r.notes?.toLowerCase().includes(q);
        if (!matchName && !matchNote) return false;
      }
      return true;
    });
  }, [records, sourceFilter, employeeFilter, searchTerm, employeeMap]);

  // KPI metrics
  const kpis = useMemo(() => {
    const activeNow = summaries.filter((s) => Boolean(s.openShift));
    const totalMinutes = summaries.reduce((acc, s) => acc + s.totalMinutes, 0);
    const cashShifts = records.filter((r) => r.source === 'cash_session').length;
    const faceShifts = records.filter((r) => r.source === 'face_kiosk').length;
    const manualShifts = records.filter((r) => r.source === 'manual').length;
    return {
      activeNow,
      totalMinutes,
      totalShifts: records.length,
      cashShifts,
      faceShifts,
      manualShifts,
      enrolledCount: faceProfiles.length,
    };
  }, [summaries, records, faceProfiles]);

  const handleExportExcel = () => {
    const summaryRows = summaries.map((s) => ({
      Empleado: s.employee.full_name,
      Rol: ROLE_LABELS[s.employee.role] || s.employee.role,
      'Estado Actual': s.openShift ? 'En turno' : 'Fuera de turno',
      'Días Trabajados': s.daysWorked,
      Turnos: s.shiftsCount,
      'Horas Totales': Number((s.totalMinutes / 60).toFixed(2)),
      'Formato Horas': formatMinutesToHours(s.totalMinutes),
      'Horas por Caja': Number((s.cashMinutes / 60).toFixed(2)),
      'Horas por Cámara Facial': Number((s.kioskMinutes / 60).toFixed(2)),
      'Horas Manuales': Number((s.manualMinutes / 60).toFixed(2)),
    }));

    const detailRows = filteredRecords.map((r) => {
      const emp = employeeMap.get(r.profile_id);
      const mins = getLiveDurationMinutes(r, nowMs);
      return {
        Empleado: emp?.full_name || 'Desconocido',
        Fecha: format(new Date(r.clock_in), 'dd/MM/yyyy'),
        Entrada: format(new Date(r.clock_in), 'hh:mm a'),
        Salida: r.clock_out ? format(new Date(r.clock_out), 'hh:mm a') : 'En curso',
        'Minutos Trabajados': mins,
        'Horas Trabajadas': formatMinutesToHours(mins),
        Método: SOURCE_BADGES[r.source]?.label || r.source,
        Notas: r.notes || '',
      };
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Resumen Empleados');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), 'Detalle Marcajes');
    XLSX.writeFile(wb, `Asistencia_${format(new Date(), 'yyyy-MM-dd')}.xlsx`);
  };

  const handleManualSubmit = () => {
    if (!manualEmployeeId) return;
    const summary = summaries.find((s) => s.employee.id === manualEmployeeId);
    if (summary?.openShift) {
      manualPunch.mutate(
        {
          action: 'clock_out',
          recordId: summary.openShift.id,
          notes: manualNotes.trim() || 'Salida marcada manualmente',
        },
        {
          onSuccess: () => {
            setManualDialogOpen(false);
            setManualNotes('');
          },
        }
      );
    } else {
      manualPunch.mutate(
        {
          action: 'clock_in',
          profileId: manualEmployeeId,
          notes: manualNotes.trim() || 'Entrada marcada manualmente',
        },
        {
          onSuccess: () => {
            setManualDialogOpen(false);
            setManualNotes('');
          },
        }
      );
    }
  };

  const isLoading = loadingEmployees || loadingAttendance;

  return (
    <div className="space-y-6 animate-fade-in pb-16 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Asistencia de Empleados</h1>
              <p className="text-xs text-muted-foreground">
                Control automático de horas por apertura/cierre de caja y reconocimiento facial desde cámara móvil.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => setFacePunchOpen(true)}
            className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold gap-1.5 shadow-sm"
          >
            <ScanFace className="h-4 w-4" />
            Ponchar con Rostro
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setKioskDialogOpen(true)}
            className="h-9 px-3.5 rounded-xl text-xs font-semibold gap-1.5 border-emerald-500/35 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
          >
            <Smartphone className="h-4 w-4" />
            Conectar Cámara Móvil
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setManualEmployeeId(employees[0]?.id || '');
              setManualNotes('');
              setManualDialogOpen(true);
            }}
            className="h-9 px-3 rounded-xl text-xs font-semibold gap-1.5"
          >
            <Plus className="h-4 w-4" />
            Marcar Manual
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleExportExcel}
            className="h-9 px-3 rounded-xl text-xs font-semibold gap-1.5"
            disabled={summaries.length === 0}
          >
            <Download className="h-3.5 w-3.5" />
            Excel
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => refetchAttendance()}
            className="h-9 w-9 rounded-xl"
            title="Actualizar registros"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Notice if migration SQL hasn't been executed yet */}
      {migrationNeeded && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 flex items-start gap-3 text-xs">
          <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-foreground">
              Mostrando horas desde Apertura y Cierre de Caja. Falta activar las tablas de cámara facial en Supabase.
            </p>
            <p className="text-muted-foreground">
              Ejecuta el archivo <code className="px-1 py-0.5 rounded bg-background/70 font-mono text-[11px]">20261218230000_create_employee_attendance.sql</code> en el SQL Editor de Supabase para habilitar el reconocimiento facial, el kiosko móvil por QR y los marcajes manuales.
            </p>
          </div>
        </div>
      )}

      {/* Period Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border/60 rounded-2xl p-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'today', label: 'Hoy' },
              { id: 'week', label: 'Semana' },
              { id: 'biweekly', label: 'Quincena' },
              { id: 'month', label: 'Este Mes' },
              { id: 'custom', label: 'Personalizado' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPreset(item.id)}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors',
                preset === item.id
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {preset === 'custom' ? (
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="h-8 text-xs w-36 rounded-lg"
            />
            <span className="text-xs text-muted-foreground">a</span>
            <Input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="h-8 text-xs w-36 rounded-lg"
            />
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground px-1">
            <Calendar className="h-3.5 w-3.5" />
            <span>Período: <strong className="text-foreground">{rangeLabel}</strong></span>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted-foreground">En turno ahora</span>
            <span className="flex h-2.5 w-2.5 relative">
              {kpis.activeNow.length > 0 && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              )}
              <span
                className={cn(
                  'relative inline-flex rounded-full h-2.5 w-2.5',
                  kpis.activeNow.length > 0 ? 'bg-emerald-500' : 'bg-muted-foreground/30'
                )}
              />
            </span>
          </div>
          <p className="text-2xl font-bold tracking-tight tabular-nums">{kpis.activeNow.length}</p>
          <p className="text-[11px] text-muted-foreground truncate">
            {kpis.activeNow.length > 0
              ? kpis.activeNow.map((s) => s.employee.full_name.split(' ')[0]).join(', ')
              : 'Ningún turno activo'}
          </p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted-foreground">Horas trabajadas</span>
            <Clock className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight tabular-nums text-emerald-500">
            {formatMinutesToHours(kpis.totalMinutes)}
          </p>
          <p className="text-[11px] text-muted-foreground">
            Acumulado en {rangeLabel.toLowerCase()}
          </p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted-foreground">Turnos registrados</span>
            <Monitor className="h-4 w-4 text-blue-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight tabular-nums">{kpis.totalShifts}</p>
          <p className="text-[11px] text-muted-foreground">
            {kpis.cashShifts} caja · {kpis.faceShifts} facial · {kpis.manualShifts} manual
          </p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted-foreground">Rostros registrados</span>
            <ScanFace className="h-4 w-4 text-primary" />
          </div>
          <p className="text-2xl font-bold tracking-tight tabular-nums">
            {kpis.enrolledCount}
            <span className="text-sm font-normal text-muted-foreground"> / {employees.length}</span>
          </p>
          <button
            type="button"
            onClick={() => setActiveTab('faces')}
            className="text-[11px] text-primary hover:underline font-medium"
          >
            Gestionar biometría facial →
          </button>
        </div>
      </div>

      {/* Main Content Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <TabsList className="bg-muted/50 p-1 rounded-xl w-fit">
            <TabsTrigger value="summary" className="rounded-lg text-xs font-semibold gap-1.5">
              <UserCheck className="h-3.5 w-3.5" />
              Por Empleado
            </TabsTrigger>
            <TabsTrigger value="logs" className="rounded-lg text-xs font-semibold gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Historial ({records.length})
            </TabsTrigger>
            <TabsTrigger value="faces" className="rounded-lg text-xs font-semibold gap-1.5">
              <ScanFace className="h-3.5 w-3.5" />
              Registro Facial
            </TabsTrigger>
          </TabsList>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Buscar empleado..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 h-9 text-xs rounded-xl bg-card"
            />
          </div>
        </div>

        {/* ── TAB 1: RESUMEN POR EMPLEADO ── */}
        <TabsContent value="summary" className="space-y-3 mt-0">
          {isLoading ? (
            <div className="py-16 flex justify-center">
              <LoadingLogo size="sm" text="Calculando horas trabajadas..." />
            </div>
          ) : filteredSummaries.length === 0 ? (
            <div className="py-16 text-center rounded-2xl border border-dashed text-sm text-muted-foreground">
              No hay empleados para mostrar.
            </div>
          ) : (
            <div className="rounded-2xl border border-border/60 bg-card overflow-hidden">
              <div className="hidden md:block overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/30">
                    <TableRow>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Empleado</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Estado</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Total Horas</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Desglose (Caja / Facial)</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Días / Turnos</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Rostro</TableHead>
                      <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSummaries.map((s) => (
                      <TableRow key={s.employee.id} className="hover:bg-muted/20">
                        <TableCell>
                          <div className="flex items-center gap-3">
                            {s.faceProfile?.avatar_preview ? (
                              <img
                                src={s.faceProfile.avatar_preview}
                                alt={s.employee.full_name}
                                className="h-9 w-9 rounded-full object-cover border border-emerald-500/40 shrink-0"
                              />
                            ) : (
                              <div className="h-9 w-9 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs shrink-0">
                                {(s.employee.full_name || 'E').charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-sm truncate">{s.employee.full_name}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {ROLE_LABELS[s.employee.role] || s.employee.role}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          {s.openShift ? (
                            <div className="space-y-0.5">
                              <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/30 text-[10px] gap-1">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                En turno
                              </Badge>
                              <p className="text-[10px] text-muted-foreground">
                                Desde {format(new Date(s.openShift.clock_in), 'hh:mm a')}
                              </p>
                            </div>
                          ) : (
                            <Badge variant="outline" className="text-muted-foreground text-[10px]">
                              Fuera de turno
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="text-base font-bold tabular-nums text-foreground">
                            {formatMinutesToHours(s.totalMinutes)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                            {s.cashMinutes > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-500 font-medium tabular-nums">
                                Caja: {formatMinutesToHours(s.cashMinutes)}
                              </span>
                            )}
                            {s.kioskMinutes > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 font-medium tabular-nums">
                                Facial: {formatMinutesToHours(s.kioskMinutes)}
                              </span>
                            )}
                            {s.manualMinutes > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500 font-medium tabular-nums">
                                Manual: {formatMinutesToHours(s.manualMinutes)}
                              </span>
                            )}
                            {s.totalMinutes === 0 && (
                              <span className="text-muted-foreground">Sin registros</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground tabular-nums">
                          {s.daysWorked} {s.daysWorked === 1 ? 'día' : 'días'} · {s.shiftsCount} {s.shiftsCount === 1 ? 'turno' : 'turnos'}
                        </TableCell>
                        <TableCell>
                          {s.faceProfile ? (
                            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/25 text-[10px] gap-1">
                              <CheckCircle2 className="h-3 w-3" />
                              Activo
                            </Badge>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setEnrollingEmployee(s.employee)}
                              className="text-[11px] text-primary hover:underline font-medium flex items-center gap-1"
                            >
                              <Camera className="h-3 w-3" />
                              Registrar
                            </button>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {s.openShift ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px] rounded-lg gap-1 border-amber-500/40 text-amber-500 hover:bg-amber-500/10"
                                disabled={manualPunch.isPending}
                                onClick={() =>
                                  manualPunch.mutate({
                                    action: 'clock_out',
                                    recordId: s.openShift!.id,
                                  })
                                }
                              >
                                <LogOut className="h-3 w-3" />
                                Salida
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px] rounded-lg gap-1 border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10"
                                disabled={manualPunch.isPending}
                                onClick={() =>
                                  manualPunch.mutate({
                                    action: 'clock_in',
                                    profileId: s.employee.id,
                                  })
                                }
                              >
                                <LogIn className="h-3 w-3" />
                                Entrada
                              </Button>
                            )}
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 rounded-lg"
                              title="Registrar o actualizar rostro"
                              onClick={() => setEnrollingEmployee(s.employee)}
                            >
                              <ScanFace className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-border/50">
                {filteredSummaries.map((s) => (
                  <div key={s.employee.id} className="p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {s.faceProfile?.avatar_preview ? (
                          <img
                            src={s.faceProfile.avatar_preview}
                            alt={s.employee.full_name}
                            className="h-9 w-9 rounded-full object-cover border border-emerald-500/40 shrink-0"
                          />
                        ) : (
                          <div className="h-9 w-9 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs shrink-0">
                            {(s.employee.full_name || 'E').charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-sm truncate">{s.employee.full_name}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {ROLE_LABELS[s.employee.role] || s.employee.role} · {s.daysWorked}d / {s.shiftsCount} turnos
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-base font-bold text-emerald-500 tabular-nums">
                          {formatMinutesToHours(s.totalMinutes)}
                        </p>
                        {s.openShift && (
                          <span className="text-[10px] text-emerald-500 font-medium">● En turno</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                        {s.cashMinutes > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-500 font-medium">
                            Caja {formatMinutesToHours(s.cashMinutes)}
                          </span>
                        )}
                        {s.kioskMinutes > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 font-medium">
                            Facial {formatMinutesToHours(s.kioskMinutes)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-[11px] gap-1"
                          onClick={() => setEnrollingEmployee(s.employee)}
                        >
                          <ScanFace className="h-3.5 w-3.5" />
                          {s.faceProfile ? 'Rostro' : 'Registrar'}
                        </Button>
                        {s.openShift ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-[11px] border-amber-500/40 text-amber-500"
                            onClick={() =>
                              manualPunch.mutate({ action: 'clock_out', recordId: s.openShift!.id })
                            }
                          >
                            Salida
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-[11px] border-emerald-500/40 text-emerald-500"
                            onClick={() =>
                              manualPunch.mutate({ action: 'clock_in', profileId: s.employee.id })
                            }
                          >
                            Entrada
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </TabsContent>

        {/* ── TAB 2: HISTORIAL DETALLADO ── */}
        <TabsContent value="logs" className="space-y-3 mt-0">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={employeeFilter} onValueChange={setEmployeeFilter}>
              <SelectTrigger className="w-48 h-8 text-xs rounded-xl bg-card">
                <SelectValue placeholder="Todos los empleados" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">Todos los empleados</SelectItem>
                {employees.map((e) => (
                  <SelectItem key={e.id} value={e.id} className="text-xs">
                    {e.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as any)}>
              <SelectTrigger className="w-44 h-8 text-xs rounded-xl bg-card">
                <SelectValue placeholder="Todos los métodos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">Todos los métodos</SelectItem>
                <SelectItem value="cash_session" className="text-xs">Apertura / Cierre Caja</SelectItem>
                <SelectItem value="face_kiosk" className="text-xs">Cámara Facial</SelectItem>
                <SelectItem value="manual" className="text-xs">Manual</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="rounded-2xl border border-border/60 bg-card overflow-hidden">
            {filteredRecords.length === 0 ? (
              <div className="py-14 text-center text-xs text-muted-foreground">
                No hay registros de asistencia en este período.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/30">
                    <TableRow>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Empleado</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Fecha</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Entrada</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Salida</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Duración</TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider">Método</TableHead>
                      <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider">Acción</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRecords.map((r) => {
                      const emp = employeeMap.get(r.profile_id);
                      const mins = getLiveDurationMinutes(r, nowMs);
                      const src = SOURCE_BADGES[r.source] || SOURCE_BADGES.manual;
                      return (
                        <TableRow key={r.id} className="hover:bg-muted/20">
                          <TableCell className="font-medium text-xs">
                            {emp?.full_name || 'Empleado'}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground capitalize">
                            {format(new Date(r.clock_in), "EEE dd MMM", { locale: es })}
                          </TableCell>
                          <TableCell className="text-xs font-mono">
                            {format(new Date(r.clock_in), 'hh:mm a')}
                          </TableCell>
                          <TableCell className="text-xs font-mono">
                            {r.clock_out ? (
                              format(new Date(r.clock_out), 'hh:mm a')
                            ) : (
                              <span className="text-emerald-500 font-semibold">En curso</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-bold tabular-nums">
                            {formatMinutesToHours(mins)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={cn('text-[10px]', src.className)}>
                              {src.label}
                              {r.source === 'face_kiosk' && r.confidence
                                ? ` · ${Math.round(Number(r.confidence) * 100)}%`
                                : ''}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              {!r.clock_out && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[11px] text-amber-500 hover:bg-amber-500/10"
                                  onClick={() =>
                                    manualPunch.mutate({ action: 'clock_out', recordId: r.id })
                                  }
                                >
                                  Cerrar
                                </Button>
                              )}
                              {!r.is_synthetic_cash_session && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                  title="Eliminar marcaje"
                                  onClick={() =>
                                    manualPunch.mutate({ action: 'delete', recordId: r.id })
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </TabsContent>

        {/* ── TAB 3: REGISTRO FACIAL ── */}
        <TabsContent value="faces" className="space-y-4 mt-0">
          <div className="rounded-2xl border border-border/60 bg-muted/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-foreground">Reconocimiento facial local en cámara</p>
              <p className="text-muted-foreground">
                Registra el rostro de cada empleado aquí o directamente desde el celular vinculado con el botón <strong>Conectar Cámara Móvil</strong>.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setKioskDialogOpen(true)}
              className="h-8 rounded-xl text-xs font-semibold gap-1.5 shrink-0"
            >
              <Smartphone className="h-3.5 w-3.5 text-emerald-500" />
              Usar cámara de celular
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredSummaries.map((s) => (
              <div
                key={s.employee.id}
                className="rounded-2xl border border-border/60 bg-card p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  {s.faceProfile?.avatar_preview ? (
                    <img
                      src={s.faceProfile.avatar_preview}
                      alt={s.employee.full_name}
                      className="h-12 w-12 rounded-2xl object-cover border-2 border-emerald-500/40 shrink-0"
                    />
                  ) : (
                    <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center text-muted-foreground shrink-0">
                      <User className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm truncate">{s.employee.full_name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {ROLE_LABELS[s.employee.role] || s.employee.role}
                    </p>
                    <div className="mt-1">
                      {s.faceProfile ? (
                        <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/25 text-[10px] gap-1">
                          <CheckCircle2 className="h-3 w-3" />
                          Rostro registrado
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-muted-foreground">
                          Pendiente de registro
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1 border-t border-border/40">
                  <Button
                    type="button"
                    size="sm"
                    variant={s.faceProfile ? 'outline' : 'default'}
                    onClick={() => setEnrollingEmployee(s.employee)}
                    className={cn(
                      'flex-1 h-8 text-xs rounded-xl gap-1.5',
                      !s.faceProfile && 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    )}
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {s.faceProfile ? 'Actualizar Rostro' : 'Registrar Rostro'}
                  </Button>
                  {s.faceProfile && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 rounded-xl text-muted-foreground hover:text-destructive"
                      title="Eliminar rostro"
                      onClick={() => deleteFaceMutation.mutate(s.employee.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* Dialog: Conectar Cámara Móvil (QR Kiosk) */}
      <AttendanceKioskDialog
        open={kioskDialogOpen}
        onOpenChange={setKioskDialogOpen}
        enrolledCount={kpis.enrolledCount}
        totalEmployees={employees.length}
      />

      {/* Dialog: Ponchar con Rostro directo desde este dispositivo */}
      <FacePunchScannerDialog
        open={facePunchOpen}
        onOpenChange={setFacePunchOpen}
        summaries={summaries}
        onPunch={async ({ action, profileId, recordId, confidence }) => {
          await manualPunch.mutateAsync({
            action,
            profileId,
            recordId,
            source: 'face_kiosk',
            confidence,
            notes:
              action === 'clock_in'
                ? 'Entrada marcada con reconocimiento facial'
                : 'Salida marcada con reconocimiento facial',
          });
        }}
      />

      {/* Dialog: Registro Facial desde cámara local */}
      {enrollingEmployee && (
        <FaceEnrollmentDialog
          open={Boolean(enrollingEmployee)}
          onOpenChange={(o) => !o && setEnrollingEmployee(null)}
          employeeName={enrollingEmployee.full_name}
          onSaveFace={async (descriptors, avatarPreview) => {
            await saveFaceMutation.mutateAsync({
              profileId: enrollingEmployee.id,
              descriptors,
              avatarPreview,
            });
          }}
        />
      )}

      {/* Dialog: Marcaje Manual */}
      <Dialog open={manualDialogOpen} onOpenChange={setManualDialogOpen}>
        <DialogContent className="max-w-sm rounded-2xl bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Marcaje Manual de Asistencia</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Registra una entrada o cierra el turno abierto de un empleado.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Empleado</Label>
              <Select value={manualEmployeeId} onValueChange={setManualEmployeeId}>
                <SelectTrigger className="h-9 text-xs rounded-xl">
                  <SelectValue placeholder="Seleccionar empleado" />
                </SelectTrigger>
                <SelectContent>
                  {summaries.map((s) => (
                    <SelectItem key={s.employee.id} value={s.employee.id} className="text-xs">
                      {s.employee.full_name} {s.openShift ? '(En turno → marcar Salida)' : '(Fuera → marcar Entrada)'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Nota (opcional)</Label>
              <Input
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                placeholder="Ej. Turno mañana, olvidó ponchar..."
                className="h-9 text-xs rounded-xl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setManualDialogOpen(false)} className="rounded-xl text-xs">
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleManualSubmit}
              disabled={!manualEmployeeId || manualPunch.isPending}
              className="rounded-xl text-xs bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              {summaries.find((s) => s.employee.id === manualEmployeeId)?.openShift
                ? 'Registrar Salida'
                : 'Registrar Entrada'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Attendance;
