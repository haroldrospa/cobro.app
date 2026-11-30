import { supabase } from '@/integrations/supabase/client';
import { DigitalServicesConfig, InvoiceQueryResult, PrepaidMeterResult } from '@/types/digitalServices';

// Helpers para computar SHA-256 y HMAC-SHA256 usando Web Crypto API nativo
async function sha256Hex(data: string): Promise<string> {
  const encoder = new TextEncoder();
  const hashBuf = await crypto.subtle.digest('SHA-256', encoder.encode(data));
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const messageData = encoder.encode(message);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign('HMAC', cryptoKey, messageData);
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface RecargameyaSalePayload {
  carrier: string;
  phone: string;
  amount: number;
  service_type: 'recharge' | 'data_package' | 'bill_payment' | 'prepaid_power' | 'remittance';
  target_name?: string;
  package_id?: string;
  commission?: number;
  cost_amount?: number;
  metadata?: any;
}

export class RecargameyaService {
  private static DEFAULT_API_KEY = 'pk_sandbox_UEWVseb7nfvpqEpzOAtqy1DZtmGCdyQ7';
  private static DEFAULT_SECRET_KEY = 'sk_sandbox_sGBhA4YrrxDDoJfovfaYn2MHQIJ7iMM1PBeBiu5SgowcfzU8';

  /**
   * Resuelve el endpoint base adecuado (usa proxy de Vite en localhost para evitar CORS)
   */
  private static resolveUrl(endpoint: string, baseUrl?: string): { url: string; requestPath: string } {
    const isBrowser = typeof window !== 'undefined';
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

    // Si estamos en navegador y en entorno local, usamos el proxy de Vite para evitar bloqueos CORS
    if (isBrowser && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      return {
        url: `/api-recargameya${cleanEndpoint}`,
        requestPath: `/api/v1/public${cleanEndpoint}`
      };
    }

    const base = (baseUrl || 'https://recargameya.com/api/v1/public').replace(/\/+$/, '');
    const fullUrl = `${base}${cleanEndpoint}`;
    const parsed = new URL(fullUrl);
    return {
      url: fullUrl,
      requestPath: parsed.pathname
    };
  }

  /**
   * Realiza una petición firmada con HMAC-SHA256 a la API oficial de RecargameYa
   */
  public static async callApi(params: {
    endpoint: string;
    method: 'GET' | 'POST';
    apiKey?: string;
    secretKey?: string;
    baseUrl?: string;
    queryParams?: Record<string, string>;
    body?: any;
  }): Promise<{ status: number; ok: boolean; data: any }> {
    const apiKey = (params.apiKey || this.DEFAULT_API_KEY).trim();
    const secretKey = (params.secretKey || this.DEFAULT_SECRET_KEY).trim();
    const { url, requestPath } = this.resolveUrl(params.endpoint, params.baseUrl);

    let finalUrl = url;
    if (params.queryParams && Object.keys(params.queryParams).length > 0) {
      const q = new URLSearchParams(params.queryParams);
      finalUrl += `?${q.toString()}`;
    }

    const timestamp = Math.floor(Date.now() / 1000).toString();
    let bodyBytesStr = '';
    if (params.method === 'POST' && params.body !== undefined && params.body !== null) {
      bodyBytesStr = typeof params.body === 'string' ? params.body : JSON.stringify(params.body);
    }

    const sha256Body = bodyBytesStr
      ? await sha256Hex(bodyBytesStr)
      : 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

    // Cadena canónica oficial RecargameYa (separada por \n LF)
    const canonicalString = `${timestamp}\n${params.method}\n${requestPath}\n${sha256Body}`;
    const signature = await hmacSha256Hex(secretKey, canonicalString);

    const headers: Record<string, string> = {
      'X-API-Key': apiKey,
      'X-API-Timestamp': timestamp,
      'X-API-Signature': signature,
    };

    if (params.method === 'POST') {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(finalUrl, {
      method: params.method,
      headers,
      body: params.method === 'POST' && bodyBytesStr ? bodyBytesStr : undefined,
    });

    const responseText = await response.text();
    let responseJson: any = null;
    try {
      responseJson = JSON.parse(responseText);
    } catch {
      responseJson = { raw: responseText };
    }

    return {
      status: response.status,
      ok: response.ok,
      data: responseJson,
    };
  }

  /**
   * Verifica la conectividad y el balance en la cuenta de RecargameYa
   */
  public static async checkHealth(config?: DigitalServicesConfig | null): Promise<any> {
    const apiKey = config?.api_key || this.DEFAULT_API_KEY;
    const secretKey = config?.api_secret || this.DEFAULT_SECRET_KEY;
    const baseUrl = config?.api_base_url || 'https://recargameya.com/api/v1/public';

    // 1. Probar endpoint /balance
    const balanceRes = await this.callApi({
      endpoint: '/balance',
      method: 'GET',
      apiKey,
      secretKey,
      baseUrl
    });

    if (balanceRes.ok && balanceRes.data) {
      return {
        ok: true,
        mode: apiKey.startsWith('pk_live_') ? 'production' : 'sandbox',
        data: balanceRes.data.data || balanceRes.data,
        status: balanceRes.status
      };
    }

    // 2. Probar endpoint /health como fallback
    const healthRes = await this.callApi({
      endpoint: '/health',
      method: 'GET',
      apiKey,
      secretKey,
      baseUrl
    });

    if (healthRes.ok) {
      return {
        ok: true,
        mode: apiKey.startsWith('pk_live_') ? 'production' : 'sandbox',
        data: healthRes.data.data || healthRes.data,
        status: healthRes.status
      };
    }

    const errMsg = balanceRes.data?.detail?.message || balanceRes.data?.message || balanceRes.data?.error || `Error ${balanceRes.status} al conectar`;
    throw new Error(errMsg);
  }

  /**
   * Consulta una factura de servicio público
   */
  public static async queryInvoice(
    companyId: string,
    contractNumber: string,
    config?: DigitalServicesConfig | null
  ): Promise<InvoiceQueryResult> {
    const apiKey = config?.api_key || this.DEFAULT_API_KEY;
    const secretKey = config?.api_secret || this.DEFAULT_SECRET_KEY;
    const baseUrl = config?.api_base_url || 'https://recargameya.com/api/v1/public';

    const res = await this.callApi({
      endpoint: '/invoice/query',
      method: 'POST',
      apiKey,
      secretKey,
      baseUrl,
      body: { company_id: companyId, contract_number: contractNumber }
    });

    if (res.ok && res.data?.data) {
      return res.data.data as InvoiceQueryResult;
    }

    // En sandbox simular consulta si la API no devuelve factura
    if (apiKey.startsWith('pk_sandbox_')) {
      return {
        contract_number: contractNumber,
        company_id: companyId,
        subscriber_name: 'CLIENTE PRUEBAS SANDBOX',
        amount_due: 1250.0,
        minimum_amount: 500.0,
        due_date: new Date(Date.now() + 86400000 * 5).toISOString().split('T')[0],
        invoice_id: `INV-${Date.now().toString().slice(-6)}`,
        status: 'pending',
      };
    }

    const err = res.data?.detail?.message || res.data?.message || res.data?.error || 'No se pudo consultar la factura.';
    throw new Error(err);
  }

  /**
   * Consulta un medidor de luz prepago
   */
  public static async queryPrepaidAccount(
    provider: string,
    contract: string,
    config?: DigitalServicesConfig | null
  ): Promise<PrepaidMeterResult> {
    const apiKey = config?.api_key || this.DEFAULT_API_KEY;
    const secretKey = config?.api_secret || this.DEFAULT_SECRET_KEY;
    const baseUrl = config?.api_base_url || 'https://recargameya.com/api/v1/public';

    const res = await this.callApi({
      endpoint: '/light/prepaid/account',
      method: 'GET',
      apiKey,
      secretKey,
      baseUrl,
      queryParams: { provider, contract }
    });

    if (res.ok && res.data?.data) {
      return res.data.data as PrepaidMeterResult;
    }

    if (apiKey.startsWith('pk_sandbox_')) {
      return {
        provider,
        contract,
        subscriber_name: 'MARIA RODRIGUEZ (MEDIDOR PRUEBAS)',
        meter_number: contract,
        address: 'Santo Domingo, R.D.',
        status: 'active',
      };
    }

    const err = res.data?.detail?.message || res.data?.message || res.data?.error || 'No se pudo consultar el medidor.';
    throw new Error(err);
  }

  /**
   * Procesa la venta de recarga, paquete, factura o luz prepago.
   * Llama a la API de RecargameYa y registra la transacción atómicamente en la base de datos de CobroApp.
   */
  public static async processSale(
    payload: RecargameyaSalePayload,
    storeId: string,
    config?: DigitalServicesConfig | null,
    wallet?: any
  ): Promise<any> {
    if (!storeId) throw new Error('No se detectó el comercio actual.');
    if (!payload.amount || payload.amount <= 0) throw new Error('El monto debe ser mayor a 0.');

    const apiKey = (config?.api_key || this.DEFAULT_API_KEY).trim();
    const secretKey = (config?.api_secret || this.DEFAULT_SECRET_KEY).trim();
    const baseUrl = config?.api_base_url || 'https://recargameya.com/api/v1/public';
    const isSandbox = apiKey.startsWith('pk_sandbox_');

    // 1. Validar saldo disponible en la billetera de CobroApp
    const availableBalance = Number(wallet?.balance || 0) + Number(wallet?.credit_limit || 0);
    const costAmount = payload.cost_amount !== undefined ? Number(payload.cost_amount) : payload.amount;
    const commission = payload.commission !== undefined ? Number(payload.commission) : 0;

    if (availableBalance < costAmount) {
      throw new Error(
        `Saldo insuficiente en tu billetera de servicios. Saldo disponible: RD$ ${availableBalance.toFixed(2)}, Costo requerido: RD$ ${costAmount.toFixed(2)}. Por favor recarga tu saldo.`
      );
    }

    const clientRefId = `REF-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    let externalTxnId = `TXN-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const customMetadata: any = { ...(payload.metadata || {}) };
    let apiSuccess = false;

    // 2. Determinar endpoint y payload oficial de RecargameYa
    let endpoint = '/recharge';
    let apiPayload: any = {
      client_reference_id: clientRefId,
      carrier: payload.carrier.toLowerCase(),
      phone: payload.phone.replace(/\D/g, ''),
      amount: payload.amount,
    };

    if (payload.service_type === 'data_package' && payload.package_id) {
      endpoint = '/data-package';
      apiPayload = {
        client_reference_id: clientRefId,
        carrier: payload.carrier.toLowerCase(),
        phone: payload.phone.replace(/\D/g, ''),
        package_id: payload.package_id,
      };
    } else if (payload.service_type === 'bill_payment') {
      endpoint = '/invoice/pay';
      apiPayload = {
        client_reference_id: clientRefId,
        company_id: payload.carrier,
        contract_number: payload.phone,
        amount: payload.amount,
      };
    } else if (payload.service_type === 'prepaid_power') {
      endpoint = '/light/prepaid/charge';
      apiPayload = {
        client_reference_id: clientRefId,
        provider: payload.carrier,
        contract: payload.phone,
        amount: payload.amount,
      };
    } else if (payload.service_type === 'remittance') {
      endpoint = '/remittance/send';
      apiPayload = {
        client_reference_id: clientRefId,
        wallet_type: payload.carrier.toLowerCase(),
        phone: payload.phone.replace(/\D/g, ''),
        amount: payload.amount,
        recipient_name: payload.target_name || 'Cliente Remesa',
      };
    }

    // 3. Ejecutar petición a RecargameYa
    try {
      const apiRes = await this.callApi({
        endpoint,
        method: 'POST',
        apiKey,
        secretKey,
        baseUrl,
        body: apiPayload
      });

      if (apiRes.ok && apiRes.data && apiRes.data.ok !== false) {
        apiSuccess = true;
        const resData = apiRes.data.data || apiRes.data;
        if (resData?.id) externalTxnId = resData.id;
        if (resData?.pin) customMetadata.pin = resData.pin;
        if (resData?.token) customMetadata.token = resData.token;
        if (resData?.kwh) customMetadata.kwh = resData.kwh;
      } else {
        const errDetail = apiRes.data?.detail?.message || apiRes.data?.message || apiRes.data?.error || `Error ${apiRes.status}`;

        // Si es sandbox y la cuenta API no tiene saldo todavía (insufficient_balance),
        // permitimos completar la transacción en modo sandbox para que el usuario pueda probar el POS y recibos sin bloqueo
        const isInsufficientApiBalance =
          apiRes.status === 402 ||
          (typeof errDetail === 'string' && errDetail.toLowerCase().includes('insufficient_balance'));

        if (isSandbox && isInsufficientApiBalance) {
          console.warn('[RecargameYa Sandbox] Balance API agotado en RecargameYa. Simulando transacción para pruebas locales.');
          customMetadata.sandbox_simulation = true;
          customMetadata.sandbox_notice = 'Aprobado en modo pruebas (Saldo API RecargameYa en RD$ 0.00)';
          if (payload.service_type === 'prepaid_power') {
            const pinDigits = Array.from({ length: 20 }, () => Math.floor(Math.random() * 10)).join('');
            const formattedPin = pinDigits.match(/.{1,4}/g)?.join('-') || pinDigits;
            customMetadata.pin = formattedPin;
            customMetadata.token = formattedPin;
            customMetadata.kwh = (payload.amount / 8.5).toFixed(1);
          }
          apiSuccess = true;
        } else {
          throw new Error(errDetail);
        }
      }
    } catch (apiErr: any) {
      if (!isSandbox) throw apiErr;
      if (apiErr.message?.includes('insufficient_balance') || apiErr.message?.includes('Balance insuficiente')) {
        customMetadata.sandbox_simulation = true;
        apiSuccess = true;
      } else {
        throw apiErr;
      }
    }

    // 4. Registrar la venta en Supabase de forma atómica (actualiza billetera, movimientos e historial)
    const { data: recordResult, error: recordError } = await (supabase.rpc as any)(
      'record_digital_service_sale',
      {
        p_store_id: storeId,
        p_service_type: payload.service_type,
        p_carrier: payload.carrier,
        p_target_number: payload.phone,
        p_target_name: payload.target_name || null,
        p_amount: payload.amount,
        p_amount_charged: costAmount,
        p_commission: commission,
        p_client_reference_id: clientRefId,
        p_external_id: externalTxnId,
        p_metadata: customMetadata,
      }
    );

    if (recordError) {
      console.error('[RecargameYa] Error al registrar venta en base de datos:', recordError);
      throw new Error(`Servicio procesado pero falló el registro: ${recordError.message}`);
    }

    return {
      id: recordResult?.transaction_id || externalTxnId,
      carrier: payload.carrier,
      service_type: payload.service_type,
      target_number: payload.phone,
      target_name: payload.target_name || customMetadata.customer_name,
      amount: payload.amount,
      amount_charged: costAmount,
      commission: commission,
      client_reference_id: clientRefId,
      pin: customMetadata.pin,
      token: customMetadata.token,
      kwh: customMetadata.kwh,
      is_simulated: customMetadata.sandbox_simulation || false,
      payment_method: customMetadata.payment_method || 'cash',
      amount_received: customMetadata.amount_received ?? payload.amount,
      change_due: customMetadata.change_due ?? 0,
      customer_name: customMetadata.customer_name || payload.target_name,
      payment_reference: customMetadata.payment_reference,
      metadata: customMetadata,
    };
  }
}
