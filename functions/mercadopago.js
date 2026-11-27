/**
 * 💳 Mercado Pago (Checkout Pro) para los pedidos web de minoristas e invitados.
 *
 *  mpCrearPago        (callable)  arma el pago del pedido en Mercado Pago y devuelve el link para pagar.
 *  mpSincronizarPago  (callable)  consulta a Mercado Pago el pago del pedido (al volver de pagar).
 *  mpWebhook          (https)     aviso de Mercado Pago cuando cambia un pago.
 *  mpVencerPedidos    (programada) cada 30 min: cancela los pedidos que no se pagaron en 24 h y devuelve el stock.
 *
 * Claves (secretos de Firebase, NO van en el código):
 *  firebase functions:secrets:set MP_ACCESS_TOKEN       → Access Token (de prueba o de producción)
 *  firebase functions:secrets:set MP_WEBHOOK_SECRET     → "Clave secreta" de las notificaciones (Webhooks)
 *  Mientras no estén, se pueden cargar con el texto "pendiente": las funciones responden "sin configurar".
 *
 * Seguridad:
 *  - Nunca se cree el monto ni el estado que manda el navegador o el aviso: el monto se revisa contra la base
 *    (mp-logica.validarMontoPedido) y el estado del pago se CONSULTA a Mercado Pago con el Access Token.
 */

'use strict';

const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const logica = require('./mp-logica');
const { cancelarPedidoVencido } = require('./mp-stock');
const configuracion = require('./configuracion');

const MP_ACCESS_TOKEN = defineSecret('MP_ACCESS_TOKEN');
const MP_WEBHOOK_SECRET = defineSecret('MP_WEBHOOK_SECRET');

const REGION = 'us-central1';
const API = 'https://api.mercadopago.com';
const COLECCIONES = ['Pedidos Pendientes', 'Pedidos Finalizados', 'Pedidos Eliminados'];

/** Valor de un secreto ('' si falta o dice "pendiente") */
function secreto(s) {
  let v = '';
  try { v = String(s.value() || '').trim(); } catch (e) { v = ''; }
  return !v || v.toLowerCase() === 'pendiente' ? '' : v;
}

function proyecto() {
  if (process.env.GCLOUD_PROJECT) return process.env.GCLOUD_PROJECT;
  try { return JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || ''; } catch (e) { return ''; }
}

function urlWebhook() {
  const p = proyecto();
  return p ? `https://${REGION}-${p}.cloudfunctions.net/mpWebhook` : null;
}

function idValido(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{6,60}$/.test(id);
}

async function api(token, metodo, ruta, cuerpo, extraHeaders) {
  const res = await fetch(API + ruta, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(extraHeaders || {})
    },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {})
  });
  const texto = await res.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch (e) { json = null; }
  if (!res.ok) {
    const err = new Error(`Mercado Pago respondió ${res.status}`);
    err.status = res.status;
    err.detalle = String((json && (json.message || json.error)) || texto || '').slice(0, 300);
    throw err;
  }
  return json;
}

/** Busca el pedido en pendientes / finalizados / eliminados */
async function buscarPedido(db, pedidoId) {
  for (const coleccion of COLECCIONES) {
    const snap = await db.doc(`${coleccion}/${pedidoId}`).get();
    if (snap.exists) return { coleccion, ref: snap.ref, pedido: { ...snap.data(), id: pedidoId } };
  }
  return null;
}

/** Datos de la base para revisar el monto del pedido */
async function contextoValidacion(db, pedido) {
  const productos = new Map();
  const cache = new Map();
  const leer = async (id) => {
    if (!cache.has(id)) {
      const s = await db.doc(`productos/${id}`).get();
      cache.set(id, s.exists ? s.data() : null);
    }
    return cache.get(id);
  };
  const equipos = new Map();
  const carrito = pedido.carrito || [];
  for (let i = 0; i < carrito.length; i++) {
    const item = carrito[i] || {};
    if (item.tipo === 'equipo' && item.equipoId) {
      const s = await db.doc(`Equipos/${item.equipoId}`).get();
      equipos.set(item.equipoId, s.exists ? s.data() : null);
      continue;
    }
    let id = String(item.id || item.productoPadre || '');
    if (!id) { productos.set(i, null); continue; }
    if (id.includes('-')) {
      const primero = id.split('-')[0];
      if (await leer(primero)) id = primero;
    }
    productos.set(i, await leer(id));
  }
  const info = (await db.doc('InfoEmpresa/general').get()).data() || {};
  const puntos = (await db.doc('configuracion/puntosMembresia').get()).data() || {};
  const cupon = pedido.cupon && pedido.cupon.id ? (await db.doc(`Cupones/${pedido.cupon.id}`).get()).data() || null : null;
  const dolar = Number(info.dolar) || 0;
  const dolarJC = Number(info.dolarJC) > 0 ? Number(info.dolarJC) : dolar;
  return { productos, equipos, dolar, dolarJC, cupon, valorPunto: Number(puntos.valorMonetarioPorPunto) || 50 };
}

