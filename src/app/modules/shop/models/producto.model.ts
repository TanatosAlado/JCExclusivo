export type Moneda = 'ARS' | 'USD';

export interface StockSucursal {
  sucursalId: string;
  cantidad: number;
}

export interface VarianteProducto {
  id?: string;
  modelo?: string;
  color?: string;
  codigoBarras?: string;
  precioCosto?: number;
  precioMinorista?: number;
  precioMayorista?: number;
  moneda?: Moneda;
  stockSucursales: StockSucursal[];
  stockMayorista: number;
  imagen?: string;
  stockTotal?: number;
}

export class Producto {
  constructor(
    public id: string,
    public codigoBarras: string, // sigue existiendo para productos sin variantes
    public descripcion: string,
    public subdescripcion: string, 
    public precioCosto: number,
    public ventaMinorista: boolean,
    public precioMinorista: number,
    public ventaMayorista: boolean,
    public precioMayorista: number,
    public moneda: Moneda,
    public imagen: string,
    public rubro: string,
    public subrubro: string,
    public marca: string,
    public destacado: boolean,
    public oferta: boolean,
    public precioOferta: number,
    public precioSinImpuestos: number,
    public stockMinimo: number,
    public stockSucursales: StockSucursal[],
    public stockMayorista: number,
    public variantes?: VarianteProducto[], // 🔹 nuevas variantes unificadas
    public tipoVariantes?: 'none' | 'color' | 'modelo' | 'modelo+color',  // 🔹 control de tipo
    public productoPadre?: string 
  ) {}

  /** Fotos del producto (la primera es la principal = "imagen"). Los productos viejos no lo tienen. */
  imagenes?: string[];

  /** 🎨 Color a elección: familias de color disponibles hoy (ids de FAMILIAS_COLOR). Stock total único. */
  familiasColor?: string[];

  /** 📝 Pedir observaciones al cliente al agregar al carrito (ej. número de funda). No reserva stock. */
  pideObservaciones?: boolean;

  get stockTotal(): number {
    return (this.stockSucursales || []).reduce((a, b) => a + b.cantidad, 0);
  }

  get stockGlobal(): number {
    return this.stockTotal + (this.stockMayorista || 0);
  }

  
}
