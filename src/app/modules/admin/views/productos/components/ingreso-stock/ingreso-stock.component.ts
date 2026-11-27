import { Component, ElementRef, ViewChild } from '@angular/core';
import { Sucursal } from 'src/app/modules/admin/models/sucursal.model';
import { SucursalesService } from 'src/app/modules/admin/services/sucursales.service';
import { ProductosCacheService } from 'src/app/modules/despacho/services/productos-cache.service';
import { Producto } from 'src/app/modules/shop/models/producto.model';
import { ProductosService } from 'src/app/modules/shop/services/productos.service';
import Swal from 'sweetalert2';
import { normalizarStock } from 'src/app/modules/admin/services/articulos-orden.service';
import { Firestore, doc, getDoc, runTransaction } from '@angular/fire/firestore';
import { nombreColor } from 'src/app/shared/utils/colores';

@Component({
  selector: 'app-ingreso-stock',
  templateUrl: './ingreso-stock.component.html',
  styleUrls: ['./ingreso-stock.component.css']
})
export class IngresoStockComponent {


  @ViewChild('codigo')
  codigoInput!: ElementRef<HTMLInputElement>;
  textoBusqueda = '';
  // productoSeleccionado!: Producto;
  productosEncontrados: Producto[] = [];
  productoSeleccionado: Producto | null = null;
  ingresoSucursales: { [idSucursal: string]: number } = {};
  ingresoMayorista = 0;
  sucursales: Sucursal[] = [];
  destinoSeleccionado: string = ''; 
  cantidadIngreso: number = 1;
  cantidadIngresar = 0;
  guardando = false;
  /** Código buscado que no se encontró (se muestra el aviso y no queda ningún producto elegido) */
  codigoNoEncontrado = '';
  buscandoCodigo = false;


  constructor(
    private productosCache: ProductosCacheService,
    private sucursalesService: SucursalesService,
    private productosService: ProductosService,
    private firestore: Firestore
  ) {}

  // ---------- Variante (color / modelo) del producto elegido ----------

  /** Color con nombre ("Celeste"), aunque esté guardado como #81c3d9 */
  get colorSeleccionado(): string {
    const c: any = (this.productoSeleccionado as any)?.color;
    if (!c) return '';
    return nombreColor(c) || (String(c).startsWith('#') ? '' : String(c));
  }

