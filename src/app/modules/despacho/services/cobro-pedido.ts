/**
 * 🛍️ Cobro de un pedido web en Despacho (funciones puras, se prueban sin Angular).
 *
 * Reglas:
 *  - Se cobra al precio del pedido: el total que vio el cliente en la web (cupón, puntos y
 *    descuento por transferencia ya aplicados).
 *  - NO descuenta stock (se descontó al hacer el pedido) ni suma/usa puntos o cupones
 *    (ya se aplicaron en la web): los renglones del ticket van sin productoId.
 *  - ➕ Al retirar, el cliente puede sumar productos: se AGREGAN AL PEDIDO (carrito y total), con la
 *    misma lista de precios y el mismo % de descuento por medio de pago que tiene el pedido (sin cupón ni
 *    puntos). Descuentan stock de la sucursal de la caja (queda en stockDescontado, así si el pedido se
 *    elimina vuelve como el resto). Si el pedido ya estaba pagado online, lo agregado se cobra aparte.
 *  - Si el pago por transferencia ya está confirmado, se registra como Transferencia por el total.
 *  - Si se pagó con Mercado Pago (aprobado), se registra como "Mercado Pago" por el total.
 *    Mientras Mercado Pago lo está revisando no se puede cobrar (se cobraría dos veces).
 */
import { Cotizacion, precioItemEnPesos, cotizacionItem, totalPedidoEnPesos, descuentoPedido } from 'src/app/shared/utils/total-pedido';
import { PagoVenta } from './pagos';

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n: any) => Number(n) || 0;

export const TIPO_VENTA_PEDIDO = 'pedidoweb';

export interface CobroPedidoCalculado {
  items: any[];
  subtotal: number;        // suma de los renglones (precio de lista del pedido, en pesos)
  descuento: number;       // descuentos del pedido web (cupón, puntos, transferencia)
  total: number;           // lo que se cobra
  error: string | null;
}

/** ¿El pago por transferencia del pedido ya está confirmado? */
export function transferenciaConfirmada(pedido: any): boolean {
  return pedido?.pagoTransferencia?.estado === 'aprobado';
}

/** ¿Se pagó con Mercado Pago (aprobado)? */
export function mercadoPagoAprobado(pedido: any): boolean {
  return pedido?.pagoMercadoPago?.estado === 'aprobado';
}

/** ¿Mercado Pago está revisando el pago? (no se puede cobrar todavía) */
export function mercadoPagoEnRevision(pedido: any): boolean {
  return pedido?.pagoMercadoPago?.estado === 'pendiente';
}

/** Pago fijo para un pedido pagado con Mercado Pago */
export function pagoMercadoPagoConfirmado(pedido: any, total: number): PagoVenta[] {
  const mp = pedido?.pagoMercadoPago || {};
  return [{
    metodo: 'mercadopago',
    monto: r2(total),
    porcentajeDescuento: 0,
    descuento: 0,
    detalle: `Pedido web #${pedido?.nroPedido ?? '?'} · Mercado Pago${mp.paymentId ? ' op. ' + mp.paymentId : ''}`
  }];
}

/** ¿El pedido ya se cobró en Despacho (con un ticket vigente)? */
export function cobradoEnDespacho(pedido: any): boolean {
  return !!pedido?.cobroDespacho && pedido.cobroDespacho.anulado !== true;
}

/** Renglones del ticket, subtotal, descuento y total del pedido */
export function calcularCobroPedido(pedido: any, cot: Cotizacion): CobroPedidoCalculado {
  const vacio = (error: string): CobroPedidoCalculado => ({ items: [], subtotal: 0, descuento: 0, total: 0, error });
  const carrito: any[] = Array.isArray(pedido?.carrito) ? pedido.carrito : [];
  if (!carrito.length) return vacio('El pedido no tiene productos.');
  if (carrito.some(i => i?.moneda === 'USD' && !(cotizacionItem(i, pedido, cot) > 1))) {
    return vacio('Falta la cotización del dólar para pasar a pesos los productos en USD.');
  }

  const items = carrito.map(i => {
    const cantidad = num(i?.cantidad) || 1;
    const precioUnitario = r2(precioItemEnPesos(i, pedido, cot));
    const esEquipo = i?.tipo === 'equipo' && !!i?.equipoId;
    return {
      productoId: null,                                   // sin productoId: no toca stock (ni al anular)
      productoIdPedido: i?.id ?? i?.productoId ?? null,   // referencia al producto (informativo)
      tipo: esEquipo ? 'equipo' : TIPO_VENTA_PEDIDO,
      ...(esEquipo ? { equipoId: i.equipoId, equipo: i.equipo || null } : {}),
      nombre: String(i?.nombre || i?.descripcion || 'Producto'),
      color: i?.color || null,
      modelo: i?.modelo || null,
      cantidad,
      precioUnitario,
      subtotal: r2(precioUnitario * cantidad),
      moneda: i?.moneda === 'USD' ? 'USD' : 'ARS',
      precioUsd: i?.moneda === 'USD' ? num(i?.precioFinal) : null,
      stockDescontado: null,
      ...(i?.agregadoEnLocal ? { agregadoEnLocal: true } : {})
    };
  });

  const subtotal = r2(items.reduce((a, i) => a + i.subtotal, 0));
  const total = r2(totalPedidoEnPesos(pedido, cot));
  if (!(total > 0)) return vacio('El pedido no tiene un total válido.');
  const descuento = Math.max(0, r2(subtotal - total));
  return { items, subtotal, descuento, total, error: null };
}

