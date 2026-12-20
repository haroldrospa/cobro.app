import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  RefreshCw,
  AlertCircle,
  SwitchCamera,
  X,
  LogIn,
  LogOut,
  Sun,
  ScanFace,
  Undo2,
} from 'lucide-react';
import { format } from 'date-fns';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  ensureFaceModelsLoaded,
  detectFacePoseFast,
  detectSingleFaceDescriptor,
  matchFaceDescriptor,
  EnrolledFaceCandidate,
} from '@/services/faceRecognitionService';
import {
  EmployeeAttendanceSummary,
  formatMinutesToHours,
  getLiveDurationMinutes,
} from '@/hooks/useAttendance';
import { cn } from '@/lib/utils';

interface FacePunchScannerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  summaries: EmployeeAttendanceSummary[];
  onPunch: (params: {
    action: 'clock_in' | 'clock_out';
    profileId: string;
    recordId?: string;
    confidence: number;
  }) => Promise<void>;
  onUndoLastPunch?: (recordId: string) => Promise<void>;
}

type PunchPhase = 'loading' | 'scanning' | 'confirming' | 'result' | 'error';

interface PunchResultState {
  action: 'clock_in' | 'clock_out' | 'info';
  employeeName: string;
  avatar: string | null;
  subtitle: string;
  confidencePct?: number;
}

const TICK_COUNT = 60;

function playPunchChime(kind: 'in' | 'out' | 'warn') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'in') {
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.09);
    } else if (kind === 'out') {
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(587.33, ctx.currentTime + 0.1);
    } else {
      osc.frequency.setValueAtTime(340, ctx.currentTime);
    }

    gain.gain.setValueAtTime(0.11, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
  } catch {
    // ignore audio block
  }
}

