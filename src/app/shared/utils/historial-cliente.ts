/**
 * Historial de compras del cliente ("Mi cuenta"), funciones puras (se pueden probar sin Angular).
 *
 * Junta:
 *  - Pedidos web: los que se leen de las colecciones (traen el estado) y los guardados en
 *    el historial del cliente (los pedidos viejos que no tienen clienteId se ven igual, sin estado).
 *  - Tickets del local (Despacho) donde se lo eligió como cliente: compras, cobros de
 *    reparaciones y pagos de cuenta corriente.
 */

import { textoPagos } from 'src/app/modules/despacho/services/pagos';
import { factorProductos } from 'src/app/modules/despacho/services/devoluciones';
import { esItemEquipo } from 'src/app/shared/utils/equipos-tienda';

export type TipoCompra = 'web' | 'local' | 'reparacion' | 'cuenta';
export type EstadoCompra = 'pendiente' | 'finalizado' | 'cancelado' | 'anulado' | 'pagado' | null;

export interface CompraHistorial {
  clave: string;               // única (para el *ngFor)
  tipo: TipoCompra;
  titulo: string;              // "Pedido web #123", "Compra en el local · ticket 00000045"...
  fecha: Date | null;
  total: number;
  estado: EstadoCompra;
  items: ItemCompra[];
  detalles: string[];          // entrega, forma de pago, etc.
  /** 💳 Pedido web con pago por transferencia pendiente: link para ver el pago / subir el comprobante */
  linkPago?: string | null;
  /** Texto del botón del link (por defecto: ver el pago / subir comprobante) */
  textoLinkPago?: string | null;
}

/** Un artículo de la compra. pagado = lo que pagó por ese renglón (con los descuentos del ticket repartidos); null si no se sabe */
export interface ItemCompra { nombre: string; cantidad: number; pagado: number | null; }

/** Colecciones de pedidos web → estado que ve el cliente */
export const COLECCIONES_PEDIDOS: { coleccion: string; estado: EstadoCompra }[] = [
  { coleccion: 'Pedidos Pendientes', estado: 'pendiente' },
  { coleccion: 'Pedidos Finalizados', estado: 'finalizado' },
  { coleccion: 'Pedidos Eliminados', estado: 'cancelado' }
];

export const TEXTO_ESTADO: Record<string, string> = {
  pendiente: 'En preparación',
  finalizado: 'Entregado',
  cancelado: 'Cancelado',
  anulado: 'Anulado',
  pagado: 'Pagado'
};

/** Fecha de un pedido ("dd/MM/yyyy HH:mm", Timestamp o ISO) o de un ticket (ISO) */
export function fechaDe(fecha: any): Date | null {
  if (!fecha) return null;
  if (typeof fecha?.toDate === 'function') return fecha.toDate();
  const m = String(fecha).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0));
  const d = new Date(fecha);
  return isNaN(d.getTime()) ? null : d;
}

const num = (v: any) => Number(v) || 0;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Precio de lista del renglón del carrito, en pesos (null si el pedido no guardó el precio) */
function brutoItemWeb(i: any, p: any): number | null {
  const precio = Number(i?.precioFinal ?? i?.precio);
  if (!(precio >= 0) || (i?.precioFinal == null && i?.precio == null)) return null;
  let unitario = precio;
  if (i?.moneda === 'USD') {
    const dolar = num(i?.cotizacionDolar) || (esItemEquipo(i) ? num(p?.cotizacionDolarJC) : 0) || num(p?.cotizacionDolar);
    if (!dolar) return null;
    unitario = precio * dolar;
  }
  return unitario * (num(i?.cantidad) || 1);
}

/**
 * Artículos de un pedido web con lo que pagó por cada uno.
 * Los descuentos del pedido (cupón, puntos, transferencia) son solo sobre productos: se reparten
 * entre ellos en proporción a su precio. Los equipos van a precio de lista.
 */
export function itemsDeCarrito(carrito: any[], p: any = null): ItemCompra[] {
  const lista = carrito || [];
  const brutos = lista.map(i => brutoItemWeb(i, p));
  const conocidos = brutos.every(b => b != null);
  let factor = 1;
  if (conocidos && p?.total != null) {
    const equipos = lista.reduce((a, i, k) => a + (esItemEquipo(i) ? (brutos[k] as number) : 0), 0);
    const productos = lista.reduce((a, i, k) => a + (esItemEquipo(i) ? 0 : (brutos[k] as number)), 0);
    if (productos > 0) factor = Math.min(1, Math.max(0, num(p.total) - equipos) / productos);
  }
  return lista.map((i, k) => ({
    nombre: String(i?.nombre || i?.descripcion || 'Producto') +
      (i?.modelo ? ` · ${i.modelo}` : ''),
    cantidad: num(i?.cantidad) || 1,
    pagado: !conocidos ? null : r2((brutos[k] as number) * (esItemEquipo(i) ? 1 : factor))
  }));
}

