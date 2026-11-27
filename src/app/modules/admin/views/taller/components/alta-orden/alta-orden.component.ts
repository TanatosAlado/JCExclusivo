import { Component, Inject, OnInit, Optional } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Orden } from '../../../../models/orden.model';
import { OrdenesService } from 'src/app/modules/admin/services/ordenes.service';
import { ClientesService } from 'src/app/shared/services/clientes.service';
import { ToastService } from 'src/app/shared/services/toast.service';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ComprobanteOrdenComponent } from '../comprobante-orden/comprobante-orden.component';
import { collection, Firestore, getDocs, query, where } from '@angular/fire/firestore';
import { BuscadorClientesService, ClienteEncontrado } from 'src/app/shared/services/buscador-clientes.service';
import { datosPresupuesto } from 'src/app/modules/despacho/services/desglose-reparacion';
import { Cajero, CajerosService } from 'src/app/modules/admin/services/cajeros.service';
import { ajustarDialogosAlTeclado } from 'src/app/shared/utils/dialogo-teclado';

@Component({
  selector: 'app-alta-orden',
  templateUrl: './alta-orden.component.html',
  styleUrls: ['./alta-orden.component.css']
})
export class AltaOrdenComponent {


  ordenForm!: FormGroup;
  cargandoCliente = false;
  errorCliente: string | null = null;
  cargando = false;
  imeiResultados: any[] | null = null;

  // Búsqueda de cliente por nombre / apellido
  textoCliente: any = '';
  sugerenciasClientes: ClienteEncontrado[] = [];
  idClienteSeleccionado: string | null = null;
  readonly etiquetaCliente = BuscadorClientesService.etiqueta;
  private ultimoTextoCliente = '';

  // 🧑‍💼 Quién da de alta la orden (misma lista de cajeros de Despacho)
  cajeros: Cajero[] = [];
  cargandoCajeros = true;

  constructor(
    private fb: FormBuilder,
    private ordenesService: OrdenesService,
    private clientesService: ClientesService,
    private toastService: ToastService,
    private dialog: MatDialog,
    private dialogRef: MatDialogRef<AltaOrdenComponent>,
    private firestore: Firestore,
    private buscadorClientes: BuscadorClientesService,
    private cajerosService: CajerosService,
    /** Opcional: datos para precargar (ej. desde el cotizador de reparaciones de Despacho) */
    @Optional() @Inject(MAT_DIALOG_DATA) private datos: { precarga?: { equipo?: string; motivoIngreso?: string; manoObra?: number | null; repuestos?: number | null; observaciones?: string } } | null
  ) { }

  /** Presupuesto total = mano de obra + repuestos */
  get presupuestoTotal(): number {
    return datosPresupuesto(this.ordenForm?.value?.manoObra, this.ordenForm?.value?.repuestos, 0).presupuesto;
  }

  ngOnInit(): void {
    ajustarDialogosAlTeclado();   // iPad: los botones no quedan tapados por el teclado
    this.ordenForm = this.fb.group({
      dniCliente: [null, [Validators.required]],
      nombreCliente: ['', [Validators.required]],
      apellidoCliente: ['', [Validators.required]],
      telefonoCliente: ['', [Validators.required]],
      imei: ['', [Validators.required]],
      equipo: ['', [Validators.required]],
      motivoIngreso: ['', [Validators.required]],
      codigoDesbloqueo: [''],
      colorEquipo: [''],
      // Presupuesto = mano de obra + repuestos (se calcula solo)
      manoObra: [null, [Validators.min(0)]],
      repuestos: [null, [Validators.min(0)]],
      esGremio: [false],
      gremioNombre: [{ value: '', disabled: true }],
      garantia: [false],
      reingreso: [false],
      observaciones: [''],
      cajeroId: [null, [Validators.required]]
    });

    this.cargarCajeros();

    // 🔧 Precarga (cotizador de reparaciones): equipo, qué se repara y el presupuesto
    const pre = this.datos?.precarga;
    if (pre) {
      this.ordenForm.patchValue({
        equipo: pre.equipo || '',
        motivoIngreso: pre.motivoIngreso || '',
        manoObra: pre.manoObra ?? null,
        repuestos: pre.repuestos ?? null,
        observaciones: pre.observaciones || ''
      });
    }

    this.ordenForm.get('dniCliente')?.valueChanges.subscribe(() => {
      this.errorCliente = null;
    });

    this.ordenForm.get('esGremio')?.valueChanges.subscribe(esGremio => {
      const gremioCtrl = this.ordenForm.get('gremioNombre');

      if (esGremio) {
        gremioCtrl?.enable();
        gremioCtrl?.setValidators([Validators.required]);
      } else {
        gremioCtrl?.reset();
        gremioCtrl?.clearValidators();
        gremioCtrl?.disable();
      }

      gremioCtrl?.updateValueAndValidity();
    });
  }

