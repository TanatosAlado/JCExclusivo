import { Injectable } from '@angular/core';
import { doc, docData, Firestore } from '@angular/fire/firestore';
import { Observable, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';

@Injectable({
  providedIn: 'root'
})
export class WhatsappService {

  constructor(private firestore: Firestore) { }

  //SERVICIO PARA ABRIR EL WHATSAPP
  abrirWhatsApp(numero: string, mensaje: string = ''): void {
    const numeroLimpio = String(numero || '').replace(/\D/g, '');
    const mensajeCodificado = encodeURIComponent(mensaje);
    const url = `https://wa.me/${numeroLimpio}?text=${mensajeCodificado}`;
    window.open(url, '_blank');
  }

  /**
   * Número de WhatsApp de la empresa: el que se edita en Gestiones → Empresa (InfoEmpresa/general).
   * Si ahí no hay, se usa el documento viejo (infoEmpresa/general, con minúscula), como antes.
   */
  obtenerNumeroWhatsapp(): Observable<string | null> {
    const numeroDe = (data: any): string | null => {
      const n = String(data?.whatsapp ?? '').trim();
      return n.replace(/\D/g, '').length >= 8 ? n : null;
    };
    return docData(doc(this.firestore, 'InfoEmpresa/general')).pipe(
      map(numeroDe),
      catchError(() => of(null)),
      switchMap(n => n ? of(n) : docData(doc(this.firestore, 'infoEmpresa/general')).pipe(map(numeroDe), catchError(() => of(null)))),
      catchError(error => {
        console.error('Error al obtener número de WhatsApp', error);
        return of(null);
      })
    );
  }
}