/**
 * Artículos de un ticket del local con lo que pagó por cada uno.
 * Compras: los descuentos del ticket (cupón, medio de pago, puntos...) se reparten entre los productos
 * como en las devoluciones; a los equipos se les resta su descuento propio en proporción.
 * Reparaciones y devoluciones: el importe del renglón tal cual.
 */
export function itemsDeVenta(v: any): ItemCompra[] {
  const items: any[] = v?.items || [];
  const nombre = (i: any) => String(i?.nombre || 'Producto');
  const cantidad = (i: any) => num(i?.cantidad) || 1;
  if (v?.tipoVenta === 'reparacion' || v?.tipoVenta === 'devolucion' || v?.tipoVenta === 'sena' || v?.tipoVenta === 'devolucionsena') {
    return items.map(i => ({ nombre: nombre(i), cantidad: cantidad(i), pagado: i?.subtotal != null ? r2(num(i.subtotal)) : null }));
  }
  const esEquipo = (i: any) => i?.tipo === 'equipo' || !!i?.equipoId;
  const fp = factorProductos(v);
  const brutoEquipos = items.filter(esEquipo).reduce((a, i) => a + num(i.subtotal), 0);
  const fe = brutoEquipos > 0 ? Math.max(0, brutoEquipos - num(v?.descuentoEquipos)) / brutoEquipos : 1;
  const hayProductos = items.some(i => !esEquipo(i) && num(i?.subtotal) > 0);
  return items.map(i => {
    if (i?.subtotal == null) return { nombre: nombre(i), cantidad: cantidad(i), pagado: null };
    const bruto = num(i.subtotal);
    const f = esEquipo(i) ? fe : (bruto > 0 && hayProductos ? fp : 1);
    return { nombre: nombre(i), cantidad: cantidad(i), pagado: r2(bruto * f) };
  });
}

function textoEntrega(entrega: any): string {
  if (!entrega) return '';
  if (typeof entrega === 'string') return entrega;
  return entrega.tipo || entrega.descripcion || entrega.nombre || '';
}

function textoPago(pago: any): string {
  if (!pago || pago === 'S/P') return '';
  if (typeof pago === 'string') return pago;
  return pago.tipo || pago.descripcion || pago.nombre || '';
}

/** Número de ticket como en Despacho: 00000045 */
function nroTicket(v: any): string {
  const n = num(v?.nroTicket);
  return n ? String(n).padStart(8, '0') : '';
}

export function compraDePedido(p: any, estado: EstadoCompra): CompraHistorial {
  const entrega = textoEntrega(p?.entrega);
  const pago = textoPago(p?.pago);
  return {
    clave: 'web-' + (p?.id || p?.nroPedido),
    tipo: 'web',
    titulo: `Pedido web${p?.nroPedido ? ' #' + p.nroPedido : ''}`,
    fecha: fechaDe(p?.fecha),
    total: num(p?.total),
    estado,
    items: itemsDeCarrito(p?.carrito, p),
    detalles: [entrega && `Entrega: ${entrega}`, pago && `Pago: ${pago}`, textoPagoTransferencia(p?.pagoTransferencia), textoPagoMP(p?.pagoMercadoPago),
      p?.cobroDespacho && p.cobroDespacho.anulado !== true
        ? `Pagado en el local${p.cobroDespacho.nroTicket ? ' · ticket ' + String(p.cobroDespacho.nroTicket).padStart(8, '0') : ''}` : null
    ].filter(Boolean) as string[],
    linkPago: estado === 'pendiente' && p?.id && (
      (p?.pagoTransferencia && p.pagoTransferencia.estado !== 'aprobado') ||
      (p?.pagoMercadoPago && ['iniciado', 'rechazado'].includes(p.pagoMercadoPago.estado))
    ) ? `/pedido/${p.id}` : null,
    textoLinkPago: p?.pagoMercadoPago ? '💳 Pagar con Mercado Pago' : null
  };
}

/** Estado del pago con Mercado Pago para el detalle de la compra */
function textoPagoMP(mp: any): string | null {
  if (!mp?.estado) return null;
  const t: Record<string, string> = {
    'iniciado': 'Mercado Pago: falta pagar',
    'pendiente': 'Mercado Pago: pago en revisión',
    'aprobado': 'Mercado Pago: pagado',
    'rechazado': 'Mercado Pago: pago rechazado' + (mp.motivoRechazo ? ` (${mp.motivoRechazo})` : ''),
    'vencido': 'Mercado Pago: venció sin pagar (pedido cancelado)',
    'devuelto': 'Mercado Pago: pago devuelto'
  };
  return t[mp.estado] || null;
}