  private async cargarCajeros() {
    this.cargandoCajeros = true;
    try {
      this.cajeros = await this.cajerosService.listarActivos();
      if (this.cajeros.length === 1) this.ordenForm.patchValue({ cajeroId: this.cajeros[0].id });
    } catch (e) {
      console.error('Error cargando cajeros:', e);
      this.cajeros = [];
    } finally {
      this.cargandoCajeros = false;
    }
  }

  /** Mientras escribe nombre / apellido: coincidencias (desde 3 letras) */
  async alEscribirCliente(texto: any) {
    // Al elegir una opción el autocompletado manda el cliente (objeto), no texto
    if (typeof texto !== 'string') return;
    const valor = texto.trim();
    this.ultimoTextoCliente = valor;
    if (valor.length < 3) {
      this.sugerenciasClientes = [];
      return;
    }
    try {
      const lista = await this.buscadorClientes.buscar(valor, 10);
      if (this.ultimoTextoCliente === valor) this.sugerenciasClientes = lista;
    } catch (e) {
      console.error('Error buscando clientes:', e);
    }
  }

  /** Eligió un cliente de la lista: completa DNI, nombre, apellido y teléfono */
  elegirCliente(c: ClienteEncontrado) {
    const documento = Number(c.dni) || Number(c.cuit) || null;
    this.idClienteSeleccionado = c.id;
    this.ordenForm.patchValue({
      dniCliente: documento,
      nombreCliente: c.nombre,
      apellidoCliente: c.apellido,
      telefonoCliente: c.telefono
    }, { emitEvent: false });
    this.errorCliente = documento ? null : 'El cliente no tiene DNI/CUIT cargado: completalo a mano.';
    this.textoCliente = '';
    this.sugerenciasClientes = [];
  }

  get sinCoincidencias(): boolean {
    return typeof this.textoCliente === 'string' && this.textoCliente.trim().length >= 3 && !this.sugerenciasClientes.length;
  }

  /** Lo que se muestra en el campo al elegir (se limpia: los datos quedan en el formulario) */
  mostrarCliente = (_: any) => '';

  buscarCliente(): void {
    let valor = this.ordenForm.get('dniCliente')?.value;

    if (!valor) return;

    // 🔥 FORZAMOS NUMBER
    const numero = Number(valor);

    if (isNaN(numero)) {
      this.errorCliente = 'DNI/CUIT inválido';
      return;
    }

    // 👉 reescribimos el form (clave para consistencia)
    this.ordenForm.patchValue({ dniCliente: numero });

    this.cargandoCliente = true;
    this.errorCliente = null;

    this.clientesService.buscarPorDocumento(numero).then(cliente => {
      this.idClienteSeleccionado = cliente?.id || null;
      if (cliente) {
        this.ordenForm.patchValue({
          nombreCliente: cliente.nombre,
          apellidoCliente: cliente.apellido,
          telefonoCliente: cliente.telefono
        });
      } else {
        this.errorCliente = 'Cliente no encontrado';
      }
    }).catch(err => {
      console.error('Error buscando cliente:', err);
      this.errorCliente = 'Error en la búsqueda';
    }).finally(() => {
      this.cargandoCliente = false;
    });
  }

