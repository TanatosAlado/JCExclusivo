import { Component } from '@angular/core';
import { doc, updateDoc, setDoc, Firestore } from '@angular/fire/firestore';
import { FormArray, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { MatSnackBar } from '@angular/material/snack-bar';
import { InfoEmpresa } from 'src/app/shared/models/infoEmpresa.model'; 
import { InfoEmpresaService } from 'src/app/shared/services/info-empresa.service';
import { AuditoriaService } from 'src/app/shared/services/auditoria.service';
import {
  GARANTIA_ST_GENERAL, INTRO_ST_DEFECTO, LIMITES_ST, SERVICIOS_ST_DEFECTO, ServicioTecnicoInfo, limpiarServicioTecnico
} from 'src/app/shared/utils/servicio-tecnico';

import { MAX_MENSAJE_PESTANA, MENSAJE_PESTANA } from 'src/app/shared/services/titulo-pestana.service';

@Component({
  selector: 'app-empresa',
  templateUrl: './empresa.component.html',
  styleUrls: ['./empresa.component.css']
})
export class EmpresaComponent {

  infoForm: FormGroup;
  cargando: boolean = true;

  // 🔧 Servicio técnico
  readonly limitesST = LIMITES_ST;
  readonly introSTDefecto = INTRO_ST_DEFECTO;
  readonly garantiaSTGeneral = GARANTIA_ST_GENERAL;
  private servicioTecnicoCargado = false;

  constructor(
    private fb: FormBuilder,
    private infoService: InfoEmpresaService,
    private auditoria: AuditoriaService,
    private firestore: Firestore,
    private snackBar: MatSnackBar
  ) {
    this.infoForm = this.fb.group({
      whatsapp: ['', [Validators.required]],
      // 💳 Cuenta minorista (checkout de minoristas e invitados)
      aliasMinorista: ['', [Validators.required]],
      cvuMinorista: [''],
      titularMinorista: ['', [Validators.required]],
      dniMinorista: ['', [Validators.pattern(/^[\d.\s]{6,12}$/)]],
      // Cuenta mayorista
      aliasMayorista: ['', [Validators.required]],
      cvuMayorista: [''],
      titularMayorista: ['', [Validators.required]],
      dniMayorista: ['', [Validators.pattern(/^[\d.\s]{6,12}$/)]],
      email: ['', [Validators.required, Validators.email]],
      dolar: [0, [Validators.required, Validators.min(1)]],
      dolarJC: [null, [Validators.min(0)]],   // equipos (si queda vacío, se usa el dólar común)
      descuentoEnEfectivo: [0, [Validators.min(0)]],
      descuentoEnTransferencia: [0, [Validators.min(0)]],
      mercadoPagoActivo: [false],
      // 🦶 Footer de la tienda
      nosotros: ['', [Validators.maxLength(800)]],
      direccion: ['', [Validators.maxLength(120)]],
      ciudad: ['', [Validators.maxLength(80)]],
      horarios: ['', [Validators.maxLength(300)]],
      instagram: ['', [Validators.maxLength(200)]],
      facebook: ['', [Validators.maxLength(200)]],
      // 👋 Mensaje de la pestaña del navegador
      mensajePestanaActivo: [true],
      mensajePestana: ['', [Validators.maxLength(MAX_MENSAJE_PESTANA)]],
      // 🔧 Página "Servicio técnico"
      servicioTecnico: this.fb.group({
        intro: ['', [Validators.maxLength(LIMITES_ST.intro)]],
        servicios: this.fb.array([]),
        garantias: this.fb.array([]),
        notaGarantia: ['', [Validators.maxLength(LIMITES_ST.nota)]]
      })
    });
  }

  // ---------- 🔧 Servicio técnico ----------

  get serviciosST(): FormArray { return this.infoForm.get('servicioTecnico.servicios') as FormArray; }
  get garantiasST(): FormArray { return this.infoForm.get('servicioTecnico.garantias') as FormArray; }

  private filaServicio(s: any = {}): FormGroup {
    return this.fb.group({
      icono: [s.icono || '🔧', [Validators.maxLength(LIMITES_ST.icono)]],
      titulo: [s.titulo || '', [Validators.maxLength(LIMITES_ST.titulo)]],   // las filas vacías se descartan al guardar
      detalle: [s.detalle || '', [Validators.maxLength(LIMITES_ST.detalle)]]
    });
  }

  private filaGarantia(g: any = {}): FormGroup {
    return this.fb.group({
      reparacion: [g.reparacion || '', [Validators.maxLength(LIMITES_ST.reparacion)]],
      plazo: [g.plazo || '', [Validators.maxLength(LIMITES_ST.plazo)]]
    });
  }

  /** Arma las listas con lo guardado (o, la primera vez, con los servicios de ejemplo) */
  private cargarServicioTecnico(data: any) {
    const st: Partial<ServicioTecnicoInfo> = data?.servicioTecnico || {};
    const servicios = Array.isArray(st.servicios) && st.servicios.length ? st.servicios : SERVICIOS_ST_DEFECTO;
    this.serviciosST.clear();
    servicios.forEach(s => this.serviciosST.push(this.filaServicio(s)));
    this.garantiasST.clear();
    (Array.isArray(st.garantias) ? st.garantias : []).forEach(g => this.garantiasST.push(this.filaGarantia(g)));
    this.infoForm.get('servicioTecnico')?.patchValue({ intro: st.intro || '', notaGarantia: st.notaGarantia || '' });
    this.servicioTecnicoCargado = true;
  }

  agregarServicioST() {
    if (this.serviciosST.length >= LIMITES_ST.servicios) return;
    this.serviciosST.push(this.filaServicio());
    this.serviciosST.markAsDirty();
  }

  quitarServicioST(i: number) {
    this.serviciosST.removeAt(i);
    this.serviciosST.markAsDirty();
  }

  moverServicioST(i: number, delta: number) {
    const j = i + delta;
    if (j < 0 || j >= this.serviciosST.length) return;
    const fila = this.serviciosST.at(i);
    this.serviciosST.removeAt(i);
    this.serviciosST.insert(j, fila);
    this.serviciosST.markAsDirty();
  }

  agregarGarantiaST() {
    if (this.garantiasST.length >= LIMITES_ST.garantias) return;
    this.garantiasST.push(this.filaGarantia());
    this.garantiasST.markAsDirty();
  }

  quitarGarantiaST(i: number) {
    this.garantiasST.removeAt(i);
    this.garantiasST.markAsDirty();
  }

  /** 👋 Mensaje por defecto de la pestaña (si el campo queda vacío) */
  readonly mensajePestanaDefecto = MENSAJE_PESTANA;
  readonly maxMensajePestana = MAX_MENSAJE_PESTANA;

  ngOnInit(): void {
    this.infoService.obtenerInfoGeneral().subscribe((data) => {
      if (data) {
        const { servicioTecnico, ...resto } = data as any;
        this.infoForm.patchValue(resto);
        // Las listas se arman una sola vez (si no, cada actualización de la base borraría lo que se está editando)
        if (!this.servicioTecnicoCargado) this.cargarServicioTecnico(data);
        // Antes había un solo alias: queda como el mayorista hasta que lo cambien
        if (!(data as any).aliasMayorista && (data as any).alias && this.infoForm.get('aliasMayorista')?.pristine) {
          this.infoForm.get('aliasMayorista')?.setValue((data as any).alias);
        }
        // Antes había un solo CVU (el de la cuenta mayorista)
        if (!(data as any).cvuMayorista && (data as any).cvu && this.infoForm.get('cvuMayorista')?.pristine) {
          this.infoForm.get('cvuMayorista')?.setValue((data as any).cvu);
        }
        // Si todavía no se cargó el dólar JC, se propone el dólar común
        if (!(Number((data as any).dolarJC) > 0) && this.infoForm.get('dolarJC')?.pristine) {
          this.infoForm.get('dolarJC')?.setValue((data as any).dolar ?? null);
        }
      }
      if (!this.servicioTecnicoCargado) this.cargarServicioTecnico(null);
      this.cargando = false;
    });
  }

  async guardar() {
    if (this.infoForm.invalid) return;

    const v = this.infoForm.value;
    const texto = (x: any) => String(x ?? '').trim();
    const aliasMayorista = texto(v.aliasMayorista);
    const cvuMayorista = texto(v.cvuMayorista);
    const data: InfoEmpresa = {
      ...v,
      aliasMinorista: texto(v.aliasMinorista),
      cvuMinorista: texto(v.cvuMinorista),
      titularMinorista: texto(v.titularMinorista),
      dniMinorista: texto(v.dniMinorista),
      aliasMayorista,
      cvuMayorista,
      titularMayorista: texto(v.titularMayorista),
      dniMayorista: texto(v.dniMayorista),
      nosotros: texto(v.nosotros),
      direccion: texto(v.direccion),
      ciudad: texto(v.ciudad),
      horarios: texto(v.horarios),
      instagram: texto(v.instagram),
      facebook: texto(v.facebook),
      mensajePestanaActivo: v.mensajePestanaActivo !== false,
      mensajePestana: texto(v.mensajePestana).replace(/\s+/g, ' ').slice(0, MAX_MENSAJE_PESTANA),
      alias: aliasMayorista,   // los campos viejos quedan iguales a los de la cuenta mayorista
      cvu: cvuMayorista,
      dolarJC: Number(this.infoForm.value.dolarJC) > 0 ? Number(this.infoForm.value.dolarJC) : null,
      mercadoPagoActivo: v.mercadoPagoActivo === true,
      servicioTecnico: limpiarServicioTecnico(v.servicioTecnico),
      dolarActualizado: new Date()
    };

    const docRef = doc(this.firestore, 'InfoEmpresa/general');

    try {
      const antes = await this.auditoria.capturar('InfoEmpresa', 'general');
      await setDoc(docRef, data, { merge: true });
      const { dolarActualizado, ...datosAuditables } = data as any;
      this.auditoria.registrar({
        accion: 'modificar',
        entidad: 'InfoEmpresa',
        entidadId: 'general',
        descripcion: 'Modificó la información de la empresa (dólar, dólar JC, descuentos, datos de pago, Mercado Pago, datos del footer, mensaje de la pestaña, servicio técnico)',
        antes,
        despues: datosAuditables
      });
      this.snackBar.open('Información actualizada con éxito', 'Cerrar', { duration: 3000 });
    } catch (error) {
      console.error('Error al guardar', error);
      this.snackBar.open('Error al guardar la información', 'Cerrar', { duration: 3000 });
    }
  }

}
