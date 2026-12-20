import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Check, Loader2, RefreshCw, AlertCircle, SwitchCamera, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  ensureFaceModelsLoaded,
  detectFacePoseFast,
  detectSingleFaceDescriptor,
  captureFaceThumbnail,
  buildEnrolledDescriptors,
} from '@/services/faceRecognitionService';
import { cn } from '@/lib/utils';

interface FaceEnrollmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employeeName: string;
  onSaveFace: (descriptors: number[][], avatarPreview: string | null) => Promise<void>;
}

type EnrollPhase = 'loading' | 'aligning' | 'scanning' | 'saving' | 'done' | 'error';

const TICK_COUNT = 60;
const TARGET_SAMPLES = 3;

function playChime(type: 'start' | 'complete') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'start') {
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
      osc.start();
      osc.stop(ctx.currentTime + 0.09);
    } else {
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.11, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
      osc.start();
      osc.stop(ctx.currentTime + 0.34);
    }
  } catch {
    // ignore audio block
  }
}

export const FaceEnrollmentDialog: React.FC<FaceEnrollmentDialogProps> = ({
  open,
  onOpenChange,
  employeeName,
  onSaveFace,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeRunRef = useRef(0);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [phase, setPhase] = useState<EnrollPhase>('loading');
  const [headline, setHeadline] = useState('Preparando cámara...');
  const [subline, setSubline] = useState('Un momento por favor');
  const [litCount, setLitCount] = useState(0);
  const [faceAligned, setFaceAligned] = useState(false);

  const stopCamera = useCallback(() => {
    activeRunRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const runEnrollmentFlow = useCallback(
    async (mode: 'user' | 'environment') => {
      stopCamera();
      const runId = ++activeRunRef.current;
      const isCancelled = () => activeRunRef.current !== runId;

      setPhase('loading');
      setHeadline('Abriendo cámara...');
      setSubline('Preparando reconocimiento facial');
      setLitCount(0);
      setFaceAligned(false);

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

        // ── PASO 1: Detectar rostro de frente (sencillo, sin pedir giros) ──
        setPhase('aligning');
        setHeadline('Mira a la cámara');
        setSubline('Coloca tu rostro dentro del círculo');

        let readyFrames = 0;
        while (!isCancelled() && readyFrames < 2) {
          const video = videoRef.current;
          if (video && video.readyState >= 2) {
            const pose = await detectFacePoseFast(video);
            if (isCancelled()) return;

            if (pose && pose.isAligned) {
              readyFrames += 1;
              setFaceAligned(true);
              setLitCount(6);
              setHeadline('¡Perfecto! No te muevas');
              setSubline('Iniciando escaneo...');
            } else {
              readyFrames = 0;
              setFaceAligned(false);
              setLitCount(0);
              setHeadline(pose?.guidance || 'Mira a la cámara');
              setSubline('Coloca tu rostro dentro del círculo');
            }
          }
          await new Promise((r) => setTimeout(r, 70));
        }

        if (isCancelled()) return;

        // ── PASO 2: Captura frontal rápida y garantizada (~1.8 segundos) ──
        // Nunca pedimos girar la cabeza de perfil (eso hacía que el detector perdiera el rostro).
        // Capturamos 3 muestras frontales limpias con límite máximo de tiempo para que NUNCA se trabe.
        setPhase('scanning');
        setHeadline('No te muevas');
        setSubline('Escaneando rostro...');
        navigator.vibrate?.(18);
        playChime('start');

        const descriptors: number[][] = [];
        let thumbnail: string | null = null;
        const scanStart = Date.now();
        const MAX_SCAN_MS = 6000;

        while (!isCancelled() && descriptors.length < TARGET_SAMPLES) {
          const elapsed = Date.now() - scanStart;
          // Si ya tenemos al menos 1 muestra válida y pasaron >4.5s, terminamos sin trabar al usuario
          if (descriptors.length >= 1 && elapsed > 4500) break;
          if (elapsed > MAX_SCAN_MS) break;

          const video = videoRef.current;
          if (!video || video.readyState < 2) {
            await new Promise((r) => setTimeout(r, 60));
            continue;
          }

          const extracted = await detectSingleFaceDescriptor(video);
          if (isCancelled()) return;

          if (extracted) {
            descriptors.push(extracted.descriptor);
            if (!thumbnail) {
              thumbnail = captureFaceThumbnail(video, extracted.box);
            }
            const nextTicks = Math.min(
              TICK_COUNT,
              Math.round((descriptors.length / TARGET_SAMPLES) * TICK_COUNT)
            );
            setLitCount(nextTicks);
            setFaceAligned(true);

            if (descriptors.length === 1) {
              setHeadline('Escaneando...');
              setSubline('Mantén la mirada en la cámara');
            } else if (descriptors.length === 2) {
              setHeadline('Casi listo...');
              setSubline('Finalizando escaneo');
            }

            if (descriptors.length < TARGET_SAMPLES) {
              await new Promise((r) => setTimeout(r, 220));
            }
          } else {
            setFaceAligned(false);
            setHeadline('Mira de frente a la cámara');
            setSubline('Mantén tu rostro dentro del círculo con buena luz');
            await new Promise((r) => setTimeout(r, 150));
          }
        }

        if (isCancelled()) return;

        if (descriptors.length === 0) {
          throw new Error(
            'No se pudo detectar tu rostro con claridad. Acércate un poco más con buena iluminación e intenta de nuevo.'
          );
        }

        // Completar anillo y guardar
        setLitCount(TICK_COUNT);
        setPhase('saving');
        setHeadline('Guardando rostro...');
        setSubline('Un segundo');

        const optimizedDescriptors = buildEnrolledDescriptors(descriptors);
        await onSaveFace(optimizedDescriptors, thumbnail);
        if (isCancelled()) return;

        // ── PASO 3: Confirmación limpia estilo Apple Face ID ──
        setPhase('done');
        setHeadline('¡Rostro registrado!');
        setSubline(`${employeeName} ya puede ponchar con la cámara`);
        navigator.vibrate?.([25, 45, 70]);
        playChime('complete');

        setTimeout(() => {
          if (!isCancelled()) {
            stopCamera();
            onOpenChange(false);
          }
        }, 1050);
      } catch (err: any) {
        if (isCancelled()) return;
        console.error('[FaceEnrollment] Error:', err);
        const msg =
          err?.name === 'NotAllowedError'
            ? 'Permiso de cámara denegado. Activa la cámara en tu navegador e intenta de nuevo.'
            : err?.name === 'NotFoundError'
            ? 'No se encontró cámara en este dispositivo. Usa "Conectar Cámara Móvil" con un celular.'
            : err?.message || 'Error al registrar el rostro.';
        setPhase('error');
        setHeadline('No se pudo registrar');
        setSubline(msg);
        stopCamera();
      }
    },
    [employeeName, onOpenChange, onSaveFace, stopCamera]
  );

  useEffect(() => {
    if (open) {
      runEnrollmentFlow(facingMode);
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [open, facingMode, runEnrollmentFlow, stopCamera]);

  const progressPct = Math.round((litCount / TICK_COUNT) * 100);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className="max-w-sm w-[calc(100%-1.5rem)] bg-zinc-950 text-white border border-zinc-800/90 rounded-[28px] p-5 sm:p-6 shadow-2xl overflow-hidden gap-0"
      >
        <DialogTitle className="sr-only">Registrar Rostro · {employeeName}</DialogTitle>
        <DialogDescription className="sr-only">
          Registro facial rápido para {employeeName}
        </DialogDescription>

        {/* Cabecera minimalista */}
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-100 truncate max-w-[215px]">
            {employeeName}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {phase !== 'error' && phase !== 'done' && (
              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
                className="h-8 w-8 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300 transition-colors"
                title="Cambiar cámara"
              >
                <SwitchCamera className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="h-8 w-8 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300 transition-colors"
              title="Cerrar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Anillo circular estilo Apple Face ID (60 barras radiales) */}
        <div className="relative mx-auto w-[272px] h-[272px] flex items-center justify-center my-1">
          <svg
            viewBox="0 0 280 280"
            className="absolute inset-0 w-full h-full pointer-events-none select-none"
          >
            {Array.from({ length: TICK_COUNT }).map((_, i) => {
              const angle = (i * 360) / TICK_COUNT - 90;
              const isLit = i < litCount;
              const isDone = phase === 'done';
              const innerR = isLit ? 123 : 126;
              const outerR = isLit ? 137 : 135;
              const rad = (angle * Math.PI) / 180;
              return (
                <line
                  key={i}
                  x1={140 + innerR * Math.cos(rad)}
                  y1={140 + innerR * Math.sin(rad)}
                  x2={140 + outerR * Math.cos(rad)}
                  y2={140 + outerR * Math.sin(rad)}
                  stroke={
                    isDone
                      ? '#10b981'
                      : isLit
                      ? '#34d399'
                      : faceAligned
                      ? 'rgba(52, 211, 153, 0.4)'
                      : 'rgba(255, 255, 255, 0.16)'
                  }
                  strokeWidth={isLit ? 3.2 : 2.1}
                  strokeLinecap="round"
                  style={{ transition: 'stroke 180ms ease, stroke-width 180ms ease' }}
                />
              );
            })}
          </svg>

          {/* Cámara circular */}
          <div
            className={cn(
              'relative w-[222px] h-[222px] rounded-full overflow-hidden bg-zinc-900 border-2 transition-all duration-300',
              phase === 'done'
                ? 'border-emerald-500 shadow-[0_0_40px_rgba(16,185,129,0.5)]'
                : phase === 'scanning'
                ? 'border-emerald-400/70'
                : faceAligned
                ? 'border-emerald-500/50'
                : 'border-zinc-800'
            )}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={cn(
                'w-full h-full object-cover transition-opacity duration-300',
                facingMode === 'user' && '-scale-x-100',
                (phase === 'loading' || phase === 'error') && 'opacity-20'
              )}
            />

            {(phase === 'loading' || phase === 'saving') && (
              <div className="absolute inset-0 bg-zinc-950/60 backdrop-blur-[2px] flex items-center justify-center">
                <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
              </div>
            )}

            {phase === 'done' && (
              <div className="absolute inset-0 bg-emerald-950/75 backdrop-blur-xs flex items-center justify-center animate-in fade-in zoom-in-90 duration-200">
                <div className="h-16 w-16 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shadow-[0_0_30px_rgba(16,185,129,0.7)]">
                  <Check className="h-9 w-9" strokeWidth={3} />
                </div>
              </div>
            )}

            {phase === 'error' && (
              <div className="absolute inset-0 bg-zinc-950/85 flex items-center justify-center">
                <AlertCircle className="h-10 w-10 text-red-400" />
              </div>
            )}
          </div>
        </div>

        {/* Instrucción clara y sencilla */}
        <div className="text-center space-y-1.5 mt-3 min-h-[60px] flex flex-col justify-center">
          <h3
            className={cn(
              'text-lg font-bold tracking-tight',
              phase === 'done'
                ? 'text-emerald-400'
                : phase === 'error'
                ? 'text-red-400'
                : 'text-white'
            )}
          >
            {headline}
          </h3>
          <p className="text-xs text-zinc-400 leading-snug px-2">
            {phase === 'scanning' ? `${subline} (${progressPct}%)` : subline}
          </p>
        </div>

        {/* Botón solo en error */}
        {phase === 'error' && (
          <div className="mt-4 flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="flex-1 h-10 rounded-xl bg-zinc-900 border-zinc-800 text-zinc-200 hover:bg-zinc-800 text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => runEnrollmentFlow(facingMode)}
              className="flex-1 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Intentar de nuevo
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