export const FacePunchScannerDialog: React.FC<FacePunchScannerDialogProps> = ({
  open,
  onOpenChange,
  summaries,
  onPunch,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runIdRef = useRef(0);
  const cooldownRef = useRef<Map<string, number>>(new Map());
  const summariesRef = useRef(summaries);
  summariesRef.current = summaries;

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [punchMode, setPunchMode] = useState<'auto' | 'clock_in' | 'clock_out'>('auto');
  const punchModeRef = useRef(punchMode);
  punchModeRef.current = punchMode;

  const [phase, setPhase] = useState<PunchPhase>('loading');
  const [headline, setHeadline] = useState('Iniciando cámara...');
  const [subline, setSubline] = useState('Preparando reconocimiento facial');
  const [lowLightWarn, setLowLightWarn] = useState(false);
  const [litCount, setLitCount] = useState(0);
  const [result, setResult] = useState<PunchResultState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const enrolledCount = useMemo(
    () => summaries.filter((s) => Boolean(s.faceProfile?.descriptors?.length)).length,
    [summaries]
  );

  const stopCamera = useCallback(() => {
    runIdRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startScanner = useCallback(
    async (mode: 'user' | 'environment') => {
      stopCamera();
      const myRun = ++runIdRef.current;
      const isCancelled = () => runIdRef.current !== myRun;

      setErrorMsg(null);
      setResult(null);
      setPhase('loading');
      setLitCount(0);
      setLowLightWarn(false);
      setHeadline('Activando Face ID');
      setSubline('Iniciando cámara y motor de precisión...');

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Este navegador no permite acceso a la cámara. Usa Safari o Chrome en HTTPS.');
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
          ensureFaceModelsLoaded((msg) => {
            if (!isCancelled()) setSubline(msg);
          }),
        ]);

        if (isCancelled()) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        if (isCancelled()) return;

        setPhase('scanning');
        setHeadline('Mira a la cámara para ponchar');
        setSubline('Reconocimiento automático de Entrada y Salida');

        // Temporal voting state for rock-solid accuracy (zero false positives)
        let pendingId: string | null = null;
        let pendingHits = 0;
        let pendingAt = 0;

        while (!isCancelled()) {
          const video = videoRef.current;
          if (!video || video.readyState < 2) {
            await new Promise((r) => setTimeout(r, 80));
            continue;
          }

          const currentSummaries = summariesRef.current;
          const candidates: EnrolledFaceCandidate[] = currentSummaries
            .filter((s) => Boolean(s.faceProfile?.descriptors?.length))
            .map((s) => ({
              id: s.employee.id,
              full_name: s.employee.full_name,
              descriptors: s.faceProfile!.descriptors,
            }));

          if (candidates.length === 0) {
            setLitCount(0);
            setHeadline('Sin rostros registrados');
            setSubline('Primero registra el rostro de al menos un empleado en la pestaña Registro Facial.');
            await new Promise((r) => setTimeout(r, 500));
            continue;
          }

          // Stage 1: Fast pose & lighting check (~20ms)
          const pose = await detectFacePoseFast(video);
          if (isCancelled()) return;

          if (!pose) {
            pendingId = null;
            pendingHits = 0;
            setLitCount(0);
            setLowLightWarn(false);
            setPhase('scanning');
            setHeadline('Mira a la cámara para ponchar');
            setSubline('Coloca tu rostro dentro del círculo');
            await new Promise((r) => setTimeout(r, 130));
            continue;
          }

          setLowLightWarn(pose.isLowLight);

          if (!pose.isAligned && pose.guidance) {
            setLitCount(12);
            setHeadline(pose.guidance);
            setSubline(pose.isLowLight ? 'Poca luz detectada · Acércate a una fuente de luz' : 'Alinea tu rostro en el centro');
            await new Promise((r) => setTimeout(r, 110));
            continue;
          }

          // Face aligned -> sweep ring while running precision 128-D recognition
          setLitCount(32);
          const extracted = await detectSingleFaceDescriptor(video);
          if (isCancelled()) return;

          if (!extracted) {
            await new Promise((r) => setTimeout(r, 100));
            continue;
          }

          const match = matchFaceDescriptor(extracted.descriptor, candidates, 0.54);
          if (!match) {
            pendingId = null;
            pendingHits = 0;
            setLitCount(15);
            setHeadline('Rostro no reconocido');
            setSubline('Asegúrate de tener buena luz o registra este rostro primero');
            await new Promise((r) => setTimeout(r, 260));
            continue;
          }

          // Confirm either immediately (distance <= 0.44) or on 2 consecutive matching frames within 1.5s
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
            setPhase('confirming');
            setLitCount(48);
            setHeadline(match.employeeName);
            setSubline('Confirmando identidad...');
            await new Promise((r) => setTimeout(r, 80));
            continue;
          }

          // Reset voting before punching
          pendingId = null;
          pendingHits = 0;

          // Check 30s local anti-double-punch cooldown
          const lastPunchAt = cooldownRef.current.get(match.employeeId) || 0;
          const empSummary = currentSummaries.find((s) => s.employee.id === match.employeeId);
          if (now - lastPunchAt < 30000) {
            const secs = Math.ceil((30000 - (now - lastPunchAt)) / 1000);
            playPunchChime('warn');
            setLitCount(TICK_COUNT);
            setPhase('result');
            setResult({
              action: 'info',
              employeeName: match.employeeName,
              avatar: empSummary?.faceProfile?.avatar_preview || null,
              subtitle: `Ya ponchó hace unos segundos (espera ${secs}s)`,
            });
            await new Promise((r) => setTimeout(r, 2200));
            if (isCancelled()) return;
            setResult(null);
            setPhase('scanning');
            setLitCount(0);
            continue;
          }

          const modeNow = punchModeRef.current;
          const openShift = empSummary?.openShift || null;

          if (openShift && modeNow === 'clock_in') {
            playPunchChime('warn');
            setLitCount(TICK_COUNT);
            setPhase('result');
            setResult({
              action: 'info',
              employeeName: match.employeeName,
              avatar: empSummary?.faceProfile?.avatar_preview || null,
              subtitle: `Ya tiene una entrada abierta desde las ${format(new Date(openShift.clock_in), 'hh:mm a')}`,
            });
            await new Promise((r) => setTimeout(r, 2400));
            if (isCancelled()) return;
            setResult(null);
            setPhase('scanning');
            setLitCount(0);
            continue;
          }

          if (!openShift && modeNow === 'clock_out') {
            playPunchChime('warn');
            setLitCount(TICK_COUNT);
            setPhase('result');
            setResult({
              action: 'info',
              employeeName: match.employeeName,
              avatar: empSummary?.faceProfile?.avatar_preview || null,
              subtitle: 'No tiene una entrada abierta para marcar salida',
            });
            await new Promise((r) => setTimeout(r, 2400));
            if (isCancelled()) return;
            setResult(null);
            setPhase('scanning');
            setLitCount(0);
            continue;
          }

          // Execute the punch!
          setLitCount(TICK_COUNT);
          setPhase('confirming');
          setHeadline(match.employeeName);
          setSubline(openShift ? 'Registrando salida...' : 'Registrando entrada...');

          const targetAction = openShift ? 'clock_out' : 'clock_in';
          try {
            await onPunch({
              action: targetAction,
              profileId: match.employeeId,
              recordId: openShift?.id,
              confidence: match.confidence,
            });

            if (isCancelled()) return;
            cooldownRef.current.set(match.employeeId, Date.now());
            navigator.vibrate?.([20, 40, 60]);
            playPunchChime(targetAction === 'clock_in' ? 'in' : 'out');

            const workedMins = openShift ? getLiveDurationMinutes(openShift, Date.now()) : 0;
            setPhase('result');
            setResult({
              action: targetAction,
              employeeName: match.employeeName,
              avatar: empSummary?.faceProfile?.avatar_preview || null,
              subtitle:
                targetAction === 'clock_in'
                  ? `Entrada · ${format(new Date(), 'hh:mm a')}`
                  : `Salida · Turno de ${formatMinutesToHours(workedMins)}`,
              confidencePct: Math.round(match.confidence * 100),
            });

            await new Promise((r) => setTimeout(r, 3000));
            if (isCancelled()) return;
            setResult(null);
            setPhase('scanning');
            setLitCount(0);
            setHeadline('Mira a la cámara para ponchar');
            setSubline('Listo para el siguiente empleado');
          } catch (punchErr: any) {
            if (isCancelled()) return;
            playPunchChime('warn');
            setPhase('result');
            setResult({
              action: 'info',
              employeeName: match.employeeName,
              avatar: empSummary?.faceProfile?.avatar_preview || null,
              subtitle: punchErr?.message || 'Error al registrar el ponche',
            });
            await new Promise((r) => setTimeout(r, 2600));
            if (isCancelled()) return;
            setResult(null);
            setPhase('scanning');
            setLitCount(0);
          }
        }
      } catch (err: any) {
        if (isCancelled()) return;
        const msg =
          err?.name === 'NotAllowedError'
            ? 'Permiso de cámara denegado. Activa el permiso en tu navegador e intenta de nuevo.'
            : err?.name === 'NotFoundError'
            ? 'No se encontró cámara en este dispositivo. Usa "Conectar Cámara Móvil" con un celular.'
            : err?.message || 'Error al iniciar la cámara.';
        setErrorMsg(msg);
        setPhase('error');
        setHeadline('Cámara no disponible');
        setSubline(msg);
        stopCamera();
      }
    },
    [onPunch, stopCamera]
  );

  useEffect(() => {
    if (open) {
      startScanner(facingMode);
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [open, facingMode, startScanner, stopCamera]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className="max-w-sm w-[calc(100%-1.5rem)] bg-zinc-950 text-white border border-zinc-800/90 rounded-[28px] p-5 shadow-2xl overflow-hidden gap-0"
      >
        <DialogTitle className="sr-only">Ponchar Asistencia con Rostro</DialogTitle>
        <DialogDescription className="sr-only">
          Escáner biométrico facial para marcar entrada y salida de empleados
        </DialogDescription>

        {/* Top bar: Mode selector + camera switch + close */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex bg-zinc-900 border border-zinc-800 p-0.5 rounded-xl gap-0.5">
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'clock_in', label: 'Entrada' },
                { id: 'clock_out', label: 'Salida' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPunchMode(m.id)}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors',
                  punchMode === m.id
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-100'
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {phase !== 'error' && (
              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
                className="h-8 w-8 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300"
                title="Cambiar cámara"
              >
                <SwitchCamera className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="h-8 w-8 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300"
              title="Cerrar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Apple Face ID Circular Scanner */}
        <div className="relative mx-auto w-[276px] h-[276px] flex items-center justify-center my-1">
          <svg viewBox="0 0 280 280" className="absolute inset-0 w-full h-full pointer-events-none">
            {Array.from({ length: TICK_COUNT }).map((_, i) => {
              const angle = (i * 360) / TICK_COUNT - 90;
              const isLit = i < litCount;
              const rad = (angle * Math.PI) / 180;
              const innerR = isLit ? 123 : 126;
              const outerR = isLit ? 137 : 135;

              const strokeColor =
                result?.action === 'clock_out'
                  ? '#3b82f6'
                  : result?.action === 'info'
                  ? '#f59e0b'
                  : isLit
                  ? '#10b981'
                  : 'rgba(255,255,255,0.16)';

              return (
                <line
                  key={i}
                  x1={140 + innerR * Math.cos(rad)}
                  y1={140 + innerR * Math.sin(rad)}
                  x2={140 + outerR * Math.cos(rad)}
                  y2={140 + outerR * Math.sin(rad)}
                  stroke={strokeColor}
                  strokeWidth={isLit ? 3.2 : 2.1}
                  strokeLinecap="round"
                  style={{ transition: 'stroke 140ms ease, stroke-width 140ms ease' }}
                />
              );
            })}
          </svg>

          <div
            className={cn(
              'relative w-[224px] h-[224px] rounded-full overflow-hidden bg-zinc-900 border-2 transition-all duration-300',
              result?.action === 'clock_in'
                ? 'border-emerald-500 shadow-[0_0_40px_rgba(16,185,129,0.5)]'
                : result?.action === 'clock_out'
                ? 'border-blue-500 shadow-[0_0_40px_rgba(59,130,246,0.5)]'
                : result?.action === 'info'
                ? 'border-amber-500'
                : litCount >= 32
                ? 'border-emerald-400/70'
                : 'border-zinc-800'
            )}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={cn(
                'w-full h-full object-cover',
                facingMode === 'user' && '-scale-x-100',
                (phase === 'loading' || phase === 'error') && 'opacity-20'
              )}
            />

            {phase === 'loading' && (
              <div className="absolute inset-0 bg-zinc-950/65 flex items-center justify-center">
                <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
              </div>
            )}

            {phase === 'error' && (
              <div className="absolute inset-0 bg-zinc-950/85 flex items-center justify-center">
                <AlertCircle className="h-10 w-10 text-red-400" />
              </div>
            )}

            {/* Instant Result Overlay inside circle */}
            {phase === 'result' && result && (
              <div
                className={cn(
                  'absolute inset-0 backdrop-blur-sm flex flex-col items-center justify-center gap-2 p-4 text-center animate-in fade-in zoom-in-90 duration-200',
                  result.action === 'clock_in' && 'bg-emerald-950/85',
                  result.action === 'clock_out' && 'bg-blue-950/85',
                  result.action === 'info' && 'bg-amber-950/85'
                )}
              >
                {result.avatar ? (
                  <img
                    src={result.avatar}
                    alt={result.employeeName}
                    className="h-16 w-16 rounded-full object-cover border-2 border-white shadow-lg"
                  />
                ) : (
                  <div className="h-14 w-14 rounded-full bg-white/15 flex items-center justify-center">
                    {result.action === 'clock_in' ? (
                      <LogIn className="h-7 w-7 text-emerald-300" />
                    ) : result.action === 'clock_out' ? (
                      <LogOut className="h-7 w-7 text-blue-300" />
                    ) : (
                      <Check className="h-7 w-7 text-amber-300" />
                    )}
                  </div>
                )}

                <Badge
                  className={cn(
                    'text-[10px] font-bold border-0 px-2.5 py-0.5',
                    result.action === 'clock_in' && 'bg-emerald-500 text-zinc-950',
                    result.action === 'clock_out' && 'bg-blue-500 text-white',
                    result.action === 'info' && 'bg-amber-500 text-zinc-950'
                  )}
                >
                  {result.action === 'clock_in'
                    ? 'ENTRADA'
                    : result.action === 'clock_out'
                    ? 'SALIDA'
                    : 'AVISO'}
                </Badge>
              </div>
            )}
          </div>
        </div>

        {/* Status copy */}
        <div className="text-center space-y-1 mt-3 min-h-[60px] flex flex-col justify-center">
          <h3
            className={cn(
              'text-base font-bold tracking-tight',
              result?.action === 'clock_in'
                ? 'text-emerald-400'
                : result?.action === 'clock_out'
                ? 'text-blue-400'
                : result?.action === 'info'
                ? 'text-amber-400'
                : phase === 'error'
                ? 'text-red-400'
                : 'text-white'
            )}
          >
            {result ? result.employeeName : headline}
          </h3>
          <p className="text-xs text-zinc-400 leading-snug px-2">
            {result
              ? `${result.subtitle}${result.confidencePct ? ` · ${result.confidencePct}%` : ''}`
              : subline}
          </p>
        </div>

        {/* Subtle low-light warning or enrolled counter */}
        <div className="mt-2.5 flex items-center justify-center gap-2">
          {phase === 'error' ? (
            <Button
              type="button"
              onClick={() => startScanner(facingMode)}
              className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reintentar cámara
            </Button>
          ) : lowLightWarn && !result ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 rounded-full">
              <Sun className="h-3 w-3" />
              Compensando poca luz automáticamente
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
              <ScanFace className="h-3.5 w-3.5 text-emerald-500/80" />
              {enrolledCount} {enrolledCount === 1 ? 'rostro activo' : 'rostros activos'}
            </span>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
