export interface InfoEmpresa {
  whatsapp?: string;
  cvu?: string;
  /** Alias viejo (único). Se mantiene igual al mayorista para lo que todavía lo lea. */
  alias?: string;
  /** 💳 Alias para los minoristas e invitados (checkout de la tienda) */
  aliasMinorista?: string;
  /** Alias para los mayoristas */
  aliasMayorista?: string;
  /** 💳 Cuenta minorista: CVU/CBU, titular (nombre y apellido) y DNI, para que el cliente verifique a quién transfiere */
  cvuMinorista?: string;
  titularMinorista?: string;
  dniMinorista?: string;
  /** Cuenta mayorista (el "cvu" viejo queda igual a este) */
  cvuMayorista?: string;
  titularMayorista?: string;
  dniMayorista?: string;
  email?: string;
  dolar?: number;
  /** Dólar JC: cotización para los EQUIPOS (generalmente un poco más alta). Si no está, se usa "dolar". */
  dolarJC?: number;
  descuentoEnEfectivo?: number;
  descuentoEnTransferencia?: number;
  /** 💳 Ofrecer Mercado Pago en la tienda (minoristas). Prenderlo cuando las claves ya están cargadas. */
  mercadoPagoActivo?: boolean;
  /** 🔧 Página "Servicio técnico": intro, servicios, garantías y nota (ver shared/utils/servicio-tecnico.ts) */
  servicioTecnico?: import('../utils/servicio-tecnico').ServicioTecnicoInfo;
  /** 🦶 Footer de la tienda (editable en Gestiones → Empresa) */
  nosotros?: string;
  direccion?: string;
  ciudad?: string;
  /** Si está vacío, no se muestran horarios */
  horarios?: string;
  instagram?: string;
  facebook?: string;
  /** 👋 Mensaje que pasa por la pestaña del navegador cuando el cliente se va a otra (Gestiones → Empresa) */
  mensajePestanaActivo?: boolean;
  mensajePestana?: string;
  // Se pueden agregar mas campos.
}