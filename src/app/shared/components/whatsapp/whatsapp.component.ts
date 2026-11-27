import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { InfoEmpresaService } from '../../services/info-empresa.service';
import { InfoEmpresa } from '../../models/infoEmpresa.model';

@Component({
  selector: 'app-whatsapp',
  templateUrl: './whatsapp.component.html',
  styleUrls: ['./whatsapp.component.css']
})
export class WhatsappComponent implements OnInit, OnDestroy {

  infoEmpresa: InfoEmpresa | null = null;
  /** Distancia al borde de abajo (el footer ya no es fijo: el botón va abajo de todo) */
  distanciaAbajo = 20;
  private timer: any = null;

  constructor(private infoEmpresaService: InfoEmpresaService) { }

  ngOnInit() {
    this.infoEmpresaService.obtenerInfoGeneral().subscribe(info => {
      this.infoEmpresa = info;
      this.medirFooter();
    });
    this.medirFooter();
  }

  ngOnDestroy() {
    clearTimeout(this.timer);
  }

  @HostListener('window:resize')
  medirFooter() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      // Si hay una barra fija abajo (footer compacto viejo), el botón queda arriba de ella
      const barra = document.querySelector('app-footer .footer') as HTMLElement | null;
      const fija = barra && getComputedStyle(barra).position === 'fixed';
      this.distanciaAbajo = fija ? Math.round((barra as HTMLElement).offsetHeight + 14) : 20;
    }, 50);
  }
}
