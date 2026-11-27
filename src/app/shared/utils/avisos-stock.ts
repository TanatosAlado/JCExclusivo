/**
 * 🔔 "Avisame cuando esté disponible" (funciones puras: se prueban sin Angular).
 *  - El cliente deja su WhatsApp (o se usa el de su cuenta) para un producto sin stock.
 *  - El admin (permiso Pedidos) ve los pedidos de aviso y, cuando vuelve el stock, les escribe por WhatsApp
 *    con el mensaje ya armado (el aviso es manual).
 */
import { normalizarStock } from 'src/app/modules/admin/services/articulos-orden.service';

export type EstadoAvisoStock = 'pendiente' | 'avisado' | 'cancelado';

export interface AvisoStock {
  id?: string;
  productoId: string;          // id del producto (o del grupo de variantes) para abrir el link
  varianteId: string;          // '' si es el producto entero
  idsStock: string[];          // documentos de 'productos' cuyo stock se mira (la variante, o todas)
  producto: string;            // nombre para mostrar
  variante: string;            // "iPhone 13 · Negro" ('' si no hay)
  clienteId: string | null;    // null = invitado
  nombre: string;
  whatsapp: string;            // solo dígitos, con 549 (listo para wa.me)
  mail: string;
  esMayorista: boolean;
  fecha: string;               // ISO
  estado: EstadoAvisoStock;
  avisadoEn?: string | null;
  avisadoPor?: any;
}

/** Grupo de pedidos de aviso de un mismo producto/variante */
export interface GrupoAvisos {
  clave: string;
  productoId: string;
  varianteId: string;
  idsStock: string[];
  producto: string;
  variante: string;
  esMayorista: boolean;
  avisos: AvisoStock[];        // pendientes, sin repetir contacto, más nuevos primero
  ultimaFecha: string;
}

export const LIMITES_AVISO = { nombre: 80, producto: 150, variante: 120, ids: 60 };

/**
 * WhatsApp argentino a formato wa.me (549 + característica + número, sin 0 ni 15).
 * Acepta: "11 2345-6789", "011 15 2345 6789", "+54 9 11 2345 6789", "5491123456789".
 */
export function normalizarWhatsapp(entrada: any): { numero: string; error: string | null } {
  let d = String(entrada ?? '').replace(/\D/g, '');
  if (!d) return { numero: '', error: 'Ingresá tu WhatsApp.' };
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('54')) {
    d = d.slice(2);
    if (d.startsWith('9')) d = d.slice(1);
  }
  if (d.startsWith('0')) d = d.slice(1);
  // "15" después de la característica (2, 3 o 4 dígitos): 11 15 2345 6789 → 11 2345 6789
  if (d.length === 12) {
    for (const largo of [2, 3, 4]) {
      if (d.slice(largo, largo + 2) === '15') { d = d.slice(0, largo) + d.slice(largo + 2); break; }
    }
  }
  if (d.length !== 10) {
    return { numero: '', error: 'Revisá el número: código de área + número, sin 0 ni 15 (ej. 11 2345 6789).' };
  }
  return { numero: '549' + d, error: null };
}

/** "+54 9 11 2345-6789" para mostrar */
export function mostrarWhatsapp(numero: string): string {
  const d = String(numero || '').replace(/\D/g, '');
  if (!d.startsWith('549') || d.length !== 13) return numero || '';
  const local = d.slice(3);
  return `+54 9 ${local.slice(0, local.length - 8)} ${local.slice(-8, -4)}-${local.slice(-4)}`;
}

