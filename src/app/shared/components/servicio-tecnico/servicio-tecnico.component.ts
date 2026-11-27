import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { CotizadorReparacionesService } from 'src/app/modules/admin/services/cotizador-reparaciones.service';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { InfoEmpresaService } from '../../services/info-empresa.service';
import { WhatsappService } from '../../services/whatsapp.service';
import {
  GARANTIA_ST_GENERAL, MENSAJE_WHATSAPP_ST, PASOS_ST, ServicioTecnicoInfo, contenidoServicioTecnico
} from '../../utils/servicio-tecnico';

/**
 * 🔧 Servicio técnico (/servicio-tecnico): qué reparamos, cómo trabajamos, la garantía y el cotizador.
 *  - Los textos se editan en Gestiones → Empresa → Servicio técnico.
 *  - El cotizador respeta la llave de Gestiones → Cotizador de reparaciones (los admins lo ven siempre, como vista previa).
 *  - "Quiero repararlo" (en el cotizador) y "Consultar por WhatsApp" abren el WhatsApp del local.
 */
@Component({
  selector: 'app-servicio-tecnico',
  templateUrl: './servicio-tecnico.component.html',
  styleUrls: ['./servicio-tecnico.component.css']
})
export class ServicioTecnicoComponent implements OnInit, OnDestroy {

  contenido: ServicioTecnicoInfo = contenidoServicioTecnico(null);
  readonly pasos = PASOS_ST;
  readonly garantiaGeneral = GARANTIA_ST_GENERAL;
  numeroWhatsapp: string | null = null;
  cotizadorVisible = false;
  cotizadorEsVistaPrevia = false;
  private subs: Subscription[] = [];
  private habilitado = false;
  private esAdmin = false;

  constructor(private infoEmpresa: InfoEmpresaService, private whatsapp: WhatsappService,
              private cotizador: CotizadorReparacionesService, private auth: AuthService) { }

  ngOnInit() {
    this.subs.push(this.infoEmpresa.obtenerInfoGeneral().subscribe(info => this.contenido = contenidoServicioTecnico(info)));
    this.subs.push(this.whatsapp.obtenerNumeroWhatsapp().subscribe(n => this.numeroWhatsapp = n));
    this.subs.push(this.auth.getUsuarioActual().subscribe(c => {
      this.esAdmin = !!(c as any)?.administrador;
      this.actualizarCotizador();
    }));
    this.cotizador.publicoHabilitado()
      .then(h => { this.habilitado = h; this.actualizarCotizador(); })
      .catch(() => { this.habilitado = false; this.actualizarCotizador(); });
  }

  ngOnDestroy() {
    this.subs.forEach(s => s.unsubscribe());
  }

  private actualizarCotizador() {
    this.cotizadorVisible = this.habilitado || this.esAdmin;
    this.cotizadorEsVistaPrevia = !this.habilitado && this.esAdmin;
  }

  consultar() {
    if (this.numeroWhatsapp) this.whatsapp.abrirWhatsApp(this.numeroWhatsapp, MENSAJE_WHATSAPP_ST);
  }

  irA(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
