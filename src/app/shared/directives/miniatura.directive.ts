import { Directive, ElementRef, HostListener, Input, OnChanges } from '@angular/core';
import { miniaturaDe } from '../utils/foto-optimizada';

/**
 * 🖼️ Muestra la miniatura de una foto (más liviana) en lugar de la foto grande.
 *   <img [appMiniatura]="url" alt="...">
 * Si la foto no tiene miniatura (fotos viejas) se ve la misma foto; si la miniatura falla, vuelve a la grande.
 */
@Directive({ selector: 'img[appMiniatura]' })
export class MiniaturaDirective implements OnChanges {

  @Input('appMiniatura') url: string | null | undefined = '';

  private original = '';

  constructor(private el: ElementRef<HTMLImageElement>) { }

  ngOnChanges() {
    this.original = String(this.url || '');
    this.el.nativeElement.src = miniaturaDe(this.original) || this.original;
  }

  @HostListener('error')
  alFallar() {
    const img = this.el.nativeElement;
    if (this.original && img.getAttribute('src') !== this.original) img.src = this.original;
  }
}
