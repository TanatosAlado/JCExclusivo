import { Component, HostListener } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { AnalyticsService } from './shared/services/analytics.service';
import { InfoEmpresaService } from './shared/services/info-empresa.service';
import { FONDO_ORIGINAL, FondoTienda, estiloFondo, limpiarFondo } from './shared/utils/fondo-tienda';

import { TemaService } from './shared/services/tema.service';
import { TituloPestanaService } from './shared/services/titulo-pestana.service';
import { AlertaStockService } from './shared/services/alerta-stock.service';
@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})
export class AppComponent {
  title = 'jcexclusivo';

  /** El fondo con el logo va solo en la tienda (no en Gestiones ni Despacho) */
  mostrarFondo = true;

  /** 🖼 Fondo elegido en Gestiones → Fondo de la tienda (mientras carga, el original) */
  fondo: FondoTienda = { ...FONDO_ORIGINAL };
  private celular = typeof window !== 'undefined' && window.innerWidth <= 576;
  estilosFondo: { [prop: string]: string } = estiloFondo(this.fondo, this.celular);

  @HostListener('window:resize')
  alCambiarTamano() {
    const celular = window.innerWidth <= 576;
    if (celular !== this.celular) {
      this.celular = celular;
      this.estilosFondo = estiloFondo(this.fondo, this.celular);
    }
  }

  constructor(analytics: AnalyticsService, router: Router, infoEmpresa: InfoEmpresaService, tema: TemaService, tituloPestana: TituloPestanaService, alertaStock: AlertaStockService) {
    tituloPestana.iniciar();   // 👋 "¡Volvé!" en la pestaña cuando se van a otra
    infoEmpresa.obtenerInfoGeneral().subscribe(info => {
      this.fondo = limpiarFondo((info as any)?.fondoTienda);
      tituloPestana.configurar((info as any)?.mensajePestanaActivo !== false, (info as any)?.mensajePestana);
      this.estilosFondo = estiloFondo(this.fondo, this.celular);
    });
    router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe((e: any) => {
      const url = String(e.urlAfterRedirects || e.url || '');
      this.mostrarFondo = !url.startsWith('/gestiones') && !url.startsWith('/despacho');
      tema.setEnTienda(this.mostrarFondo);   // 🌙 el modo oscuro es solo de la tienda
      tituloPestana.setEnTienda(this.mostrarFondo);
      alertaStock.setEnGestion(!this.mostrarFondo);   // 🔔 avisos de stock bajo (Gestiones / Despacho)
    });
    // Google Analytics: solo la tienda (ver AnalyticsService)
    analytics.iniciar();
    // 🎨 La paleta de colores de prueba se sacó: se borra lo que haya quedado guardado en el navegador
    try { localStorage.removeItem('paletaColoresPrueba'); } catch { }
  }
}
