/**
 * 💚 SEÑAS Y NOTAS DE CRÉDITO (funciones puras, se prueban sin Angular).
 *
 * Las dos son plata a favor del cliente que se usa en una compra futura. Se guardan en
 * SaldosFavor/{id}, con el MISMO id que el ticket que las originó:
 *   - Seña ('sena'): el cliente paga por adelantado un equipo. Genera un ticket (tipoVenta 'sena')
 *     que entra a la caja con el medio con que pagó. Si el equipo está EN STOCK (nuevo o usado), esa unidad
 *     queda "reservada" (no se ve en la tienda ni se puede vender) hasta que se use o se cancele la seña.
 *     Si es A PEDIDO, se anota qué equipo es y se reserva la plata hasta que llegue.
 *   - Nota de crédito ('notacredito'): nace de la diferencia de un plan canje (le tomamos un equipo
 *     que vale más que lo que compró). No es dinero: no entra ni sale de la caja.
 *     Es INTERNA (comprobante del negocio, no una nota de crédito fiscal).
 *
 * Al vender, se aplican como un medio de pago más ('saldofavor', no es dinero): se descuenta su saldo
 * (se pueden usar en partes) y cuando llega a 0 quedan "utilizadas".
 * Una seña se puede cancelar: el cajero elige devolver la plata (sale de la caja, ticket 'devolucionsena')
 * o que quede para el negocio. No vencen.
 */

export type TipoSaldoFavor = 'sena' | 'notacredito';
export type EstadoSaldoFavor = 'vigente' | 'utilizada' | 'cancelada' | 'anulada';

export interface ClienteSaldoFavor {
  id: string | null;        // null = seña sin cliente registrado
  nombre: string;
  dni: any;
  telefono?: string;
  tipo?: 'minorista' | 'mayorista' | null;
}

/** Equipo en stock (nuevo o usado) reservado por una seña */
export interface EquipoReservado {
  id: string;
  nombre: string;           // "iPhone 13 128GB"
  imei: string;
  condicion?: 'nuevo' | 'usado';
  moneda?: string;
  precio?: number;          // precio de lista minorista al reservar (en su moneda)
}

export interface UsoSaldoFavor {
  ventaId: string;
  nroTicket: number | null;
  fecha: string;
  importe: number;
  anulado?: boolean;
}

export interface CancelacionSena {
  fecha: string;
  modo: 'devolucion' | 'retenida';   // devolución: sale de la caja · retenida: queda para el negocio
  importe: number;
  medio?: 'efectivo' | 'transferencia' | null;
  ventaId?: string | null;           // ticket de la devolución
  nroTicket?: number | null;
  motivo: string;
  usuario: any;
  cajero: any;
}

export interface SaldoFavor {
  id: string;
  tipo: TipoSaldoFavor;
  numero: number;
  fecha: string;
  cliente: ClienteSaldoFavor;
  importe: number;          // en pesos
  saldo: number;            // lo que queda para usar
  /** Si se cargó en dólares: el importe en dólares y el dólar (de Empresa) con que se pasó a pesos */
  moneda?: 'ARS' | 'USD';
  montoOriginal?: number | null;
  cotizacion?: number | null;
  detalle: string;          // seña: para qué equipo · nota de crédito: de dónde sale
  equipo?: EquipoReservado | null;
  ventaId: string;          // ticket que la originó
  nroTicket: number | null;
  sucursalId: string | null;
  cajaId: string | null;
  usuario: any;
  cajero: any;
  estado: EstadoSaldoFavor;
  usos: UsoSaldoFavor[];
  cancelacion?: CancelacionSena | null;
}

/** Lo que se le aplica a una venta (se guarda en venta.saldosFavor) */
export interface AplicacionSaldoFavor {
  id: string;
  tipo: TipoSaldoFavor;
  numero: number;
  importe: number;
  saldoAnterior: number;
  saldoPosterior: number;
  equipoId?: string | null;   // seña de un equipo en stock (reservado)
}

export const MAX_DETALLE_SALDO = 200;
export const MAX_MOTIVO_CANCELACION = 300;

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export function nombreTipoSaldo(t: TipoSaldoFavor | string): string {
  return t === 'sena' ? 'Seña' : 'Nota de crédito';
}

export function numeroSaldoTexto(n: any): string {
  return n ? String(n).padStart(6, '0') : 'S/N';
}

/** "Seña Nº 000012" / "Nota de crédito Nº 000003" */
export function etiquetaSaldo(s: { tipo: TipoSaldoFavor | string; numero: any }): string {
  return `${nombreTipoSaldo(s.tipo)} Nº ${numeroSaldoTexto(s.numero)}`;
}

