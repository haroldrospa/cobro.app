import { useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useUserStore } from '@/hooks/useUserStore';
import { useToast } from '@/hooks/use-toast';
import { Employee } from '@/hooks/useEmployees';

export type AttendanceSource = 'cash_session' | 'face_kiosk' | 'manual';

export interface AttendanceRecord {
  id: string;
  store_id: string;
  profile_id: string;
  clock_in: string;
  clock_out: string | null;
  duration_minutes: number | null;
  source: AttendanceSource;
  cash_session_id: string | null;
  confidence: number | null;
  notes: string | null;
  is_synthetic_cash_session?: boolean; // Derived directly from cash_sessions if no attendance row linked
}

export interface EmployeeFaceProfile {
  id: string;
  store_id: string;
  profile_id: string;
  descriptors: number[][];
  avatar_preview: string | null;
  enrolled_at: string;
  updated_at: string;
}

export interface AttendanceKioskToken {
  id: string;
  store_id: string;
  token: string;
  device_name: string;
  is_active: boolean;
  last_seen_at: string | null;
  created_at: string;
}

export interface EmployeeAttendanceSummary {
  employee: Employee;
  totalMinutes: number;
  cashMinutes: number;
  kioskMinutes: number;
  manualMinutes: number;
  shiftsCount: number;
  daysWorked: number;
  openShift: AttendanceRecord | null;
  lastActivityAt: string | null;
  faceProfile: EmployeeFaceProfile | null;
}

