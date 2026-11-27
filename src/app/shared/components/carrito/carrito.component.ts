import { Component } from '@angular/core';
import { Cliente } from 'src/app/modules/auth/models/cliente.model';
import { GeneralService } from '../../services/general.service';
import { CarritoService } from '../../services/carrito.service';
import { ClientesService } from '../../services/clientes.service';
import { Router } from '@angular/router';
import { VouchersPuntosService } from '../../services/vouchers-puntos.service';
import { InfoEmpresaService } from '../../services/info-empresa.service';
import { esItemEquipo, detalleEquipo, subtotalesCarrito, cotizacionEquipos } from '../../utils/equipos-tienda';
declare var bootstrap: any;

import { FamiliaColor, familiaPorId, muestraFamilia } from '../../utils/familias-color';
@Component({
  selector: 'app-carrito',
  templateUrl: './carrito.component.html',
  styleUrls: ['./carrito.component.css']
})
export class CarritoComponent {

  cliente: Cliente;
  carrito: any[] = []; // ✅ siempre vamos a trabajar con este array
  userLogueado = localStorage.getItem('mail');
  valorParaSumarPunto: number = 200;
  /** Montos de Gestiones → Vouchers (configuracion/montosMayorista) */
  private montosMayorista: { minimoPrimeraCompra?: number; minimoFuturasCompras?: number } | null = null;

  /**
   * Compra mínima del mayorista: se calcula al momento con el cliente ya cargado
   * (antes se calculaba una sola vez y, si el cliente llegaba después, quedaba el valor fijo de 50.000).
   */
  get montoMinimoMayorista(): number {
    if (!this.montosMayorista || !this.cliente?.esMayorista) return 0;
    const m = this.cliente.mayoristaActivado
      ? this.montosMayorista.minimoFuturasCompras
      : this.montosMayorista.minimoPrimeraCompra;
    return Number(m) || 0;
  }
  dolar: number = 1;

  constructor(
    public generalService: GeneralService,
    private carritoService: CarritoService,
    private clienteService: ClientesService,
    private router: Router,
    private puntosService: VouchersPuntosService,
    private infoEmpresaService: InfoEmpresaService
  ) { }

  async ngOnInit() {
    this.getCliente();
    this.infoEmpresaService.obtenerInfoGeneral().subscribe(info => {
      if (info?.dolar) {
        this.dolar = info.dolar;
      }
      this.dolarJC = cotizacionEquipos(info);   // equipos
    });
    await this.cargarConfiguracionYCalculos();
  }

  async cargarConfiguracionYCalculos() {
    const config = await this.puntosService.obtenerValoresPuntos();
    const montoMayorista = await this.puntosService.obtenerMontosMayoristas();

    if (config && config.valorParaSumarPunto) {
      this.valorParaSumarPunto = config.valorParaSumarPunto;
    } else {
      console.warn('⚠️ No se encontró configuración de puntos en Firestore. Usando valor por defecto.');
    }

    if (montoMayorista) {
      this.montosMayorista = montoMayorista;
    } else {
      console.warn('⚠️ No se encontró configuración de monto mínimo mayorista en Firestore. Usando valor por defecto.');
    }
  }

  getCliente() {
    this.generalService.getCliente().subscribe(cliente => {
      this.cliente = cliente;

      if (this.cliente && this.cliente.id === 'invitado') {
        // Invitado → carrito desde localStorage
        const carritoLS = localStorage.getItem('carritoInvitado');
        this.carrito = carritoLS ? JSON.parse(carritoLS) : [];
        this.cliente.carrito = this.carrito; // mantener en sync
      } else {
        // Cliente logueado
        this.carrito = this.cliente?.carrito || [];
      }
    });
  }

  //FUNCION PARA DISMINUIR EN UNO LA CANTIDAD DEL PRODUCTO EN EL CARRO
  disminuirCantidad(producto: any): void {
    if (producto.cantidad > 1) {
      producto.cantidad--;
    }
    this.guardarCambiosCarrito();
    this.carritoService.actualizarCantidadProductos(this.cliente);
  }

  //FUNCION PARA AUMENTAR EN UNO LA CANTIDAD DEL PRODUCTO EN EL CARRO
  aumentarCantidad(producto: any): void {
    if (esItemEquipo(producto)) return;   // un equipo es una unidad única
    if (!this.puedeSumar(producto)) return;
    producto.cantidad++;
    this.guardarCambiosCarrito();
    this.carritoService.actualizarCantidadProductos(this.cliente);
  }

  /**
   * ¿Se puede sumar una unidad a este renglón? Con color a elección el stock es del producto,
   * así que cuentan todas las familias que ya están en el carrito.
   */
  puedeSumar(producto: any): boolean {
    const stock = Number(producto?.stock);
    if (!(stock > 0)) return true;   // renglones viejos sin dato de stock: no se bloquea
    const enCarrito = (producto?.familiaColor || producto?.observaciones)
      ? this.carrito.filter(i => i?.id === producto.id && !i?.equipoId).reduce((a, i) => a + (Number(i?.cantidad) || 0), 0)
      : Number(producto?.cantidad) || 0;
    return enCarrito < stock;
  }

