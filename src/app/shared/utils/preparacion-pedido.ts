/**
 * 📦 Preparación de pedidos web (funciones puras: se prueban sin Angular).
 *  - Estado: Pendiente → En preparación → Listo para facturar.
 *  - Quien arma el pedido va tildando los artículos que ya buscó.
 *  - Al tildar el primero pasa solo a "En preparación"; con todos tildados, a "Listo para facturar".
 *  - El estado también se puede cambiar a mano (ej. "Listo" sin tildar todo).
 *  - No bloquea nada: cobrar un pedido que no está listo solo muestra un aviso.
 */

export type EstadoPreparacion = 'pendiente' | 'preparacion' | 'listo';

export interface PreparacionPedido {
  estado: EstadoPreparacion;
  tildados: string[];          // claves de los renglones ya buscados
  actualizado?: string | null; // ISO
  usuario?: any;
}

export const ESTADOS_PREPARACION: { valor: EstadoPreparacion; texto: string; icono: string }[] = [
  { valor: 'pendiente', texto: 'Pendiente', icono: '🕒' },
  { valor: 'preparacion', texto: 'En preparación', icono: '📦' },
  { valor: 'listo', texto: 'Listo para facturar', icono: '✅' }
];

export function textoPreparacion(estado: EstadoPreparacion | null | undefined): string {
  return ESTADOS_PREPARACION.find(e => e.valor === estado)?.texto || 'Pendiente';
}

/** Clave de un renglón del carrito (producto + variante; si es un equipo, el equipo) */
export function claveRenglon(item: any): string {
  if (item?.tipo === 'equipo' && item?.equipoId) return 'equipo:' + item.equipoId;
  const clave = [item?.id ?? item?.productoId ?? '', item?.modelo ?? '', item?.color ?? ''].map(v => String(v)).join('|');
  // 🎨 Color a elección: cada familia es su renglón (las claves viejas no cambian)
  const conFamilia = item?.familiaColor ? `${clave}|fam:${item.familiaColor}` : clave;
  // 📝 Observaciones del cliente: cada una es su renglón
  return item?.observaciones ? `${conFamilia}|obs:${String(item.observaciones).trim().toLowerCase()}` : conFamilia;
}

/** Preparación del pedido (con valores por defecto si todavía no se empezó) */
export function preparacionDe(pedido: any): PreparacionPedido {
  const p = pedido?.preparacion;
  const estado: EstadoPreparacion = p?.estado === 'preparacion' || p?.estado === 'listo' ? p.estado : 'pendiente';
  return {
    estado,
    tildados: Array.isArray(p?.tildados) ? p.tildados.map(String) : [],
    actualizado: p?.actualizado ?? null,
    usuario: p?.usuario ?? null
  };
}

/** Cuántos renglones del pedido están tildados (solo cuentan los que siguen en el carrito) */
export function progresoPreparacion(pedido: any): { tildados: number; total: number } {
  const claves = new Set<string>((pedido?.carrito || []).map((i: any): string => claveRenglon(i)));
  const tildados = preparacionDe(pedido).tildados.filter(c => claves.has(c));
  return { tildados: new Set(tildados).size, total: claves.size };
}

/**
 * Tilda o destilda un renglón y ajusta el estado:
 *  - primer tilde con el pedido pendiente → "En preparación"
 *  - todos tildados → "Listo para facturar"
 *  - si estaba "Listo" y se destilda uno → vuelve a "En preparación"
 */
export function alternarRenglon(pedido: any, clave: string): { preparacion: PreparacionPedido; quedoListo: boolean } {
  const actual = preparacionDe(pedido);
  const claves = new Set<string>((pedido?.carrito || []).map((i: any): string => claveRenglon(i)));
  const tildados = new Set<string>(actual.tildados.filter(c => claves.has(c)));
  if (tildados.has(clave)) tildados.delete(clave); else tildados.add(clave);

  let estado = actual.estado;
  const todos = claves.size > 0 && [...claves].every(c => tildados.has(c));
  let quedoListo = false;
  if (todos && estado !== 'listo') { estado = 'listo'; quedoListo = true; }
  else if (!todos && estado === 'listo') estado = 'preparacion';
  else if (tildados.size > 0 && estado === 'pendiente') estado = 'preparacion';

  return { preparacion: { ...actual, estado, tildados: [...tildados] }, quedoListo };
}

/** Cambio de estado a mano (los tildes quedan como están) */
export function cambiarEstadoPreparacion(pedido: any, estado: EstadoPreparacion): PreparacionPedido {
  return { ...preparacionDe(pedido), estado };
}

/** Aviso (no bloquea) para cobrar/finalizar un pedido que no está listo. null si está listo. */
export function avisoNoListo(pedido: any): string | null {
  const prep = preparacionDe(pedido);
  if (prep.estado === 'listo') return null;
  const { tildados, total } = progresoPreparacion(pedido);
  return `Este pedido no está marcado como "Listo para facturar" (está ${textoPreparacion(prep.estado)}` +
    (total ? `, ${tildados} de ${total} artículos preparados` : '') + ').';
}
