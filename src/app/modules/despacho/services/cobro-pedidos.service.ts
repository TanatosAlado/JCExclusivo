import { Injectable } from '@angular/core';
import { Firestore, collection, doc, getDocs, runTransaction } from '@angular/fire/firestore';
import { AuditoriaService } from 'src/app/shared/services/auditoria.service';
import { CajeroVenta, nombreCajero } from 'src/app/modules/admin/services/cajeros.service';
import { Cotizacion } from 'src/app/shared/utils/total-pedido';
import { TicketsService } from './tickets.service';
import { PagoVenta, limpiarDetalle, metodoResumen } from './pagos';
import {
  TIPO_VENTA_PEDIDO, calcularCobroPedido, cobradoEnDespacho, mercadoPagoAprobado, pagoMercadoPagoConfirmado,
  pagoTransferenciaConfirmada, transferenciaConfirmada, AgregadoPedido, calcularAgregados, pedidoConAgregados, errorPagosConAgregados
} from './cobro-pedido';

/** stockSucursales en array (algunos productos viejos lo tienen como mapa) */
function normalizarSucursales(v: any): { sucursalId: string; cantidad: number }[] {
  if (!v) return [];
  if (Array.isArray(v)) return v.map((s: any) => ({ ...s, sucursalId: s.sucursalId, cantidad: Number(s.cantidad) || 0 }));
  return Object.entries(v).map(([sucursalId, cantidad]) => ({ sucursalId, cantidad: Number(cantidad) || 0 }));
}

export class CobroPedidoError extends Error {
  constructor(message: string) {
    super(message);
  }
}

/**
 * 🛍️ Cobro de pedidos web desde Despacho.
 *  - Genera un ticket 'pedidoweb' (entra en la caja y en el cierre) al precio del pedido.
 *  - No descuenta stock ni toca puntos/cupones (ya se hizo en la web).
 *  - ➕ Los productos que el cliente suma al retirar se agregan al pedido y descuentan stock
 *    de la sucursal de la caja (ver cobro-pedido.ts).
 *  - El pedido pasa de "Pedidos Pendientes" a "Pedidos Finalizados" con el dato del cobro.
 *  - Si se anula el ticket, el pedido vuelve a pendientes (lo hace TicketsService.anular).
 */
@Injectable({ providedIn: 'root' })
export class CobroPedidosService {

  constructor(
    private firestore: Firestore,
    private auditoria: AuditoriaService,
    private tickets: TicketsService
  ) { }

  /** Pedidos pendientes (los que se pueden cobrar), del más nuevo al más viejo */
  async pendientes(): Promise<any[]> {
    const snap = await getDocs(collection(this.firestore, 'Pedidos Pendientes'));
    return snap.docs
      .map(d => ({ ...(d.data() as any), id: d.id }))
      .sort((a, b) => (Number(b.nroPedido) || 0) - (Number(a.nroPedido) || 0));
  }