/**
 * Guarda en el pedido el estado del pago (consultado a Mercado Pago).
 * Un pago aprobado no se pisa con otro intento rechazado del mismo pedido.
 */
async function aplicarPago(db, pedidoId, pago) {
  return db.runTransaction(async (tx) => {
    let encontrado = null;
    for (const coleccion of COLECCIONES) {
      const ref = db.doc(`${coleccion}/${pedidoId}`);
      const snap = await tx.get(ref);
      if (snap.exists) { encontrado = { coleccion, ref, pedido: { ...snap.data(), id: pedidoId } }; break; }
    }
    if (!encontrado) return null;
    const { coleccion, ref, pedido } = encontrado;
    const actual = pedido.pagoMercadoPago || {};
    const nuevo = logica.datosPagoMP(pago, pedido);

    if (actual.estado === 'aprobado' && actual.paymentId && actual.paymentId !== nuevo.paymentId && nuevo.estado !== 'aprobado') {
      return actual;   // otro intento (rechazado) no cambia un pago ya aprobado
    }
    if (nuevo.estado === 'aprobado' && coleccion === 'Pedidos Eliminados') {
      nuevo.revisar = 'Se pagó DESPUÉS de que el pedido se canceló (el stock ya había vuelto). ' +
        'Restauralo desde Eliminados si hay stock, o devolvé el pago desde Mercado Pago.';
    }
    const cobro = pedido.cobroDespacho;
    if (nuevo.estado === 'aprobado' && cobro && cobro.anulado !== true &&
        !(cobro.pagos || []).some((p) => p && p.metodo === 'mercadopago')) {
      nuevo.revisar = `Se pagó con Mercado Pago pero también se cobró en el local (ticket ${String(cobro.nroTicket == null ? '' : cobro.nroTicket).padStart(8, '0')}): ` +
        'devolvé uno de los dos pagos.';
    }
    const cambio = actual.estado !== nuevo.estado || actual.paymentId !== nuevo.paymentId || actual.revisar !== nuevo.revisar;
    if (!cambio && actual.status === nuevo.status) return actual;

    tx.update(ref, { pagoMercadoPago: nuevo });
    if (cambio) {
      tx.set(db.collection('Auditoria').doc(), {
        fecha: FieldValue.serverTimestamp(),
        uid: 'sistema', usuario: 'sistema', nombre: 'Sistema (Mercado Pago)', ip: null, navegador: 'Cloud Functions',
        accion: 'modificar',
        entidad: coleccion,
        entidadId: pedidoId,
        descripcion: `Mercado Pago: pago del pedido #${pedido.nroPedido == null ? '?' : pedido.nroPedido} ` +
          `${nuevo.estado} ($${nuevo.montoPagado}, operación ${nuevo.paymentId || '?'})`,
        extra: { estado: nuevo.estado, status: nuevo.status, detalle: nuevo.detalle, revisar: nuevo.revisar || null }
      });
    }
    return nuevo;
  });
}

/** Busca en Mercado Pago los pagos del pedido y guarda el principal */
async function sincronizar(db, token, pedidoId) {
  const r = await api(token, 'GET',
    `/v1/payments/search?external_reference=${encodeURIComponent(pedidoId)}&sort=date_created&criteria=desc&limit=30`);
  const principal = logica.pagoPrincipal((r && r.results) || []);
  if (!principal) return null;
  return aplicarPago(db, pedidoId, principal);
}