/** Estado del pago por transferencia para el detalle de la compra */
function textoPagoTransferencia(pt: any): string | null {
  if (!pt?.estado) return null;
  const t: Record<string, string> = {
    'esperando': 'Transferencia: falta el comprobante',
    'por-verificar': 'Transferencia: comprobante por verificar',
    'aprobado': 'Transferencia: pago confirmado',
    'rechazado': 'Transferencia: pago rechazado' + (pt.motivoRechazo ? ` (${pt.motivoRechazo})` : '')
  };
  return t[pt.estado] || null;
}

export function compraDeVenta(v: any, moneda: (n: number) => string): CompraHistorial {
  const tipo: TipoCompra = v?.tipoVenta === 'reparacion' ? 'reparacion'
    : v?.tipoVenta === 'cobrocuenta' || v?.tipoVenta === 'cobrocuota' || v?.tipoVenta === 'refinanciacion' ? 'cuenta' : 'local';
  const ticket = nroTicket(v);
  const senaNro = v?.saldoFavor?.numero ? ' Nº ' + String(v.saldoFavor.numero).padStart(6, '0') : '';
  const base = v?.tipoVenta === 'sena'
    ? `Seña${senaNro}`
    : v?.tipoVenta === 'devolucionsena'
    ? `Devolución de seña${senaNro}`
    : v?.tipoVenta === 'devolucion'
    ? `Devolución de productos${v?.ventaOriginal?.nroTicket ? ' · ticket ' + String(v.ventaOriginal.nroTicket).padStart(8, '0') : ''}`
    : tipo === 'reparacion'
    ? (Array.isArray(v?.ordenes) && v.ordenes.length > 1
      ? `Reparación · órdenes ${v.ordenes.map((o: any) => '#' + (o?.numeroOrden ?? '?')).join(', ')}`
      : `Reparación${v?.orden?.numeroOrden ? ' · orden #' + v.orden.numeroOrden : ''}`)
    : tipo === 'cuenta' ? (v?.tipoVenta === 'refinanciacion' ? 'Refinanciación del crédito de la casa' : v?.tipoVenta === 'cobrocuota' ? 'Pago de cuota (crédito de la casa)' : 'Pago de cuenta corriente') : 'Compra en el local';

  const items = tipo === 'cuenta' ? [] : itemsDeVenta(v);

  const pagos = textoPagos(v, moneda);
  const detalles = [
    pagos && `Pago: ${pagos}`,
    tipo === 'reparacion' && num(v?.saldoRestante) > 0 && v?.anulada !== true ? `Saldo pendiente: ${moneda(num(v.saldoRestante))}` : '',
    v?.anulada === true && v?.motivoAnulacion ? `Motivo de anulación: ${v.motivoAnulacion}` : ''
  ].filter(Boolean) as string[];

  return {
    clave: 'ticket-' + (v?.id || ticket),
    tipo,
    titulo: base + (ticket ? ` · ticket ${ticket}` : ''),
    fecha: fechaDe(v?.fecha),
    total: num(v?.total),
    estado: v?.anulada === true ? 'anulado' : (tipo === 'local' ? 'pagado' : null),
    items,
    detalles
  };
}

/**
 * Arma el historial completo, del más nuevo al más viejo.
 *  pedidos:   [{ coleccion, data }] leídos de las colecciones de pedidos
 *  historial: cliente.historial (pedidos guardados en la cuenta al comprar)
 *  ventas:    tickets del local con cliente.id del cliente
 */
export function armarHistorial(
  pedidos: { coleccion: string; data: any }[],
  historial: any[],
  ventas: any[],
  moneda: (n: number) => string
): CompraHistorial[] {
  const lista: CompraHistorial[] = [];
  const vistos = new Set<string>();

  // Pedidos web con estado (si un pedido apareciera en dos colecciones, gana la más "avanzada")
  const orden = ['Pedidos Finalizados', 'Pedidos Eliminados', 'Pedidos Pendientes'];
  const ordenados = [...(pedidos || [])].sort((a, b) => orden.indexOf(a.coleccion) - orden.indexOf(b.coleccion));
  for (const { coleccion, data } of ordenados) {
    const id = data?.id;
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    const estado = COLECCIONES_PEDIDOS.find(c => c.coleccion === coleccion)?.estado ?? null;
    lista.push(compraDePedido(data, estado));
  }

  // Pedidos guardados en la cuenta que no se encontraron (viejos, sin clienteId): sin estado
  for (const h of historial || []) {
    const id = h?.id;
    if (id && vistos.has(id)) continue;
    if (id) vistos.add(id);
    lista.push(compraDePedido(h, null));
  }

  // 🛍️ El cobro en el local de un pedido web no se muestra aparte: el pedido ya está en la lista
  for (const v of ventas || []) if (v?.tipoVenta !== 'pedidoweb') lista.push(compraDeVenta(v, moneda));

  return lista.sort((a, b) => (b.fecha?.getTime() || 0) - (a.fecha?.getTime() || 0));
}
