/**
 * 💳 Mercado Pago: reglas puras (sin Firebase ni internet), para poder probarlas.
 *
 * Circuito:
 *  1. El cliente (minorista o invitado) confirma el pedido eligiendo "Mercado Pago": el pedido se guarda
 *     como siempre (con el stock descontado) y con pagoMercadoPago.estado = 'iniciado'.
 *  2. La función mpCrearPago revisa el pedido (precios, dólar y descuentos contra la base) y arma el pago
 *     en Mercado Pago ("preferencia"). El cliente paga en la página de Mercado Pago.
 *  3. Mercado Pago avisa (webhook) y/o el cliente vuelve al link del pedido: en los dos casos se CONSULTA
 *     el pago a Mercado Pago (nunca se cree lo que dice el aviso) y se guarda el estado en el pedido.
 *  4. Si a las 24 h no se pagó, el pedido se cancela solo y vuelve el stock (mpVencerPedidos).
 */

'use strict';

const crypto = require('crypto');

const HORAS_VENCIMIENTO = 24;
const MS_HORA = 60 * 60 * 1000;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n) => Number(n) || 0;

/** Estados guardados en pedido.pagoMercadoPago.estado */
const ESTADOS = ['iniciado', 'pendiente', 'aprobado', 'rechazado', 'vencido', 'devuelto'];

// ------------------------------------------------------------------
// Fechas
// ------------------------------------------------------------------