/** Pago fijo para un pedido con la transferencia confirmada */
export function pagoTransferenciaConfirmada(pedido: any, total: number): PagoVenta[] {
  return [{
    metodo: 'transferencia',
    monto: r2(total),
    porcentajeDescuento: 0,
    descuento: 0,
    detalle: `Pedido web #${pedido?.nroPedido ?? '?'} · transferencia verificada`
  }];
}

/** Valida los pagos contra el total (sin descuentos por medio: el precio es el del pedido) */
export function errorPagosPedido(pagos: PagoVenta[], total: number, pedido: any): string | null {
  if (!pagos?.length || pagos.some(p => !p?.metodo)) return 'Elegí el método de pago.';
  if (mercadoPagoEnRevision(pedido)) return 'Mercado Pago está revisando el pago de este pedido: esperá a que se apruebe o se rechace.';
  if (mercadoPagoAprobado(pedido)) {
    return pagos.length === 1 && pagos[0].metodo === 'mercadopago' && Math.abs(num(pagos[0].monto) - r2(total)) <= 0.01
      ? null : 'El pedido ya está pagado con Mercado Pago: se registra como Mercado Pago.';
  }
  if (pagos.some(p => !['efectivo', 'tarjeta', 'transferencia'].includes(p.metodo))) return 'Medio de pago no permitido para un pedido web.';
  if (pagos.some(p => !(num(p.monto) > 0))) return 'Cada medio de pago tiene que tener un monto mayor a 0.';
  if (pagos.some(p => num(p.descuento) > 0 || num(p.porcentajeDescuento) > 0)) return 'Los pedidos web se cobran al precio del pedido (sin descuentos por medio de pago).';
  const suma = r2(pagos.reduce((a, p) => a + num(p.monto), 0));
  if (Math.abs(suma - r2(total)) > 0.01) return 'Los pagos no suman el total del pedido.';
  if (transferenciaConfirmada(pedido) && (pagos.length !== 1 || pagos[0].metodo !== 'transferencia')) {
    return 'El pedido ya está pagado por transferencia: se registra como Transferencia.';
  }
  return null;
}

/** Texto corto para buscar un pedido en la lista (número, nombre, teléfono, mail) */
export function textoBusquedaPedido(p: any): string {
  return [p?.nroPedido, p?.nombreCliente, p?.apellidoCliente, p?.user, p?.telefono, p?.mail]
    .filter(v => v !== undefined && v !== null).join(' ').toLowerCase();
}

// =====================================================
// ➕ PRODUCTOS QUE SE AGREGAN AL RETIRAR
// =====================================================

/** Un producto que el cliente suma al retirar (precio de lista en su moneda, según la lista del pedido) */
export interface AgregadoPedido {
  productoId: string;
  nombre: string;
  cantidad: number;
  precioLista: number;          // en la moneda del producto
  moneda: 'ARS' | 'USD';
  color?: string | null;
  modelo?: string | null;
}

export interface AgregadosCalculados {
  subtotal: number;             // en pesos, sin descuento
  porcentaje: number;           // % de descuento por medio de pago del pedido
  descuento: number;
  total: number;
  error: string | null;
}

/** % de descuento por medio de pago que tiene el pedido (efectivo / transferencia); 0 si no tiene */
export function porcentajeAgregados(pedido: any): number {
  const p = num(pedido?.descuentoMedioPago?.porcentaje);
  return p > 0 && p < 100 ? p : 0;
}

/** Precio unitario en pesos de un agregado (USD con el dólar de hoy) */
export function precioAgregadoEnPesos(a: AgregadoPedido, cot: Cotizacion): number {
  return r2(num(a.precioLista) * (a.moneda === 'USD' ? num(cot?.dolar) : 1));
}

