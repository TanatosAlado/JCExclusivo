import { Component, Input, OnInit } from '@angular/core';
import { Producto } from '../../models/producto.model';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { Router } from '@angular/router';
import { LoginComponent } from 'src/app/modules/auth/views/login/login.component';
import { Cliente } from 'src/app/modules/auth/models/cliente.model';
import { GeneralService } from 'src/app/shared/services/general.service';
import { ToastService } from 'src/app/shared/services/toast.service';
import { MatDialog } from '@angular/material/dialog';
import { InfoEmpresaService } from 'src/app/shared/services/info-empresa.service';
import { EcommerceStateService } from '../../services/ecommerce-state.service';
import { fotosDe, unicas } from 'src/app/shared/utils/fotos';
import { AnalyticsService } from 'src/app/shared/services/analytics.service';
import { itemAnalytics } from 'src/app/shared/utils/analytics-tienda';

import { DetalleModalService } from '../../services/detalle-modal.service';
import { normalizarStock } from 'src/app/modules/admin/services/articulos-orden.service';
import { CUOTAS_SIN_INTERES, valorCuota, precioConDescuento } from 'src/app/shared/utils/cuotas';
import { AvisameStockComponent } from 'src/app/shared/components/avisame-stock/avisame-stock.component';
import { usaFamiliasColor } from 'src/app/shared/utils/familias-color';

@Component({
  selector: 'app-item',
  templateUrl: './item.component.html',
  styleUrls: ['./item.component.css']
})
export class ItemComponent implements OnInit {

  @Input() producto!: Producto;
  @Input() esMayorista: boolean = false;
  @Input() estadoGrilla: any;

  selectedVariante: any = null;
  varianteSeleccionada: number | null = null;
  loadingCarrito: { [id: string]: boolean } = {};

  modelosUnicos: string[] = [];
  modeloSeleccionado: string | null = null;
  coloresFiltrados: any[] = [];
  dolar = 1; // fallback por si no carga

  constructor(
    private analytics: AnalyticsService,
    private authService: AuthService,
    private router: Router,
    private generalService: GeneralService,
    private toastService: ToastService,
    private dialog: MatDialog,
    private infoEmpresaService: InfoEmpresaService,
    private detalleModal: DetalleModalService
  ) {}

  ngOnInit(): void {

      this.infoEmpresaService.obtenerInfoGeneral().subscribe(info => {
        if (info?.dolar) {
          this.dolar = info.dolar;
        }
        // 💵 % de descuento por efectivo / transferencia (Gestiones → Empresa)
        this.porcentajeEfectivo = Number((info as any)?.descuentoEnEfectivo) || 0;
        this.porcentajeTransferencia = Number((info as any)?.descuentoEnTransferencia) || 0;
      });
    // detectar si el cliente es mayorista
    this.authService.getUsuarioActual().subscribe(cliente => {
      this.esMayorista = cliente?.esMayorista ?? false;
    });

    // seguridad: si no hay producto, salimos
    if (!this.producto) return;

    // Si el producto tiene variantes...
    if (Array.isArray(this.producto.variantes) && this.producto.variantes.length > 0) {
      // Creá una función de normalización para evitar problemas de mayúsculas/espacios
      const normalize = (s: any) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

      // obtener modelos únicos normalizados pero mostrar la versión "amigable"
      const modelosMap = new Map<string, string>(); // key = normalized, value = first original
      this.producto.variantes.forEach(v => {
        const raw = v?.modelo ?? '';
        const key = normalize(raw);
        if (key && !modelosMap.has(key)) {
          modelosMap.set(key, raw.trim());
        }
      });
      this.modelosUnicos = Array.from(modelosMap.values());

      // Si el producto es solo variantes por color (sin modelos), mostramos colores ya
      if (this.producto.tipoVariantes === 'color') {
        this.coloresFiltrados = this.producto.variantes.slice();
      }

      // Si queremos preseleccionar la primera variante disponible:
      if (this.coloresFiltrados.length === 0 && this.producto.tipoVariantes !== 'modelo+color') {
        this.selectedVariante = this.producto.variantes[0];
        this.varianteSeleccionada = 0;
      }
    }
  }

  // Cuando elegimos un modelo (pasamos la etiqueta tal como la mostramos)
  seleccionarModelo(modeloLabel: string) {
    this.modeloSeleccionado = modeloLabel;
    const normalize = (s: any) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
    const key = normalize(modeloLabel);

    // Filtramos variantes cuyo modelo normalizado coincida
    this.coloresFiltrados = (this.producto.variantes || []).filter(v => normalize(v?.modelo) === key);


    // limpiar selección previa de variante
    this.selectedVariante = null;
    this.varianteSeleccionada = null;
    this.indiceFoto = 0;
  }