/** Fecha (Date) de un Timestamp de Firestore, un ISO o un número */
function aFecha(v) {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate();
  if (typeof v._seconds === 'number') return new Date(v._seconds * 1000);
  if (typeof v.seconds === 'number') return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/** Cuándo vence el pago del pedido (24 h desde que se creó) */
function venceEn(pedido) {
  const creado = aFecha(pedido && pedido.pagoMercadoPago && pedido.pagoMercadoPago.creado);
  return creado ? new Date(creado.getTime() + HORAS_VENCIMIENTO * MS_HORA) : null;
}

/**
 * ¿Hay que cancelar el pedido por falta de pago?
 *  - Solo pedidos con Mercado Pago, sin pago aprobado ni en revisión, y pasadas las 24 h.
 *  - "pendiente" (Mercado Pago lo está revisando) se espera: si después se rechaza, se cancela en la vuelta siguiente.
 */
function debeVencer(pedido, ahora = new Date()) {
  if (!pedido || pedido.metodoPago !== 'mercadopago') return false;
  const pago = pedido.pagoMercadoPago || {};
  if (['aprobado', 'pendiente', 'devuelto', 'vencido'].includes(pago.estado)) return false;
  if (pedido.cobroDespacho && pedido.cobroDespacho.anulado !== true) return false;
  const vence = venceEn(pedido);
  return !!vence && ahora.getTime() >= vence.getTime();
}

// ------------------------------------------------------------------
// Validación del monto (el pedido lo arma el navegador: se revisa contra la base)
// ------------------------------------------------------------------

/** Precio más bajo con el que hoy se puede vender el producto a un minorista (oferta o lista) */
function precioMinimoVigente(productoData, item) {
  let fuente = productoData || {};
  if (Array.isArray(fuente.variantes) && item && item.codigoBarras) {
    const v = fuente.variantes.find((x) => x && x.codigoBarras === item.codigoBarras);
    if (v) {
      fuente = Object.assign({}, fuente);
      for (const c of ['precioMinorista', 'precioOferta', 'oferta', 'moneda']) if (v[c] != null) fuente[c] = v[c];
    }
  }
  const lista = num(fuente.precioMinorista);
  const oferta = fuente.oferta && num(fuente.precioOferta) > 0 ? num(fuente.precioOferta) : 0;
  const candidatos = [lista, oferta].filter((p) => p > 0);
  return { precio: candidatos.length ? Math.min(...candidatos) : 0, moneda: fuente.moneda || 'ARS' };
}

/**
 * Revisa que el total del pedido sea coherente con los precios de la base, el dólar y los descuentos.
 * Es una protección contra pedidos armados a mano con precios falsos (el pago se confirma solo).
 * @param ctx { productos: Map<itemIndex, data|null>, equipos: Map<equipoId, data|null>, dolar, dolarJC,
 *              cupon: data|null, valorPunto }
 * @returns { ok, motivo, total }
 */
function validarMontoPedido(pedido, ctx) {
  const mal = (motivo) => ({ ok: false, motivo, total: 0 });
  const carrito = Array.isArray(pedido && pedido.carrito) ? pedido.carrito : [];
  if (!carrito.length) return mal('El pedido no tiene productos.');
  if (pedido.metodoPago !== 'mercadopago') return mal('El pedido no se pidió con Mercado Pago.');
  if (pedido.pagoTransferencia) return mal('El pedido tiene descuento por transferencia.');

  const TOL = 0.995;          // 0,5 % de tolerancia por redondeos
  const COT_MIN = 0.8;        // el dólar guardado no puede ser mucho menor que el de hoy
  let productos = 0;
  let equipos = 0;

  for (let i = 0; i < carrito.length; i++) {
    const item = carrito[i] || {};
    const cantidad = num(item.cantidad);
    if (!(cantidad > 0) || cantidad !== Math.floor(cantidad)) return mal(`Cantidad inválida en "${item.nombre || 'producto'}".`);
    const precio = num(item.precioFinal);
    if (!(precio > 0)) return mal(`Precio inválido en "${item.nombre || 'producto'}".`);

    if (item.tipo === 'equipo' && item.equipoId) {
      const eq = ctx.equipos.get(item.equipoId);
      if (!eq) return mal(`No se encontró el equipo "${item.nombre || ''}".`);
      if (!eq.venta || eq.venta.pedidoId !== pedido.id) return mal(`El equipo "${item.nombre || ''}" no está reservado para este pedido.`);
      if (cantidad !== 1) return mal('Un equipo se vende de a uno.');
      const lista = num(eq.precioMinorista);
      if ((eq.moneda || 'USD') !== (item.moneda || 'ARS') || precio < lista * TOL) return mal(`El precio de "${item.nombre}" no coincide.`);
      let cot = 1;
      if (item.moneda === 'USD') {
        cot = num(item.cotizacionDolar) || num(pedido.cotizacionDolarJC) || num(pedido.cotizacionDolar);
        const hoy = num(ctx.dolarJC) || num(ctx.dolar);
        if (!(cot > 0) || (hoy > 0 && cot < hoy * COT_MIN)) return mal('La cotización del dólar del pedido no es válida.');
      }
      equipos += precio * cot;
      continue;
    }

    const data = ctx.productos.get(i);
    if (!data) return mal(`No se encontró el producto "${item.nombre || ''}".`);
    const vigente = precioMinimoVigente(data, item);
    if (!(vigente.precio > 0)) return mal(`El producto "${item.nombre || ''}" no tiene precio.`);
    if ((item.moneda || 'ARS') !== vigente.moneda) return mal(`La moneda de "${item.nombre}" no coincide.`);
    if (precio < vigente.precio * TOL) return mal(`El precio de "${item.nombre}" no coincide con el de la tienda.`);
    let cot = 1;
    if (item.moneda === 'USD') {
      cot = num(item.cotizacionDolar) || num(pedido.cotizacionDolar);
      const hoy = num(ctx.dolar);
      if (!(cot > 0) || (hoy > 0 && cot < hoy * COT_MIN)) return mal('La cotización del dólar del pedido no es válida.');
    }
    productos += precio * cot * cantidad;
  }

  productos = r2(productos);
  equipos = r2(equipos);

  // Descuento máximo posible: cupón + puntos (solo sobre productos). Con Mercado Pago no hay descuento por transferencia.
  let descMax = 0;
  const cupon = ctx.cupon;
  if (pedido.cupon && pedido.cupon.id) {
    if (!cupon) return mal('No se encontró el cupón del pedido.');
    if (cupon.tipo === 'porcentaje') descMax += productos * Math.min(100, num(cupon.valor)) / 100;
    else if (cupon.tipo === 'monto') descMax += num(cupon.valor);
  }
  descMax += Math.max(0, num(pedido.puntosUsados)) * (num(ctx.valorPunto) || 50);
  descMax = Math.min(productos, descMax);

  const total = r2(num(pedido.total));
  const minimo = r2((productos - descMax) * TOL + equipos * TOL);
  const maximo = r2(productos + equipos + 1);
  if (!(total > 0)) return mal('El pedido no tiene un total válido.');
  if (total < minimo - 1) return mal('El total del pedido no coincide con los precios de la tienda.');
  if (total > maximo) return mal('El total del pedido es mayor que la suma de los productos.');
  return { ok: true, motivo: null, total };
}

// ------------------------------------------------------------------
// Preferencia (el "pago" que se arma en Mercado Pago)
// ------------------------------------------------------------------

function emailValido(m) {
  return typeof m === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.trim()) ? m.trim() : null;
}

