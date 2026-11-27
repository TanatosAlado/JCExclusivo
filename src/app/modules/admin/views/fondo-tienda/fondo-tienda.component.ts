import { Component, OnDestroy, OnInit } from '@angular/core';
import { Firestore, doc, setDoc } from '@angular/fire/firestore';
import { Subscription } from 'rxjs';
import Swal from 'sweetalert2';
import { InfoEmpresaService } from 'src/app/shared/services/info-empresa.service';
import { AuditoriaService } from 'src/app/shared/services/auditoria.service';
import { SubirFotoService, esHeic } from 'src/app/shared/services/subir-foto.service';
import { FONDO_ORIGINAL, FondoTienda, LIMITES_FONDO, ModoFondo, estiloFondo, limpiarFondo } from 'src/app/shared/utils/fondo-tienda';

/**
 * 🖼 Gestiones → Fondo de la tienda: elegir la imagen de fondo (o volver al logo JC) y su opacidad.
 * Se guarda en InfoEmpresa/general.fondoTienda y la tienda lo toma al instante.
 */
@Component({
  selector: 'app-fondo-tienda',
  templateUrl: './fondo-tienda.component.html',
  styleUrls: ['./fondo-tienda.component.css']
})
export class FondoTiendaComponent implements OnInit, OnDestroy {

  /** Lo que se está editando (todavía sin guardar) */
  fondo: FondoTienda = { ...FONDO_ORIGINAL };
  /** Lo guardado (para saber si hay cambios) */
  private guardado: FondoTienda = { ...FONDO_ORIGINAL };
  /** Última imagen propia subida (para volver a ella si pasa por "original") */
  private ultimaImagen: string | null = null;

  cargando = true;
  subiendo = false;
  guardando = false;
  readonly limites = LIMITES_FONDO;
  private sub?: Subscription;

  constructor(
    private firestore: Firestore,
    private info: InfoEmpresaService,
    private auditoria: AuditoriaService,
    private subirFoto: SubirFotoService
  ) { }

  ngOnInit(): void {
    this.sub = this.info.obtenerInfoGeneral().subscribe(i => {
      const f = limpiarFondo((i as any)?.fondoTienda);
      // Si no hay cambios sin guardar, se muestra lo último guardado
      if (this.cargando || !this.hayCambios) this.fondo = { ...f };
      this.guardado = { ...f };
      if (f.imagenUrl) this.ultimaImagen = f.imagenUrl;
      this.cargando = false;
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get hayCambios(): boolean {
    return JSON.stringify(limpiarFondo(this.fondo)) !== JSON.stringify(this.guardado);
  }

  /** Vista previa: el mismo estilo que usa la tienda */
  get estiloVista(): { [k: string]: string } {
    return estiloFondo(limpiarFondo(this.fondo));
  }

  get tieneImagenPropia(): boolean {
    return !!(this.fondo.imagenUrl || this.ultimaImagen);
  }

  cambiarModo(modo: ModoFondo) {
    if (modo !== 'original' && !this.fondo.imagenUrl) {
      if (!this.ultimaImagen) return;   // primero hay que subir una imagen
      this.fondo.imagenUrl = this.ultimaImagen;
    }
    this.fondo.modo = modo;
    // Valores de arranque razonables para cada modo
    if (modo === 'completa' && this.fondo.opacidad < 15) this.fondo.opacidad = 20;
  }

  async elegirImagen(evento: Event) {
    const input = evento.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type) && !esHeic(file)) {
      await Swal.fire('Archivo no válido', 'Elegí una imagen (JPG, PNG o WebP).', 'warning');
      return;
    }
    this.subiendo = true;
    try {
      const url = await this.subirFoto.subir(file, 'fondos');
      this.ultimaImagen = url;
      this.fondo.imagenUrl = url;
      if (this.fondo.modo === 'original') {
        this.fondo.modo = 'mosaico';
        this.fondo.tamano = 220;
        this.fondo.rotacion = 0;
      }
    } catch (e: any) {
      console.error('No se pudo subir la imagen de fondo:', e);
      await Swal.fire('No se pudo subir', e?.message || 'Probá con otra imagen.', 'error');
    } finally {
      this.subiendo = false;
    }
  }

  volverAlOriginal() {
    this.fondo = { ...FONDO_ORIGINAL };
  }

  descartar() {
    this.fondo = { ...this.guardado };
  }

  async guardar() {
    if (this.guardando) return;
    const fondoTienda = limpiarFondo(this.fondo);
    this.guardando = true;
    try {
      const ref = doc(this.firestore, 'InfoEmpresa/general');
      await setDoc(ref, { fondoTienda }, { merge: true });
      this.auditoria.registrar({
        accion: 'modificar',
        entidad: 'InfoEmpresa',
        entidadId: 'general',
        descripcion: `Cambió el fondo de la tienda: ${fondoTienda.modo === 'original' ? 'logo JC (original)' : fondoTienda.modo === 'completa' ? 'imagen completa' : 'imagen en mosaico'}, opacidad ${fondoTienda.opacidad}%`,
        antes: { fondoTienda: this.guardado },
        despues: { fondoTienda }
      });
      this.guardado = { ...fondoTienda };
      this.fondo = { ...fondoTienda };
      Swal.fire({ icon: 'success', title: 'Fondo guardado', text: 'Ya se ve en la tienda.', timer: 1800, showConfirmButton: false });
    } catch (e: any) {
      console.error('No se pudo guardar el fondo:', e);
      Swal.fire('Error', 'No se pudo guardar el fondo. ' + (e?.message || ''), 'error');
    } finally {
      this.guardando = false;
    }
  }
}