export function nombreEstadoSaldo(e: EstadoSaldoFavor | string): string {
  return ({ vigente: 'Vigente', utilizada: 'Utilizada', cancelada: 'Cancelada', anulada: 'Anulada' } as any)[e] || String(e || '');
}

export function limpiarTexto(t: any, max: number): string {
  return String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** ¿Se puede usar en una venta? */
export function usable(s: Pick<SaldoFavor, 'estado' | 'saldo'> | null | undefined): boolean {
  return !!s && s.estado === 'vigente' && r2(s.saldo) > 0.004;
}

/**
 * Reparte `monto` entre los saldos elegidos, en el orden en que se eligieron.
 * Cada uno aporta hasta su saldo. Devuelve lo aplicado (puede ser menos que `monto`).
 */
export function repartirSaldos(
  saldos: { id: string; tipo: TipoSaldoFavor; numero: number; saldo: number; equipoId?: string | null }[],
  monto: number
): { aplicaciones: AplicacionSaldoFavor[]; total: number } {
  let resto = r2(Math.max(0, monto));
  const aplicaciones: AplicacionSaldoFavor[] = [];
  for (const s of saldos) {
    if (resto <= 0) break;
    const saldo = r2(s.saldo);
    if (saldo <= 0) continue;
    const importe = r2(Math.min(saldo, resto));
    aplicaciones.push({
      id: s.id, tipo: s.tipo, numero: s.numero, importe,
      saldoAnterior: saldo, saldoPosterior: r2(saldo - importe),
      equipoId: s.equipoId ?? null
    });
    resto = r2(resto - importe);
  }
  return { aplicaciones, total: r2(aplicaciones.reduce((a, x) => a + x.importe, 0)) };
}

/** Texto corto de lo aplicado: "Seña Nº 000012 + Nota de crédito Nº 000003" */
export function textoAplicaciones(aps: { tipo: TipoSaldoFavor | string; numero: any }[]): string {
  return aps.map(etiquetaSaldo).join(' + ');
}

/** Datos para dar de alta una seña */
export interface DatosSena {
  importe: any;               // en pesos (ya convertido si se cargó en dólares)
  cliente: ClienteSaldoFavor | null;
  equipoUsadoId?: string | null;   // equipo EN STOCK que se reserva (nuevo o usado; el nombre quedó de antes)
  equipoNuevo?: string;       // equipo A PEDIDO: qué equipo es (no se reserva ninguna unidad)
}

/** Revisa los datos de una seña. Devuelve los errores a mostrar (vacío = está bien). */
export function validarSena(d: DatosSena): string[] {
  const errores: string[] = [];
  const n = Number(d.importe);
  if (d.importe === null || d.importe === undefined || String(d.importe).trim() === '' || !isFinite(n) || n <= 0) {
    errores.push('Ingresá el importe de la seña.');
  }
  if (!d.cliente || limpiarTexto(d.cliente.nombre, 80).length < 2) {
    errores.push('Anotá a nombre de quién es la seña.');
  }
  if (!d.equipoUsadoId && limpiarTexto(d.equipoNuevo, MAX_DETALLE_SALDO).length < 3) {
    errores.push('Elegí el equipo en stock que se reserva o anotá qué equipo se pide.');
  }
  return errores;
}

/** Aplica un uso: nuevo saldo, estado y lista de usos */
export function aplicarUso(s: Pick<SaldoFavor, 'saldo' | 'usos'>, uso: UsoSaldoFavor): { saldo: number; estado: EstadoSaldoFavor; usos: UsoSaldoFavor[] } {
  const saldo = r2(Math.max(0, r2(s.saldo) - r2(uso.importe)));
  return { saldo, estado: saldo <= 0.004 ? 'utilizada' : 'vigente', usos: [...(s.usos || []), uso] };
}

/** Revierte el uso de una venta anulada: vuelve el saldo y queda vigente */
export function revertirUso(s: Pick<SaldoFavor, 'saldo' | 'usos' | 'importe'>, ventaId: string): { saldo: number; estado: EstadoSaldoFavor; usos: UsoSaldoFavor[]; devuelto: number } {
  let devuelto = 0;
  const usos = (s.usos || []).map(u => {
    if (u.ventaId !== ventaId || u.anulado) return u;
    devuelto = r2(devuelto + r2(u.importe));
    return { ...u, anulado: true };
  });
  const saldo = r2(Math.min(r2(s.importe), r2(s.saldo) + devuelto));
  return { saldo, estado: 'vigente', usos, devuelto };
}

/** Usos vigentes (no anulados) */
export function usosVigentes(s: Pick<SaldoFavor, 'usos'> | null | undefined): UsoSaldoFavor[] {
  return (s?.usos || []).filter(u => !u.anulado);
}