/**
 * Cuerpo para POST /checkout/preferences.
 * Un solo renglón con el total del pedido (cupones/puntos ya aplicados): así el monto coincide siempre.
 * Sin medios "en efectivo" (Rapipago / Pago Fácil): el pedido vence a las 24 h.
 */
function armarPreferencia(pedido, total, opciones) {
  const { sitio, urlWebhook, tienda = 'JC Exclusivo', ahora = new Date() } = opciones || {};
  const nro = pedido.nroPedido != null ? pedido.nroPedido : '';
  const vence = venceEn(pedido) || new Date(ahora.getTime() + HORAS_VENCIMIENTO * MS_HORA);
  const nombres = (pedido.carrito || []).map((i) => `${num(i.cantidad) || 1}× ${i.nombre || 'Producto'}`).join(', ');
  const vuelta = `${String(sitio || '').replace(/\/+$/, '')}/pedido/${encodeURIComponent(pedido.id)}?mp=1`;
  const email = emailValido(pedido.mail);
  return {
    items: [{
      id: String(pedido.id),
      title: `Pedido #${nro} - ${tienda}`.slice(0, 250),
      description: nombres.slice(0, 250),
      quantity: 1,
      currency_id: 'ARS',
      unit_price: r2(total)
    }],
    external_reference: String(pedido.id),
    metadata: { pedido_id: String(pedido.id), nro_pedido: nro },
    ...(email ? { payer: { email } } : {}),
    back_urls: { success: vuelta, pending: vuelta, failure: vuelta },
    auto_return: 'approved',
    ...(urlWebhook ? { notification_url: urlWebhook } : {}),
    statement_descriptor: tienda.slice(0, 22),
    expires: true,
    expiration_date_from: new Date(ahora.getTime() - 60 * 1000).toISOString(),
    expiration_date_to: vence.toISOString(),
    payment_methods: { excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }] }
  };
}

// ------------------------------------------------------------------
// Pagos que informa Mercado Pago
// ------------------------------------------------------------------

/** Estado nuestro según el "status" de Mercado Pago */
function estadoDesdeStatus(status) {
  switch (String(status || '')) {
    case 'approved': return 'aprobado';
    case 'authorized': case 'pending': case 'in_process': case 'in_mediation': return 'pendiente';
    case 'refunded': case 'charged_back': return 'devuelto';
    case 'rejected': case 'cancelled': return 'rechazado';
    default: return 'iniciado';
  }
}

/** De varios pagos del mismo pedido, el que manda: aprobado > en revisión > devuelto > el último */
function pagoPrincipal(pagos) {
  const lista = (pagos || []).filter(Boolean);
  if (!lista.length) return null;
  const peso = { aprobado: 4, pendiente: 3, devuelto: 2, rechazado: 1, iniciado: 0 };
  return [...lista].sort((a, b) => {
    const d = (peso[estadoDesdeStatus(b.status)] || 0) - (peso[estadoDesdeStatus(a.status)] || 0);
    if (d) return d;
    return String(b.date_last_updated || b.date_created || '').localeCompare(String(a.date_last_updated || a.date_created || ''));
  })[0];
}

const TEXTO_RECHAZO = {
  cc_rejected_insufficient_amount: 'La tarjeta no tiene saldo suficiente.',
  cc_rejected_bad_filled_security_code: 'El código de seguridad es incorrecto.',
  cc_rejected_bad_filled_date: 'La fecha de vencimiento es incorrecta.',
  cc_rejected_bad_filled_other: 'Revisá los datos de la tarjeta.',
  cc_rejected_call_for_authorize: 'Tenés que autorizar el pago con el banco de la tarjeta.',
  cc_rejected_card_disabled: 'La tarjeta no está habilitada.',
  cc_rejected_duplicated_payment: 'Ya hiciste un pago por ese monto.',
  cc_rejected_high_risk: 'El pago fue rechazado por seguridad. Probá con otro medio.',
  cc_rejected_max_attempts: 'Llegaste al límite de intentos. Probá con otra tarjeta.',
  cc_rejected_other_reason: 'El banco rechazó el pago. Probá con otro medio.'
};

