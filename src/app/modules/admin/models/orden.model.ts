export interface Orden {
  id: string;
  numeroOrden: number;
  imei: string;
  equipo: string;
  idCliente?: string;
  nombreCliente: string;
  telefonoCliente: string;
  apellidoCliente: string;
  dniCliente: number;
  esGremio: boolean;
  gremioNombre?: string; // opcional
  motivoIngreso: string;
  codigoDesbloqueo: string;
  colorEquipo: string;
  presupuesto: number;
  /** Presupuesto = manoObra + repuestos. Las órdenes viejas no los tienen (null = sin discriminar) */
  manoObra?: number | null;
  repuestos?: number | null;
  /** El taller terminó el trabajo y cargó su costo (ver despacho/services/cuenta-taller.ts) */
  trabajoTerminado?: any;
  estado: string;
  fechaIngreso: Date;
  /** Quién dio de alta la orden (de la lista de cajeros). Las órdenes viejas no lo tienen. */
  altaPor?: { id: string; nombre: string; apellido: string } | null;
  fechaEntrega?: Date;
  diasGarantia?: number;
  garantia: boolean;
  /** 🔁 Vuelve por la misma reparación (ej. se cambió la pantalla y no anda bien): va arriba de todo en la lista */
  reingreso?: boolean;
  fechaGarantia?: Date;
  observaciones?: string[];
}