/**
 * 📦 Cancelación automática de un pedido web impago (Mercado Pago, 24 h).
 *
 * Hace lo mismo que "Eliminar" en Gestiones → Pedidos (pedidos.service.ts → moverDocumento), pero en el
 * servidor y en UNA sola transacción:
 *  - devuelve el stock de cada producto (según item.stockDescontado: sucursales o mayorista);
 *  - los equipos vuelven a estar disponibles (y su IMEI al índice);
 *  - el pedido pasa de "Pedidos Pendientes" a "Pedidos Eliminados" (stockDevuelto / equiposDevueltos = true).
 * Cupón y puntos quedan como en la eliminación manual (no se tocan).
 */

'use strict';

const { debeVencer } = require('./mp-logica');

const num = (n) => Number(n) || 0;

function mapToArray(m) {
  if (!m) return [];
  if (Array.isArray(m)) return m.map((s) => ({ ...s }));
  return Object.entries(m).map(([sucursalId, cantidad]) => ({ sucursalId, cantidad: num(cantidad) }));
}

/**
 * Suma al producto (en memoria) lo que se le descontó al ítem. Devuelve el campo que cambió (o null).
 * Mismo criterio que devolverStockPedido del panel.
 */
function devolverItemEnMemoria(productoData, item) {
  const sd = item && item.stockDescontado;
  if (!sd) return null;
  let variante = null;
  if (Array.isArray(productoData.variantes) && item.codigoBarras) {
    variante = productoData.variantes.find((v) => v && v.codigoBarras === item.codigoBarras) || null;
  }
  if (sd.tipo === 'mayorista') {
    const cantidad = num(sd.cantidad);
    if (cantidad <= 0) return null;
    if (variante) {
      variante.stockMayorista = num(variante.stockMayorista) + cantidad;
      return 'variantes';
    }
    productoData.stockMayorista = num(productoData.stockMayorista) + cantidad;
    return 'stockMayorista';
  }
  if (sd.tipo === 'minorista') {
    const origen = variante || productoData;
    origen.stockSucursales = mapToArray(origen.stockSucursales);
    let cambio = false;
    for (const d of sd.sucursales || []) {
      const cantidad = num(d && d.cantidad);
      if (!d || !d.sucursalId || cantidad <= 0) continue;
      const s = origen.stockSucursales.find((x) => x.sucursalId === d.sucursalId);
      if (s) s.cantidad = num(s.cantidad) + cantidad;
      else origen.stockSucursales.push({ sucursalId: d.sucursalId, cantidad });
      cambio = true;
    }
    return cambio ? (variante ? 'variantes' : 'stockSucursales') : null;
  }
  return null;
}

