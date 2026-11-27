import { Directive, ElementRef, EventEmitter, HostBinding, HostListener, NgZone, OnDestroy, OnInit, Output } from '@angular/core';

/**
 * 👆 Deslizar con el dedo para cambiar de foto (celulares).
 *   <div (appDeslizar)="cambiarFoto($event)"> → emite 1 (deslizó a la izquierda: siguiente) o -1 (anterior).
 * - Solo cuenta un movimiento horizontal claro (no interfiere con el scroll vertical).
 * - Después de deslizar se ignora el "clic" que el navegador dispara solo (para no abrir el detalle/galería sin querer).
 */
@Directive({ selector: '[appDeslizar]' })
export class DeslizarDirective implements OnInit, OnDestroy {

  @Output() appDeslizar = new EventEmitter<number>();

  /** Deja el scroll vertical al navegador; el horizontal lo maneja la directiva */
  @HostBinding('style.touch-action') touchAction = 'pan-y';

  private static readonly MINIMO_PX = 40;
  private inicio: { x: number; y: number; t: number } | null = null;
  private ignorarClicHasta = 0;
  private quitarClic: (() => void) | null = null;

  constructor(private el: ElementRef<HTMLElement>, private zone: NgZone) { }

  ngOnInit(): void {
    // Se escucha en fase de captura para frenar el clic antes que el (click) del elemento
    const alClic = (e: Event) => {
      if (Date.now() < this.ignorarClicHasta) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    };
    this.zone.runOutsideAngular(() => this.el.nativeElement.addEventListener('click', alClic, true));
    this.quitarClic = () => this.el.nativeElement.removeEventListener('click', alClic, true);
  }

  ngOnDestroy(): void {
    this.quitarClic?.();
  }

  @HostListener('touchstart', ['$event'])
  alTocar(e: TouchEvent) {
    if (e.touches.length !== 1) { this.inicio = null; return; }
    const t = e.touches[0];
    this.inicio = { x: t.clientX, y: t.clientY, t: Date.now() };
  }

  @HostListener('touchend', ['$event'])
  alSoltar(e: TouchEvent) {
    if (!this.inicio) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - this.inicio.x;
    const dy = t.clientY - this.inicio.y;
    const rapido = Date.now() - this.inicio.t < 800;
    this.inicio = null;
    if (Math.abs(dx) >= DeslizarDirective.MINIMO_PX && Math.abs(dx) > Math.abs(dy) * 1.5 && rapido) {
      this.ignorarClicHasta = Date.now() + 400;
      this.appDeslizar.emit(dx < 0 ? 1 : -1);
    }
  }

  @HostListener('touchcancel')
  alCancelar() {
    this.inicio = null;
  }
}
