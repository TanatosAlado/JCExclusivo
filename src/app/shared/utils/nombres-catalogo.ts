/**
 * 🏷️ Rubros, subrubros y marcas sin repetidos (funciones puras, se prueban sin Angular).
 *
 * "MÓDULOS", "Modulos" y "MODULOS" son lo mismo: buscan igual, pero en las listas aparecían
 * como opciones distintas (y en la tienda como subrubros distintos).
 * Para unificarlos se elige el nombre SIN acentos; si hay más de uno sin acentos, el más usado.
 */

export type CampoCatalogo = 'rubro' | 'subrubro' | 'marca';

export const CAMPOS_CATALOGO: CampoCatalogo[] = ['rubro', 'subrubro', 'marca'];

export const NOMBRE_CAMPO: Record<CampoCatalogo, string> = { rubro: 'Rubro', subrubro: 'Subrubro', marca: 'Marca' };

/** Clave para comparar: sin acentos, sin mayúsculas y sin espacios de más */
export function claveNombre(t: any): string {
  return String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

const tieneAcentos = (t: string) => t.normalize('NFD') !== t.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Un grupo de nombres que son el mismo (ej. MÓDULOS / MODULOS) */
export interface GrupoRepetido {
  campo: CampoCatalogo;
  clave: string;
  elegido: string;                                   // el que queda
  variantes: { nombre: string; cantidad: number }[]; // todos los que hay (con cuántos productos)
  aCambiar: number;                                  // productos que hay que corregir
}

/**
 * Entre las formas de escribir un mismo nombre, cuál queda:
 * 1) sin acentos  2) la más usada  3) en MAYÚSCULAS  4) alfabético (para que sea siempre la misma)
 */
export function elegirNombre(variantes: { nombre: string; cantidad: number }[]): string {
  const orden = [...variantes].sort((a, b) =>
    Number(tieneAcentos(a.nombre)) - Number(tieneAcentos(b.nombre)) ||
    b.cantidad - a.cantidad ||
    Number(b.nombre === b.nombre.toUpperCase()) - Number(a.nombre === a.nombre.toUpperCase()) ||
    a.nombre.localeCompare(b.nombre)
  );
  return orden[0]?.nombre ?? '';
}

/** Nombres escritos de más de una forma, para un campo */
export function buscarRepetidos(productos: any[], campo: CampoCatalogo): GrupoRepetido[] {
  const grupos = new Map<string, Map<string, number>>();
  for (const p of productos || []) {
    const nombre = String(p?.[campo] ?? '').trim().replace(/\s+/g, ' ');
    if (!nombre) continue;
    const clave = claveNombre(nombre);
    if (!grupos.has(clave)) grupos.set(clave, new Map());
    const g = grupos.get(clave)!;
    // Lo que se guardó con espacios de más también se corrige (cuenta como otra forma)
    const original = String(p[campo]);
    g.set(original, (g.get(original) || 0) + 1);
  }
  const salida: GrupoRepetido[] = [];
  grupos.forEach((mapa, clave) => {
    const variantes = [...mapa.entries()].map(([nombre, cantidad]) => ({ nombre, cantidad }));
    if (variantes.length < 2) return;
    const elegido = elegirNombre(variantes.map(v => ({ ...v, nombre: v.nombre.trim().replace(/\s+/g, ' ') })));
    const aCambiar = variantes.filter(v => v.nombre !== elegido).reduce((a, v) => a + v.cantidad, 0);
    if (aCambiar > 0) salida.push({ campo, clave, elegido, variantes: variantes.sort((a, b) => b.cantidad - a.cantidad), aCambiar });
  });
  return salida.sort((a, b) => a.elegido.localeCompare(b.elegido));
}

/** Los repetidos de los tres campos */
export function buscarTodosLosRepetidos(productos: any[]): GrupoRepetido[] {
  return CAMPOS_CATALOGO.flatMap(c => buscarRepetidos(productos, c));
}

/**
 * Qué hay que cambiar en cada producto para unificar: { id, cambios: { subrubro: 'MODULOS' } }.
 * Solo los productos que tienen algo distinto al nombre elegido.
 */
export function cambiosParaUnificar(productos: any[], grupos: GrupoRepetido[]): { id: string; cambios: Partial<Record<CampoCatalogo, string>> }[] {
  const elegidoPor = new Map<string, string>();
  grupos.forEach(g => elegidoPor.set(`${g.campo}|${g.clave}`, g.elegido));
  const salida: { id: string; cambios: Partial<Record<CampoCatalogo, string>> }[] = [];
  for (const p of productos || []) {
    if (!p?.id) continue;
    const cambios: Partial<Record<CampoCatalogo, string>> = {};
    for (const campo of CAMPOS_CATALOGO) {
      const actual = p[campo];
      if (typeof actual !== 'string' || !actual.trim()) continue;
      const elegido = elegidoPor.get(`${campo}|${claveNombre(actual)}`);
      if (elegido && actual !== elegido) cambios[campo] = elegido;
    }
    if (Object.keys(cambios).length) salida.push({ id: p.id, cambios });
  }
  return salida;
}

/** Un solo nombre por clave (el elegido, tal cual está guardado), ordenados */
export function nombresElegidos(productos: any[], campo: CampoCatalogo): string[] {
  const porClave = new Map<string, Map<string, number>>();
  for (const p of productos || []) {
    const nombre = String(p?.[campo] ?? '').trim().replace(/\s+/g, ' ');
    if (!nombre) continue;
    const clave = claveNombre(nombre);
    if (!porClave.has(clave)) porClave.set(clave, new Map());
    const m = porClave.get(clave)!;
    m.set(nombre, (m.get(nombre) || 0) + 1);
  }
  return [...porClave.values()]
    .map(m => elegirNombre([...m.entries()].map(([nombre, cantidad]) => ({ nombre, cantidad }))))
    .sort((a, b) => a.localeCompare(b));
}

/** Lista para los desplegables: un solo nombre por clave, en MAYÚSCULAS */
export function nombresUnicos(productos: any[], campo: CampoCatalogo): string[] {
  return nombresElegidos(productos, campo).map(n => n.toUpperCase());
}

/**
 * Si lo que escribieron ya existe escrito de otra forma, se usa el que ya existe
 * (ej. escriben "Módulos" y ya está "MODULOS" → queda "MODULOS"). Si no existe, queda como lo escribieron.
 * `existentes` tienen que ser los nombres tal cual están guardados (nombresElegidos), así la tienda los agrupa igual.
 */
export function ajustarAExistente(valor: any, existentes: string[]): string {
  const limpio = String(valor ?? '').trim().replace(/\s+/g, ' ');
  if (!limpio) return limpio;
  const clave = claveNombre(limpio);
  return (existentes || []).find(e => claveNombre(e) === clave) ?? limpio;
}
