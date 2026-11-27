import { AfterViewInit, Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { Marquesina } from 'src/app/modules/admin/models/marquesina.model';
import { MarquesinaService } from 'src/app/modules/admin/services/marquesina.service';
import { AuthService } from 'src/app/modules/auth/services/auth.service';

/**
 * 📢 Marquesina de la tienda.
 * Cinta continua: las frases se repiten una detrás de otra (con un espacio entre vueltas), sin huecos vacíos.
 * Se arma con dos mitades iguales que se desplazan con CSS: cuando termina la primera, la segunda ya está entrando.
 */
@Component({
  selector: 'app-estilo-marquesina',
  templateUrl: './estilo-marquesina.component.html',
  styleUrls: ['./estilo-marquesina.component.css']
})
export class EstiloMarquesinaComponent implements OnInit, AfterViewInit, OnDestroy {

  marquesinas: Marquesina[] = [];
  /** Cuántas veces se repite el grupo de frases dentro de cada mitad (para cubrir pantallas anchas) */
  repeticiones: number[] = [0];
  /** Segundos que tarda en pasar una mitad (velocidad pareja, sin importar cuánto texto haya) */
  duracion = 20;

  /** Velocidad en píxeles por segundo */
  private static readonly VELOCIDAD = 70;

  @ViewChild('grupo') grupo?: ElementRef<HTMLElement>;
  private sub?: Subscription;
  private medirPendiente: any = null;

  constructor(
    private marquesinaService: MarquesinaService,
    private authService: AuthService,
    private zone: NgZone
  ) {}

  ngOnInit(): void {
    this.sub = this.authService.getUsuarioActual().subscribe(async cliente => {
      const tipoCliente = (cliente?.esMayorista ?? false) ? 'Mayorista' : 'Minorista';
      try {
        this.marquesinas = (await this.marquesinaService.getMarquesinasPorTipo(tipoCliente))
          .filter(m => String(m?.mensaje || '').trim());
      } catch {
        this.marquesinas = [];
      }
      this.programarMedicion();
    });
  }

  ngAfterViewInit(): void {
    this.programarMedicion();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    clearTimeout(this.medirPendiente);
  }

  @HostListener('window:resize')
  alCambiarTamano() {
    this.programarMedicion();
  }

  trackFrase(_: number, m: Marquesina) {
    return m.id || m.mensaje;
  }

  private programarMedicion() {
    clearTimeout(this.medirPendiente);
    this.medirPendiente = setTimeout(() => this.zone.run(() => this.medir()), 60);
  }

  /** Mide un grupo de frases y calcula repeticiones y duración */
  private medir() {
    const ancho = this.grupo?.nativeElement?.offsetWidth || 0;
    if (!ancho || !this.marquesinas.length) return;
    const pantalla = Math.max(window.innerWidth || 0, 320);
    const veces = Math.max(1, Math.ceil(pantalla / ancho));
    if (veces !== this.repeticiones.length) this.repeticiones = Array.from({ length: veces }, (_, i) => i);
    this.duracion = Math.max(8, Math.round((ancho * veces) / EstiloMarquesinaComponent.VELOCIDAD));
  }
}
