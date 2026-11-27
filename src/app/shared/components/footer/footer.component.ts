import { Component, OnDestroy, OnInit } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { InfoEmpresaService } from '../../services/info-empresa.service';
import { InfoEmpresa } from '../../models/infoEmpresa.model';
import { TasadorService } from 'src/app/modules/admin/services/tasador.service';
import { ReinicioFiltrosService } from '../../services/reinicio-filtros.service';
import { CotizadorReparacionesService } from 'src/app/modules/admin/services/cotizador-reparaciones.service';

/**
 * 🦶 Footer.
 *  - Tienda: footer grande al final de la página (no fijo): logo, nosotros, links, contacto, mapa y medios de pago.
 *  - Gestiones y Despacho: la barra finita de siempre (sin mapa ni links de la tienda).
 */
@Component({
  selector: 'app-footer',
  templateUrl: './footer.component.html',
  styleUrls: ['./footer.component.css']
})
export class FooterComponent implements OnInit, OnDestroy {

  year = new Date().getFullYear();
  compacto = false;
  info: InfoEmpresa | null = null;
  /** Los cotizadores se muestran solo si están habilitados (igual que en el menú) */
  cotizaHabilitado = false;
  cotizaReparacionHabilitado = false;

  /** 📍 El local */
  readonly local = {
    nombre: 'JC Exclusivo iPhone',
    direccion: 'Av. Aristóbulo del Valle 6471',
    ciudad: 'Santa Fe',
    lat: -31.6087809,
    lng: -60.694058,
    linkMaps: 'https://www.google.com.ar/maps/place/JC+Exclusivo+IPhone/@-31.6087809,-60.694058,17z/data=!3m1!4b1!4m6!3m5!1s0x95b507f35a163593:0xeecf6271d602cc87!8m2!3d-31.6087809!4d-60.694058!16s%2Fg%2F11stpkv3h9'
  };
  readonly linkComoLlegar = `https://www.google.com/maps/dir/?api=1&destination=${this.local.lat},${this.local.lng}`;

  readonly tarjetas = ['visa', 'mastercard', 'american', 'naranja', 'cabal', 'nativa'];

  private subs: Subscription[] = [];

  /** Link "Productos": si ya está en /productos, la grilla vuelve a mostrar todo (sin filtros) */
  irAProductos(): void {
    if (this.router.url.split('?')[0].startsWith('/productos')) this.reinicioFiltros.reiniciar();
  }

  constructor(
    private router: Router,
    private reinicioFiltros: ReinicioFiltrosService,
    private infoEmpresa: InfoEmpresaService,
    private tasador: TasadorService,
    private cotizadorReparaciones: CotizadorReparacionesService
  ) { }

  ngOnInit(): void {
    this.actualizarModo(this.router.url);
    this.subs.push(this.router.events.pipe(filter(e => e instanceof NavigationEnd))
      .subscribe((e: any) => this.actualizarModo(e.urlAfterRedirects || e.url)));
    this.subs.push(this.infoEmpresa.obtenerInfoGeneral().subscribe(i => this.info = i));
    this.tasador.publicoHabilitado().then(h => this.cotizaHabilitado = h).catch(() => this.cotizaHabilitado = false);
    this.cotizadorReparaciones.publicoHabilitado().then(h => this.cotizaReparacionHabilitado = h).catch(() => this.cotizaReparacionHabilitado = false);
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  private actualizarModo(url: string) {
    const u = String(url || '');
    this.compacto = u.startsWith('/gestiones') || u.startsWith('/despacho');
  }

  /** Textos editables en Gestiones → Empresa (con uno general si están vacíos) */
  get nosotros(): string {
    return String(this.info?.nosotros || '').trim() ||
      'Somos JC Exclusivo iPhone, especialistas en Apple en Santa Fe. Vendemos equipos nuevos y usados seleccionados, ' +
      'accesorios y repuestos, y tenemos nuestro propio servicio técnico. Te asesoramos para que elijas el equipo ideal ' +
      'y te acompañamos después de la compra.';
  }

  get direccion(): string {
    return String(this.info?.direccion || '').trim() || this.local.direccion;
  }

  get ciudad(): string {
    return (String(this.info?.ciudad || '').trim() || this.local.ciudad) + ', Argentina';
  }

  /** Instagram/Facebook: acepta el link completo o solo el usuario */
  linkRed(valor: any, red: 'instagram' | 'facebook'): string {
    const v = String(valor || '').trim();
    if (/^https?:\/\//i.test(v)) return v;
    return `https://www.${red}.com/${v.replace(/^@/, '')}`;
  }

  get whatsapp(): string {
    return String(this.info?.whatsapp || '').replace(/\D/g, '');
  }

  /** "+54 9 342 512-3456" para mostrar (si no, el número tal cual) */
  get whatsappVisible(): string {
    const d = this.whatsapp;
    if (d.startsWith('549') && d.length === 13) {
      const l = d.slice(3);
      return `+54 9 ${l.slice(0, l.length - 7)} ${l.slice(-7, -4)}-${l.slice(-4)}`;
    }
    return d ? '+' + d : '';
  }

  subir() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