export function formatMinutesToHours(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function getLiveDurationMinutes(record: AttendanceRecord, nowMs: number = Date.now()): number {
  if (record.clock_out) {
    if (typeof record.duration_minutes === 'number' && record.duration_minutes >= 0) {
      return record.duration_minutes;
    }
    const diff = (new Date(record.clock_out).getTime() - new Date(record.clock_in).getTime()) / 60000;
    return Math.max(0, Math.round(diff));
  }
  const diff = (nowMs - new Date(record.clock_in).getTime()) / 60000;
  return Math.max(0, Math.round(diff));
}

function isMissingTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

/**
 * Fetches attendance records merged with cash_sessions so hours worked
 * from opening/closing cash registers are ALWAYS accounted for (including history).
 */
export const useAttendanceRecords = (startIso: string, endIso: string) => {
  const { data: store } = useUserStore();
  const storeId = store?.id;
  const queryClient = useQueryClient();

  // Realtime sync so punches from the mobile camera kiosk appear instantly
  useEffect(() => {
    if (!storeId) return;
    const channel = supabase
      .channel(`attendance-live-${storeId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'employee_attendance',
          filter: `store_id=eq.${storeId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['employee-attendance', storeId] });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'employee_face_profiles',
          filter: `store_id=eq.${storeId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['employee-face-profiles', storeId] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [storeId, queryClient]);

  return useQuery({
    queryKey: ['employee-attendance', storeId, startIso, endIso],
    enabled: !!storeId,
    staleTime: 1000 * 15,
    queryFn: async () => {
      if (!storeId) {
        return { records: [] as AttendanceRecord[], migrationNeeded: false };
      }

      // 1. Fetch explicit attendance records + cash sessions in parallel (explicit columns only)
      const [attRes, cashRes] = await Promise.all([
        (supabase
          .from('employee_attendance' as any)
          .select('id, store_id, profile_id, clock_in, clock_out, duration_minutes, source, cash_session_id, confidence, notes')
          .eq('store_id', storeId)
          .gte('clock_in', startIso)
          .lte('clock_in', endIso)
          .order('clock_in', { ascending: false })
          .limit(500) as any),
        supabase
          .from('cash_sessions')
          .select('id, store_id, opened_by, opened_at, closed_at, status, notes')
          .eq('store_id', storeId)
          .gte('opened_at', startIso)
          .lte('opened_at', endIso)
          .order('opened_at', { ascending: false })
          .limit(500),
      ]);

      let migrationNeeded = false;
      let explicitRecords: AttendanceRecord[] = [];

      if (attRes.error) {
        if (isMissingTableError(attRes.error)) {
          migrationNeeded = true;
        } else {
          console.error('[Attendance] Error fetching employee_attendance:', attRes.error);
        }
      } else {
        explicitRecords = (attRes.data || []) as AttendanceRecord[];
      }

      // Also fetch any currently OPEN attendance records from before startIso (e.g., overnight shift)
      if (!migrationNeeded) {
        const { data: openOld } = await (supabase
          .from('employee_attendance' as any)
          .select('id, store_id, profile_id, clock_in, clock_out, duration_minutes, source, cash_session_id, confidence, notes')
          .eq('store_id', storeId)
          .is('clock_out', null)
          .lt('clock_in', startIso)
          .limit(50) as any);

        if (Array.isArray(openOld) && openOld.length > 0) {
          const existingIds = new Set(explicitRecords.map((r) => r.id));
          for (const row of openOld as AttendanceRecord[]) {
            if (!existingIds.has(row.id)) explicitRecords.push(row);
          }
        }
      }

      // Build set of linked cash_session_ids AND time intervals already covered by explicit attendance
      const linkedCashIds = new Set(
        explicitRecords.map((r) => r.cash_session_id).filter(Boolean)
      );

      const mergedRecords: AttendanceRecord[] = [...explicitRecords];

      if (!cashRes.error && Array.isArray(cashRes.data)) {
        for (const cs of cashRes.data) {
          if (!cs.opened_by || !cs.opened_at) continue;
          if (linkedCashIds.has(cs.id)) continue;

          // Avoid double-counting if this employee already has a face_kiosk/manual shift overlapping this cash session
          const csStart = new Date(cs.opened_at).getTime();
          const csEnd = cs.closed_at ? new Date(cs.closed_at).getTime() : Date.now();
          const overlapsExplicit = explicitRecords.some((r) => {
            if (r.profile_id !== cs.opened_by) return false;
            const rStart = new Date(r.clock_in).getTime();
            const rEnd = r.clock_out ? new Date(r.clock_out).getTime() : Date.now();
            // Overlap by at least 10 minutes or started within 30 min of each other
            return rStart <= csEnd && csStart <= rEnd;
          });

          if (overlapsExplicit) continue;

          const durationMin = cs.closed_at
            ? Math.max(0, Math.round((new Date(cs.closed_at).getTime() - csStart) / 60000))
            : null;

          mergedRecords.push({
            id: `cash-${cs.id}`,
            store_id: cs.store_id,
            profile_id: cs.opened_by,
            clock_in: cs.opened_at,
            clock_out: cs.status === 'closed' ? (cs.closed_at || cs.opened_at) : null,
            duration_minutes: durationMin,
            source: 'cash_session',
            cash_session_id: cs.id,
            confidence: null,
            notes: cs.status === 'closed' ? 'Turno medido por apertura y cierre de caja' : 'Turno activo (caja abierta)',
            is_synthetic_cash_session: true,
          });
        }
      }

      mergedRecords.sort(
        (a, b) => new Date(b.clock_in).getTime() - new Date(a.clock_in).getTime()
      );

      return { records: mergedRecords, migrationNeeded };
    },
  });
};

export const useEmployeeFaceProfiles = () => {
  const { data: store } = useUserStore();
  const storeId = store?.id;

  return useQuery({
    queryKey: ['employee-face-profiles', storeId],
    enabled: !!storeId,
    staleTime: 1000 * 60,
    queryFn: async () => {
      if (!storeId) return [] as EmployeeFaceProfile[];
      const { data, error } = await (supabase
        .from('employee_face_profiles' as any)
        .select('id, store_id, profile_id, descriptors, avatar_preview, enrolled_at, updated_at')
        .eq('store_id', storeId) as any);

      if (error) {
        if (isMissingTableError(error)) return [] as EmployeeFaceProfile[];
        console.error('[Attendance] Error fetching face profiles:', error);
        return [] as EmployeeFaceProfile[];
      }

      return (data || []) as EmployeeFaceProfile[];
    },
  });
};

export const useSaveFaceProfile = () => {
  const { data: store } = useUserStore();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async ({
      profileId,
      descriptors,
      avatarPreview,
    }: {
      profileId: string;
      descriptors: number[][];
      avatarPreview: string | null;
    }) => {
      if (!store?.id) throw new Error('No se encontró el comercio activo.');
      const { error } = await (supabase
        .from('employee_face_profiles' as any)
        .upsert(
          {
            store_id: store.id,
            profile_id: profileId,
            descriptors,
            avatar_preview: avatarPreview,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'profile_id' }
        ) as any);

      if (error) throw error;
      return true;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employee-face-profiles'] });
      toast({
        title: 'Rostro registrado',
        description: 'El empleado ya puede marcar entrada y salida con reconocimiento facial.',
      });
    },
    onError: (err: any) => {
      toast({
        title: 'Error al guardar rostro',
        description: err.message || 'Verifica que la migración de asistencia haya sido ejecutada en Supabase.',
        variant: 'destructive',
      });
    },
  });
};

export const useDeleteFaceProfile = () => {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (profileId: string) => {
      const { error } = await (supabase
        .from('employee_face_profiles' as any)
        .delete()
        .eq('profile_id', profileId) as any);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employee-face-profiles'] });
      toast({
        title: 'Rostro eliminado',
        description: 'Se eliminó el perfil facial del empleado.',
      });
    },
    onError: (err: any) => {
      toast({
        title: 'Error',
        description: err.message || 'No se pudo eliminar el perfil facial.',
        variant: 'destructive',
      });
    },
  });
};

function generateSecureToken(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const useAttendanceKioskToken = () => {
  const { data: store } = useUserStore();
  const storeId = store?.id;

  return useQuery({
    queryKey: ['attendance-kiosk-token', storeId],
    enabled: !!storeId,
    staleTime: 1000 * 60,
    queryFn: async () => {
      if (!storeId) return null;
      const { data, error } = await (supabase
        .from('attendance_kiosk_tokens' as any)
        .select('id, store_id, token, device_name, is_active, last_seen_at, created_at')
        .eq('store_id', storeId)
        .maybeSingle() as any);

      if (error) {
        if (isMissingTableError(error)) return null;
        throw error;
      }
      return (data as AttendanceKioskToken) || null;
    },
  });
};

export const useEnsureOrRotateKioskToken = () => {
  const { data: store } = useUserStore();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async ({ deviceName = 'Cámara de Asistencia', rotate = false }: { deviceName?: string; rotate?: boolean }) => {
      if (!store?.id) throw new Error('No se encontró el comercio activo.');

      if (!rotate) {
        const { data: existing } = await (supabase
          .from('attendance_kiosk_tokens' as any)
          .select('id, store_id, token, device_name, is_active, last_seen_at, created_at')
          .eq('store_id', store.id)
          .maybeSingle() as any);
        if (existing) {
          if (existing.device_name !== deviceName || !existing.is_active) {
            const { data: updated, error } = await (supabase
              .from('attendance_kiosk_tokens' as any)
              .update({ device_name: deviceName, is_active: true })
              .eq('id', existing.id)
              .select('id, store_id, token, device_name, is_active, last_seen_at, created_at')
              .single() as any);
            if (error) throw error;
            return updated as AttendanceKioskToken;
          }
          return existing as AttendanceKioskToken;
        }
      }

      const token = generateSecureToken();
      const { data, error } = await (supabase
        .from('attendance_kiosk_tokens' as any)
        .upsert(
          {
            store_id: store.id,
            token,
            device_name: deviceName,
            is_active: true,
          },
          { onConflict: 'store_id' }
        )
        .select('id, store_id, token, device_name, is_active, last_seen_at, created_at')
        .single() as any);

      if (error) throw error;
      return data as AttendanceKioskToken;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['attendance-kiosk-token'] });
      if (vars.rotate) {
        toast({
          title: 'Enlace regenerado',
          description: 'El código QR anterior fue revocado. Escanea el nuevo desde tu dispositivo.',
        });
      }
    },
    onError: (err: any) => {
      toast({
        title: 'Error generando enlace de cámara',
        description: err.message || 'Ejecuta primero el SQL del módulo de asistencia en Supabase.',
        variant: 'destructive',
      });
    },
  });
};

export const useManualAttendanceAction = () => {
  const { data: store } = useUserStore();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (params: {
      action: 'clock_in' | 'clock_out' | 'delete';
      profileId?: string;
      recordId?: string;
      notes?: string;
      customTime?: string;
      source?: AttendanceSource;
      confidence?: number;
    }) => {
      if (!store?.id) throw new Error('No se encontró el comercio activo.');

      if (params.action === 'clock_in') {
        if (!params.profileId) throw new Error('Selecciona un empleado.');
        const { error } = await (supabase
          .from('employee_attendance' as any)
          .insert({
            store_id: store.id,
            profile_id: params.profileId,
            clock_in: params.customTime || new Date().toISOString(),
            source: params.source || 'manual',
            confidence: params.confidence ?? null,
            notes: params.notes || 'Entrada registrada manualmente',
          }) as any);
        if (error) throw error;
        return { action: 'clock_in' as const };
      }

      if (params.action === 'clock_out') {
        if (!params.recordId) throw new Error('No se encontró el turno activo.');
        // If closing a synthetic cash-session shift, create an explicit closed record linked to it
        if (params.recordId.startsWith('cash-')) {
          const cashSessionId = params.recordId.replace('cash-', '');
          const { data: cs } = await supabase
            .from('cash_sessions')
            .select('opened_by, opened_at')
            .eq('id', cashSessionId)
            .maybeSingle();

          if (!cs) throw new Error('No se encontró la sesión de caja.');
          const { error } = await (supabase
            .from('employee_attendance' as any)
            .insert({
              store_id: store.id,
              profile_id: cs.opened_by,
              clock_in: cs.opened_at,
              clock_out: params.customTime || new Date().toISOString(),
              source: 'cash_session',
              cash_session_id: cashSessionId,
              notes: params.notes || 'Salida marcada manualmente',
            }) as any);
          if (error) throw error;
          return { action: 'clock_out' as const };
        }

        const { error } = await (supabase
          .from('employee_attendance' as any)
          .update({
            clock_out: params.customTime || new Date().toISOString(),
            ...(params.notes ? { notes: params.notes } : {}),
          })
          .eq('id', params.recordId) as any);
        if (error) throw error;
        return { action: 'clock_out' as const };
      }

      if (params.action === 'delete') {
        if (!params.recordId || params.recordId.startsWith('cash-')) {
          throw new Error('Los turnos históricos de caja no pueden eliminarse desde aquí.');
        }
        const { error } = await (supabase
          .from('employee_attendance' as any)
          .delete()
          .eq('id', params.recordId) as any);
        if (error) throw error;
        return { action: 'delete' as const };
      }

      return { action: params.action };
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['employee-attendance'] });
      const label =
        res.action === 'clock_in'
          ? 'Entrada registrada'
          : res.action === 'clock_out'
          ? 'Salida registrada'
          : 'Registro eliminado';
      toast({ title: label });
    },
    onError: (err: any) => {
      toast({
        title: 'Error en asistencia',
        description: err.message || 'No se pudo guardar el marcaje.',
        variant: 'destructive',
      });
    },
  });
};

export function buildEmployeeAttendanceSummaries(
  employees: Employee[],
  records: AttendanceRecord[],
  faceProfiles: EmployeeFaceProfile[],
  nowMs: number = Date.now()
): EmployeeAttendanceSummary[] {
  const faceMap = new Map<string, EmployeeFaceProfile>();
  for (const fp of faceProfiles) {
    faceMap.set(fp.profile_id, fp);
  }

  const recordsByProfile = new Map<string, AttendanceRecord[]>();
  for (const rec of records) {
    const list = recordsByProfile.get(rec.profile_id) || [];
    list.push(rec);
    recordsByProfile.set(rec.profile_id, list);
  }

  return employees.map((emp) => {
    const empRecords = recordsByProfile.get(emp.id) || [];
    let totalMinutes = 0;
    let cashMinutes = 0;
    let kioskMinutes = 0;
    let manualMinutes = 0;
    let openShift: AttendanceRecord | null = null;
    let lastActivityAt: string | null = null;
    const uniqueDays = new Set<string>();

    for (const r of empRecords) {
      const mins = getLiveDurationMinutes(r, nowMs);
      totalMinutes += mins;
      if (r.source === 'cash_session') cashMinutes += mins;
      else if (r.source === 'face_kiosk') kioskMinutes += mins;
      else manualMinutes += mins;

      const dayKey = new Date(r.clock_in).toISOString().slice(0, 10);
      uniqueDays.add(dayKey);

      if (!r.clock_out && !openShift) {
        openShift = r;
      }

      const eventTs = r.clock_out || r.clock_in;
      if (!lastActivityAt || new Date(eventTs).getTime() > new Date(lastActivityAt).getTime()) {
        lastActivityAt = eventTs;
      }
    }

    return {
      employee: emp,
      totalMinutes,
      cashMinutes,
      kioskMinutes,
      manualMinutes,
      shiftsCount: empRecords.length,
      daysWorked: uniqueDays.size,
      openShift,
      lastActivityAt,
      faceProfile: faceMap.get(emp.id) || null,
    };
  });
}
