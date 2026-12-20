import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { 
  LockKeyhole, 
  ArrowRight, 
  LogOut, 
  MessageCircle, 
  Building2, 
  ShieldCheck, 
  Sparkles,
  Landmark,
  Copy,
  Check,
  CreditCard
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useState } from "react";
import { useUserStore } from "@/hooks/useUserStore";
import { useSubscription } from "@/hooks/useSubscription";
import { useMioPaymentLinks, getMioLinkForPlan } from "@/hooks/useMioPaymentLinks";
import cobroLogo from "@/assets/cobro-logo-dark.png";
import { isNativeApp } from "@/utils/platform";

export default function SubscriptionExpired() {
  const navigate = useNavigate();
  const { data: storeData } = useUserStore();
  const { data: subscription } = useSubscription();
  const { config: mioConfig } = useMioPaymentLinks();
  const mioUrl = getMioLinkForPlan(mioConfig, subscription?.plan_id || 'basic', false);
  const isNative = isNativeApp();
  const [isOwner, setIsOwner] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    const checkRole = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("role")
            .eq("id", user.id)
            .maybeSingle();
          if (profile) {
            setIsOwner(profile.role === "owner" || profile.role === "admin");
          }
        }
      } catch (e) {
        console.error("Error checking role:", e);
      }
    };
    checkRole();
  }, []);

  const handleCopy = (text: string, fieldId: string) => {
    try {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(text);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopiedField(fieldId);
      setTimeout(() => setCopiedField(null), 2500);
    } catch (e) {
      console.error("Error al copiar:", e);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    localStorage.removeItem("cobro_last_user_id");
    navigate("/auth");
  };

  const storeName = storeData?.store_name || "Mi Negocio";
  const storeCode = storeData?.store_code ? `(#${storeData.store_code})` : "";
  const whatsappUrl = `https://wa.me/18099175744?text=${encodeURIComponent(
    `¡Hola! Necesito reactivar la suscripción de mi negocio ${storeName} ${storeCode}. Adjunto mi comprobante de pago.`
  )}`;

  return (
    <div className="fixed inset-0 h-[100dvh] w-full bg-slate-950 flex flex-col items-center justify-center p-3 sm:p-5 text-center select-none overflow-y-auto overflow-x-hidden font-sans">
      {/* Background Texture & Glow Effects */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-20"
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.15) 1px, transparent 0)',
          backgroundSize: '28px 28px'
        }} 
      />
      
      {/* Ambient Radial Lights */}
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[360px] bg-red-600/10 rounded-full blur-[130px] pointer-events-none" />
      <div className="absolute bottom-10 right-1/4 w-[320px] h-[260px] bg-emerald-500/5 rounded-full blur-[110px] pointer-events-none" />

      {/* Main Container */}
      <div className="relative z-10 w-full max-w-lg my-auto flex flex-col items-center">
        {/* Brand Logo Header */}
        <div className="mb-4 sm:mb-5 flex items-center justify-center">
          <img 
            src={cobroLogo} 
            alt="Cobro App" 
            className="h-8 sm:h-9 object-contain drop-shadow-md opacity-90 hover:opacity-100 transition-opacity" 
          />
        </div>

        {/* Card */}
        <div className="w-full bg-slate-900/85 backdrop-blur-2xl border border-white/10 rounded-3xl p-5 sm:p-7 shadow-2xl shadow-black/80 flex flex-col items-center text-center ring-1 ring-white/5 relative overflow-hidden">
          {/* Top highlight border */}
          <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-transparent via-red-500/70 to-transparent" />

          {/* Central Icon with Glowing Shield */}
          <div className="relative mb-3">
            <div className="w-14 h-14 sm:w-16 sm:h-16 bg-gradient-to-tr from-red-500/20 via-red-500/10 to-transparent border border-red-500/30 rounded-2xl flex items-center justify-center shadow-lg shadow-red-500/15">
              <LockKeyhole className="w-7 h-7 sm:w-8 sm:h-8 text-red-500" strokeWidth={2.2} />
            </div>
          </div>

          {/* Title */}
          <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight mb-2">
            Suscripción Vencida
          </h1>

          {/* Business Info Pill */}
          <div className="inline-flex items-center gap-2 bg-slate-950/70 border border-white/5 px-3.5 py-1.5 rounded-xl mb-4">
            <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="font-bold text-sm text-white">
              {storeName}
            </span>
            {storeData?.store_code && (
              <span className="font-mono text-[11px] bg-white/10 text-slate-300 px-2 py-0.5 rounded-md">
                #{storeData.store_code}
              </span>
            )}
          </div>

          {/* En app nativa iOS/Android: no mostrar métodos de pago externos (políticas App Store / Google Play) */}
          {isNative ? (
            <div className="w-full space-y-4">
              <div className="w-full bg-slate-950/60 border border-white/10 rounded-2xl p-4 text-center space-y-2">
                <p className="text-sm font-semibold text-white">
                  El acceso de esta cuenta está pausado temporalmente
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  La suscripción de tu negocio se administra desde el panel web del administrador. Una vez activa, vuelve a iniciar sesión aquí.
                </p>
              </div>

              <Button
                onClick={handleLogout}
                variant="outline"
                className="w-full border-white/15 hover:bg-white/10 text-white h-11 rounded-xl text-sm font-semibold cursor-pointer transition-all"
              >
                <LogOut className="w-4 h-4 mr-2" />
                Cerrar Sesión
              </Button>
            </div>
          ) : (
            <>
              {/* SECCIÓN DE MÉTODOS DE PAGO BANCARIOS (SIMPLIFICADA) */}
              <div className="w-full bg-slate-950/60 border border-white/10 rounded-2xl p-4 text-left mb-4 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-white/5">
                  <div className="flex items-center gap-2">
                    <Landmark className="w-4 h-4 text-emerald-400" />
                    <span className="font-bold text-sm text-white">Banreservas</span>
                  </div>
                  <span className="text-xs text-slate-400 font-medium">Cuenta de Ahorros</span>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 block font-medium">Número de Cuenta</span>
                    <span className="font-mono text-lg font-black text-white tracking-wider">
                      9601938364
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleCopy("9601938364", "account")}
                    className="h-8 px-3 border-emerald-500/30 hover:bg-emerald-500/10 text-emerald-400 font-semibold text-xs rounded-lg gap-1.5 transition-all"
                  >
                    {copiedField === "account" ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>¡Copiado!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar</span>
                      </>
                    )}
                  </Button>
                </div>

                <div className="pt-2 border-t border-white/5 flex flex-wrap items-center justify-between text-xs text-slate-300 gap-y-1">
                  <div>
                    <span className="text-slate-500">Titular: </span>
                    <span className="font-semibold text-slate-200">Harold M. Rosado Pacheco</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Cédula: </span>
                    <span className="font-mono font-semibold text-slate-200">402-1824665-6</span>
                  </div>
                </div>
              </div>

              {/* Botones de Acción */}
              <div className="flex flex-col gap-2.5 w-full">
                {/* Botón Directo Pago con Tarjeta MÍO (si está habilitado) */}
                {mioUrl && (
                  <a
                    href={mioUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-gradient-to-r from-sky-600 via-sky-500 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white font-bold text-xs sm:text-sm shadow-lg shadow-sky-500/25 transition-all cursor-pointer"
                  >
                    <CreditCard className="w-4 h-4 shrink-0" />
                    <span>Pagar con Tarjeta (MÍO)</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </a>
                )}

                {/* WhatsApp para Enviar Comprobante */}
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs sm:text-sm shadow-lg shadow-emerald-500/25 transition-all cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>Enviar Comprobante por WhatsApp (809-917-5744)</span>
                </a>

                {/* Botón Pago con Tarjeta en Línea */}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate("/subscription")}
                  className="w-full h-10 px-4 rounded-xl border border-white/10 bg-white/[0.02] hover:bg-white/[0.06] text-slate-300 hover:text-white transition-all text-xs font-semibold gap-2"
                >
                  <CreditCard className="w-4 h-4 text-emerald-400" />
                  <span>Pagar con Tarjeta o Ver Planes en Línea</span>
                  <ArrowRight className="w-3.5 h-3.5 ml-auto text-slate-500" />
                </Button>

                {/* Cerrar Sesión */}
                <Button
                  onClick={handleLogout}
                  variant="ghost"
                  className="w-full border border-transparent hover:border-white/10 hover:bg-white/5 text-slate-400 hover:text-slate-200 h-9 rounded-xl text-xs font-semibold cursor-pointer transition-all"
                >
                  <LogOut className="w-3.5 h-3.5 mr-2" />
                  Cerrar Sesión
                </Button>
              </div>
            </>
          )}

          {/* Security & Guarantee Note */}
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 font-medium w-full">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500/80" />
            <span>Datos 100% protegidos y respaldados • Cobro POS Dominicana</span>
          </div>
        </div>
      </div>
    </div>
  );
}