  // Acepta tanto índice (number) como objeto variante
  seleccionarVariante(arg: number | any) {
    this.indiceFoto = 0;
    if (typeof arg === 'number') {
      const idx = arg as number;
      this.selectedVariante = this.producto.variantes?.[idx] ?? null;
      this.varianteSeleccionada = idx;
    } else {
      // arg es la variante misma
      this.selectedVariante = arg;
      this.varianteSeleccionada = this.producto.variantes?.indexOf(arg) ?? null;
    }
  }

  // Suma stock (busca propiedad 'cantidad' o 'stock' por compatibilidad)
  getStockTotal(item: any): number {
    if (!item) return 0;
    const arr = Array.isArray(item.stockSucursales) ? item.stockSucursales : [];
    return arr.reduce((sum: number, s: any) => {
      // soporte para 'cantidad' o 'stock'
      const c = (s && (s.cantidad ?? s.stock)) || 0;
      return sum + Number(c);
    }, 0);
  }

  get stockDisponible(): number {
    if (this.esMayorista) {
      return Number(this.producto.stockMayorista) || 0;
    }
    // stockTotal (si viene calculado) o la suma de las sucursales (array o mapa viejo)
    const suma = normalizarStock((this.producto as any).stockSucursales).reduce((a, s) => a + (Number(s.cantidad) || 0), 0);
    return Math.max(Number((this.producto as any).stockTotal) || 0, suma);
  }

  /** ¿Tiene variantes (modelo / color)? Entonces se elige en el detalle ("Ver opciones") */
  get tieneVariantes(): boolean {
    if (this.tieneFamiliasColor) return true;   // 🎨 color a elección: se elige en el detalle
    const tipo = this.producto?.tipoVariantes;
    if (tipo) return tipo !== 'none';
    return Array.isArray(this.producto?.variantes) && this.producto.variantes.length > 0;
  }

  /** 🎨 Color a elección (lote surtido): el color (familia) se elige en el detalle */
  get tieneFamiliasColor(): boolean {
    // 📝 También si pide observaciones (ej. número de funda): se completan en el detalle
    return usaFamiliasColor(this.producto) || (this.producto as any)?.pideObservaciones === true;
  }

  // ---------- Cantidad (productos sin variantes) ----------
  cantidad = 1;

  /** Máximo que se puede agregar desde la card (el stock; no se muestra) */
  get limiteCompra(): number {
    return Math.max(0, Math.floor(this.stockDisponible));
  }

  sumarCantidad() {
    if (this.cantidad < this.limiteCompra) this.cantidad++;
  }

  restarCantidad() {
    if (this.cantidad > 1) this.cantidad--;
  }

  get sinStock(): boolean {
    return this.stockDisponible <= 0;
  }

  // Agregar al carrito (igual que ya tenías)
  agregarCarrito(producto: Producto) {
    if (this.sinStock) {
      this.toastService.toastMessage(
        'El producto no tiene stock disponible.',
        'orange',
        2500
      );
      return;
    }

    if (this.tieneVariantes) {
      this.verDetalle(producto);   // con variantes se elige en el detalle
      return;
    }
    const cliente = this.generalService.getClienteActual();
    this.loadingCarrito[producto.id] = true;
    const finalizar = () => this.loadingCarrito[producto.id] = false;

    if (!cliente) {
      const dialogRef = this.dialog.open(LoginComponent, {
        width: '400px',
        disableClose: true,
        backdropClass: 'custom-backdrop',
        panelClass: 'custom-dialog'
      });

      dialogRef.afterClosed().subscribe((clienteLogueado: Cliente) => {
        if (clienteLogueado) {
          this.generalService.setCliente(clienteLogueado);
          localStorage.setItem('cliente', JSON.stringify(clienteLogueado));
          this.procesarProductoEnCarrito(clienteLogueado, producto, finalizar);
        } else {
          this.toastService.toastMessage(
            'Debes iniciar sesión o continuar como invitado para agregar productos al carrito.',
            'orange',
            3000
          );
          finalizar();
        }
      });

      return;
    }

    this.procesarProductoEnCarrito(cliente, producto, finalizar);
  }

  private procesarProductoEnCarrito(cliente: Cliente, producto: Producto, finalizar: () => void) {
    const cantidad = Math.max(1, Math.min(this.cantidad, this.limiteCompra || 1));
    this.generalService.cargarProductoCarrito(producto, cantidad)
      .then(() => {
        this.toastService.toastMessage(cantidad > 1 ? `${cantidad} unidades agregadas al carrito` : 'Producto agregado al carrito', 'green', 2000);
        this.analytics.agregarAlCarrito(itemAnalytics(producto, this.precioUnitarioPesos(), cantidad));
        this.cantidad = 1;
      })
      .catch(err => {

        console.error('Error al agregar producto:', err);

        if (err?.tipo === 'STOCK_INSUFICIENTE') {

          const disponiblesParaAgregar = err.stockDisponible - err.cantidadEnCarrito;

          this.toastService.toastMessage(
            `Stock insuficiente. 
            Ya tenés ${err.cantidadEnCarrito} unidad(es) en el carrito.
            Solo podés agregar ${disponiblesParaAgregar} unidad(es) más.`,
            'orange',
            4500
          );

          return;
        }

        this.toastService.toastMessage(
          'No se pudo agregar el producto al carrito. Intentá nuevamente.',
          'red',
          3000
        );


      })
      .finally(finalizar);
  }