  async cobrar(
    caja: any,
    pedidoId: string,
    totalEsperado: number,
    pagosIngresados: { metodo: string; monto: number; detalle?: string }[],
    cajero: CajeroVenta | null,
    cot: Cotizacion,
    efectivo: { efectivoRecibido: number | null; vuelto: number | null } = { efectivoRecibido: null, vuelto: null },
    agregadosPedidos: { lista: AgregadoPedido[]; tipo: 'minorista' | 'mayorista'; totalEsperado: number } = { lista: [], tipo: 'minorista', totalEsperado: 0 }
  ): Promise<{ venta: any }> {
    const usuario = this.auditoria.getUsuarioActual();
    if (!usuario) throw new CobroPedidoError('No se pudo identificar al usuario. Volvé a iniciar sesión.');
    if (!caja?.id) throw new CobroPedidoError('No hay una caja abierta.');
    if (!cajero?.id) throw new CobroPedidoError('Elegí el cajero que cobra.');
    if (!pedidoId) throw new CobroPedidoError('Elegí el pedido a cobrar.');

    const pedidoRef = doc(this.firestore, 'Pedidos Pendientes', pedidoId);
    const finalizadoRef = doc(this.firestore, 'Pedidos Finalizados', pedidoId);
    const cajaRef = doc(this.firestore, 'Cajas', caja.id);
    const contadorRef = this.tickets.refContador();
    const ventaRef = doc(collection(this.firestore, 'Ventas'));

    let venta: any = null;

    // ➕ Productos agregados al retirar (se juntan por producto)
    const porProducto = new Map<string, AgregadoPedido>();
    for (const a of agregadosPedidos?.lista || []) {
      const cant = Math.floor(Number(a?.cantidad) || 0);
      if (!a?.productoId || cant <= 0) continue;
      const prev = porProducto.get(a.productoId);
      porProducto.set(a.productoId, prev ? { ...prev, cantidad: prev.cantidad + cant } : { ...a, cantidad: cant });
    }
    const agregados = [...porProducto.values()];
    const refsAgregados = agregados.map(a => ({ a, ref: doc(this.firestore, 'productos', a.productoId) }));
    const sucursalStock: string | null = caja.sucursalId || null;
    if (agregados.length && agregadosPedidos.tipo === 'minorista' && !sucursalStock) {
      throw new CobroPedidoError('La caja no tiene sucursal: no se puede descontar el stock de lo agregado.');
    }

    const registro = await this.auditoria.armarRegistro({
      accion: 'venta',
      entidad: 'Ventas',
      entidadId: ventaRef.id,
      descripcion: `Cobro de pedido web por $${(Number(totalEsperado) || 0).toFixed(2)} · cobró ${nombreCajero(cajero)}`,
      extra: { pedidoId, total: totalEsperado, pagos: (pagosIngresados || []).map(p => `${p.metodo}: ${p.monto}`) }
    });
    const descripcionBase = registro?.descripcion || '';

    await runTransaction(this.firestore, async (tx) => {
      // ---------- Lecturas ----------
      const pedidoSnap = await tx.get(pedidoRef);
      if (!pedidoSnap.exists()) {
        throw new CobroPedidoError('El pedido ya no está en Pedidos Pendientes (puede que lo hayan finalizado o eliminado). Actualizá la lista.');
      }
      const pedido: any = { ...pedidoSnap.data(), id: pedidoId };
      if (cobradoEnDespacho(pedido)) {
        throw new CobroPedidoError(`Este pedido ya se cobró en Despacho (ticket ${String(pedido.cobroDespacho.nroTicket ?? '').padStart(8, '0')}).`);
      }
      const clienteRef = pedido.clienteId ? doc(this.firestore, 'Clientes', String(pedido.clienteId)) : null;
      const clienteSnap = clienteRef ? await tx.get(clienteRef) : null;
      const cajaSnap = await tx.get(cajaRef);
      const contadorSnap = await tx.get(contadorRef);
      const productosSnaps = [];
      for (const x of refsAgregados) productosSnaps.push({ ...x, snap: await tx.get(x.ref) });

      const datosCaja: any = cajaSnap.exists() ? cajaSnap.data() : null;
      if (!datosCaja || datosCaja.abierta === false) {
        throw new CobroPedidoError('La caja está cerrada. Abrí una caja para cobrar.');
      }

      // ---------- Importes (con los datos actuales del pedido) ----------
      const calcPedido = calcularCobroPedido(pedido, cot);
      if (calcPedido.error) throw new CobroPedidoError(calcPedido.error);
      if (Math.abs(calcPedido.total - (Number(totalEsperado) || 0)) > 0.01) {
        throw new CobroPedidoError('El pedido cambió mientras lo cobrabas (cantidades o productos). Volvé a abrirlo para ver el total actualizado.');
      }

      const cliente: any = clienteSnap?.exists() ? clienteSnap.data() : null;
      const esMayorista = !!cliente?.esMayorista;

      // ---------- ➕ Agregados: precio de hoy (lista del pedido) y stock de la sucursal de la caja ----------
      const tipoStock: 'minorista' | 'mayorista' = esMayorista ? 'mayorista' : 'minorista';
      const cambiosStock: { ref: any; update: any }[] = [];
      const agregadosFinales: (AgregadoPedido & { stockDescontado: any })[] = [];
      if (agregados.length) {
        if (agregadosPedidos.tipo !== tipoStock) {
          throw new CobroPedidoError('Cambió la lista de precios del cliente. Volvé a abrir el pedido y cargá de nuevo lo que agrega.');
        }
        const faltantes: string[] = [];
        for (const { a, ref, snap } of productosSnaps) {
          const data: any = snap.exists() ? snap.data() : null;
          if (!data) { faltantes.push(`${a.nombre} (ya no existe)`); continue; }
          const precio = Number(tipoStock === 'mayorista' ? data.precioMayorista : data.precioMinorista) || 0;
          const moneda: 'ARS' | 'USD' = data.moneda === 'USD' ? 'USD' : 'ARS';
          let stockDescontado: any;
          if (tipoStock === 'mayorista') {
            const disponible = Math.max(0, Number(data.stockMayorista) || 0);
            if (a.cantidad > disponible) { faltantes.push(`${a.nombre} (hay ${disponible})`); continue; }
            cambiosStock.push({ ref, update: { stockMayorista: disponible - a.cantidad } });
            stockDescontado = { tipo: 'mayorista', cantidad: a.cantidad };
          } else {
            const sucursales = normalizarSucursales(data.stockSucursales);
            const entrada = sucursales.find(x => x.sucursalId === sucursalStock);
            const disponible = Math.max(0, Number(entrada?.cantidad) || 0);
            if (!entrada || a.cantidad > disponible) { faltantes.push(`${a.nombre} (hay ${disponible} en esta sucursal)`); continue; }
            entrada.cantidad = disponible - a.cantidad;
            cambiosStock.push({ ref, update: { stockSucursales: sucursales } });
            stockDescontado = { tipo: 'minorista', sucursales: [{ sucursalId: sucursalStock, cantidad: a.cantidad }] };
          }
          agregadosFinales.push({
            productoId: a.productoId, nombre: String(data.descripcion || a.nombre), cantidad: a.cantidad,
            precioLista: precio, moneda, color: data.color || a.color || null, modelo: data.modelo || a.modelo || null, stockDescontado
          });
        }
        if (faltantes.length) throw new CobroPedidoError('No hay stock suficiente de: ' + faltantes.join(', ') + '.');
      }
      const calcAgregados = calcularAgregados(agregadosFinales, pedido, cot);
      if (calcAgregados.error) throw new CobroPedidoError(calcAgregados.error);
      if (Math.abs(calcAgregados.total - (Number(agregadosPedidos?.totalEsperado) || 0)) > 0.01) {
        throw new CobroPedidoError('Cambió el precio de algún producto agregado. Volvé a abrir el pedido para ver el total actualizado.');
      }

      const fecha = new Date().toISOString();
      const pedidoFinal = agregadosFinales.length
        ? pedidoConAgregados(pedido, agregadosFinales, cot, {
            fecha, sucursalId: sucursalStock, cajero: nombreCajero(cajero), ventaId: ventaRef.id
          })
        : pedido;
      const calc = agregadosFinales.length ? calcularCobroPedido(pedidoFinal, cot) : calcPedido;
      if (calc.error) throw new CobroPedidoError(calc.error);

      const ingresados: PagoVenta[] = (pagosIngresados || []).map(p => ({
        metodo: p.metodo as any,
        monto: Math.round((Number(p.monto) || 0) * 100) / 100,
        porcentajeDescuento: 0,
        descuento: 0,
        ...(limpiarDetalle(p.detalle) ? { detalle: limpiarDetalle(p.detalle) } : {})
      }));
      // Pagado online: ese pago queda fijo por lo que valía el pedido; lo agregado, con los medios elegidos
      const pagos: PagoVenta[] = mercadoPagoAprobado(pedido)
        ? [...pagoMercadoPagoConfirmado(pedido, calcPedido.total), ...(calcAgregados.total > 0 ? ingresados : [])]
        : transferenciaConfirmada(pedido)
        ? [...pagoTransferenciaConfirmada(pedido, calcPedido.total), ...(calcAgregados.total > 0 ? ingresados : [])]
        : ingresados;
      const errorPagos = errorPagosConAgregados(pagos, calcPedido.total, calcAgregados.total, pedido);
      if (errorPagos) throw new CobroPedidoError(errorPagos);
      const nombreCliente = [pedido.nombreCliente || pedido.user, pedido.apellidoCliente].filter(Boolean).join(' ').trim() || 'Cliente web';

      // ---------- Escrituras ----------
      const ultimo = contadorSnap.exists() ? (Number((contadorSnap.data() as any).valor) || 0) : 0;
      venta = {
        fecha,
        tipoVenta: TIPO_VENTA_PEDIDO,
        tipoPrecio: esMayorista ? 'mayorista' : 'minorista',
        cliente: {
          id: cliente ? pedido.clienteId : null,
          dni: cliente?.dni ?? null,
          nombre: nombreCliente,
          tipo: esMayorista ? 'mayorista' : 'minorista'
        },
        pedido: {
          id: pedidoId,
          nroPedido: pedido.nroPedido ?? null,
          fecha: pedido.fecha ?? null,
          entrega: pedido.entrega ?? null,
          cupon: pedido.cupon?.codigo ?? null,
          puntosUsados: Number(pedido.puntosUsados) || 0,
          transferenciaConfirmada: transferenciaConfirmada(pedido),
          mercadoPago: pedido.pagoMercadoPago?.paymentId
            ? { paymentId: pedido.pagoMercadoPago.paymentId, estado: pedido.pagoMercadoPago.estado ?? null }
            : null
        },
        items: calc.items,
        subtotal: calc.subtotal,
        descuentoPedido: calc.descuento,   // cupón / puntos / transferencia de la web (+ el % sobre lo agregado)
        ...(agregadosFinales.length ? { agregadosEnLocal: pedidoFinal.agregadosEnLocal } : {}),
        cupon: null,
        descuentoCupon: 0,
        puntosUsados: 0,
        descuentoPuntos: 0,
        puntosGanados: 0,                  // los puntos se sumaron en la web
        descuentoPago: 0,
        porcentajeDescuentoPago: null,
        total: calc.total,
        metodoPago: metodoResumen(pagos),
        pagos,
        efectivoRecibido: efectivo.efectivoRecibido ?? null,
        vuelto: efectivo.vuelto ?? null,
        sucursalId: caja.sucursalId ?? null,
        cajaId: caja.id,
        usuario,
        cajero,
        nroTicket: ultimo + 1
      };

      tx.set(contadorRef, { valor: venta.nroTicket }, { merge: true });
      tx.set(ventaRef, venta);

      // ➕ Stock de lo agregado
      for (const c of cambiosStock) tx.update(c.ref, c.update);

      // El pedido pasa a Finalizados (como "Finalizar" en Pedidos), con el dato del cobro (y lo agregado)
      const { id: _id, ...datosPedido } = pedidoFinal;
      tx.set(finalizadoRef, {
        ...datosPedido,
        estado: 'Finalizado',
        cobroDespacho: {
          ventaId: ventaRef.id,
          nroTicket: venta.nroTicket,
          fecha: venta.fecha,
          total: venta.total,
          metodoPago: venta.metodoPago,
          pagos,
          cajaId: caja.id,
          sucursalId: caja.sucursalId ?? null,
          usuario,
          cajero,
          anulado: false
        }
      });
      tx.delete(pedidoRef);

      tx.update(cajaRef, { cantidadVentas: (Number(datosCaja.cantidadVentas) || 0) + 1 });

      if (registro) {
        registro.descripcion = `Ticket #${this.tickets.numeroFormateado(venta)} - ` +
          descripcionBase.replace('Cobro de pedido web', `Cobro del pedido web #${pedido.nroPedido ?? '?'}`) +
          ` (${venta.metodoPago})` +
          (agregadosFinales.length
            ? ` · ➕ agregó al retirar: ${agregadosFinales.map(a => `${a.cantidad}× ${a.nombre}`).join(', ')} ($${calcAgregados.total.toFixed(2)})`
            : '');
      }
      this.auditoria.registrarEnTransaccion(tx, registro);
    });

    return { venta: { ...venta, id: ventaRef.id } };
  }
}
