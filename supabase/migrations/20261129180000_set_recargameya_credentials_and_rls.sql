-- Migración: Configurar credenciales iniciales de Sandbox para RecargameYa y permisos RLS
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.digital_services_config) THEN
        UPDATE public.digital_services_config
        SET api_key = 'pk_sandbox_UEWVseb7nfvpqEpzOAtqy1DZtmGCdyQ7',
            api_secret = 'sk_sandbox_sGBhA4YrrxDDoJfovfaYn2MHQIJ7iMM1PBeBiu5SgowcfzU8',
            api_environment = 'sandbox',
            api_base_url = 'https://recargameya.com/api/v1/public',
            updated_at = now();
    ELSE
        INSERT INTO public.digital_services_config (
            api_key,
            api_secret,
            api_environment,
            api_base_url,
            default_recharge_commission_rate,
            default_bill_fixed_commission,
            is_active
        ) VALUES (
            'pk_sandbox_UEWVseb7nfvpqEpzOAtqy1DZtmGCdyQ7',
            'sk_sandbox_sGBhA4YrrxDDoJfovfaYn2MHQIJ7iMM1PBeBiu5SgowcfzU8',
            'sandbox',
            'https://recargameya.com/api/v1/public',
            6.00,
            15.00,
            true
        );
    END IF;
END $$;

-- Permitir a administradores de plataforma y a dueños/admins de comercios actualizar las credenciales de RecargameYa
DROP POLICY IF EXISTS "Admins can update digital services config" ON public.digital_services_config;
DROP POLICY IF EXISTS "Admins and owners can update digital services config" ON public.digital_services_config;

CREATE POLICY "Admins and owners can update digital services config"
    ON public.digital_services_config
    FOR ALL
    TO authenticated
    USING (
        public.is_platform_admin() 
        OR EXISTS (
            SELECT 1 FROM public.profiles 
            WHERE profiles.id = auth.uid() 
            AND profiles.role IN ('owner', 'admin')
        )
    )
    WITH CHECK (
        public.is_platform_admin() 
        OR EXISTS (
            SELECT 1 FROM public.profiles 
            WHERE profiles.id = auth.uid() 
            AND profiles.role IN ('owner', 'admin')
        )
    );

-- RPC seguro para guardar la configuración de API desde el panel
CREATE OR REPLACE FUNCTION public.save_digital_services_config(
    p_api_key TEXT,
    p_api_secret TEXT,
    p_environment TEXT DEFAULT 'sandbox',
    p_base_url TEXT DEFAULT 'https://recargameya.com/api/v1/public'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_is_authorized boolean;
BEGIN
    SELECT (
        public.is_platform_admin() 
        OR EXISTS (
            SELECT 1 FROM public.profiles 
            WHERE profiles.id = auth.uid() 
            AND profiles.role IN ('owner', 'admin')
        )
    ) INTO v_is_authorized;

    IF NOT v_is_authorized THEN
        RAISE EXCEPTION 'No autorizado para configurar credenciales de API';
    END IF;

    IF EXISTS (SELECT 1 FROM public.digital_services_config) THEN
        UPDATE public.digital_services_config
        SET api_key = trim(p_api_key),
            api_secret = trim(p_api_secret),
            api_environment = p_environment,
            api_base_url = trim(p_base_url),
            updated_at = now();
    ELSE
        INSERT INTO public.digital_services_config (
            api_key,
            api_secret,
            api_environment,
            api_base_url,
            is_active
        ) VALUES (
            trim(p_api_key),
            trim(p_api_secret),
            p_environment,
            trim(p_base_url),
            true
        );
    END IF;

    RETURN true;
END;
$$;