/**
 * Lo que se guarda en el pedido a partir del pago de Mercado Pago.
 * @param pago      respuesta de GET /v1/payments/{id}
 * @param pedido    pedido actual (para comparar el monto)
 */
function datosPagoMP(pago, pedido, ahora = new Date()) {
  const estado = estadoDesdeStatus(pago && pago.status);
  const monto = r2(pago && pago.transaction_amount);
  const total = r2(pedido && pedido.total);
  const anterior = (pedido && pedido.pagoMercadoPago) || {};
  const datos = {
    estado,
    paymentId: pago && pago.id != null ? String(pago.id) : null,
    status: String((pago && pago.status) || ''),
    detalle: String((pago && pago.status_detail) || ''),
    montoPagado: monto,
    neto: pago && pago.transaction_details && pago.transaction_details.net_received_amount != null
      ? r2(pago.transaction_details.net_received_amount) : null,
    medio: String((pago && (pago.payment_method_id || pago.payment_type_id)) || ''),
    tipoMedio: String((pago && pago.payment_type_id) || ''),
    cuotas: num(pago && pago.installments) || 1,
    fechaAprobado: (pago && pago.date_approved) || null,
    actualizado: ahora.toISOString(),
    motivoRechazo: estado === 'rechazado' ? (TEXTO_RECHAZO[pago && pago.status_detail] || 'Mercado Pago rechazó el pago.') : null,
    revisar: null
  };
  if (estado === 'aprobado' && Math.abs(monto - total) > 1) {
    datos.revisar = `Mercado Pago cobró $${monto} y el pedido es de $${total}: revisalo antes de entregar.`;
  }
  if (estado === 'aprobado' && (pago && pago.currency_id) && pago.currency_id !== 'ARS') {
    datos.revisar = `El pago se hizo en ${pago.currency_id}: revisalo antes de entregar.`;
  }
  // Se conserva lo que no viene en el pago
  return Object.assign({}, anterior, datos);
}

// ------------------------------------------------------------------
// Webhook: datos del aviso y verificación de la firma
// ------------------------------------------------------------------

/** id del pago y tipo de aviso (formato nuevo "webhooks" y viejo "IPN") */
function datosAviso(query, body) {
  const q = query || {};
  const b = body || {};
  const tipo = String(q.type || q.topic || b.type || b.topic || '');
  const id = String(q['data.id'] || (q.data && q.data.id) || (b.data && b.data.id) || q.id || b.id || '');
  return { tipo, id };
}

/**
 * Verifica la firma del aviso (header x-signature: "ts=...,v1=...").
 * Manifiesto: "id:{data.id};request-id:{x-request-id};ts:{ts};" con HMAC-SHA256 y la clave secreta del webhook.
 * Sin clave configurada devuelve null (no se puede verificar; igual se consulta el pago a Mercado Pago).
 */
function firmaValida(headers, dataId, secreto) {
  if (!secreto) return null;
  const h = headers || {};
  const firma = String(h['x-signature'] || '');
  const requestId = String(h['x-request-id'] || '');
  const partes = {};
  firma.split(',').forEach((p) => {
    const [k, v] = p.split('=').map((s) => (s || '').trim());
    if (k && v) partes[k] = v;
  });
  if (!partes.ts || !partes.v1) return false;
  const id = /^[a-z0-9]+$/i.test(dataId) ? String(dataId).toLowerCase() : String(dataId);
  let manifiesto = '';
  if (id) manifiesto += `id:${id};`;
  if (requestId) manifiesto += `request-id:${requestId};`;
  manifiesto += `ts:${partes.ts};`;
  const esperado = crypto.createHmac('sha256', secreto).update(manifiesto).digest('hex');
  const a = Buffer.from(esperado, 'hex');
  const b = Buffer.from(String(partes.v1), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Origen permitido para volver del pago (https y, si hay lista, que esté en la lista) */
function sitioDeVuelta(origen, permitidos, porDefecto) {
  const o = String(origen || '').replace(/\/+$/, '');
  const lista = (permitidos || []).map((s) => String(s).replace(/\/+$/, ''));
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o) && (!lista.length || lista.includes(o))) return o;
  return lista[0] || porDefecto;
}

module.exports = {
  HORAS_VENCIMIENTO, ESTADOS, aFecha, venceEn, debeVencer,
  precioMinimoVigente, validarMontoPedido,
  armarPreferencia, estadoDesdeStatus, pagoPrincipal, datosPagoMP,
  datosAviso, firmaValida, sitioDeVuelta
};
