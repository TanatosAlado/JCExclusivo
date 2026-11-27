import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { InfoEmpresaService } from 'src/app/shared/services/info-empresa.service';
import { precioEquipoEnPesos, precioListaEquipo, cotizacionEquipos, esNuevo, PRECIO_EQUIPOS_EN_DOLARES } from 'src/app/shared/utils/equipos-tienda';
import { fotosDe } from 'src/app/modules/admin/services/equipos.service';
import { DetalleModalService } from '../../services/detalle-modal.service';
import { CarritoEquipoService } from '../../services/carrito-equipo.service';

/** Cómo se muestra el precio de los equipos: ver PRECIO_EQUIPOS_EN_DOLARES en shared/utils/equipos-tienda */
export { PRECIO_EQUIPOS_EN_DOLARES };

/**
 * Tarjeta de un EQUIPO en la tienda (unidad única).
 * Muestra sus datos (color, capacidad, grado, batería, observaciones) y el precio según el cliente.
 * Tocando la foto o el nombre se abre el detalle (fotos grandes, carrito y compartir), como los productos.
 */
@Component({
  selector: 'app-item-equipo',
  templateUrl: './item-equipo.component.html',
  styleUrls: ['./item-equipo.component.css']
})
export class ItemEquipoComponent implements OnInit, OnDestroy {

  @Input() equipo: any;
  @Input() esMayorista = false;

  dolar = 0;
  agregando = false;
  readonly enDolares = PRECIO_EQUIPOS_EN_DOLARES;
  private subs: Subscription[] = [];

  constructor(
    private infoEmpresaService: InfoEmpresaService,
    private detalleModal: DetalleModalService,
    private carritoEquipo: CarritoEquipoService
  ) { }

  ngOnInit(): void {
    this.subs.push(this.infoEmpresaService.obtenerInfoGeneral().subscribe(info => this.dolar = cotizacionEquipos(info)));   // dólar JC
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  get precioPesos(): number {
    return precioEquipoEnPesos(this.equipo, this.esMayorista, this.dolar);
  }

  get precioDolares(): number | null {
    return this.equipo?.moneda === 'USD' ? precioListaEquipo(this.equipo, this.esMayorista) : null;
  }

  get enCarrito(): boolean {
    return this.carritoEquipo.enCarrito(this.equipo);
  }

  /**
   * "US$ 1.250" (con el formato argentino del navegador).
   * No se usa el pipe "number" con 'es-AR' porque la app no tiene registrados los datos de ese idioma.
   */
  usd(valor: number | null, decimales = 0): string {
    const n = Number(valor) || 0;
    return 'US$ ' + new Intl.NumberFormat('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: decimales }).format(n);
  }

  // =====================================================
  // FOTOS (varias: se pasan con flechas; tocando la foto se abre el detalle)
  // =====================================================

  readonly sinFoto = '../../../../../assets/imagenes/No disponible.png';
  indiceFoto = 0;

  get fotos(): string[] {
    return fotosDe(this.equipo);
  }

  get fotoActual(): string {
    return this.fotos[this.indiceFoto] || this.fotos[0] || this.sinFoto;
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

  /** Detalle del equipo (modal): fotos grandes, datos, carrito y compartir */
  abrirDetalle() {
    this.detalleModal.abrirEquipo(this.equipo, this.esMayorista);
  }

  /** Nuevo o usado (bien visible en la tarjeta) */
  get nuevo(): boolean {
    return esNuevo(this.equipo);
  }

  claseBateria(): string {
    const b = Number(this.equipo?.bateria) || 0;
    return b >= 90 ? 'bien' : b >= 80 ? 'media' : 'baja';
  }

  async agregarCarrito() {
    if (this.agregando || this.enCarrito) return;
    this.agregando = true;
    try {
      await this.carritoEquipo.agregar(this.equipo, this.precioPesos);
    } finally {
      this.agregando = false;
    }
  }
}
