/**
 * 🎨 "Color a elección" por FAMILIAS de color.
 *
 * Para productos que llegan en lotes surtidos (ej. Silicon Case): no se codifica cada tono.
 * El producto tiene UN stock total y en Gestiones se tildan las familias que hay hoy.
 * El cliente elige la familia (ej. "Verde") y recibe un tono de esa familia: dentro de cada
 * familia vienen varias tonalidades, por eso cada muestra se dibuja con 3 tonos.
 */

export interface FamiliaColor {
  id: string;
  nombre: string;
  /** Tonos de ejemplo de la familia (para la muestra) */
  tonos: [string, string, string];
}

export const FAMILIAS_COLOR: FamiliaColor[] = [
  { id: 'negro',    nombre: 'Negro',            tonos: ['#111111', '#2b2d33', '#454852'] },
  { id: 'blanco',   nombre: 'Blanco / Crema',   tonos: ['#ffffff', '#f3eee3', '#e2d8c6'] },
  { id: 'gris',     nombre: 'Gris',             tonos: ['#6b7076', '#9aa0a6', '#c4c7cc'] },
  { id: 'nude',     nombre: 'Nude / Beige',     tonos: ['#c9ab9a', '#d8c0b0', '#e8d6c8'] },
  { id: 'marron',   nombre: 'Marrón',           tonos: ['#5b3a24', '#8b5e3c', '#b07d56'] },
  { id: 'azul',     nombre: 'Azul',             tonos: ['#1b2f6b', '#2a4f9e', '#3b7bd8'] },
  { id: 'celeste',  nombre: 'Celeste',          tonos: ['#6db7e8', '#9cc9f0', '#c3dcf5'] },
  { id: 'violeta',  nombre: 'Violeta / Lila',   tonos: ['#6a4bc4', '#9b84ec', '#c7b8f7'] },
  { id: 'rosa',     nombre: 'Rosa',             tonos: ['#f2337f', '#f59cc0', '#f5c6d6'] },
  { id: 'rojo',     nombre: 'Rojo / Bordó',     tonos: ['#7d1525', '#b3202c', '#e04848'] },
  { id: 'naranja',  nombre: 'Naranja',          tonos: ['#b9502a', '#e0702a', '#f5a05a'] },
  { id: 'amarillo', nombre: 'Amarillo',         tonos: ['#e8b923', '#f5d55a', '#f8e7a0'] },
  { id: 'verde',    nombre: 'Verde',            tonos: ['#1f5c3d', '#3fa45b', '#b5e61d'] }
];

export function familiaPorId(id: string | null | undefined): FamiliaColor | null {
  return FAMILIAS_COLOR.find(f => f.id === id) || null;
}

/** Familias activas del producto, en el orden de la lista (ignora ids desconocidos) */
export function familiasDe(producto: any): FamiliaColor[] {
  const ids: string[] = Array.isArray(producto?.familiasColor) ? producto.familiasColor : [];
  return FAMILIAS_COLOR.filter(f => ids.includes(f.id));
}

/** ¿El producto se vende con "color a elección" (y no tiene variantes)? */
export function usaFamiliasColor(producto: any): boolean {
  const sinVariantes = !producto?.productoPadre && !(Array.isArray(producto?.variantes) && producto.variantes.length);
  return sinVariantes && familiasDe(producto).length > 0;
}

/** Muestra de 3 tonos (franjas) para usar como background */
export function muestraFamilia(f: FamiliaColor | null): string {
  if (!f) return '#ddd';
  const [a, b, c] = f.tonos;
  return `linear-gradient(135deg, ${a} 0 33%, ${b} 33% 66%, ${c} 66% 100%)`;
}

/** Texto que se suma al nombre en el carrito / pedido / ticket */
export function textoFamilia(id: string | null | undefined): string {
  const f = familiaPorId(id);
  return f ? `${f.nombre} (tono surtido)` : '';
}
