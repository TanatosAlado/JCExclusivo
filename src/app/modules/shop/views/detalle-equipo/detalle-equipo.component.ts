import { Component, Inject, OnDestroy, OnInit } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Subscription } from 'rxjs';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { InfoEmpresaService } from 'src/app/shared/services/info-empresa.service';
import { AnalyticsService } from 'src/app/shared/services/analytics.service';
import { itemAnalytics } from 'src/app/shared/utils/analytics-tienda';
import { LinksCompartir, linksCompartir } from 'src/app/shared/utils/compartir';
import { PRECIO_EQUIPOS_EN_DOLARES, cotizacionEquipos, esNuevo, precioEquipoEnPesos, precioListaEquipo } from 'src/app/shared/utils/equipos-tienda';
import { fotosDe } from 'src/app/modules/admin/services/equipos.service';
import { CarritoEquipoService } from '../../services/carrito-equipo.service';

/**
 * 📱 Detalle de un EQUIPO (modal), igual que el de los productos: fotos, datos, precio,
 * "Agregar al carrito" y "Compartir". El link compartido es /productos?equipo=<id>
 * (la tienda abre este detalle; si el equipo ya se vendió, avisa).
 */
@Component({
  selector: 'app-detalle-equipo',
  templateUrl: './detalle-equipo.component.html',
  // Mismo diseño que el detalle de productos + lo propio del equipo (chips, sello)
  styleUrls: ['../detalle-producto/detalle-producto.component.css', './detalle-equipo.component.css']
})
export class DetalleEquipoComponent implements OnInit, OnDestroy {

  equipo: any;
  esMayorista = false;
  dolar = 0;
  agregando = false;
  readonly enDolares = PRECIO_EQUIPOS_EN_DOLARES;

  indiceFoto = 0;
  verGaleria = false;
  readonly sinFoto = '../../../../../assets/imagenes/No disponible.png';

  compartir: LinksCompartir | null = null;
  linkCopiado = false;

  private subs: Subscription[] = [];

  constructor(
    @Inject(MAT_DIALOG_DATA) datos: { equipo: any; esMayorista?: boolean },
    private dialogRef: MatDialogRef<DetalleEquipoComponent>,
    private carritoEquipo: CarritoEquipoService,
    private authService: AuthService,
    private infoEmpresaService: InfoEmpresaService,
    private analytics: AnalyticsService
  ) {
    this.equipo = datos?.equipo;
    this.esMayorista = !!datos?.esMayorista;
  }

  ngOnInit(): void {
    this.subs.push(this.infoEmpresaService.obtenerInfoGeneral().subscribe(info => this.dolar = cotizacionEquipos(info)));   // dólar JC
    // El precio depende del cliente (si se abre desde un link, todavía puede estar cargando la sesión)
    this.subs.push(this.authService.getUsuarioActual().subscribe(c => this.esMayorista = c?.esMayorista ?? this.esMayorista));

    const nombre = `${this.equipo?.modelo || ''} ${this.equipo?.capacidad || ''}`.trim();
    this.compartir = linksCompartir(
      `${window.location.origin}/productos?equipo=${encodeURIComponent(this.equipo?.id || '')}`,
      `Mirá este equipo en JC Exclusivo: ${nombre}${this.equipo?.color ? ' ' + this.equipo.color : ''} (${this.nuevo ? 'nuevo' : 'usado'})`
    );
    this.analytics.verProducto(itemAnalytics(this.equipo, this.precioPesos, 1));
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  cerrar() {
    this.dialogRef.close();
  }

  // ---------- Precio ----------

  get precioPesos(): number {
    return precioEquipoEnPesos(this.equipo, this.esMayorista, this.dolar);
  }

  get precioDolares(): number | null {
    return this.equipo?.moneda === 'USD' ? precioListaEquipo(this.equipo, this.esMayorista) : null;
  }

  /** "US$ 1.250" (sin el pipe con 'es-AR': la app no tiene registrados los datos de ese idioma) */
  usd(valor: number | null, decimales = 0): string {
    const n = Number(valor) || 0;
    return 'US$ ' + new Intl.NumberFormat('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: decimales }).format(n);
  }

  // ---------- Datos ----------

  get nuevo(): boolean {
    return esNuevo(this.equipo);
  }

  claseBateria(): string {
    const b = Number(this.equipo?.bateria) || 0;
    return b >= 90 ? 'bien' : b >= 80 ? 'media' : 'baja';
  }

  // ---------- Fotos ----------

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

  irAFoto(i: number) {
    this.indiceFoto = i;
  }

  abrirGaleria() {
    if (this.fotos.length) this.verGaleria = true;
  }

  // ---------- Carrito ----------

  get enCarrito(): boolean {
    return this.carritoEquipo.enCarrito(this.equipo);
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

  // ---------- Compartir ----------

  get puedeCompartirNativo(): boolean {
    return typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function';
  }

  async compartirNativo() {
    if (!this.compartir) return;
    try {
      await (navigator as any).share({ title: this.equipo?.modelo, text: this.compartir.texto, url: this.compartir.url });
    } catch { /* lo canceló */ }
  }

  async copiarLink() {
    if (!this.compartir) return;
    try {
      await navigator.clipboard.writeText(this.compartir.url);
    } catch {
      const t = document.createElement('textarea');
      t.value = this.compartir.url;
      document.body.appendChild(t);
      t.select();
      try { document.execCommand('copy'); } catch { }
      t.remove();
    }
    this.linkCopiado = true;
    setTimeout(() => this.linkCopiado = false, 2000);
  }
}
