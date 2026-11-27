/**
 * 💳 Cuotas sin interés que se muestran en las tarjetas de productos (solo minoristas, no equipos).
 * Para cambiar la cantidad de cuotas, se cambia CUOTAS_SIN_INTERES.
 */
export const CUOTAS_SIN_INTERES = 3;

/** Valor de cada cuota (redondeado a centavos); 0 si el precio no es válido */
export function valorCuota(precio: any, cuotas = CUOTAS_SIN_INTERES): number {
  const p = Number(precio) || 0;
  const n = Math.max(1, Math.floor(Number(cuotas) || 1));
  return p > 0 ? Math.round((p / n) * 100) / 100 : 0;
}

/** 💵 Precio con un % de descuento (efectivo / transferencia), redondeado a centavos; 0 si no aplica */
export function precioConDescuento(precio: any, porcentaje: any): number {
  const p = Number(precio) || 0;
  const d = Number(porcentaje) || 0;
  if (!(p > 0) || !(d > 0) || d >= 100) return 0;
  return Math.round(p * (100 - d)) / 100;
}