  /** Código de color para la muestra (si está guardado como #rrggbb) */
  get colorHex(): string | null {
    const c: any = (this.productoSeleccionado as any)?.color;
    return typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c) ? c : null;
  }

  /** "15 · Negro" para la lista de resultados (las variantes tienen la misma descripción) */
  varianteDe(p: any): string {
    const c = p?.color ? (nombreColor(p.color) || (String(p.color).startsWith('#') ? '' : String(p.color))) : '';
    return [String(p?.modelo || '').trim(), c].filter(Boolean).join(' · ');
  }

  get modeloSeleccionado(): string {
    return String((this.productoSeleccionado as any)?.modelo || '').trim();
  }


  ngOnInit(): void {
    this.sucursalesService.obtenerSucursales().subscribe(resp => {
      this.sucursales = resp;
    });
  }

  async buscarDescripcion() {
    if (this.textoBusqueda.length < 3) {
      this.productosEncontrados = [];
      return;
    }
    this.productosEncontrados =
      await this.productosCache.buscarProductos(this.textoBusqueda);
  }

  /**
   * El producto como está AHORA en la base (la copia local sirve para buscar rápido, pero puede estar
   * desactualizada o incompleta). null si ya no existe.
   */
  private async datosActuales(p: any): Promise<Producto | null> {
    if (!p?.id) return null;
    try {
      const snap = await getDoc(doc(this.firestore, 'productos', p.id));
      return snap.exists() ? ({ ...(snap.data() as any), id: snap.id } as Producto) : null;
    } catch {
      return p;   // sin conexión: se muestra lo de la copia local (el ingreso igual lee la base al guardar)
    }
  }

  /** Elegido de la lista de la búsqueda por descripción */
  async elegirDeLista(p: any) {
    this.productosEncontrados = [];
    const producto = await this.datosActuales(p);
    if (producto) this.seleccionarProducto(producto);
  }

  seleccionarProducto(producto: Producto) {

    // stockSucursales puede venir como mapa (estructura vieja): se pasa a array
    producto = { ...producto, stockSucursales: normalizarStock(producto.stockSucursales) } as Producto;
    this.productoSeleccionado = producto;
    // Inicializamos los inputs en cero
    this.ingresoSucursales = {};

    (producto.stockSucursales || []).forEach(stock => {
      this.ingresoSucursales[stock.sucursalId] = 0;
    });
    this.ingresoMayorista = 0;

    // Ocultamos resultados
    this.productosEncontrados = [];
    this.textoBusqueda = '';
    this.codigoNoEncontrado = '';
    this.destinoSeleccionado = '';
    this.cantidadIngresar = 0;
  }

  async buscarCodigo(codigo: string) {
    const buscado = String(codigo || '').trim();
    if (!buscado || this.buscandoCodigo) {
      return;
    }
    // Se saca el producto anterior ANTES de buscar: si el nuevo no aparece, no queda el viejo en pantalla
    this.productoSeleccionado = null;
    this.destinoSeleccionado = '';
    this.cantidadIngresar = 0;
    this.codigoNoEncontrado = '';
    this.buscandoCodigo = true;
    try {
      const encontrado = await this.productosCache.getProductoPorCodigo(buscado);
      const producto = encontrado ? await this.datosActuales(encontrado) : null;
      if (producto) {
        this.seleccionarProducto(producto);
      } else {
        this.productosEncontrados = [];
        this.codigoNoEncontrado = buscado;
        this.enfocarCodigo();
      }
    } finally {
      this.buscandoCodigo = false;
    }
  }

  obtenerNombreSucursal(id: string): string {
    const sucursal = this.sucursales.find(s => s.id === id);
    return sucursal?.nombre || id;
  }

  async ingresarStock() {

    this.guardando = true;
    if (!this.productoSeleccionado) {
      return;
    }

    this.guardando = true;

    try {

      // Se suma sobre el stock que hay AHORA en la base (no sobre el que quedó en memoria al buscar),
      // y solo se tocan los campos de stock: así no se pisa una venta hecha mientras tanto.
      const id = (this.productoSeleccionado as any).id;
      const destino = this.destinoSeleccionado;
      const cantidad = Number(this.cantidadIngresar) || 0;
      const ref = doc(this.firestore, 'productos', id);
      const producto: Producto = await runTransaction(this.firestore, async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('El producto ya no existe.');
        const datos: any = snap.data();
        const stockSucursales: any[] = normalizarStock(datos.stockSucursales).map((x: any) => ({ ...x }));
        let stockMayorista = Number(datos.stockMayorista) || 0;
        if (destino === 'MAYORISTA') {
          stockMayorista += cantidad;
        } else {
          const fila = stockSucursales.find(x => x.sucursalId === destino);
          if (fila) fila.cantidad = (Number(fila.cantidad) || 0) + cantidad;
          else stockSucursales.push({ sucursalId: destino, cantidad });
        }
        tx.update(ref, { stockSucursales, stockMayorista });
        return { ...(this.productoSeleccionado as any), ...datos, id, stockSucursales, stockMayorista } as Producto;
      });

      await Swal.fire({
          icon: 'success',
          title: 'Stock actualizado',
          html: `
              <b>${this.cantidadIngresar}</b> unidades ingresadas correctamente.<br><br>
              Destino:<br>
              <b>${
                  this.destinoSeleccionado === 'MAYORISTA'
                      ? 'Stock Mayorista'
                      : this.obtenerNombreSucursal(this.destinoSeleccionado)
              }</b>
          `,
          timer: 1700,
          timerProgressBar: true,
          showConfirmButton: false
      });

      this.productoSeleccionado = producto;
      this.destinoSeleccionado = '';
      this.cantidadIngresar = 0;

      this.limpiarFormulario();

    } catch (e: any) {
      console.error('No se pudo ingresar el stock', e);
      Swal.fire('No se pudo ingresar el stock', e?.message || 'Probá de nuevo.', 'error');
    } finally {
      this.guardando = false;
    }
    this.guardando = false;
  }

  private limpiarFormulario(): void {
    this.productoSeleccionado = null;
    this.codigoNoEncontrado = '';
    this.productosEncontrados = [];
    this.textoBusqueda = '';
    this.destinoSeleccionado = '';
    this.cantidadIngresar = 0;
    this.ingresoSucursales = {};
    this.ingresoMayorista = 0;
    this.codigoInput.nativeElement.value = '';
    this.enfocarCodigo();
  }

  private enfocarCodigo(): void {
    setTimeout(() => {
      this.codigoInput?.nativeElement.focus();
      this.codigoInput?.nativeElement.select();
    }, 100);
  }

}