export function calcularAgregados(agregados: AgregadoPedido[], pedido: any, cot: Cotizacion): AgregadosCalculados {
  const lista = (agregados || []).filter(a => num(a?.cantidad) > 0);
  const porcentaje = porcentajeAgregados(pedido);
  if (!lista.length) return { subtotal: 0, porcentaje, descuento: 0, total: 0, error: null };
  if (lista.some(a => a.moneda === 'USD' && !(num(cot?.dolar) > 1))) {
    return { subtotal: 0, porcentaje, descuento: 0, total: 0, error: 'Falta la cotización del dólar para los productos en USD.' };
  }
  if (lista.some(a => !(num(a.precioLista) > 0))) {
    return { subtotal: 0, porcentaje, descuento: 0, total: 0, error: 'Hay un producto agregado sin precio en esta lista.' };
  }
  const subtotal = r2(lista.reduce((acc, a) => acc + precioAgregadoEnPesos(a, cot) * Math.floor(num(a.cantidad)), 0));
  const descuento = r2(subtotal * porcentaje / 100);
  return { subtotal, porcentaje, descuento, total: r2(subtotal - descuento), error: null };
}

/**
 * El pedido con lo agregado: renglones nuevos en el carrito (marcados agregadoEnLocal, con el stock
 * descontado), el descuento del pedido sumado y el total nuevo.
 */
export function pedidoConAgregados(
  pedido: any,
  agregados: (AgregadoPedido & { stockDescontado: any })[],
  cot: Cotizacion,
  marca: { fecha: string; sucursalId: string | null; cajero: string; ventaId: string }
): any {
  const calc = calcularAgregados(agregados, pedido, cot);
  if (calc.error) throw new Error(calc.error);
  const renglones = agregados.filter(a => num(a.cantidad) > 0).map(a => ({
    id: a.productoId,
    nombre: a.nombre,
    descripcion: a.nombre,
    cantidad: Math.floor(num(a.cantidad)),
    precioFinal: r2(a.precioLista),
    moneda: a.moneda,
    cotizacionDolar: a.moneda === 'USD' ? num(cot?.dolar) : null,
    color: a.color || null,
    modelo: a.modelo || null,
    tipo: 'producto',
    stockDescontado: a.stockDescontado,
    agregadoEnLocal: marca
  }));
  const totalAntes = r2(totalPedidoEnPesos(pedido, cot));
  return {
    ...pedido,
    carrito: [...(Array.isArray(pedido?.carrito) ? pedido.carrito : []), ...renglones],
    descuento: r2(descuentoPedido(pedido, cot) + calc.descuento),
    total: r2(totalAntes + calc.total),
    agregadosEnLocal: {
      fecha: marca.fecha, sucursalId: marca.sucursalId, cajero: marca.cajero, ventaId: marca.ventaId,
      subtotal: calc.subtotal, porcentaje: calc.porcentaje, descuento: calc.descuento, total: calc.total,
      totalAntes
    }
  };
}

/**
 * Valida los pagos con productos agregados.
 * Si el pedido ya estaba pagado online (Mercado Pago o transferencia confirmada): el primer pago es ese, por lo
 * que valía el pedido, y lo agregado se cobra con efectivo, tarjeta o transferencia.
 */
export function errorPagosConAgregados(pagos: PagoVenta[], totalPedido: number, totalAgregados: number, pedido: any): string | null {
  if (!(num(totalAgregados) > 0)) return errorPagosPedido(pagos, totalPedido, pedido);
  if (mercadoPagoEnRevision(pedido)) return 'Mercado Pago está revisando el pago de este pedido: esperá a que se apruebe o se rechace.';
  if (mercadoPagoAprobado(pedido) || transferenciaConfirmada(pedido)) {
    const fijo = mercadoPagoAprobado(pedido) ? 'mercadopago' : 'transferencia';
    if (!pagos?.length || pagos[0].metodo !== fijo || Math.abs(num(pagos[0].monto) - r2(totalPedido)) > 0.01) {
      return 'El pedido ya estaba pagado: el primer pago tiene que ser el del pedido.';
    }
    const resto = pagos.slice(1);
    if (!resto.length || resto.some(p => !p?.metodo)) return 'Elegí con qué paga lo que agregó.';
    if (resto.some(p => !['efectivo', 'tarjeta', 'transferencia'].includes(p.metodo))) return 'Lo agregado se cobra con efectivo, tarjeta o transferencia.';
    if (resto.some(p => !(num(p.monto) > 0) || num(p.descuento) > 0 || num(p.porcentajeDescuento) > 0)) return 'Revisá los montos de lo agregado.';
    if (Math.abs(r2(resto.reduce((a, p) => a + num(p.monto), 0)) - r2(totalAgregados)) > 0.01) return 'Los pagos no suman lo que agregó.';
    return null;
  }
  return errorPagosPedido(pagos, r2(num(totalPedido) + num(totalAgregados)), pedido);
}