/** Cancela el pedido vencido. Devuelve true si lo canceló (false si ya no correspondía). */
async function cancelarPedidoVencido(db, FieldValue, pedidoId, ahora = new Date()) {
  const refPendiente = db.doc(`Pedidos Pendientes/${pedidoId}`);
  const refEliminado = db.doc(`Pedidos Eliminados/${pedidoId}`);

  return db.runTransaction(async (tx) => {
    // ---------- Lecturas ----------
    const snap = await tx.get(refPendiente);
    if (!snap.exists) return false;
    const pedido = { ...snap.data(), id: pedidoId };
    if (!debeVencer(pedido, ahora)) return false;   // se pagó mientras tanto, o ya no corresponde

    const carrito = Array.isArray(pedido.carrito) ? pedido.carrito : [];
    const yaDevolvioStock = pedido.stockDevuelto === true;
    const yaDevolvioEquipos = pedido.equiposDevueltos === true;

    // Productos: id real del documento (igual que el checkout: "padre-variante" → "padre" si existe)
    const productos = new Map();   // docId -> { ref, data, campos:Set }
    const docDeItem = [];
    for (const item of carrito) {
      if (yaDevolvioStock || !item || item.tipo === 'equipo' || !item.stockDescontado) { docDeItem.push(null); continue; }
      let id = String(item.id || item.productoPadre || '');
      if (!id) { docDeItem.push(null); continue; }
      if (id.includes('-')) {
        const primero = id.split('-')[0];
        if (!productos.has(primero)) {
          const s = await tx.get(db.doc(`productos/${primero}`));
          if (s.exists) productos.set(primero, { ref: s.ref, data: s.data(), campos: new Set() });
        }
        if (productos.has(primero)) id = primero;
      }
      if (!productos.has(id)) {
        const s = await tx.get(db.doc(`productos/${id}`));
        if (!s.exists) { docDeItem.push(null); continue; }
        productos.set(id, { ref: s.ref, data: s.data(), campos: new Set() });
      }
      docDeItem.push(id);
    }

    // Equipos reservados por este pedido
    const equipos = [];
    if (!yaDevolvioEquipos) {
      for (const item of carrito.filter((i) => i && i.tipo === 'equipo' && i.equipoId)) {
        const ref = db.doc(`Equipos/${item.equipoId}`);
        const s = await tx.get(ref);
        const data = s.exists ? s.data() : null;
        const imeiRef = data && data.imei ? db.doc(`EquiposIMEI/${String(data.imei)}`) : null;
        const imeiSnap = imeiRef ? await tx.get(imeiRef) : null;
        equipos.push({ item, ref, data, imeiRef, imeiData: imeiSnap && imeiSnap.exists ? imeiSnap.data() : null });
      }
    }

    // ---------- Cálculos ----------
    carrito.forEach((item, i) => {
      const id = docDeItem[i];
      if (!id) return;
      const p = productos.get(id);
      const campo = devolverItemEnMemoria(p.data, item);
      if (campo) p.campos.add(campo);
    });

    // ---------- Escrituras ----------
    for (const p of productos.values()) {
      if (!p.campos.size) continue;
      const update = {};
      p.campos.forEach((c) => { update[c] = p.data[c] == null ? 0 : p.data[c]; });
      tx.update(p.ref, update);
    }

    const devueltos = [];
    for (const e of equipos) {
      if (!e.data || e.data.estado !== 'vendido' || !e.data.venta || e.data.venta.pedidoId !== pedidoId) continue;
      // Si mientras tanto cargaron otro equipo disponible con el mismo IMEI, no se pisa el índice
      if (e.imeiData && e.imeiData.equipoId !== e.item.equipoId) continue;
      tx.update(e.ref, {
        estado: 'disponible',
        venta: null,
        ventasAnuladas: [...(e.data.ventasAnuladas || []), {
          pedidoId,
          nroPedido: e.data.venta.nroPedido == null ? null : e.data.venta.nroPedido,
          fecha: e.data.venta.fecha || null,
          anuladaEn: ahora.toISOString(),
          motivo: `Pedido #${pedido.nroPedido == null ? '?' : pedido.nroPedido} vencido (no se pagó con Mercado Pago)`
        }]
      });
      if (e.imeiRef) tx.set(e.imeiRef, { equipoId: e.item.equipoId, modelo: e.data.modelo || '' });
      devueltos.push(e.item.nombre || 'Equipo');
    }

    const { id: _id, ...datos } = pedido;
    tx.set(refEliminado, {
      ...datos,
      estado: 'Eliminado',
      stockDevuelto: true,
      equiposDevueltos: true,
      ...(devueltos.length ? { equiposDevueltosNombres: devueltos } : {}),
      pagoMercadoPago: { ...(pedido.pagoMercadoPago || {}), estado: 'vencido', vencidoEn: ahora.toISOString() },
      canceladoAutomatico: {
        fecha: ahora.toISOString(),
        motivo: 'No se pagó con Mercado Pago dentro de las 24 h: se canceló y volvió el stock.'
      }
    });
    tx.delete(refPendiente);

    tx.set(db.collection('Auditoria').doc(), {
      fecha: FieldValue.serverTimestamp(),
      uid: 'sistema',
      usuario: 'sistema',
      nombre: 'Sistema (Mercado Pago)',
      ip: null,
      navegador: 'Cloud Functions',
      accion: 'mover',
      entidad: 'Pedidos Pendientes',
      entidadId: pedidoId,
      descripcion: `Canceló el pedido #${pedido.nroPedido == null ? '?' : pedido.nroPedido}: no se pagó con Mercado Pago en 24 h (stock devuelto)`,
      extra: { origen: 'Pedidos Pendientes', destino: 'Pedidos Eliminados', total: pedido.total == null ? null : pedido.total }
    });
    return true;
  });
}

module.exports = { mapToArray, devolverItemEnMemoria, cancelarPedidoVencido };
