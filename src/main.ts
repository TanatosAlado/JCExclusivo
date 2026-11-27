import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';

import { AppModule } from './app/app.module';

/**
 * 🖱️ La ruedita del mouse NO cambia campos numéricos (stock, precios, cantidades…) en toda la app.
 * El navegador sube/baja el valor si el campo tiene el foco y pasás la rueda por encima:
 * al girarla, se le saca el foco al campo y la página simplemente se desplaza.
 */
document.addEventListener('wheel', (ev: WheelEvent) => {
  const campo = ev.target as HTMLElement | null;
  if (campo instanceof HTMLInputElement && campo.type === 'number' && document.activeElement === campo) {
    campo.blur();
  }
}, { passive: true, capture: true });

platformBrowserDynamic().bootstrapModule(AppModule)
  .catch(err => console.error(err));