  /** 🔔 Sin stock: el cliente deja su WhatsApp para que le avisen (si tiene variantes, vale cualquiera) */
  avisame() {
    const ids = this.tieneVariantes
      ? (this.producto.variantes || []).map((v: any) => v?.id).filter(Boolean)
      : [this.producto.id];
    this.dialog.open(AvisameStockComponent, {
      data: {
        productoId: this.producto.id,
        varianteId: null,
        idsStock: ids.length ? ids : [this.producto.id],
        producto: this.producto.descripcion,
        variante: null,
        esMayorista: this.esMayorista
      },
      width: '440px',
      maxWidth: '94vw',
      autoFocus: false,
      panelClass: 'avisame-dialog'
    });
  }

  /** Abre el detalle en un modal: la lista queda tal cual abajo ("atrás" lo cierra) */
  verDetalle(producto: Producto) {
    if (!producto?.id) return;
    this.detalleModal.abrir(producto.id);
  }

  // =====================================================
  // FOTOS (varias: se pasan con flechas; tocando la foto se ve grande)
  // =====================================================

  readonly sinFoto = '../../../../../assets/imagenes/No disponible.png';
  indiceFoto = 0;
  verGaleria = false;

  /** Primero la foto de la variante elegida (si tiene) y después la galería del producto */
  get fotos(): string[] {
    return unicas([this.selectedVariante?.imagen, ...fotosDe(this.producto as any)]);
  }

  get fotoActual(): string {
    const fotos = this.fotos;
    return fotos[this.indiceFoto] || fotos[0] || this.sinFoto;
  }

  cambiarFoto(dir: number, evento?: Event) {
    evento?.stopPropagation();
    const n = this.fotos.length;
    if (n < 2) return;
    this.indiceFoto = (this.indiceFoto + dir + n) % n;
  }

  irAFoto(i: number, evento?: Event) {
    evento?.stopPropagation();
    this.indiceFoto = i;
  }

  abrirGaleria() {
    if (this.fotos.length) this.verGaleria = true;
  }

  /** 💳 Cuotas sin interés (solo minoristas): el precio que se muestra en la tarjeta dividido en cuotas */
  readonly cuotasSinInteres = CUOTAS_SIN_INTERES;
  cuotaMinorista(): number {
    if (this.esMayorista) return 0;
    return valorCuota(this.precioMinoristaMostrado());
  }

  /** El precio minorista que muestra la tarjeta (el de oferta si está en oferta) */
  private precioMinoristaMostrado(): number {
    const v: any = this.selectedVariante;
    const p: any = this.producto;
    const enOferta = v?.oferta || p?.oferta;
    return Number(enOferta ? (v?.precioOferta || p?.precioOferta) : (v?.precioMinorista || p?.precioMinorista)) || 0;
  }

  /** 💵 Precio pagando en efectivo / por transferencia (solo minoristas; 0 = no se muestra) */
  porcentajeEfectivo = 0;
  porcentajeTransferencia = 0;
  precioEfectivo(): number {
    return this.esMayorista ? 0 : precioConDescuento(this.precioMinoristaMostrado(), this.porcentajeEfectivo);
  }
  precioTransferencia(): number {
    return this.esMayorista ? 0 : precioConDescuento(this.precioMinoristaMostrado(), this.porcentajeTransferencia);
  }

  /** Precio unitario en pesos que ve el cliente (para Analytics) */
  private precioUnitarioPesos(): number {
    if (this.esMayorista) return this.getPrecioMayoristaPesos();
    const p: any = this.producto;
    const precio = Number(p.oferta && p.precioOferta ? p.precioOferta : p.precioMinorista) || 0;
    return p.moneda === 'USD' ? precio * this.dolar : precio;
  }

  getPrecioMayoristaPesos(): number {

    const precio =
      this.producto.precioMayorista ?? 0;

    const moneda =
      this.producto.moneda ?? 'ARS';

    if (moneda === 'USD') {
      return precio * this.dolar;
    }

    return precio;
  }

tieneStockDisponible(): boolean {

    if (!this.tieneVariantes || this.tieneFamiliasColor) {
        return this.stockDisponible > 0;
    }

    return (this.producto.variantes || []).some(v =>
        this.esMayorista
            ? (v.stockMayorista ?? 0) > 0
            : (v.stockTotal ?? 0) > 0
    );

}

}
