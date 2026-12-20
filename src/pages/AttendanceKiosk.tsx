import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Camera,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  RefreshCw,
  ScanFace,
  SwitchCamera,
  UserPlus,
  AlertCircle,
  Loader2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import {
  ensureFaceModelsLoaded,
  detectFacePoseFast,
  detectSingleFaceDescriptor,
  matchFaceDescriptor,
  EnrolledFaceCandidate,
} from '@/services/faceRecognitionService';
import { FaceEnrollmentDialog } from '@/components/attendance/FaceEnrollmentDialog';
import { formatMinutesToHours } from '@/hooks/useAttendance';
import { cn } from '@/lib/utils';

interface KioskEmployee {
  id: string;
  full_name: string;
  role: string;
  has_face: boolean;
  descriptors: number[][] | null;
  avatar_preview: string | null;
  open_attendance_id: string | null;
  open_clock_in: string | null;
}

interface KioskLog {
  id: string;
  profile_id: string;
  employee_name: string;
  clock_in: string;
  clock_out: string | null;
  duration_minutes: number | null;
  source: string;
}

interface PunchFeedback {
  type: 'clock_in' | 'clock_out' | 'info' | 'error';
  employeeName: string;
  message: string;
  subtext?: string;
  avatar?: string | null;
}

function playFeedbackTone(kind: 'in' | 'out' | 'warn') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'in') {
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.11);
    } else if (kind === 'out') {
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(587, ctx.currentTime + 0.12);
    } else {
      osc.frequency.setValueAtTime(340, ctx.currentTime);
    }

    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // ignore audio block
  }
}

