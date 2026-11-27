/**
 * 🔧 Página "Servicio técnico" (funciones puras: se prueban sin Angular).
 * Los textos se editan en Gestiones → Empresa → Servicio técnico (InfoEmpresa.servicioTecnico).
 * Si todavía no se cargaron, se muestran los de ejemplo de acá (los plazos de garantía NO tienen ejemplo:
 * hasta que se carguen se muestra un texto general).
 */

export interface ServicioTaller {
  icono: string;      // emoji
  titulo: string;
  detalle: string;
}

export interface GarantiaReparacion {
  reparacion: string; // "Pantallas", "Baterías"…
  plazo: string;      // "90 días", "6 meses"…
}

export interface ServicioTecnicoInfo {
  intro: string;
  servicios: ServicioTaller[];
  garantias: GarantiaReparacion[];
  notaGarantia: string;
}

export const LIMITES_ST = { intro: 400, icono: 8, titulo: 60, detalle: 200, reparacion: 60, plazo: 40, nota: 600, servicios: 16, garantias: 16 };

export const INTRO_ST_DEFECTO =
  'Reparamos tu iPhone en nuestro taller, con repuestos de calidad y técnicos especializados. Cotizá online y escribinos por WhatsApp.';

export const SERVICIOS_ST_DEFECTO: ServicioTaller[] = [
  { icono: '📱', titulo: 'Cambio de pantalla', detalle: 'Pantallas rotas, manchas, líneas o touch que no responde.' },
  { icono: '🔋', titulo: 'Cambio de batería', detalle: 'Si se descarga rápido, se apaga sola o la condición está baja.' },
  { icono: '🔌', titulo: 'Pin de carga', detalle: 'No carga, carga solo en una posición o falla el cable.' },
  { icono: '📷', titulo: 'Cámaras', detalle: 'Cámara trasera o frontal borrosa, con manchas o que no enciende.' },
  { icono: '🪟', titulo: 'Tapa trasera', detalle: 'Vidrio trasero roto o astillado.' },
  { icono: '🔊', titulo: 'Audio', detalle: 'Parlante, auricular o micrófono que no se escucha bien.' },
  { icono: '💧', titulo: 'Daño por humedad', detalle: 'Limpieza y revisión de equipos mojados.' },
  { icono: '⚙️', titulo: 'Software', detalle: 'Actualizaciones, restauración y problemas de sistema.' },
  { icono: '🔍', titulo: 'Diagnóstico', detalle: 'Revisamos tu equipo y te pasamos el presupuesto antes de reparar.' }
];

export const GARANTIA_ST_GENERAL = 'Todas nuestras reparaciones tienen garantía. Consultanos el plazo para la tuya.';

/** Pasos de "Cómo trabajamos" (fijos) */
export const PASOS_ST = [
  { icono: '🧾', titulo: 'Cotizá', detalle: 'Usá el cotizador o escribinos por WhatsApp.' },
  { icono: '🏪', titulo: 'Traé tu equipo', detalle: 'Lo recibimos en el local y te damos el número de orden.' },
  { icono: '🔎', titulo: 'Diagnóstico y presupuesto', detalle: 'Revisamos el equipo y te confirmamos el precio final.' },
  { icono: '🛠️', titulo: 'Reparación', detalle: 'Seguí el estado de tu orden con el link que te damos.' },
  { icono: '✅', titulo: 'Retirá con garantía', detalle: 'Te lo entregamos probado y con garantía.' }
];

const txt = (v: any, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const txtLargo = (v: any, max: number) => String(v ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, max);

/** Limpia lo que se guarda desde Gestiones (sin filas vacías, con los largos máximos) */
export function limpiarServicioTecnico(v: any): ServicioTecnicoInfo {
  const servicios = (Array.isArray(v?.servicios) ? v.servicios : [])
    .map((s: any) => ({ icono: txt(s?.icono, LIMITES_ST.icono), titulo: txt(s?.titulo, LIMITES_ST.titulo), detalle: txt(s?.detalle, LIMITES_ST.detalle) }))
    .filter((s: ServicioTaller) => s.titulo)
    .slice(0, LIMITES_ST.servicios);
  const garantias = (Array.isArray(v?.garantias) ? v.garantias : [])
    .map((g: any) => ({ reparacion: txt(g?.reparacion, LIMITES_ST.reparacion), plazo: txt(g?.plazo, LIMITES_ST.plazo) }))
    .filter((g: GarantiaReparacion) => g.reparacion && g.plazo)
    .slice(0, LIMITES_ST.garantias);
  return {
    intro: txtLargo(v?.intro, LIMITES_ST.intro),
    servicios,
    garantias,
    notaGarantia: txtLargo(v?.notaGarantia, LIMITES_ST.nota)
  };
}

/** Lo que se muestra en la página: lo cargado en Gestiones o, si falta, los textos de ejemplo */
export function contenidoServicioTecnico(info: any): ServicioTecnicoInfo {
  const guardado = info?.servicioTecnico ? limpiarServicioTecnico(info.servicioTecnico) : null;
  return {
    intro: guardado?.intro || INTRO_ST_DEFECTO,
    servicios: guardado?.servicios.length ? guardado.servicios : SERVICIOS_ST_DEFECTO.map(s => ({ ...s })),
    garantias: guardado?.garantias || [],
    notaGarantia: guardado?.notaGarantia || ''
  };
}

/** Mensaje de WhatsApp para una consulta general */
export const MENSAJE_WHATSAPP_ST = 'Hola! Quiero consultar por una reparación de mi equipo.';
