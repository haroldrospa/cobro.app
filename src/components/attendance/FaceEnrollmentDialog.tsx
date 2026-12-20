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

function playAppleStyleChime(type: 'tick' | 'complete') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'tick') {
      osc.frequency.setValueAtTime(740, ctx.currentTime);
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 60-tick radial illumination (0..60 lit ticks)
  const [litTicks, setLitTicks] = useState<boolean[]>(() => Array(TICK_COUNT).fill(false));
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

      setErrorMsg(null);
      setPhase('loading');
      setHeadline('Iniciando Face ID');
      setSubline('Activando cámara y aceleración gráfica...');
      setLitTicks(Array(TICK_COUNT).fill(false));
      setFaceAligned(false);

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Este navegador no permite acceso a la cámara. Usa Safari o Chrome en HTTPS.');
        }

        // Start camera AND load/warm-up AI models IN PARALLEL for instant startup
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

        // ── PHASE 1: Fast Alignment (15ms/frame) ─────────────────────────
        setPhase('aligning');
        setHeadline('Coloca tu rostro en el círculo');
        setSubline('Mira directamente hacia la cámara');

        let alignedStreak = 0;
        while (!isCancelled() && alignedStreak < 2) {
          const video = videoRef.current;
          if (video && video.readyState >= 2) {
            const pose = await detectFacePoseFast(video);
            if (isCancelled()) return;

            if (pose && pose.isAligned) {
              alignedStreak += 1;
              setFaceAligned(true);
              setHeadline('Mantén tu rostro centrado');
              setSubline('Comenzando escaneo...');
            } else {
              alignedStreak = 0;
              setFaceAligned(false);
              setHeadline(pose?.guidance || 'Coloca tu rostro en el círculo');
              setSubline('Asegúrate de tener buena iluminación');
            }
          }
          await new Promise((r) => setTimeout(r, 60));
        }

        if (isCancelled()) return;

        // ── PHASE 2: Apple Face ID Smooth Circular Scan (~2.2s total) ────
        setPhase('scanning');
        setHeadline('Mueve suavemente la cabeza');
        setSubline('Gira un poco para completar el círculo');
        navigator.vibrate?.(20);
        playAppleStyleChime('tick');

        const descriptors: number[][] = [];
        let thumbnail: string | null = null;
        const lit = Array(TICK_COUNT).fill(false);

        // Track head angle spread + steady clockwise sweep so it ALWAYS completes in ~2.6s
        let sweepIndex = 0;
        let lastDescriptorAt = 0;
        const milestones = [8, 20, 32, 44, 54]; // 5 crisp multi-angle 128-D descriptors
        const totalSamples = milestones.length;

        while (!isCancelled() && (sweepIndex < TICK_COUNT || descriptors.length < totalSamples)) {
          const video = videoRef.current;
          if (!video || video.readyState < 2) {
            await new Promise((r) => setTimeout(r, 40));
            continue;
          }

          const pose = await detectFacePoseFast(video);
          if (isCancelled()) return;

          if (!pose) {
            setFaceAligned(false);
            setHeadline('Vuelve a colocar tu rostro');
            setSubline('Mantente dentro del círculo');
            await new Promise((r) => setTimeout(r, 70));
            continue;
          }

          setFaceAligned(true);

          // Advance clockwise smoothly (faster when head turns gently, steady even when still)
          const turnBoost = Math.abs(pose.yaw) > 0.18 || Math.abs(pose.pitch) > 0.18 ? 4 : 3;
          const nextSweep = Math.min(TICK_COUNT, sweepIndex + turnBoost);
          for (let i = sweepIndex; i < nextSweep; i++) {
            lit[i] = true;
          }
          sweepIndex = nextSweep;

          // Also illuminate ticks directly corresponding to current head gaze direction (Apple Face ID feel!)
          if (Math.abs(pose.yaw) > 0.14 || Math.abs(pose.pitch) > 0.14) {
            const angle = Math.atan2(pose.pitch, facingMode === 'user' ? -pose.yaw : pose.yaw);
            const normalized = ((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
            const targetTick = Math.floor(normalized * TICK_COUNT) % TICK_COUNT;
            for (let d = -2; d <= 2; d++) {
              lit[(targetTick + d + TICK_COUNT) % TICK_COUNT] = true;
            }
          }

          setLitTicks([...lit]);

          // Capture 128-D descriptor at the 5 clean milestones (filter out low-quality blurred frames)
          const nextMilestone = milestones[descriptors.length];
          const now = Date.now();
          if (
            descriptors.length < totalSamples &&
            (sweepIndex >= nextMilestone || (sweepIndex >= TICK_COUNT && now - lastDescriptorAt > 160))
          ) {
            const extracted = await detectSingleFaceDescriptor(video);
            if (isCancelled()) return;
            if (extracted && extracted.score >= 0.55) {
              descriptors.push(extracted.descriptor);
              lastDescriptorAt = Date.now();
              if (!thumbnail) {
                thumbnail = captureFaceThumbnail(video, extracted.box);
              }
              navigator.vibrate?.(12);
              if (descriptors.length === 1) {
                setHeadline('Gira ligeramente a un lado');
                setSubline('Capturando ángulo 2 de 5...');
              } else if (descriptors.length === 2) {
                setHeadline('Ahora gira al otro lado');
                setSubline('Capturando ángulo 3 de 5...');
              } else if (descriptors.length === 3) {
                setHeadline('Mira de frente nuevamente');
                setSubline('Capturando ángulo 4 de 5...');
              } else if (descriptors.length === 4) {
                setHeadline('Casi listo...');
                setSubline('Finalizando perfil biométrico...');
              }
            }
          }

          await new Promise((r) => setTimeout(r, 36));
        }

        if (isCancelled()) return;

        // Fill all 60 ticks solid emerald
        setLitTicks(Array(TICK_COUNT).fill(true));
        setPhase('saving');
        setHeadline('Guardando perfil facial...');
        setSubline('Optimizando precisión biométrica');

        // Prepend L2 centroid + filter outliers for dramatically higher punch recognition accuracy
        const optimizedDescriptors = buildEnrolledDescriptors(descriptors);
        await onSaveFace(optimizedDescriptors, thumbnail);
        if (isCancelled()) return;

        // ── PHASE 3: Apple Face ID Completion Checkmark ──────────────────
        setPhase('done');
        setHeadline('Rostro registrado');
        setSubline(`${employeeName} ya puede marcar entrada y salida`);
        navigator.vibrate?.([25, 45, 70]);
        playAppleStyleChime('complete');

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
            ? 'Permiso de cámara denegado. Activa el permiso en Safari/Chrome e intenta de nuevo.'
            : err?.name === 'NotFoundError'
            ? 'No se detectó cámara en este equipo. Puedes usar "Conectar Cámara Móvil" con tu celular.'
            : err?.message || 'Error durante el registro facial.';
        setErrorMsg(msg);
        setPhase('error');
        setHeadline('No se pudo completar');
        setSubline(msg);
        stopCamera();
      }
    },
    [employeeName, facingMode, onOpenChange, onSaveFace, stopCamera]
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

  const progressPct = Math.round((litTicks.filter(Boolean).length / TICK_COUNT) * 100);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className="max-w-sm w-[calc(100%-1.5rem)] bg-zinc-950 text-white border border-zinc-800/90 rounded-[28px] p-5 sm:p-6 shadow-2xl overflow-hidden gap-0"
      >
        <DialogTitle className="sr-only">Registrar Rostro · {employeeName}</DialogTitle>
        <DialogDescription className="sr-only">
          Escaneo biométrico facial estilo Face ID para {employeeName}
        </DialogDescription>

        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] font-semibold text-zinc-200 truncate max-w-[210px]">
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

        {/* Apple Face ID Circular Aperture + 60 Radial Ticks */}
        <div className="relative mx-auto w-[276px] h-[276px] flex items-center justify-center my-1">
          {/* 60-tick radial SVG ring */}
          <svg
            viewBox="0 0 280 280"
            className="absolute inset-0 w-full h-full pointer-events-none select-none"
          >
            {Array.from({ length: TICK_COUNT }).map((_, i) => {
              const angle = (i * 360) / TICK_COUNT - 90;
              const isLit = litTicks[i];
              const isDone = phase === 'done';
              const innerR = isLit ? 123 : 126;
              const outerR = isLit ? 137 : 135;
              const rad = (angle * Math.PI) / 180;
              const x1 = 140 + innerR * Math.cos(rad);
              const y1 = 140 + innerR * Math.sin(rad);
              const x2 = 140 + outerR * Math.cos(rad);
              const y2 = 140 + outerR * Math.sin(rad);

              return (
                <line
                  key={i}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={
                    isDone
                      ? '#10b981'
                      : isLit
                      ? '#34d399'
                      : faceAligned && phase === 'aligning'
                      ? 'rgba(52, 211, 153, 0.45)'
                      : 'rgba(255, 255, 255, 0.16)'
                  }
                  strokeWidth={isLit ? 3.2 : 2.1}
                  strokeLinecap="round"
                  style={{ transition: 'stroke 160ms ease, stroke-width 160ms ease' }}
                />
              );
            })}
          </svg>

          {/* Circular Live Camera Window */}
          <div
            className={cn(
              'relative w-[224px] h-[224px] rounded-full overflow-hidden bg-zinc-900 border-2 transition-all duration-300 shadow-inner',
              phase === 'done'
                ? 'border-emerald-500 shadow-[0_0_40px_rgba(16,185,129,0.45)]'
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

            {/* Subtle scanning radar shimmer */}
            {phase === 'scanning' && (
              <div className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-inset ring-emerald-400/30 animate-pulse" />
            )}

            {/* Loading spinner inside circle */}
            {(phase === 'loading' || phase === 'saving') && (
              <div className="absolute inset-0 bg-zinc-950/60 backdrop-blur-[2px] flex items-center justify-center">
                <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
              </div>
            )}

            {/* Completion checkmark morph */}
            {phase === 'done' && (
              <div className="absolute inset-0 bg-emerald-950/75 backdrop-blur-xs flex items-center justify-center animate-in fade-in zoom-in-90 duration-200">
                <div className="h-16 w-16 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shadow-[0_0_30px_rgba(16,185,129,0.7)]">
                  <Check className="h-9 w-9" strokeWidth={3} />
                </div>
              </div>
            )}

            {/* Error state inside circle */}
            {phase === 'error' && (
              <div className="absolute inset-0 bg-zinc-950/85 flex items-center justify-center">
                <AlertCircle className="h-10 w-10 text-red-400" />
              </div>
            )}
          </div>
        </div>

        {/* Apple Face ID Clean Centered Status Copy */}
        <div className="text-center space-y-1.5 mt-3 min-h-[64px] flex flex-col justify-center">
          <h3
            className={cn(
              'text-base font-bold tracking-tight transition-colors',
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
            {phase === 'scanning' ? `${subline} · ${progressPct}%` : subline}
          </p>
        </div>

        {/* Footer actions (only when needed) */}
        {phase === 'error' ? (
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
              Reintentar
            </Button>
          </div>
        ) : (
          <div className="mt-3 flex justify-center">
            <span className="text-[10px] text-zinc-500 tracking-wide">
              Reconocimiento local cifrado · Sin fotos en la nube
            </span>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