// =====================================================================
// mpCrearPago: link para pagar el pedido
// =====================================================================
exports.mpCrearPago = onCall(
  { region: REGION, memory: '256MiB', timeoutSeconds: 60, maxInstances: 10, secrets: [MP_ACCESS_TOKEN] },
  async (request) => {
    const token = secreto(MP_ACCESS_TOKEN);
    if (!token) throw new HttpsError('failed-precondition', 'El pago con Mercado Pago todavía no está habilitado.');
    const pedidoId = request.data && request.data.pedidoId;
    if (!idValido(pedidoId)) throw new HttpsError('invalid-argument', 'Pedido inválido.');

    const db = getFirestore();
    const ref = db.doc(`Pedidos Pendientes/${pedidoId}`);
    const snap = await ref.get();
    if (!snap.exists) {
      const otro = await buscarPedido(db, pedidoId);
      if (otro && otro.coleccion === 'Pedidos Eliminados') {
        throw new HttpsError('failed-precondition', 'Este pedido se canceló (no se pagó dentro de las 24 h). Podés hacer uno nuevo desde la tienda.');
      }
      if (otro) return { estado: (otro.pedido.pagoMercadoPago || {}).estado || 'aprobado', link: null };
      throw new HttpsError('not-found', 'No encontramos el pedido.');
    }
    const pedido = { ...snap.data(), id: pedidoId };
    const pago = pedido.pagoMercadoPago || {};
    if (pedido.metodoPago !== 'mercadopago' || !pedido.pagoMercadoPago) {
      throw new HttpsError('failed-precondition', 'Este pedido no se pide con Mercado Pago.');
    }
    if (pago.estado === 'aprobado' || pago.estado === 'pendiente') return { estado: pago.estado, link: null };
    if (logica.debeVencer(pedido)) {
      throw new HttpsError('failed-precondition', 'Venció el plazo de 24 h para pagar este pedido.');
    }

    // Solo minoristas e invitados
    if (pedido.clienteId && pedido.clienteId !== 'invitado') {
      const cli = await db.doc(`Clientes/${pedido.clienteId}`).get();
      if (cli.exists && cli.data().esMayorista) throw new HttpsError('failed-precondition', 'Mercado Pago es solo para compras minoristas.');
    }

    // Monto: revisado contra la base (una vez por total)
    const total = Math.round((Number(pedido.total) || 0) * 100) / 100;
    if (pago.validadoTotal !== total) {
      const v = logica.validarMontoPedido(pedido, await contextoValidacion(db, pedido));
      if (!v.ok) {
        logger.warn('Pedido rechazado para Mercado Pago', { pedidoId, motivo: v.motivo, total });
        throw new HttpsError('failed-precondition',
          'No pudimos preparar el pago de este pedido (' + v.motivo + ') Escribinos por WhatsApp y lo resolvemos.');
      }
    }

    // Si ya hay un link para este mismo total, se reutiliza
    if (pago.linkPago && pago.preferenciaId && pago.montoPreferencia === total) {
      return { estado: pago.estado || 'iniciado', link: pago.linkPago };
    }

    const origen = request.rawRequest && request.rawRequest.headers ? request.rawRequest.headers.origin : '';
    const sitio = logica.sitioDeVuelta(origen, configuracion.SITIOS_TIENDA || [], `https://${proyecto()}.web.app`);
    const cuerpo = logica.armarPreferencia(pedido, total, { sitio, urlWebhook: urlWebhook() });

    let pref;
    try {
      pref = await api(token, 'POST', '/checkout/preferences', cuerpo, { 'X-Idempotency-Key': `${pedidoId}-${total}` });
    } catch (err) {
      logger.error('No se pudo crear la preferencia de Mercado Pago', { pedidoId, status: err.status, detalle: err.detalle });
      throw new HttpsError('unavailable', 'Mercado Pago no respondió. Probá de nuevo en unos minutos.');
    }
    const link = pref && pref.init_point;
    if (!link) throw new HttpsError('internal', 'Mercado Pago no devolvió el link de pago.');

    await ref.update({
      'pagoMercadoPago.preferenciaId': String(pref.id),
      'pagoMercadoPago.linkPago': link,
      'pagoMercadoPago.montoPreferencia': total,
      'pagoMercadoPago.validadoTotal': total,
      'pagoMercadoPago.venceEn': (logica.venceEn(pedido) || new Date()).toISOString()
    });
    return { estado: pago.estado || 'iniciado', link };
  }
);

