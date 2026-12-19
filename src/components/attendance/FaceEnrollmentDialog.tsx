import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, CheckCircle2, Loader2, RefreshCw, ScanFace, AlertCircle, SwitchCamera } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  ensureFaceModelsLoaded,
  detectSingleFaceDescriptor,
  captureFaceThumbnail,
} from '@/services/faceRecognitionService';
import { cn } from '@/lib/utils';

interface FaceEnrollmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employeeName: string;
  onSaveFace: (descriptors: number[][], avatarPreview: string | null) => Promise<void>;
}

const TOTAL_SAMPLES = 3;

export const FaceEnrollmentDialog: React.FC<FaceEnrollmentDialogProps> = ({
  open,
  onOpenChange,
  employeeName,
  onSaveFace,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [statusText, setStatusText] = useState<string>('Iniciando cámara...');
  const [error, setError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [capturedCount, setCapturedCount] = useState(0);
  const [faceDetectedLive, setFaceDetectedLive] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCameraAndModels = useCallback(async (mode: 'user' | 'environment') => {
    setError(null);
    setIsReady(false);
    setCapturedCount(0);
    setFaceDetectedLive(false);
    stopCamera();

    try {
      setStatusText('Solicitando acceso a la cámara...');
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Este navegador no permite acceso a la cámara. Usa HTTPS o Chrome/Safari moderno.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: mode,
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      await ensureFaceModelsLoaded((msg) => setStatusText(msg));
      setStatusText('Alinea tu rostro dentro del óvalo y presiona "Capturar Rostro"');
      setIsReady(true);
    } catch (err: any) {
      console.error('[FaceEnrollment] Camera/model error:', err);
      const msg =
        err?.name === 'NotAllowedError'
          ? 'Permiso de cámara denegado. Permite el acceso en tu navegador e intenta de nuevo.'
          : err?.name === 'NotFoundError'
          ? 'No se encontró ninguna cámara en este dispositivo. Puedes vincular un celular desde "Conectar Cámara Móvil".'
          : err?.message || 'Error iniciando la cámara o los modelos faciales.';
      setError(msg);
      stopCamera();
    }
  }, [stopCamera]);

  useEffect(() => {
    if (open) {
      startCameraAndModels(facingMode);
    } else {
      stopCamera();
      setIsCapturing(false);
      setIsSaving(false);
      setCapturedCount(0);
    }
    return () => {
      stopCamera();
    };
  }, [open, facingMode, startCameraAndModels, stopCamera]);

  // Live lightweight check to show green ring when a face is visible
  useEffect(() => {
    if (!open || !isReady || isCapturing || isSaving) return;
    let cancelled = false;
    const interval = setInterval(async () => {
      if (cancelled || !videoRef.current || videoRef.current.readyState < 2) return;
      try {
        const res = await detectSingleFaceDescriptor(videoRef.current);
        if (!cancelled) {
          setFaceDetectedLive(Boolean(res));
        }
      } catch {
        // ignore transient frame error
      }
    }, 650);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [open, isReady, isCapturing, isSaving]);

  const handleCaptureSequence = async () => {
    if (!videoRef.current || !isReady || isCapturing) return;
    setIsCapturing(true);
    setError(null);
    setCapturedCount(0);

    const descriptors: number[][] = [];
    let bestThumbnail: string | null = null;
    let attempts = 0;
    const maxAttempts = 20;

    const prompts = [
      'Mira de frente a la cámara (1/3)...',
      'Gira ligeramente la cabeza a la izquierda o sonríe (2/3)...',
      'Mira de frente una última vez (3/3)...',
    ];

    try {
      while (descriptors.length < TOTAL_SAMPLES && attempts < maxAttempts) {
        attempts++;
        setStatusText(prompts[descriptors.length] || 'Capturando...');
        const detected = await detectSingleFaceDescriptor(videoRef.current);
        if (detected) {
          descriptors.push(detected.descriptor);
          if (!bestThumbnail) {
            bestThumbnail = captureFaceThumbnail(videoRef.current, detected.box);
          }
          setCapturedCount(descriptors.length);
          if (descriptors.length < TOTAL_SAMPLES) {
            await new Promise((r) => setTimeout(r, 650));
          }
        } else {
          setStatusText('No se detecta el rostro con claridad. Acércate con buena luz...');
          await new Promise((r) => setTimeout(r, 400));
        }
      }

      if (descriptors.length < TOTAL_SAMPLES) {
        setError('No se lograron capturar las 3 muestras faciales. Mejora la iluminación e intenta nuevamente.');
        setIsCapturing(false);
        return;
      }

      setIsSaving(true);
      setStatusText('Guardando perfil biométrico...');
      await onSaveFace(descriptors, bestThumbnail);
      stopCamera();
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || 'Error al guardar el perfil facial.');
    } finally {
      setIsCapturing(false);
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md w-full bg-card border-border rounded-2xl p-0 overflow-hidden gap-0">
        <DialogHeader className="p-4 pb-3 border-b border-border/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
              <ScanFace className="h-5 w-5" />
            </div>
            <div className="min-w-0 pr-6">
              <DialogTitle className="text-base font-bold leading-tight truncate">
                Registrar Rostro · {employeeName}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Se capturan 3 muestras biométricas en el dispositivo para reconocer al empleado al instante.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="p-4 space-y-3">
          {/* Camera viewport */}
          <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-zinc-950 border border-border/60 flex items-center justify-center">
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

            {/* Face guide overlay */}
            {!error && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className={cn(
                    'w-44 h-56 rounded-[50%] border-2 transition-all duration-300 shadow-[0_0_0_9999px_rgba(0,0,0,0.38)]',
                    isCapturing
                      ? 'border-emerald-400 scale-105 shadow-[0_0_24px_rgba(16,185,129,0.5),0_0_0_9999px_rgba(0,0,0,0.45)]'
                      : faceDetectedLive
                      ? 'border-emerald-500'
                      : 'border-white/50 border-dashed'
                  )}
                />
              </div>
            )}

            {/* Switch camera button */}
            {!error && (
              <Button
                type="button"
                size="icon"
                variant="secondary"
                onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
                className="absolute top-2.5 right-2.5 h-8 w-8 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15"
                title="Cambiar cámara"
              >
                <SwitchCamera className="h-4 w-4" />
              </Button>
            )}

            {/* Loading overlay */}
            {!isReady && !error && (
              <div className="absolute inset-0 bg-zinc-950/75 backdrop-blur-xs flex flex-col items-center justify-center gap-2 p-4 text-center">
                <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
                <p className="text-xs font-medium text-zinc-200">{statusText}</p>
              </div>
            )}

            {/* Error overlay */}
            {error && (
              <div className="absolute inset-0 bg-zinc-950/90 flex flex-col items-center justify-center gap-3 p-5 text-center">
                <AlertCircle className="h-8 w-8 text-destructive" />
                <p className="text-xs text-zinc-200 leading-relaxed">{error}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => startCameraAndModels(facingMode)}
                  className="gap-1.5 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Reintentar
                </Button>
              </div>
            )}
          </div>

          {/* Progress indicators */}
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="text-xs text-muted-foreground flex-1 truncate">{statusText}</p>
            <div className="flex items-center gap-1.5 shrink-0">
              {[1, 2, 3].map((step) => (
                <span
                  key={step}
                  className={cn(
                    'h-2.5 w-2.5 rounded-full transition-all',
                    capturedCount >= step
                      ? 'bg-emerald-500 scale-110'
                      : 'bg-muted-foreground/25'
                  )}
                />
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isCapturing || isSaving}
              className="rounded-xl text-xs h-9"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleCaptureSequence}
              disabled={!isReady || isCapturing || isSaving || Boolean(error)}
              className="rounded-xl text-xs h-9 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold gap-1.5"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Guardando...
                </>
              ) : isCapturing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Capturando ({capturedCount}/{TOTAL_SAMPLES})...
                </>
              ) : (
                <>
                  <Camera className="h-3.5 w-3.5" />
                  Capturar Rostro
                </>
              )}
            </Button>
          </div>

          {faceDetectedLive && isReady && !isCapturing && (
            <div className="flex items-center gap-1.5 text-[11px] text-emerald-500 font-medium justify-center">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Rostro detectado correctamente
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
