import React, { useEffect, useState } from 'react';
import { QrCode, Copy, Check, ExternalLink, RefreshCw, Smartphone, Camera, ShieldCheck, Loader2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useAttendanceKioskToken, useEnsureOrRotateKioskToken } from '@/hooks/useAttendance';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';

interface AttendanceKioskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  enrolledCount: number;
  totalEmployees: number;
}

export const AttendanceKioskDialog: React.FC<AttendanceKioskDialogProps> = ({
  open,
  onOpenChange,
  enrolledCount,
  totalEmployees,
}) => {
  const { toast } = useToast();
  const { data: kioskToken, isLoading } = useAttendanceKioskToken();
  const ensureOrRotate = useEnsureOrRotateKioskToken();
  const [deviceName, setDeviceName] = useState('Cámara de Entrada');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      if (kioskToken) {
        setDeviceName(kioskToken.device_name || 'Cámara de Entrada');
      } else if (!isLoading && !ensureOrRotate.isPending) {
        ensureOrRotate.mutate({ deviceName: 'Cámara de Entrada', rotate: false });
      }
    }
  }, [open, kioskToken, isLoading]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const kioskUrl = kioskToken?.token
    ? `${origin}/asistencia-camara?token=${encodeURIComponent(kioskToken.token)}`
    : '';

  const handleCopy = () => {
    if (!kioskUrl) return;
    navigator.clipboard.writeText(kioskUrl);
    setCopied(true);
    toast({
      title: 'Enlace copiado',
      description: 'Ábrelo en el celular o tablet que usará la cámara de asistencia.',
    });
    setTimeout(() => setCopied(false), 2500);
  };

  const handleOpenHere = () => {
    if (!kioskUrl) return;
    window.open(kioskUrl, '_blank', 'noopener,noreferrer');
  };

  const handleSaveName = () => {
    ensureOrRotate.mutate({ deviceName: deviceName.trim() || 'Cámara de Entrada', rotate: false });
  };

  const handleRotate = () => {
    ensureOrRotate.mutate({ deviceName: deviceName.trim() || 'Cámara de Entrada', rotate: true });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md sm:max-w-lg bg-card border-border rounded-2xl p-0 overflow-hidden gap-0">
        <DialogHeader className="p-4 pb-3 border-b border-border/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 shrink-0">
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0 pr-6">
              <DialogTitle className="text-base font-bold leading-tight">
                Conectar Cámara Móvil (Asistencia Facial)
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Convierte cualquier celular o tablet en un ponchador biométrico de entrada y salida.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="p-4 space-y-3.5 text-xs">
          {/* Device Name */}
          <div className="space-y-1.5 bg-muted/30 p-3 rounded-xl border border-border/60">
            <Label htmlFor="kiosk-device-name" className="text-xs font-semibold flex items-center justify-between">
              <span>Nombre del dispositivo / ubicación</span>
              {kioskToken?.last_seen_at && (
                <span className="text-[10px] font-medium text-emerald-500">
                  Activo {formatDistanceToNow(new Date(kioskToken.last_seen_at), { addSuffix: true, locale: es })}
                </span>
              )}
            </Label>
            <div className="flex gap-2">
              <Input
                id="kiosk-device-name"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Ej. Tablet Entrada Principal"
                className="h-8 text-xs bg-background"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleSaveName}
                disabled={ensureOrRotate.isPending}
                className="h-8 text-xs shrink-0"
              >
                Guardar
              </Button>
            </div>
          </div>

          {/* QR Code Pairing Box */}
          {isLoading || ensureOrRotate.isPending || !kioskUrl ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-muted-foreground border border-dashed rounded-xl">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-500" />
              <span>Generando código QR seguro...</span>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-4 bg-muted/20 border border-emerald-500/30 p-3.5 rounded-xl">
              <div className="bg-white p-2.5 rounded-xl shadow-sm shrink-0 border border-border/40">
                <QRCodeSVG value={kioskUrl} size={112} level="M" />
              </div>
              <div className="space-y-2.5 flex-1 text-center sm:text-left min-w-0 w-full">
                <div>
                  <p className="font-bold text-xs text-foreground flex items-center justify-center sm:justify-start gap-1.5">
                    <QrCode className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    Escanea desde el celular o tablet
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                    No requiere iniciar sesión. Al abrir el enlace, el dispositivo activará su cámara para reconocer rostros y marcar <strong>Entrada</strong> y <strong>Salida</strong> automáticamente.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleCopy}
                    className="h-8 text-xs font-semibold gap-1.5 rounded-lg"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copiado' : 'Copiar Link'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleOpenHere}
                    className="h-8 text-xs font-semibold gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Abrir aquí
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Status & Tips */}
          <div className="rounded-xl bg-muted/30 border border-border/50 p-3 space-y-1.5 text-[11px] text-muted-foreground">
            <div className="flex items-center justify-between text-foreground font-semibold">
              <span className="flex items-center gap-1.5">
                <Camera className="h-3.5 w-3.5 text-emerald-500" />
                Rostros listos para reconocimiento:
              </span>
              <span className="text-emerald-500 font-bold">
                {enrolledCount} / {totalEmployees} empleados
              </span>
            </div>
            <p>
              💡 También puedes registrar el rostro de los empleados directamente desde la pantalla del celular conectado si tu PC no tiene cámara.
            </p>
          </div>

          <div className="flex items-center justify-between pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleRotate}
              disabled={ensureOrRotate.isPending}
              className="text-[11px] text-muted-foreground hover:text-destructive gap-1.5 h-8"
            >
              <RefreshCw className="h-3 w-3" />
              Regenerar QR (revocar anterior)
            </Button>
            <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              Token seguro
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