// =====================================================================
// mpSincronizarPago: al volver de Mercado Pago (no depende del aviso)
// =====================================================================
exports.mpSincronizarPago = onCall(
  { region: REGION, memory: '256MiB', timeoutSeconds: 30, maxInstances: 10, secrets: [MP_ACCESS_TOKEN] },
  async (request) => {
    const token = secreto(MP_ACCESS_TOKEN);
    if (!token) throw new HttpsError('failed-precondition', 'El pago con Mercado Pago todavía no está habilitado.');
    const pedidoId = request.data && request.data.pedidoId;
    if (!idValido(pedidoId)) throw new HttpsError('invalid-argument', 'Pedido inválido.');
    const db = getFirestore();
    try {
      const r = await sincronizar(db, token, pedidoId);
      return { estado: r ? r.estado : null };
    } catch (err) {
      logger.error('No se pudo consultar el pago en Mercado Pago', { pedidoId, status: err.status, detalle: err.detalle });
      throw new HttpsError('unavailable', 'No pudimos consultar el pago. Probá de nuevo en un rato.');
    }
  }
);

// =====================================================================
// mpWebhook: aviso de Mercado Pago
// =====================================================================
exports.mpWebhook = onRequest(
  { region: REGION, memory: '256MiB', timeoutSeconds: 60, maxInstances: 10, secrets: [MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET] },
  async (req, res) => {
    const { tipo, id } = logica.datosAviso(req.query, req.body);
    if (!id || !/payment/.test(tipo)) { res.status(200).send('ignorado'); return; }

    const firma = logica.firmaValida(req.headers, id, secreto(MP_WEBHOOK_SECRET));
    if (firma === false) {
      logger.warn('Aviso de Mercado Pago con firma inválida', { id });
      res.status(401).send('firma inválida');
      return;
    }

    const token = secreto(MP_ACCESS_TOKEN);
    if (!token) { res.status(200).send('sin configurar'); return; }

    try {
      const pago = await api(token, 'GET', `/v1/payments/${encodeURIComponent(id)}`);
      const pedidoId = String((pago && pago.external_reference) || '');
      if (!idValido(pedidoId)) { res.status(200).send('sin pedido'); return; }
      const r = await aplicarPago(getFirestore(), pedidoId, pago);
      logger.info('Aviso de Mercado Pago procesado', { pedidoId, pago: id, estado: r ? r.estado : 'pedido no encontrado' });
      res.status(200).send('ok');
    } catch (err) {
      // 404 = el pago no existe para esta cuenta (ej. aviso de prueba): no tiene sentido reintentar
      if (err.status === 404) { res.status(200).send('pago no encontrado'); return; }
      logger.error('Error procesando el aviso de Mercado Pago', { id, status: err.status, detalle: err.detalle || err.message });
      res.status(500).send('error');   // Mercado Pago reintenta
    }
  }
);

// =====================================================================
// mpVencerPedidos: cancela los pedidos impagos a las 24 h
// =====================================================================
exports.mpVencerPedidos = onSchedule(
  { region: REGION, schedule: 'every 30 minutes', timeZone: 'America/Argentina/Buenos_Aires', memory: '256MiB', timeoutSeconds: 300, secrets: [MP_ACCESS_TOKEN] },
  async () => {
    const db = getFirestore();
    const token = secreto(MP_ACCESS_TOKEN);
    const snap = await db.collection('Pedidos Pendientes').where('metodoPago', '==', 'mercadopago').get();
    const ahora = new Date();
    let cancelados = 0;
    for (const d of snap.docs) {
      const pedido = { ...d.data(), id: d.id };
      if (!logica.debeVencer(pedido, ahora)) continue;
      // Último control: ¿se pagó y el aviso no llegó?
      if (token) {
        try {
          const r = await sincronizar(db, token, d.id);
          if (r && (r.estado === 'aprobado' || r.estado === 'pendiente')) continue;
        } catch (err) {
          logger.warn('No se pudo consultar el pago antes de cancelar; se reintenta en la próxima vuelta', { pedidoId: d.id, detalle: err.detalle || err.message });
          continue;
        }
      }
      try {
        if (await cancelarPedidoVencido(db, FieldValue, d.id, ahora)) cancelados++;
      } catch (err) {
        logger.error('No se pudo cancelar el pedido vencido', { pedidoId: d.id, error: err.message });
      }
    }
    if (cancelados) logger.info(`Pedidos de Mercado Pago cancelados por falta de pago: ${cancelados}`);
  }
);
