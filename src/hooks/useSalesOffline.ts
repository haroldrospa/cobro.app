/**
 * Hook para crear ventas con soporte offline completo
 * Las ventas se guardan localmente cuando no hay internet y se sincronizan automáticamente
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { CartItem } from '@/types/pos';
import { offlineDB, OfflineStore } from '@/lib/offlineDB';
import { useOnlineStatus } from './useProductsOffline';

interface CreateSaleData {
    customer_id?: string;
    invoice_type_id: string;
    invoice_type_code?: string;
    is_electronic?: boolean;
    subtotal: number;
    discount_total: number;
    tax_total: number;
    total: number;
    payment_method: string;
    amount_received?: number;
    change_amount?: number;
    split_cash?: number | null;
    split_method?: string | null;
    payment_status?: string;
    due_date?: string;
    items: CartItem[];
    store_id?: string;
    id?: string;
    profile_id?: string;
}

export const useCreateSaleOffline = () => {
    const queryClient = useQueryClient();
    const isOnline = useOnlineStatus();

    return useMutation({
        mutationFn: async (saleData: CreateSaleData) => {
            const saleId = crypto.randomUUID();

            // Obtener store_id y profile_id de forma directa
            const storeId = saleData.store_id || await getLocalStoreId();
            let profileId = saleData.profile_id;
            if (!profileId) {
                const { data: sessionData } = await supabase.auth.getSession();
                profileId = sessionData.session?.user?.id || null;
            }

            if (isOnline) {
                // Modo ONLINE: Facturación directa y ultrarrápida via RPC de 1 roundtrip
                console.log('🌐 Dispositivo online, facturando directamente...');
                try {
                    const result = await saveSaleToSupabase({
                        ...saleData,
                        id: saleId,
                        store_id: storeId || undefined,
                        profile_id: profileId || undefined
                    });

                    const completeSale = {
                        ...saleData,
                        id: result.id || saleId,
                        invoice_number: result.encf || result.invoice_number,
                        customer_id: saleData.customer_id || null,
                        profile_id: profileId,
                        invoice_type_id: saleData.invoice_type_id,
                        subtotal: saleData.subtotal,
                        discount_total: saleData.discount_total,
                        tax_total: saleData.tax_total,
                        total: saleData.total,
                        payment_method: saleData.payment_method,
                        amount_received: saleData.amount_received,
                        change_amount: saleData.change_amount,
                        split_cash: saleData.split_cash,
                        split_method: saleData.split_method,
                        payment_status: saleData.payment_status || 'paid',
                        due_date: saleData.due_date || null,
                        created_at: result.created_at || new Date().toISOString(),
                        synced: true,
                        store_id: storeId,
                        items: saleData.items,
                        is_electronic: result.is_electronic || false,
                        estado_fiscal: result.estado_fiscal || null,
                        encf: result.encf || null,
                        codigo_seguridad: result.codigo_seguridad || null,
                        qrcode_url: result.qrcode_url || null,
                        fecha_firma: result.fecha_firma || null,
                    };

                    // Persistir en IndexedDB de forma no bloqueante
                    offlineDB.put(OfflineStore.SALES, completeSale).catch(console.error);
                    updateLocalSequenceFromOnlineSale(saleData.invoice_type_id, result.invoice_number).catch(console.error);

                    console.log('✅ Venta completada y sincronizada:', result.encf || result.invoice_number);
                    return completeSale;
                } catch (error: any) {
                    console.error('❌ Error en facturación:', error);
                    // Si es una factura electrónica rechazada o con error, relanzar para detener la venta y proteger la secuencia
                    const isInternal = saleData.invoice_type_id === 'FAC' || saleData.invoice_type_code === 'FAC';
                    if (!isInternal && (saleData.is_electronic || isElectronicActive)) {
                        throw error;
                    }
                    // Si falla la conexión durante la subida en facturas tradicionales no electrónicas, continuar con cola offline
                }
            }

            // Modo OFFLINE (o fallback de red): Guardar localmente y encolar
            const isInternal = saleData.invoice_type_id === 'FAC' || saleData.invoice_type_code === 'FAC';
            if (!isInternal && (saleData.is_electronic || isElectronicActive) && saleData.invoice_type_id !== 'COT') {
                throw new Error("Se requiere conexión a internet para certificar y firmar comprobantes electrónicos (e-CF) con la DGII. La venta no fue procesada para proteger la secuencia fiscal.");
            }

            console.warn('🔌 Guardando venta localmente en IndexedDB...');
            const localInvoiceNumber = await generateLocalInvoiceNumber(saleData.invoice_type_id);

            const completeOfflineSale = {
                id: saleId,
                invoice_number: localInvoiceNumber,
                customer_id: saleData.customer_id || null,
                profile_id: profileId,
                invoice_type_id: saleData.invoice_type_id,
                subtotal: saleData.subtotal,
                discount_total: saleData.discount_total,
                tax_total: saleData.tax_total,
                total: saleData.total,
                payment_method: saleData.payment_method,
                amount_received: saleData.amount_received,
                change_amount: saleData.change_amount,
                split_cash: saleData.split_cash,
                split_method: saleData.split_method,
                payment_status: saleData.payment_status || 'paid',
                due_date: saleData.due_date || null,
                created_at: new Date().toISOString(),
                synced: false,
                store_id: storeId,
                items: saleData.items,
            };

            await offlineDB.put(OfflineStore.SALES, completeOfflineSale);
            await offlineDB.addToSyncQueue({
                store: OfflineStore.SALES,
                operation: 'CREATE',
                data: completeOfflineSale,
            });

            // Actualizar stock localmente para modo offline
            const validItems = saleData.items.filter(item => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-5][0-9a-f]{3}-[089ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id));
            if (validItems.length > 0) {
                const fetchedProducts = await Promise.all(
                    validItems.map(item => offlineDB.get<any>(OfflineStore.PRODUCTS, item.id))
                );
                const productsToUpdate: any[] = [];
                for (let i = 0; i < validItems.length; i++) {
                    const item = validItems[i];
                    const product = fetchedProducts[i];
                    if (product) {
                        product.stock = Math.max(0, (product.stock || 0) - item.quantity);
                        productsToUpdate.push(product);
                    }
                }
                if (productsToUpdate.length > 0) {
                    await offlineDB.putBulk(OfflineStore.PRODUCTS, productsToUpdate);
                }
            }

            return completeOfflineSale;
        },
        onMutate: async (newSale) => {
            // Cancelar queries para evitar sobreescritura
            await queryClient.cancelQueries({ queryKey: ['sales'] });
            await queryClient.cancelQueries({ queryKey: ['products'] });

            const previousSales = queryClient.getQueryData(['sales']);
            const previousProducts = queryClient.getQueryData(['products']);

            // Actualización optimista de stock
            queryClient.setQueryData(['products'], (old: any[]) => {
                if (!old) return old;
                return old.map(p => {
                    const saleItem = newSale.items.find(item => item.id === p.id);
                    if (saleItem) {
                        return { ...p, stock: Math.max(0, (p.stock || 0) - saleItem.quantity) };
                    }
                    return p;
                });
            });

            // Actualización optimista de ventas (si existe la query)
            queryClient.setQueryData(['sales'], (old: any[]) => {
                const optimisticSale = {
                    ...newSale,
                    id: newSale.id || crypto.randomUUID(),
                    invoice_number: 'PENDIENTE...',
                    created_at: new Date().toISOString(),
                    synced: false
                };
                return [optimisticSale, ...(old || [])];
            });

            return { previousSales, previousProducts };
        },
        onError: (err, newSale, context) => {
            queryClient.setQueryData(['sales'], context?.previousSales);
            queryClient.setQueryData(['products'], context?.previousProducts);
        },
        onSettled: () => {
            // Only invalidate what actually changes from a sale
            queryClient.invalidateQueries({ queryKey: ['products'] });
            queryClient.invalidateQueries({ queryKey: ['sales'] });
            queryClient.invalidateQueries({ queryKey: ['inventory-movements'] });
        },
    });
};

// Función para generar número de factura local (cuando estamos offline)
async function generateLocalInvoiceNumber(invoiceTypeId: string): Promise<string> {
    // 1. Obtener los tipos de factura cacheados para resolver UUID -> Code
    let typeCode = invoiceTypeId;

    // Si parece ser un UUID (longitud 36), buscar su código real
    if (invoiceTypeId.length > 10) {
        const cachedType = await offlineDB.get<any>(OfflineStore.INVOICE_TYPES, invoiceTypeId);
        if (cachedType && cachedType.code) {
            typeCode = cachedType.code;
        }
    }

    // 2. Obtener las configuraciones de secuencias guardadas localmente
    const settings = await offlineDB.get<any>(OfflineStore.SETTINGS, 'invoice_sequences');

    // Check if electronic billing is active locally
    const storeId = await getLocalStoreId();
    let isElectronicActive = false;
    if (storeId) {
        const alanubeConfig = await offlineDB.get<any>(OfflineStore.SETTINGS, `alanube_config_${storeId}`);
        isElectronicActive = alanubeConfig?.is_active || false;
    }

    // Si no hay configuración, usar un número temporal pero intentando respetar el prefijo
    if (!settings) {
        const timestamp = Date.now();
        return `${typeCode}-OFFLINE-${timestamp}`;
    }

    // 3. Mapear a código electrónico si corresponde para aislar la secuencia
    let effectiveCode = typeCode;
    if (isElectronicActive && effectiveCode !== 'FAC' && effectiveCode !== 'COT') {
        switch (effectiveCode) {
            case 'B01': effectiveCode = 'E31'; break;
            case 'B02': effectiveCode = 'E32'; break;
            case 'B03': effectiveCode = 'E33'; break;
            case 'B04': effectiveCode = 'E34'; break;
            case 'B11': effectiveCode = 'E41'; break;
            case 'B14': effectiveCode = 'E44'; break;
            case 'B15': effectiveCode = 'E45'; break;
            case 'B16': effectiveCode = 'E46'; break;
        }
    }

    // Generar número usando la secuencia aislada del tipo correspondiente
    const sequence = settings[effectiveCode] || { current: 0 };
    sequence.current += 1;

    const isElectronic = effectiveCode.startsWith('E');
    const separator = isElectronic ? '' : '-';
    const padding = isElectronic ? 10 : 8;

    const formattedNumber = `${effectiveCode}${separator}${String(sequence.current).padStart(padding, '0')}`;

    console.log(`🎫 Generando factura offline: Tipo=${effectiveCode} (#${sequence.current}) -> ${formattedNumber}`);

    // Guardar la secuencia actualizada
    await offlineDB.put(OfflineStore.SETTINGS, {
        key: 'invoice_sequences',
        ...settings,
        [effectiveCode]: sequence,
    });

    return formattedNumber;
}

// Función auxiliar para actualizar la secuencia local desde una venta online exitosa
async function updateLocalSequenceFromOnlineSale(invoiceTypeId: string, invoiceNumber: string) {
    try {
        const match = invoiceNumber.match(/\d+$/);
        if (!match || !match[0]) return;

        const currentNumber = parseInt(match[0], 10);
        const settings = await offlineDB.get<any>(OfflineStore.SETTINGS, 'invoice_sequences') || {};
        
        let typeCode = invoiceTypeId;
        if (invoiceTypeId.length > 10) {
            const cachedType = await offlineDB.get<any>(OfflineStore.INVOICE_TYPES, invoiceTypeId);
            if (cachedType && cachedType.code) {
                typeCode = cachedType.code;
            }
        }

        // Solo actualizar si el número es mayor al que tenemos
        const currentSequence = settings[typeCode] || { current: 0 };
        if (currentNumber > (currentSequence.current || 0)) {
            const isElectronic = invoiceNumber.startsWith('E');
            settings[typeCode] = {
                current: currentNumber,
                prefix: isElectronic ? invoiceNumber.slice(0, 3) : `${typeCode}-`
            };

            await offlineDB.put(OfflineStore.SETTINGS, {
                key: 'invoice_sequences',
                ...settings
            });
            console.log('🔄 Secuencia local actualizada desde venta online:', invoiceNumber);
        }
    } catch (e) {
        console.error('Error actualizando secuencia local:', e);
    }
}

// Función auxiliar para obtener el store_id localmente
async function getLocalStoreId(): Promise<string | null> {
    // Intentar obtenerlo del token de sesión almacenado o configuración
    // Por simplicidad, intentamos obtener un perfil cacheado si existe, o usamos null
    // y dejamos que el backend (o la sincronización) lo resuelva si es posible.
    // Una mejor opción es guardar el store_id en 'settings' al loguearse.
    const settings = await offlineDB.get<any>(OfflineStore.SETTINGS, 'user_profile');
    return settings?.store_id || null;
}

// Función para guardar venta en Supabase (cuando hay conexión)
async function saveSaleToSupabase(saleData: CreateSaleData) {
    let profileId = saleData.profile_id;
    if (!profileId) {
        const { data: sessionData } = await supabase.auth.getSession();
        profileId = sessionData.session?.user?.id;
    }
    if (!profileId) throw new Error('Usuario no autenticado');

    let storeId = saleData.store_id;
    if (!storeId) {
        const localSettings = await offlineDB.get<any>(OfflineStore.SETTINGS, 'user_profile');
        storeId = localSettings?.store_id;
    }

    if (!storeId) {
        const { data: profile } = await supabase
            .from('profiles')
            .select('store_id')
            .eq('id', profileId)
            .maybeSingle();

        storeId = profile?.store_id;
    }

    if (!storeId) {
        console.error('CRITICAL: Intentando guardar venta sin store_id');
        throw new Error('No se pudo identificar la tienda (store_id) para esta venta. Por favor recarga la página.');
    }

    // --- RPC PATH: Facturación atómica en 1 solo roundtrip ---
    try {
        console.log('⚡ Ejecutando facturación rápida via RPC...');
        const VIRTUAL_ITEM_IDS = ['surcharge-card', 'previous-debt-payment', 'legal-tip-10'];
        const isValidUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-5][0-9a-f]{3}-[089ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

        const rpcItems = saleData.items
            .filter(item => !VIRTUAL_ITEM_IDS.includes(item.id) && isValidUuid(item.id))
            .map(item => ({
                id: item.id,
                price: item.price,
                quantity: item.quantity,
                tax: item.tax,
                cost_includes_tax: item.cost_includes_tax || false
            }));

        const { data: rpcResult, error: rpcError } = await supabase.rpc('create_sale_transaction_v3', {
            p_sale_id: saleData.id || crypto.randomUUID(),
            p_customer_id: saleData.customer_id || null,
            p_invoice_type_id: saleData.invoice_type_id,
            p_subtotal: saleData.subtotal,
            p_discount_total: saleData.discount_total,
            p_tax_total: saleData.tax_total,
            p_total: saleData.total,
            p_payment_method: saleData.payment_method,
            p_amount_received: saleData.amount_received || null,
            p_change_amount: saleData.change_amount || null,
            p_split_cash: saleData.split_cash || null,
            p_split_method: saleData.split_method || null,
            p_payment_status: saleData.payment_status || 'paid',
            p_due_date: saleData.due_date || null,
            p_store_id: storeId,
            p_profile_id: profileId,
            p_items: rpcItems
        });

        if (rpcError) {
            console.error('❌ RPC create_sale_transaction_v3 falló:', rpcError);
            throw rpcError;
        }

        if (rpcResult) {
            console.log('✅ Facturación rápida via RPC completada con éxito:', rpcResult.invoice_number);

            // Si habían items que no son de inventario (servicios o conceptos directos), insertarlos en sale_items
            const customItems = saleData.items.filter(item => !VIRTUAL_ITEM_IDS.includes(item.id) && !isValidUuid(item.id));
            if (customItems.length > 0) {
                try {
                    const customSaleItems = customItems.map(item => {
                        const taxRate = Number(item.tax) || 0;
                        const qty = Number(item.quantity) || 1;
                        const price = Number(item.price) || 0;
                        const gross = price * qty;
                        let subtotal = gross;
                        let taxAmount = 0;
                        if (item.cost_includes_tax && taxRate > 0) {
                            subtotal = gross / (1 + taxRate);
                            taxAmount = gross - subtotal;
                        } else {
                            taxAmount = gross * taxRate;
                        }
                        return {
                            sale_id: rpcResult.id,
                            product_id: null,
                            quantity: qty,
                            unit_price: price,
                            discount_percentage: 0,
                            tax_percentage: taxRate * 100,
                            subtotal: Number(subtotal.toFixed(2)),
                            discount_amount: 0,
                            tax_amount: Number(taxAmount.toFixed(2)),
                            total: Number(gross.toFixed(2)),
                            store_id: storeId
                        };
                    });
                    await supabase.from('sale_items').insert(customSaleItems);
                } catch (customErr) {
                    console.warn('[useSalesOffline] Error inserting non-inventory items to sale_items:', customErr);
                }
            }

            const fullSalePayload = {
                ...rpcResult,
                items: saleData.items,
                sale_items: saleData.items,
                customer: (saleData as any).customer,
                customer_name: (saleData as any).customer_name,
                customer_rnc: (saleData as any).customer_rnc,
                store_id: storeId,
            };
            try {
                const { offlineDB, OfflineStore } = await import('@/lib/offlineDB');
                await offlineDB.put(OfflineStore.SALES, fullSalePayload);
            } catch (cacheErr) {
                console.warn('[useSalesOffline] Could not cache sale in offlineDB:', cacheErr);
            }

            // Emisión y validación sincrónica de Alanube con reversión automática en caso de rechazo
            const isInternalInvoice = saleData.invoice_type_id === 'FAC' || saleData.invoice_type_code === 'FAC';
            const isElectronic = !isInternalInvoice && saleData.invoice_type_id !== 'COT' && Boolean(
                rpcResult.is_electronic_active || rpcResult.is_electronic || saleData.is_electronic || (typeof rpcResult.invoice_number === "string" && rpcResult.invoice_number.startsWith("E"))
            );

            if (isInternalInvoice) {
                rpcResult.is_electronic = false;
                rpcResult.is_electronic_active = false;
            } else if (isElectronic) {
                console.log('🔌 Alanube e-NCF está activo. Validando y firmando comprobante fiscal en la DGII...');
                const { AlanubeService } = await import('@/services/alanube/AlanubeService');
                const isSigned = await AlanubeService.emitirFacturaElectronica(rpcResult.id, false, fullSalePayload);
                if (!isSigned) {
                    const errorReason = AlanubeService.getLastError(rpcResult.id) || "El comprobante electrónico fue rechazado o no pudo ser firmado por la DGII.";
                    console.warn(`[useSalesOffline] Factura electrónica rechazada. Revertiendo venta para no malutilizar e-NCF: ${errorReason}`);
                    await AlanubeService.rollbackFailedSale(rpcResult.id, errorReason);
                    throw new Error(`Comprobante fiscal rechazado por la DGII: ${errorReason}`);
                }

                // Sincronizar datos oficiales devueltos por la DGII
                const signatureData = AlanubeService.getLatestSignature(rpcResult.id);
                if (signatureData) {
                    rpcResult.encf = signatureData.encf;
                    rpcResult.invoice_number = signatureData.invoice_number || signatureData.encf;
                    rpcResult.codigo_seguridad = signatureData.codigo_seguridad;
                    rpcResult.fecha_firma = signatureData.fecha_firma;
                    rpcResult.qrcode_url = signatureData.qrcode_url;
                    rpcResult.estado_fiscal = signatureData.estado_fiscal;
                }
            }

            return rpcResult;
        }
    } catch (err: any) {
        if (err && (err.code === 'PGRST202' || err.code === '23505' || err.message?.includes('unique constraint') || err.message?.includes('duplicate'))) {
            console.warn('🔄 RPC dio conflicto o no disponible. Usando fallback con recuperación automática de secuencia...', err);
        } else {
            console.error('❌ Error crítico en RPC de facturación:', err);
            throw err;
        }
    }

    // --- FALLBACK CLÁSICO POR JS ---
    let traditionalCode = saleData.invoice_type_code || saleData.invoice_type_id;

    if (traditionalCode.length > 10) {
        const { data: invoiceTypeData } = await supabase
            .from('invoice_types')
            .select('code')
            .eq('id', saleData.invoice_type_id)
            .single();
        if (invoiceTypeData?.code) {
            traditionalCode = invoiceTypeData.code;
        }
    }

    let isElectronicActive = (saleData.invoice_type_id === 'FAC' || saleData.invoice_type_code === 'FAC') ? false : saleData.is_electronic;
    if (isElectronicActive === undefined) {
        const { data: alanubeConfig } = await supabase
            .from('alanube_config')
            .select('is_active')
            .eq('store_id', storeId)
            .maybeSingle();
        isElectronicActive = alanubeConfig?.is_active || false;
    }

    let effectiveSeqCode = traditionalCode;
    if (isElectronicActive && effectiveSeqCode !== 'FAC' && effectiveSeqCode !== 'COT') {
        switch (effectiveSeqCode) {
            case 'B01': effectiveSeqCode = 'E31'; break;
            case 'B02': effectiveSeqCode = 'E32'; break;
            case 'B03': effectiveSeqCode = 'E33'; break;
            case 'B04': effectiveSeqCode = 'E34'; break;
            case 'B11': effectiveSeqCode = 'E41'; break;
            case 'B14': effectiveSeqCode = 'E44'; break;
            case 'B15': effectiveSeqCode = 'E45'; break;
            case 'B16': effectiveSeqCode = 'E46'; break;
        }
    }

    let attempts = 0;
    const maxAttempts = 3;
    let finalSale = null;
    let highestTriedNumber = 0;

    while (attempts < maxAttempts) {
        attempts++;
        try {
            let currentSeqNumber = 0;
            let sequenceRowId = null;

            if (storeId) {
                const { data: seqData } = await supabase
                    .from('invoice_sequences')
                    .select('id, current_number')
                    .eq('invoice_type_id', effectiveSeqCode)
                    .eq('store_id', storeId)
                    .maybeSingle();

                if (seqData) {
                    currentSeqNumber = seqData.current_number;
                    sequenceRowId = seqData.id;
                }
            }

            const nextNumber = Math.max(currentSeqNumber + 1, highestTriedNumber + 1);
            
            const isElectronic = effectiveSeqCode.startsWith('E');
            const separator = isElectronic ? '' : '-';
            const padding = isElectronic ? 10 : 8;

            const formattedInvoiceNumber = `${effectiveSeqCode}${separator}${String(nextNumber).padStart(padding, '0')}`;

            const { data: sale, error: saleError } = await supabase
                .from('sales')
                .insert([{
                    id: saleData.id,
                    invoice_number: formattedInvoiceNumber,
                    customer_id: saleData.customer_id || null,
                    invoice_type_id: saleData.invoice_type_id,
                    subtotal: saleData.subtotal,
                    discount_total: saleData.discount_total,
                    tax_total: saleData.tax_total,
                    total: saleData.total,
                    payment_method: saleData.payment_method,
                    amount_received: saleData.amount_received,
                    change_amount: saleData.change_amount,
                    split_cash: saleData.split_cash || null,
                    split_method: saleData.split_method || null,
                    payment_status: saleData.payment_status || 'paid',
                    due_date: saleData.due_date || null,
                    store_id: storeId || null,
                    profile_id: profileId
                }])
                .select()
                .single();

            if (saleError) {
                const errorMsg = saleError.message || '';

                if (saleError.code === '23505' || errorMsg.includes('unique constraint') || errorMsg.includes('duplicate')) {
                    // BULLETPROOF IDEMPOTENCY CHECK:
                    // En vez de depender del texto del error ('sales_pkey'), verificamos directamente
                    // si la venta ya se insertó (ej. por el RPC que triunfó pero dio timeout al cliente)
                    const { data: checkExisting } = await supabase
                        .from('sales')
                        .select('id')
                        .eq('id', saleData.id!)
                        .maybeSingle();

                    if (checkExisting) {
                        console.log('✅ La venta ya existe por ID (idempotencia comprobada). Recuperando registro...');
                        const { data: existingSale } = await supabase
                            .from('sales')
                            .select()
                            .eq('id', saleData.id!)
                            .single();
                        if (existingSale) {
                            finalSale = existingSale;
                            break;
                        }
                    }

                    // Si NO fue por el ID, entonces fue choque de secuencia (invoice_number). Reintentamos.
                    console.warn(`Choque de secuencia detectado (intento ${attempts}). Reintentando...`);
                    highestTriedNumber = Math.max(highestTriedNumber, nextNumber);
                    await new Promise(resolve => setTimeout(resolve, Math.random() * 300 + 100)); // Reducido a 100-400ms
                    continue;
                }
                throw saleError;
            }

            if (sequenceRowId) {
                await supabase
                    .from('invoice_sequences')
                    .update({ current_number: nextNumber, updated_at: new Date().toISOString() })
                    .eq('id', sequenceRowId)
                    .lt('current_number', nextNumber);
            } else if (storeId) {
                await supabase.from('invoice_sequences').insert({
                    store_id: storeId,
                    invoice_type_id: effectiveSeqCode,
                    current_number: nextNumber
                });
            }

            finalSale = sale;
            break;

        } catch (err: any) {
            if (attempts === maxAttempts) throw err;
            if (!err.message?.includes('duplicate') && !err.message?.includes('unique constraint')) throw err;
        }
    }

    if (!finalSale) throw new Error('No se pudo generar número de factura único tras varios intentos');

    const totalSubtotal = saleData.items.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    const saleItems = saleData.items.map(item => {
        const taxRate = item.tax || 0.18;
        const itemSubtotal = item.price * item.quantity;
        const itemProportion = totalSubtotal > 0 ? itemSubtotal / totalSubtotal : 0;
        const itemDiscountAmount = saleData.discount_total * itemProportion;
        const itemDiscountPercentage = itemSubtotal > 0 ? (itemDiscountAmount / itemSubtotal) * 100 : 0;
        const itemAfterDiscount = itemSubtotal - itemDiscountAmount;

        let finalItemTaxAmount, finalItemTotal;

        if (item.cost_includes_tax) {
            finalItemTotal = itemAfterDiscount;
            const baseNet = finalItemTotal / (1 + taxRate);
            finalItemTaxAmount = finalItemTotal - baseNet;
        } else {
            finalItemTaxAmount = itemAfterDiscount * taxRate;
            finalItemTotal = itemAfterDiscount + finalItemTaxAmount;
        }

        const isValidUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-5][0-9a-f]{3}-[089ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id);

        return {
            sale_id: finalSale.id,
            product_id: isValidUuid ? item.id : null,
            quantity: item.quantity,
            unit_price: item.price,
            discount_percentage: itemDiscountPercentage,
            tax_percentage: taxRate * 100,
            subtotal: itemSubtotal,
            discount_amount: itemDiscountAmount,
            tax_amount: finalItemTaxAmount,
            total: finalItemTotal
        };
    });

    const { error: itemsError } = await supabase
        .from('sale_items')
        .insert(saleItems);

    if (itemsError) throw itemsError;

    const validItems = saleData.items.filter(item =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-5][0-9a-f]{3}-[089ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id)
    );

    await Promise.all(validItems.map(async (item) => {
        const { data: product } = await supabase
            .from('products')
            .select('stock')
            .eq('id', item.id)
            .single();

        const updateAndRecipePromises: Promise<any>[] = [];

        if (product) {
            const newStock = Math.max(0, (product.stock || 0) - item.quantity);
            updateAndRecipePromises.push(
                supabase.from('products').update({ stock: newStock }).eq('id', item.id)
            );
        }

        try {
            const { data: recipes } = await supabase
                .from('product_recipes')
                .select('ingredient_id, quantity')
                .eq('product_id', item.id);

            if (recipes && recipes.length > 0) {
                const recipeDeductions = recipes.map(recipe =>
                    supabase.rpc('decrement_ingredient_stock', {
                        p_ingredient_id: recipe.ingredient_id,
                        p_amount: recipe.quantity * item.quantity,
                    })
                );
                updateAndRecipePromises.push(...recipeDeductions);
            }

            // Deduct ingredient stock for attached extras
            if (item.selectedExtras && item.selectedExtras.length > 0) {
                for (const extra of item.selectedExtras) {
                    if (extra.ingredient_id) {
                        const ingId = extra.ingredient_id.startsWith('ing-') ? extra.ingredient_id.replace('ing-', '') : extra.ingredient_id;
                        updateAndRecipePromises.push(
                            supabase.rpc('decrement_ingredient_stock', {
                                p_ingredient_id: ingId,
                                p_amount: (extra.quantity || 1) * item.quantity,
                            })
                        );
                    } else if (extra.id) {
                        // Check if extra ID has a recipe
                        const { data: extraRecipes } = await supabase
                            .from('product_recipes')
                            .select('ingredient_id, quantity')
                            .eq('product_id', extra.id);

                        if (extraRecipes && extraRecipes.length > 0) {
                            extraRecipes.forEach(er => {
                                updateAndRecipePromises.push(
                                    supabase.rpc('decrement_ingredient_stock', {
                                        p_ingredient_id: er.ingredient_id,
                                        p_amount: er.quantity * (extra.quantity || 1) * item.quantity,
                                    })
                                );
                            });
                        }
                    }
                }
            }
        } catch (recipeErr) {
            console.warn('⚠️ No se pudieron descontar ingredientes de receta:', recipeErr);
        }

        await Promise.all(updateAndRecipePromises);
    }));

    // Emisión de Alanube sincrónica con reversión en caso de rechazo
    const isInternalFallback = saleData.invoice_type_id === 'FAC' || saleData.invoice_type_code === 'FAC';
    const isElectronicFallback = !isInternalFallback && saleData.invoice_type_id !== 'COT' && isElectronicActive && Boolean(storeId);
    if (isElectronicFallback) {
        console.log('🔌 Alanube e-NCF está activo (fallback). Validando y firmando comprobante fiscal en la DGII...');
        const fullFallbackSale = {
            ...finalSale,
            items: saleData.items,
            sale_items: saleData.items,
            customer: (saleData as any).customer,
            customer_name: (saleData as any).customer_name,
            customer_rnc: (saleData as any).customer_rnc,
            store_id: storeId,
        };
        const { AlanubeService } = await import('@/services/alanube/AlanubeService');
        const isSigned = await AlanubeService.emitirFacturaElectronica(finalSale.id, false, fullFallbackSale);
        if (!isSigned) {
            const errorReason = AlanubeService.getLastError(finalSale.id) || "El comprobante electrónico fue rechazado o no pudo ser firmado por la DGII.";
            console.warn(`[useSalesOffline] Factura electrónica rechazada en fallback. Revirtiendo: ${errorReason}`);
            await AlanubeService.rollbackFailedSale(finalSale.id, errorReason);
            throw new Error(`Comprobante fiscal rechazado por la DGII: ${errorReason}`);
        }

        const signatureData = AlanubeService.getLatestSignature(finalSale.id);
        if (signatureData) {
            finalSale.encf = signatureData.encf;
            finalSale.invoice_number = signatureData.invoice_number || signatureData.encf;
            finalSale.codigo_seguridad = signatureData.codigo_seguridad;
            finalSale.fecha_firma = signatureData.fecha_firma;
            finalSale.qrcode_url = signatureData.qrcode_url;
            finalSale.estado_fiscal = signatureData.estado_fiscal;
        }
    }

    return finalSale;
}
