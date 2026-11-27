import { Injectable, NgZone, OnDestroy } from '@angular/core';

/**
 * 👋 Mensaje en la pestaña del navegador cuando el cliente se va a otra pestaña.
 * Mientras la pestaña de la tienda no está a la vista, el título pasa como una marquesina:
 * "👋 ¡Volvé! Tenemos mucho para vos 🎁". Al volver, queda el título de siempre.
 * Solo en la tienda (no en Gestiones ni en Despacho).
 * El mensaje (y si se muestra o no) se edita en Gestiones → Empresa → "Mensaje en la pestaña".
 */
/** Mensaje si en Empresa el campo quedó vacío */
export const MENSAJE_PESTANA = '👋 ¡Volvé! Tenemos mucho para vos 🎁';
export const MAX_MENSAJE_PESTANA = 60;

/** Cada cuánto avanza una letra (con la pestaña oculta el navegador frena los timers a 1 por segundo:
 *  por eso se avanza según el tiempo que pasó, así no queda lentísimo) */
const MS_POR_LETRA = 220;

@Injectable({ providedIn: 'root' })
export class TituloPestanaService implements OnDestroy {
  private enTienda = true;
  private activo = true;
  private mensaje = MENSAJE_PESTANA;
  private tituloOriginal = '';
  private timer: any = null;
  private inicio = 0;
  private iniciado = false;
  private readonly alCambiarVisibilidad = () => this.revisar();

  constructor(private zone: NgZone) { }

  /** Se llama una vez desde AppComponent */
  iniciar(): void {
    if (this.iniciado || typeof document === 'undefined') return;
    this.iniciado = true;
    // Fuera de Angular: no hace falta que cada letra dispare la detección de cambios
    this.zone.runOutsideAngular(() => document.addEventListener('visibilitychange', this.alCambiarVisibilidad));
  }

  /** AppComponent avisa si está en la tienda (false en Gestiones / Despacho) */
  setEnTienda(enTienda: boolean): void {
    this.enTienda = enTienda;
    this.revisar();
  }

  /** Lo que se configuró en Gestiones → Empresa (AppComponent lo pasa cada vez que cambia) */
  configurar(activo: boolean, mensaje: any): void {
    const texto = String(mensaje ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_MENSAJE_PESTANA);
    const nuevo = texto || MENSAJE_PESTANA;
    if (activo === this.activo && nuevo === this.mensaje) return;
    this.detener();
    this.activo = activo;
    this.mensaje = nuevo;
    this.revisar();
  }

  ngOnDestroy(): void {
    document.removeEventListener('visibilitychange', this.alCambiarVisibilidad);
    this.detener();
  }

  private revisar(): void {
    if (document.hidden && this.enTienda && this.activo) this.empezar();
    else this.detener();
  }

  private empezar(): void {
    if (this.timer) return;
    this.tituloOriginal = document.title;
    // Array.from: así los emojis no se cortan al medio
    const letras = Array.from(`${this.mensaje}   ·   `);
    this.inicio = Date.now();
    const pintar = () => {
      const corrimiento = Math.floor((Date.now() - this.inicio) / MS_POR_LETRA) % letras.length;
      document.title = [...letras.slice(corrimiento), ...letras.slice(0, corrimiento)].join('');
    };
    pintar();
    this.zone.runOutsideAngular(() => this.timer = setInterval(pintar, MS_POR_LETRA));
  }

  private detener(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    if (this.tituloOriginal) document.title = this.tituloOriginal;
  }
}