  /** 🎨 Familia elegida (color a elección) */
  familiaDe(producto: any): FamiliaColor | null {
    return familiaPorId(producto?.familiaColor);
  }

  readonly muestraFamilia = muestraFamilia;

  //ACTUALIZAR CAMBIOS EN EL CARRITO DEL CLIENTE
  guardarCambiosCarrito() {
    if (!this.cliente) return;

    if (this.cliente.id === 'invitado') {
      localStorage.setItem('carritoInvitado', JSON.stringify(this.carrito));
      this.carritoService.actualizarCantidadProductosDesdeLocalStorage();
    } else {
      this.cliente.carrito = this.carrito;
      this.clienteService.actualizarCliente(this.cliente.id, this.cliente)
        .catch(err => console.error(err));
    }
  }

  eliminarDelCarrito(uidCarrito: string) {
    this.carrito = this.carrito.filter(p => p.uidCarrito !== uidCarrito);
    this.cliente.carrito = this.carrito; // sincronizar

    if (this.cliente.id !== 'invitado') {
      this.carritoService.deleteProductoCarrito(this.cliente.id, uidCarrito);
    }

    this.guardarCambiosCarrito();
    this.carritoService.actualizarCantidadProductos(this.cliente);
  }


  navigateCheckout() {
    const offcanvasElement = document.getElementById('offcanvasCarrito');

    if (offcanvasElement) {
      const offcanvasInstance = bootstrap.Offcanvas.getInstance(offcanvasElement);
      if (offcanvasInstance) {
        // Escuchar el evento oficial que avisa cuando terminó de cerrarse
        offcanvasElement.addEventListener(
          'hidden.bs.offcanvas',
          () => {
            // 🔹 Limpieza final del body
            document.body.style.removeProperty('overflow');
            document.body.style.removeProperty('padding-right');
            document.body.style.removeProperty('margin-right');

            // 🔹 Quitar backdrop si quedara
            document.querySelectorAll('.offcanvas-backdrop').forEach(b => b.remove());
            document.body.classList.remove('offcanvas-backdrop', 'show');

            // 🔹 Ahora sí, navegar
            this.router.navigate(['checkout']);
          },
          { once: true } // para que se ejecute solo una vez
        );

        // Cerrar el offcanvas (esto dispara el evento anterior)
        offcanvasInstance.hide();
      } else {
        // Si no hay instancia, forzar limpieza
        document.body.style.removeProperty('overflow');
        document.body.style.removeProperty('padding-right');
        document.body.style.removeProperty('margin-right');
        this.router.navigate(['checkout']);
      }
    } else {
      // Si no hay elemento, ir directo
      document.body.style.removeProperty('overflow');
      document.body.style.removeProperty('padding-right');
      document.body.style.removeProperty('margin-right');
      this.router.navigate(['checkout']);
    }
  }


  cerrarCarrito() {
    const offcanvasElement = document.getElementById('offcanvasCarrito');
    if (offcanvasElement) {
      const offcanvasInstance = bootstrap.Offcanvas.getInstance(offcanvasElement);
      offcanvasInstance?.hide();
    }

    // 🔥 limpieza manual de backdrop
    document.querySelectorAll('.offcanvas-backdrop').forEach(b => b.remove());
    document.body.classList.remove('offcanvas-backdrop', 'show');
    document.body.style.overflow = 'auto';
  }

  getPuntosPorCompra(): number {
    // Los equipos no suman puntos
    const productos = subtotalesCarrito(this.carrito, p => this.getPrecioProducto(p)).productos;
    return Math.floor(productos / this.valorParaSumarPunto);
  }

  esEquipo(producto: any): boolean {
    return esItemEquipo(producto);
  }

  detalleEquipo(producto: any): string {
    return detalleEquipo(producto?.equipo);
  }

  getTotalPrecio(): number {

    return this.carrito.reduce((acc, prod) => {

      return acc + (this.getPrecioProducto(prod) * prod.cantidad);

    }, 0);
  }

  /** Dólar JC (equipos): Gestiones → Empresa; si no está cargado, el dólar común */
  dolarJC = 0;

  getPrecioProducto(producto: any): number {

    let precio = producto.precioFinal || 0;

    if (producto.moneda === 'USD') {
      // Los equipos se pasan a pesos con el dólar JC
      precio = precio * (esItemEquipo(producto) ? (this.dolarJC || this.dolar) : this.dolar);
    }

    return precio;
  }

  verCarrito(carrito: any) {
    console.log('Carrito:', carrito);
  }

}