/** Arma el pedido de aviso (o devuelve el error para mostrar) */
export function armarAvisoStock(datos: {
  productoId: string; varianteId?: string | null; idsStock: string[]; producto: string; variante?: string | null;
  cliente: any; nombre: string; whatsapp: string; esMayorista?: boolean;
}, ahora = new Date()): { aviso: AvisoStock | null; error: string | null } {
  if (!datos?.productoId) return { aviso: null, error: 'No se encontró el producto.' };
  const nombre = String(datos.nombre || '').trim().slice(0, LIMITES_AVISO.nombre);
  if (!nombre) return { aviso: null, error: 'Ingresá tu nombre.' };
  const w = normalizarWhatsapp(datos.whatsapp);
  if (w.error) return { aviso: null, error: w.error };
  const ids = [...new Set((datos.idsStock || []).filter(Boolean).map(String))].slice(0, LIMITES_AVISO.ids);
  const cliente = datos.cliente && datos.cliente.id && datos.cliente.id !== 'invitado' ? datos.cliente : null;
  return {
    aviso: {
      productoId: String(datos.productoId),
      varianteId: String(datos.varianteId || ''),
      idsStock: ids.length ? ids : [String(datos.productoId)],
      producto: String(datos.producto || 'Producto').slice(0, LIMITES_AVISO.producto),
      variante: String(datos.variante || '').slice(0, LIMITES_AVISO.variante),
      clienteId: cliente ? String(cliente.id) : null,
      nombre,
      whatsapp: w.numero,
      mail: cliente?.mail ? String(cliente.mail).slice(0, 120) : '',
      esMayorista: !!(cliente?.esMayorista ?? datos.esMayorista),
      fecha: ahora.toISOString(),
      estado: 'pendiente'
    },
    error: null
  };
}

/** Stock que ve ese cliente en un documento de 'productos' (minorista: sucursales; mayorista: mayorista) */
export function stockParaAviso(producto: any, esMayorista: boolean): number {
  if (!producto) return 0;
  if (esMayorista) return Math.max(0, Number(producto.stockMayorista) || 0);
  return normalizarStock(producto.stockSucursales).reduce((a, s) => a + Math.max(0, Number(s.cantidad) || 0), 0);
}

/** Agrupa los pendientes por producto/variante (y tipo de cliente), sin repetir el mismo WhatsApp */
export function agruparAvisos(lista: AvisoStock[]): GrupoAvisos[] {
  const grupos = new Map<string, GrupoAvisos>();
  const ordenados = [...(lista || [])].filter(a => a && a.estado === 'pendiente')
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  for (const a of ordenados) {
    const clave = `${a.productoId}|${a.varianteId || ''}|${a.esMayorista ? 'may' : 'min'}`;
    let g = grupos.get(clave);
    if (!g) {
      g = {
        clave, productoId: a.productoId, varianteId: a.varianteId || '', idsStock: a.idsStock || [a.productoId],
        producto: a.producto, variante: a.variante || '', esMayorista: !!a.esMayorista, avisos: [], ultimaFecha: a.fecha
      };
      grupos.set(clave, g);
    }
    if (!g.avisos.some(x => x.whatsapp === a.whatsapp)) g.avisos.push(a);
  }
  return [...grupos.values()].sort((a, b) => b.avisos.length - a.avisos.length || String(b.ultimaFecha).localeCompare(String(a.ultimaFecha)));
}

/** Mensaje de WhatsApp para avisar que volvió el stock */
export function textoAvisoDisponible(a: { nombre: string; producto: string; variante?: string }, url: string, tienda = 'JC Exclusivo'): string {
  const primerNombre = String(a.nombre || '').trim().split(/\s+/)[0] || '';
  return `¡Hola${primerNombre ? ' ' + primerNombre : ''}! Te escribimos de ${tienda} 👋 ` +
    `Ya tenemos stock de *${a.producto}${a.variante ? ' (' + a.variante + ')' : ''}*, que nos pediste que te avisemos. ` +
    `Lo podés ver y comprar acá: ${url}`;
}

export function linkWhatsapp(numero: string, texto: string): string {
  return `https://wa.me/${String(numero || '').replace(/\D/g, '')}?text=${encodeURIComponent(texto)}`;
}