  onSubmit(): void {
    if (this.ordenForm.invalid) {
      this.ordenForm.markAllAsTouched();
      return;
    }
    const cajero = this.cajeros.find(c => c.id === this.ordenForm.value.cajeroId);
    if (!cajero) {
      this.toastService.toastMessage('Elegí quién da de alta la orden.', 'red', 2500);
      return;
    }

    this.cargando = true;

    this.ordenesService.generarNumeroOrden().then(numero => {
      const fechaActual = new Date();
      const dia = String(fechaActual.getDate()).padStart(2, '0');
      const mes = String(fechaActual.getMonth() + 1).padStart(2, '0');
      const anio = fechaActual.getFullYear();
      const fechaFormateada = `${dia}/${mes}/${anio}`;

      const nuevaOrden: Omit<Orden, 'id'> = {
        numeroOrden: numero,
        ...(this.idClienteSeleccionado ? { idCliente: this.idClienteSeleccionado } : {}),
        dniCliente: Number(this.ordenForm.value.dniCliente),
        nombreCliente: this.ordenForm.value.nombreCliente,
        apellidoCliente: this.ordenForm.value.apellidoCliente,
        telefonoCliente: this.ordenForm.value.telefonoCliente,
        esGremio: this.ordenForm.value.esGremio,
        gremioNombre: this.ordenForm.value.esGremio
          ? this.ordenForm.value.gremioNombre
          : null,
        imei: this.ordenForm.value.imei,
        equipo: this.ordenForm.value.equipo,
        motivoIngreso: this.ordenForm.value.motivoIngreso,
        ...datosPresupuesto(this.ordenForm.value.manoObra, this.ordenForm.value.repuestos, 0),
        codigoDesbloqueo: this.ordenForm.value.codigoDesbloqueo,
        colorEquipo: this.ordenForm.value.colorEquipo,
        estado: 'Pendiente',
        fechaIngreso: new Date(),
        // Sin DNI: la orden se puede consultar con el link público
        altaPor: { id: String(cajero.id), nombre: cajero.nombre, apellido: cajero.apellido },
        garantia: this.ordenForm.value.garantia,
        reingreso: !!this.ordenForm.value.reingreso,
        observaciones: Array.isArray(this.ordenForm.value.observaciones)
          ? this.ordenForm.value.observaciones
          : this.ordenForm.value.observaciones
            ? [`${fechaFormateada}: ${this.ordenForm.value.observaciones}`]
            : []
      };

      this.ordenesService.crearOrden(nuevaOrden).then((ordenCreada) => {
        this.ordenForm.reset();
        this.toastService.toastMessage("Orden Creada con éxito", 'green', 2000);

        this.dialogRef.close(ordenCreada);

        this.dialog.open(ComprobanteOrdenComponent, {
          width: '600px',
          data: ordenCreada
        });
      }).finally(() => {
        this.cargando = false; // oculta el spinner
      });

    }).catch(() => {
      this.cargando = false;
    });
  }

  cancelar(): void {
    this.dialogRef.close(); // Cierra el modal sin devolver datos
  }

  async consultarIMEI() {
  const imei = this.ordenForm.get('imei')?.value?.trim();
  if (!imei) {
    alert('Por favor, ingrese un IMEI primero.');
    return;
  }

  this.imeiResultados = null; // reset

  try {
    const colecciones = ['Ordenes Pendientes', 'Ordenes Finalizadas'];
    let resultados: any[] = [];

    for (const col of colecciones) {
      const ref = collection(this.firestore, col);
      const q = query(ref, where('imei', '==', imei));
      const snap = await getDocs(q);

      snap.forEach(doc => {
        resultados.push(doc.data());
      });
    }

    this.imeiResultados = resultados;

  } catch (err) {
    console.error('Error al consultar IMEI:', err);
    this.imeiResultados = [];
  }
}

}