const AttendanceKiosk: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isScanningRef = useRef(false);
  const localCooldownRef = useRef<Map<string, number>>(new Map());

  const [storeName, setStoreName] = useState('Kiosko de Asistencia');
  const [deviceName, setDeviceName] = useState('Cámara Móvil');
  const [employees, setEmployees] = useState<KioskEmployee[]>([]);
  const [recentLogs, setRecentLogs] = useState<KioskLog[]>([]);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(true);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [punchMode, setPunchMode] = useState<'auto' | 'clock_in' | 'clock_out'>('auto');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('Cargando cámara y modelos de IA...');
  const [faceInFrame, setFaceInFrame] = useState(false);
  const [ringProgress, setRingProgress] = useState(0); // 0..60 lit radial ticks
  const [lowLightWarn, setLowLightWarn] = useState(false);
  const [feedback, setFeedback] = useState<PunchFeedback | null>(null);
  const [clockText, setClockText] = useState(() => format(new Date(), 'hh:mm:ss a'));

  // Enrollment directly from mobile kiosk
  const [showEnrollPicker, setShowEnrollPicker] = useState(false);
  const [enrollingEmp, setEnrollingEmp] = useState<KioskEmployee | null>(null);

  // Live digital clock
  useEffect(() => {
    const id = setInterval(() => {
      setClockText(format(new Date(), 'hh:mm:ss a'));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const fetchBundle = useCallback(async () => {
    if (!token) {
      setBundleError('Falta el token de vinculación en el enlace. Escanea el código QR desde Asistencia.');
      setLoadingBundle(false);
      return;
    }

    try {
      const { data, error } = await (supabase.rpc('get_kiosk_attendance_bundle' as any, {
        p_token: token,
      }) as any);

      if (error) throw error;
      if (data?.error) {
        setBundleError(data.error);
        return;
      }

      setBundleError(null);
      setStoreName(data.store_name || 'Mi Comercio');
      setDeviceName(data.device_name || 'Cámara Móvil');
      setEmployees(Array.isArray(data.employees) ? data.employees : []);
      setRecentLogs(Array.isArray(data.recent_logs) ? data.recent_logs : []);
    } catch (err: any) {
      console.error('[AttendanceKiosk] Bundle error:', err);
      setBundleError(err?.message || 'No se pudo conectar con el servidor de asistencia.');
    } finally {
      setLoadingBundle(false);
    }
  }, [token]);

  useEffect(() => {
    fetchBundle();
    // Refresh employee list & statuses every 25s
    const interval = setInterval(fetchBundle, 25000);
    return () => clearInterval(interval);
  }, [fetchBundle]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(async (mode: 'user' | 'environment') => {
    setCameraError(null);
    setCameraReady(false);
    stopCamera();

    try {
      setStatusMessage('Activando cámara e IA facial...');
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Tu navegador no permite acceso a la cámara. Abre este enlace en Safari o Chrome con HTTPS.');
      }

      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: mode,
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        }),
        ensureFaceModelsLoaded((msg) => setStatusMessage(msg)),
      ]);

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setCameraReady(true);
      setStatusMessage('Mira a la cámara para marcar Entrada o Salida');
    } catch (err: any) {
      console.error('[AttendanceKiosk] Camera error:', err);
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Permiso de cámara bloqueado. Habilita la cámara para este sitio y recarga.'
          : err?.message || 'No se pudo iniciar la cámara.'
      );
      stopCamera();
    }
  }, [stopCamera]);

  // Pause main camera while enrolling an employee face so both dialogs don't fight over the camera
  useEffect(() => {
    if (bundleError || loadingBundle || enrollingEmp) {
      stopCamera();
      return;
    }
    startCamera(facingMode);
    return () => stopCamera();
  }, [bundleError, loadingBundle, enrollingEmp, facingMode, startCamera, stopCamera]);

  // Continuous 2-stage fast recognition loop (Stage 1: ~15ms pose check, Stage 2: 128-D match only when aligned)
  useEffect(() => {
    if (!cameraReady || bundleError || enrollingEmp) return;

    let cancelled = false;
    const enrolledCandidates: EnrolledFaceCandidate[] = employees
      .filter((e) => e.has_face && e.descriptors)
      .map((e) => ({
        id: e.id,
        full_name: e.full_name,
        descriptors: e.descriptors,
      }));

    const scanLoop = async () => {
      let pendingId: string | null = null;
      let pendingHits = 0;
      let pendingAt = 0;

      while (!cancelled) {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || isScanningRef.current) {
          await new Promise((r) => setTimeout(r, 100));
          continue;
        }

        if (enrolledCandidates.length === 0) {
          setFaceInFrame(false);
          setRingProgress(0);
          setStatusMessage('Sin rostros registrados aún. Toca "Registrar Rostro" arriba.');
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }

        isScanningRef.current = true;
        try {
          // Stage 1: Fast face presence, alignment & low-light check (~20ms)
          const pose = await detectFacePoseFast(video);
          if (cancelled) break;

          if (!pose) {
            pendingId = null;
            pendingHits = 0;
            setFaceInFrame(false);
            setRingProgress(0);
            setLowLightWarn(false);
            setStatusMessage('Mira a la cámara para marcar Entrada o Salida');
            isScanningRef.current = false;
            await new Promise((r) => setTimeout(r, 140));
            continue;
          }

          setFaceInFrame(true);
          setLowLightWarn(pose.isLowLight);

          if (!pose.isAligned && pose.guidance) {
            setRingProgress(14);
            setStatusMessage(pose.guidance);
            isScanningRef.current = false;
            await new Promise((r) => setTimeout(r, 120));
            continue;
          }

          // Stage 2: Extract high-precision 128-D descriptor for aligned face
          setRingProgress(34);
          const detected = await detectSingleFaceDescriptor(video);
          if (cancelled) break;

          if (!detected) {
            isScanningRef.current = false;
            await new Promise((r) => setTimeout(r, 110));
            continue;
          }

          const match = matchFaceDescriptor(detected.descriptor, enrolledCandidates, 0.54);
          if (!match) {
            pendingId = null;
            pendingHits = 0;
            setRingProgress(16);
            setStatusMessage('Rostro no reconocido. Si eres nuevo, regístrate arriba.');
            isScanningRef.current = false;
            await new Promise((r) => setTimeout(r, 280));
            continue;
          }

          // Confirm immediately on ultra-certain match (<= 0.44) or after 2 consecutive frames (<= 0.54)
          const now = Date.now();
          if (match.isInstantCertain) {
            pendingId = match.employeeId;
            pendingHits = 2;
          } else if (pendingId === match.employeeId && now - pendingAt < 1600) {
            pendingHits += 1;
          } else {
            pendingId = match.employeeId;
            pendingHits = 1;
          }
          pendingAt = now;

          if (pendingHits < 2) {
            setRingProgress(48);
            setStatusMessage(`Confirmando: ${match.employeeName}...`);
            isScanningRef.current = false;
            await new Promise((r) => setTimeout(r, 80));
            continue;
          }

          pendingId = null;
          pendingHits = 0;

          // Protección anti-doble ponche de 10 minutos (600,000 ms) verificando también el estado real del empleado
          const COOLDOWN_MS = 10 * 60 * 1000;
          const matchedEmp = employees.find((e) => e.id === match.employeeId);
          const lastLocal = localCooldownRef.current.get(match.employeeId) || 0;
          const lastServerLog = recentLogs.find((l) => l.profile_id === match.employeeId);
          const lastServerMs = lastServerLog
            ? new Date(lastServerLog.clock_out || lastServerLog.clock_in).getTime()
            : matchedEmp?.open_clock_in
            ? new Date(matchedEmp.open_clock_in).getTime()
            : 0;
          const lastEventMs = Math.max(lastLocal, lastServerMs);

          if (lastEventMs > 0 && now - lastEventMs < COOLDOWN_MS) {
            const minsLeft = Math.max(1, Math.ceil((COOLDOWN_MS - (now - lastEventMs)) / 60000));
            const lastTimeStr = format(new Date(lastEventMs), 'hh:mm a');
            if (soundEnabled) playFeedbackTone('warn');
            setRingProgress(60);
            setFeedback({
              type: 'info',
              employeeName: match.employeeName,
              message: 'YA PONCHASTE',
              subtext: `Último marcaje a las ${lastTimeStr} · Espera ${minsLeft} min para volver a marcar`,
              avatar: matchedEmp?.avatar_preview,
            });
            await new Promise((r) => setTimeout(r, 3200));
            if (!cancelled) {
              setFeedback(null);
              setRingProgress(0);
              setStatusMessage('Mira a la cámara para marcar Entrada o Salida');
            }
            isScanningRef.current = false;
            continue;
          }

          setRingProgress(60);
          setStatusMessage(`Reconocido: ${match.employeeName}...`);

          const { data: res, error } = await (supabase.rpc('kiosk_punch_attendance' as any, {
            p_token: token,
            p_profile_id: match.employeeId,
            p_confidence: match.confidence,
            p_mode: punchMode,
          }) as any);

          if (cancelled) break;

          if (error || res?.error) {
            if (soundEnabled) playFeedbackTone('warn');
            setFeedback({
              type: 'error',
              employeeName: match.employeeName,
              message: res?.error || error?.message || 'Error al registrar marcaje',
              avatar: matchedEmp?.avatar_preview,
            });
          } else if (res?.cooldown || res?.already_in || res?.not_clocked_in) {
            if (soundEnabled) playFeedbackTone('warn');
            setFeedback({
              type: 'info',
              employeeName: res.employee_name || match.employeeName,
              message: res.message || 'Marcaje reciente detectado',
              avatar: matchedEmp?.avatar_preview,
            });
          } else if (res?.action === 'clock_in') {
            localCooldownRef.current.set(match.employeeId, Date.now());
            if (soundEnabled) playFeedbackTone('in');
            navigator.vibrate?.([20, 40, 60]);
            setFeedback({
              type: 'clock_in',
              employeeName: res.employee_name,
              message: 'ENTRADA REGISTRADA',
              subtext: `Bienvenido/a · ${format(new Date(res.clock_in), 'hh:mm a')}`,
              avatar: matchedEmp?.avatar_preview,
            });
            fetchBundle();
          } else if (res?.action === 'clock_out') {
            localCooldownRef.current.set(match.employeeId, Date.now());
            if (soundEnabled) playFeedbackTone('out');
            navigator.vibrate?.([20, 40, 60]);
            setFeedback({
              type: 'clock_out',
              employeeName: res.employee_name,
              message: 'SALIDA REGISTRADA',
              subtext: `Turno: ${formatMinutesToHours(res.duration_minutes || 0)} · ${format(new Date(res.clock_out), 'hh:mm a')}`,
              avatar: matchedEmp?.avatar_preview,
            });
            fetchBundle();
          }

          await new Promise((r) => setTimeout(r, 3400));
          if (!cancelled) {
            setFeedback(null);
            setRingProgress(0);
            setStatusMessage('Mira a la cámara para marcar Entrada o Salida');
          }
        } catch (err) {
          console.warn('[AttendanceKiosk] Scan frame error:', err);
          await new Promise((r) => setTimeout(r, 250));
        } finally {
          isScanningRef.current = false;
        }
      }
    };

    scanLoop();
    return () => {
      cancelled = true;
    };
  }, [cameraReady, bundleError, enrollingEmp, employees, recentLogs, token, punchMode, soundEnabled, fetchBundle]);

  const enrolledCount = employees.filter((e) => e.has_face).length;

  return (
    <div className="min-h-[100dvh] w-full bg-zinc-950 text-zinc-100 flex flex-col overflow-hidden">
      {/* Top Bar */}
      <header className="px-4 py-3 border-b border-zinc-800/80 bg-zinc-900/80 backdrop-blur flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
            <ScanFace className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold truncate leading-tight">{storeName}</h1>
            <p className="text-[11px] text-zinc-400 truncate">
              {deviceName} · {enrolledCount}/{employees.length} rostros activos
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right hidden sm:block">
            <p className="text-sm font-mono font-bold text-emerald-400 tabular-nums leading-none">
              {clockText}
            </p>
            <p className="text-[10px] text-zinc-400 capitalize mt-0.5">
              {format(new Date(), "EEEE d 'de' MMMM", { locale: es })}
            </p>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => setSoundEnabled((s) => !s)}
            className="h-8 w-8 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800"
            title={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowEnrollPicker(true)}
            disabled={Boolean(bundleError) || employees.length === 0}
            className="h-8 px-2.5 rounded-lg bg-zinc-900 border-zinc-700 text-zinc-100 hover:bg-zinc-800 text-xs gap-1.5"
          >
            <UserPlus className="h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden xs:inline">Registrar Rostro</span>
          </Button>
        </div>
      </header>

      {/* Main Layout */}
      {loadingBundle ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
          <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
          <p className="text-sm text-zinc-400">Conectando con tu comercio...</p>
        </div>
      ) : bundleError ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center max-w-md mx-auto">
          <div className="h-14 w-14 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
            <AlertCircle className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold">Dispositivo no vinculado</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">{bundleError}</p>
          </div>
          <Button
            onClick={() => {
              setLoadingBundle(true);
              fetchBundle();
            }}
            className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl gap-2"
          >
            <RefreshCw className="h-4 w-4" />
            Reintentar conexión
          </Button>
        </div>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Left/Main: Live Camera Viewfinder */}
          <div className="flex-1 flex flex-col p-3 sm:p-4 gap-3 min-h-0">
            {/* Mode selector pills */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex bg-zinc-900 border border-zinc-800 p-1 rounded-xl gap-1">
                {(
                  [
                    { id: 'auto', label: 'Automático' },
                    { id: 'clock_in', label: 'Solo Entrada' },
                    { id: 'clock_out', label: 'Solo Salida' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPunchMode(m.id)}
                    className={cn(
                      'px-3 py-1 rounded-lg text-xs font-semibold transition-colors',
                      punchMode === m.id
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-zinc-400 hover:text-zinc-100'
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="sm:hidden text-xs font-mono font-bold text-emerald-400 tabular-nums">
                {clockText}
              </div>
            </div>

            {/* Camera container */}
            <div className="relative flex-1 min-h-[280px] rounded-3xl overflow-hidden bg-zinc-900 border border-zinc-800 flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={cn(
                  'w-full h-full object-cover',
                  facingMode === 'user' && '-scale-x-100'
                )}
              />

              {/* Apple Face ID 60-tick circular radial target ring */}
              {cameraReady && !cameraError && !feedback && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div
                    className={cn(
                      'relative w-60 h-60 sm:w-72 sm:h-72 flex items-center justify-center transition-transform duration-300',
                      faceInFrame ? 'scale-105' : 'scale-100'
                    )}
                  >
                    <svg viewBox="0 0 280 280" className="w-full h-full">
                      {Array.from({ length: 60 }).map((_, i) => {
                        const rad = (((i * 360) / 60 - 90) * Math.PI) / 180;
                        const isLit = i < ringProgress;
                        const innerR = isLit ? 118 : 122;
                        const outerR = isLit ? 135 : 132;
                        return (
                          <line
                            key={i}
                            x1={140 + innerR * Math.cos(rad)}
                            y1={140 + innerR * Math.sin(rad)}
                            x2={140 + outerR * Math.cos(rad)}
                            y2={140 + outerR * Math.sin(rad)}
                            stroke={
                              isLit
                                ? '#10b981'
                                : faceInFrame
                                ? 'rgba(52,211,153,0.45)'
                                : 'rgba(255,255,255,0.28)'
                            }
                            strokeWidth={isLit ? 3.2 : 2}
                            strokeLinecap="round"
                            style={{ transition: 'stroke 140ms ease, stroke-width 140ms ease' }}
                          />
                        );
                      })}
                    </svg>
                  </div>
                </div>
              )}

              {/* Switch camera button */}
              {!cameraError && (
                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
                  className="absolute top-3 right-3 h-10 w-10 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15"
                  title="Cambiar cámara frontal/trasera"
                >
                  <SwitchCamera className="h-5 w-5" />
                </Button>
              )}

              {/* Bottom live status pill */}
              {!feedback && !cameraError && (
                <div className="absolute bottom-4 inset-x-4 flex flex-col items-center gap-1.5">
                  {lowLightWarn && (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-300 text-[11px] font-medium backdrop-blur">
                      Poca luz detectada · Compensación automática activa
                    </span>
                  )}
                  <div className="px-4 py-2 rounded-full bg-black/70 backdrop-blur border border-white/10 text-xs sm:text-sm font-medium text-zinc-100 flex items-center gap-2 shadow-lg">
                    {!cameraReady ? (
                      <Loader2 className="h-4 w-4 animate-spin text-emerald-400 shrink-0" />
                    ) : (
                      <Camera className={cn('h-4 w-4 shrink-0', faceInFrame ? 'text-emerald-400' : 'text-zinc-400')} />
                    )}
                    <span className="truncate">{statusMessage}</span>
                  </div>
                </div>
              )}

              {/* Camera error overlay */}
              {cameraError && (
                <div className="absolute inset-0 bg-zinc-950/90 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <AlertCircle className="h-9 w-9 text-red-400" />
                  <p className="text-sm text-zinc-200 max-w-sm">{cameraError}</p>
                  <Button
                    onClick={() => startCamera(facingMode)}
                    variant="outline"
                    className="rounded-xl gap-2 text-xs"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Reintentar cámara
                  </Button>
                </div>
              )}

              {/* Punch Result Overlay */}
              {feedback && (
                <div
                  className={cn(
                    'absolute inset-0 backdrop-blur-md flex flex-col items-center justify-center gap-4 p-6 text-center animate-in fade-in zoom-in-95 duration-200',
                    feedback.type === 'clock_in' && 'bg-emerald-950/85',
                    feedback.type === 'clock_out' && 'bg-blue-950/85',
                    feedback.type === 'info' && 'bg-amber-950/85',
                    feedback.type === 'error' && 'bg-red-950/85'
                  )}
                >
                  {feedback.avatar ? (
                    <img
                      src={feedback.avatar}
                      alt={feedback.employeeName}
                      className="h-24 w-24 rounded-full object-cover border-4 border-white/80 shadow-xl"
                    />
                  ) : (
                    <div className="h-20 w-20 rounded-full bg-white/15 flex items-center justify-center">
                      {feedback.type === 'clock_in' ? (
                        <LogIn className="h-10 w-10 text-emerald-300" />
                      ) : feedback.type === 'clock_out' ? (
                        <LogOut className="h-10 w-10 text-blue-300" />
                      ) : (
                        <CheckCircle2 className="h-10 w-10 text-amber-300" />
                      )}
                    </div>
                  )}

                  <div className="space-y-1">
                    <Badge
                      className={cn(
                        'text-xs font-bold px-3 py-1 border-0',
                        feedback.type === 'clock_in' && 'bg-emerald-500 text-zinc-950',
                        feedback.type === 'clock_out' && 'bg-blue-500 text-white',
                        feedback.type === 'info' && 'bg-amber-500 text-zinc-950',
                        feedback.type === 'error' && 'bg-red-500 text-white'
                      )}
                    >
                      {feedback.message}
                    </Badge>
                    <h2 className="text-2xl sm:text-3xl font-black text-white pt-1">
                      {feedback.employeeName}
                    </h2>
                    {feedback.subtext && (
                      <p className="text-sm text-zinc-200 font-medium">{feedback.subtext}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right/Bottom: Today's Activity Feed */}
          <aside className="lg:w-80 border-t lg:border-t-0 lg:border-l border-zinc-800/80 bg-zinc-900/50 p-3 sm:p-4 flex flex-col gap-3 max-h-56 lg:max-h-none overflow-hidden">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-emerald-400" />
                Marcajes de Hoy
              </h2>
              <span className="text-[11px] text-zinc-500">
                {employees.filter((e) => Boolean(e.open_attendance_id)).length} en turno
              </span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {recentLogs.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-6">
                  Aún no hay marcajes hoy.
                </p>
              ) : (
                recentLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-100 truncate">{log.employee_name}</p>
                      <p className="text-[10px] text-zinc-400 font-mono">
                        {format(new Date(log.clock_in), 'hh:mm a')}
                        {log.clock_out ? ` → ${format(new Date(log.clock_out), 'hh:mm a')}` : ' · En turno'}
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        'text-[10px] shrink-0',
                        log.clock_out
                          ? 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                          : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      )}
                    >
                      {log.clock_out
                        ? formatMinutesToHours(log.duration_minutes || 0)
                        : 'Entrada'}
                    </Badge>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Picker Dialog: Enroll an employee's face directly from this connected phone */}
      <Dialog open={showEnrollPicker} onOpenChange={setShowEnrollPicker}>
        <DialogContent className="max-w-sm bg-zinc-900 border-zinc-800 text-zinc-100 rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Registrar Rostro desde este Móvil</DialogTitle>
            <DialogDescription className="text-xs text-zinc-400">
              Selecciona al empleado que está frente a la cámara para registrar su perfil facial.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 max-h-72 overflow-y-auto py-1">
            {employees.map((emp) => (
              <button
                key={emp.id}
                type="button"
                onClick={() => {
                  setShowEnrollPicker(false);
                  setEnrollingEmp(emp);
                }}
                className="w-full p-2.5 rounded-xl bg-zinc-950/60 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-between gap-2 text-left transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-100 truncate">{emp.full_name}</p>
                  <p className="text-[10px] text-zinc-400">
                    {emp.has_face ? 'Rostro registrado (toca para actualizar)' : 'Sin rostro registrado'}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px] shrink-0',
                    emp.has_face
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : 'text-zinc-400 border-zinc-700'
                  )}
                >
                  {emp.has_face ? 'Activo' : 'Registrar'}
                </Badge>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Face enrollment modal invoked from mobile kiosk */}
      {enrollingEmp && (
        <FaceEnrollmentDialog
          open={Boolean(enrollingEmp)}
          onOpenChange={(o) => !o && setEnrollingEmp(null)}
          employeeName={enrollingEmp.full_name}
          onSaveFace={async (descriptors, avatarPreview) => {
            const { data, error } = await (supabase.rpc('kiosk_enroll_face' as any, {
              p_token: token,
              p_profile_id: enrollingEmp.id,
              p_descriptors: descriptors,
              p_avatar_preview: avatarPreview,
            }) as any);
            if (error || data?.error) {
              throw new Error(data?.error || error?.message || 'Error guardando rostro');
            }
            await fetchBundle();
          }}
        />
      )}
    </div>
  );
};

export default AttendanceKiosk;
