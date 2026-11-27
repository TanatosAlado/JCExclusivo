import { Injectable } from '@angular/core';
import {
  Firestore,
  Transaction,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  runTransaction,
  serverTimestamp
} from '@angular/fire/firestore';
import { AuditoriaService, UsuarioRegistro } from 'src/app/shared/services/auditoria.service';
import { CajeroVenta, nombreCajero } from 'src/app/modules/admin/services/cajeros.service';
import { EquiposService } from 'src/app/modules/admin/services/equipos.service';
import { PagoVenta, metodoResumen, limpiarDetalle } from './pagos';
import {
  AplicacionSaldoFavor, ClienteSaldoFavor, EquipoReservado, MAX_DETALLE_SALDO, MAX_MOTIVO_CANCELACION, SaldoFavor, TipoSaldoFavor,
  aplicarUso, etiquetaSaldo, limpiarTexto, numeroSaldoTexto, revertirUso, usable, usosVigentes, validarSena
} from './saldos-favor';

export class SaldoFavorError extends Error {
  constructor(message: string) {
    super(message);
  }
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Lectura (dentro de la transacción de una venta) de una seña / nota de crédito que se usa */
export interface LecturaUsoSaldo {
  aplicacion: AplicacionSaldoFavor;
  ref: any;
  data: SaldoFavor;
  equipoRef: any | null;     // seña de un equipo en stock: el equipo (para liberarlo si la seña se termina de usar)
  equipoData: any | null;
}

/** Lectura (dentro de la transacción de anulación de un ticket) */
export interface LecturaAnulacionSaldos {
  /** Ticket de una seña: la seña se anula (y se libera el equipo) */
  sena: { ref: any; data: SaldoFavor; equipoRef: any | null; equipoData: any | null } | null;
  /** Venta que generó una nota de crédito (diferencia del plan canje): la nota se anula */
  notaCredito: { ref: any; data: SaldoFavor } | null;
  /** Venta que usó señas / notas de crédito: vuelve el saldo */
  usados: { ref: any; data: SaldoFavor; equipoRef: any | null; equipoData: any | null }[];
}

/**
 * 💚 Señas y notas de crédito (SaldosFavor/{id = id del ticket que las originó}).
 * Ver las reglas en saldos-favor.ts.
 */
@Injectable({ providedIn: 'root' })
export class SaldosFavorService {

  static readonly COLECCION = 'SaldosFavor';
  static readonly CONTADORES = 'Contador Tickets';

  constructor(private firestore: Firestore, private auditoria: AuditoriaService, private equipos: EquiposService) { }

  ref(id: string) {
    return doc(this.firestore, SaldosFavorService.COLECCION, id);
  }

  /** Numeración propia de cada tipo: 'Contador Tickets/senas' y 'Contador Tickets/notascredito' */
  refContador(tipo: TipoSaldoFavor) {
    return doc(this.firestore, SaldosFavorService.CONTADORES, tipo === 'sena' ? 'senas' : 'notascredito');
  }

  // =====================================================
  // CONSULTAS
  // =====================================================

  private armar(id: string, d: any): SaldoFavor {
    return {
      ...d,
      id,
      importe: r2(d?.importe),
      saldo: r2(d?.saldo),
      usos: Array.isArray(d?.usos) ? d.usos : [],
      cliente: d?.cliente || { id: null, nombre: 'Sin nombre', dni: null }
    } as SaldoFavor;
  }

  async obtener(id: string): Promise<SaldoFavor | null> {
    const snap = await getDoc(this.ref(id));
    return snap.exists() ? this.armar(snap.id, snap.data()) : null;
  }

  /** Todas (para Gestiones), de la más nueva a la más vieja */
  async listar(): Promise<SaldoFavor[]> {
    const snap = await getDocs(collection(this.firestore, SaldosFavorService.COLECCION));
    return snap.docs.map(d => this.armar(d.id, d.data())).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  }

  /** Vigentes (con saldo), de la más vieja a la más nueva */
  async listarVigentes(): Promise<SaldoFavor[]> {
    const snap = await getDocs(query(collection(this.firestore, SaldosFavorService.COLECCION), where('estado', '==', 'vigente')));
    return snap.docs.map(d => this.armar(d.id, d.data())).filter(usable).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  }

  /** Vigentes de un cliente registrado */
  async vigentesDeCliente(clienteId: string): Promise<SaldoFavor[]> {
    if (!clienteId) return [];
    const snap = await getDocs(query(collection(this.firestore, SaldosFavorService.COLECCION), where('cliente.id', '==', clienteId)));
    return snap.docs.map(d => this.armar(d.id, d.data())).filter(usable).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  }

  async buscarPorNumero(tipo: TipoSaldoFavor, numero: number): Promise<SaldoFavor | null> {
    const snap = await getDocs(query(collection(this.firestore, SaldosFavorService.COLECCION), where('numero', '==', Number(numero))));
    const d = snap.docs.find(x => (x.data() as any).tipo === tipo);
    return d ? this.armar(d.id, d.data()) : null;
  }

  // =====================================================
  // 🆕 ALTA DE SEÑA (Despacho, con la caja abierta)
  // =====================================================

  /**
   * Cobra la seña en una sola transacción: ticket (tipoVenta 'sena', entra a la caja con sus medios)
   * + seña + equipo en stock reservado (nuevo o usado) + contadores + auditoría.
   */
  async crearSena(
    caja: any,
    datos: {
      importe: number;
      moneda: 'ARS' | 'USD';
      montoOriginal: number | null;
      cotizacion: number | null;
      cliente: ClienteSaldoFavor;
      equipoUsadoId: string | null;
      equipoNuevo: string;
      nota?: string;
    },
    pagosIngresados: { metodo: string; monto: number; detalle?: string }[],
    cajero: CajeroVenta | null,
    efectivo: { efectivoRecibido: number | null; vuelto: number | null }
  ): Promise<{ venta: any; sena: SaldoFavor }> {
    const usuario = this.auditoria.getUsuarioActual();
    if (!usuario) throw new SaldoFavorError('No se pudo identificar al usuario. Volvé a iniciar sesión.');
    if (!caja?.id) throw new SaldoFavorError('No hay una caja abierta.');
    if (!cajero?.id) throw new SaldoFavorError('Elegí el cajero que cobra.');
    const errores = validarSena({ importe: datos.importe, cliente: datos.cliente, equipoUsadoId: datos.equipoUsadoId, equipoNuevo: datos.equipoNuevo });
    if (errores.length) throw new SaldoFavorError(errores.join(' '));

    const importe = r2(datos.importe);
    const pagos: PagoVenta[] = (pagosIngresados || []).map(p => ({
      metodo: p.metodo as any,
      monto: r2(p.monto),
      porcentajeDescuento: 0,
      descuento: 0,
      ...(limpiarDetalle(p.detalle) ? { detalle: limpiarDetalle(p.detalle) } : {})
    }));
    if (!pagos.length || pagos.some(p => !['efectivo', 'tarjeta', 'transferencia'].includes(p.metodo) || !(p.monto > 0))) {
      throw new SaldoFavorError('La seña se cobra con efectivo, tarjeta o transferencia.');
    }
    if (Math.abs(r2(pagos.reduce((a, p) => a + p.monto, 0)) - importe) > 0.01) {
      throw new SaldoFavorError('Los medios de pago no suman el importe de la seña.');
    }

    const cliente: ClienteSaldoFavor = {
      id: datos.cliente.id || null,
      nombre: limpiarTexto(datos.cliente.nombre, 80),
      dni: datos.cliente.dni ?? null,
      telefono: limpiarTexto(datos.cliente.telefono, 40),
      tipo: datos.cliente.tipo || null
    };

    const ventaRef = doc(collection(this.firestore, 'Ventas'));
    const senaRef = this.ref(ventaRef.id);
    const cajaRef = doc(this.firestore, 'Cajas', caja.id);
    const contadorTicketsRef = doc(this.firestore, 'Contador Tickets', 'general');
    const contadorSenasRef = this.refContador('sena');
    const equipoRef = datos.equipoUsadoId ? this.equipos.refEquipo(datos.equipoUsadoId) : null;

    const registro = await this.auditoria.armarRegistro({
      accion: 'venta',
      entidad: 'Ventas',
      entidadId: ventaRef.id,
      descripcion: `Seña de ${cliente.nombre} por $${importe.toFixed(2)} · cobró ${nombreCajero(cajero)}`,
      extra: {
        importe, cliente: cliente.nombre, equipoUsadoId: datos.equipoUsadoId || null, equipoNuevo: datos.equipoNuevo || null,
        pagos: pagos.map(p => `${p.metodo}: ${p.monto}${p.detalle ? ` (${p.detalle})` : ''}`),
        ...(datos.moneda === 'USD' ? { enDolares: `US$ ${datos.montoOriginal} × ${datos.cotizacion}` } : {})
      }
    });
    const descripcionBase = registro?.descripcion || '';

    let venta: any = null;
    let sena: SaldoFavor | null = null;

    await runTransaction(this.firestore, async (tx) => {
      // ---------- Lecturas ----------
      const cajaSnap = await tx.get(cajaRef);
      const contadorTicketsSnap = await tx.get(contadorTicketsRef);
      const contadorSenasSnap = await tx.get(contadorSenasRef);
      const equipoSnap = equipoRef ? await tx.get(equipoRef) : null;

      const datosCaja: any = cajaSnap.exists() ? cajaSnap.data() : null;
      if (!datosCaja || datosCaja.abierta === false) throw new SaldoFavorError('La caja está cerrada. Abrí una caja para cobrar.');

      let equipo: EquipoReservado | null = null;
      if (equipoRef) {
        const e: any = equipoSnap?.exists() ? equipoSnap.data() : null;
        if (!e || e.estado !== 'disponible') {
          throw new SaldoFavorError('Ese equipo ya no está disponible (se vendió o lo reservaron). Actualizá la lista y elegí otro.');
        }
        equipo = {
          id: equipoRef.id,
          nombre: [e.modelo, e.capacidad].filter(Boolean).join(' '),
          imei: e.imei || '',
          condicion: e.condicion === 'nuevo' ? 'nuevo' : 'usado',
          moneda: e.moneda || 'ARS',
          precio: Number(e.precioMinorista) || 0
        };
      }
      const detalle = equipo
        ? `${equipo.nombre}${equipo.imei ? ` (IMEI ${equipo.imei})` : ''} · ${equipo.condicion}, reservado`.slice(0, MAX_DETALLE_SALDO)
        : `${limpiarTexto(datos.equipoNuevo, MAX_DETALLE_SALDO - 12)} · a pedido`;

      // ---------- Escrituras ----------
      const nroTicket = (contadorTicketsSnap.exists() ? Number((contadorTicketsSnap.data() as any).valor) || 0 : 0) + 1;
      const numero = (contadorSenasSnap.exists() ? Number((contadorSenasSnap.data() as any).valor) || 0 : 0) + 1;
      tx.set(contadorTicketsRef, { valor: nroTicket }, { merge: true });
      tx.set(contadorSenasRef, { valor: numero }, { merge: true });

      const fecha = new Date().toISOString();
      venta = {
        fecha,
        tipoVenta: 'sena',
        tipoPrecio: cliente.tipo === 'mayorista' ? 'mayorista' : 'minorista',
        cliente: cliente.id ? { id: cliente.id, dni: cliente.dni ?? null, nombre: cliente.nombre, tipo: cliente.tipo || 'minorista' } : null,
        items: [{
          productoId: null,
          tipo: 'sena',
          nombre: `Seña Nº ${numeroSaldoTexto(numero)} · ${detalle}`,
          cantidad: 1,
          precioUnitario: importe,
          subtotal: importe
        }],
        subtotal: importe,
        total: importe,
        metodoPago: metodoResumen(pagos),
        pagos,
        efectivoRecibido: efectivo.efectivoRecibido ?? null,
        vuelto: efectivo.vuelto ?? null,
        sucursalId: caja.sucursalId || null,
        cajaId: caja.id,
        usuario,
        cajero,
        nota: limpiarTexto(datos.nota, 300) || null,
        nroTicket,
        saldoFavor: {
          id: senaRef.id, tipo: 'sena', numero, nombre: cliente.nombre, telefono: cliente.telefono || '', detalle,
          ...(datos.moneda === 'USD' ? { moneda: 'USD', montoOriginal: datos.montoOriginal, cotizacion: datos.cotizacion } : {})
        }
      };
      tx.set(ventaRef, venta);

      const nueva: SaldoFavor = {
        id: senaRef.id,
        tipo: 'sena',
        numero,
        fecha,
        cliente,
        importe,
        saldo: importe,
        moneda: datos.moneda,
        montoOriginal: datos.moneda === 'USD' ? r2(datos.montoOriginal) : null,
        cotizacion: datos.moneda === 'USD' ? r2(datos.cotizacion) : null,
        detalle,
        equipo,
        ventaId: ventaRef.id,
        nroTicket,
        sucursalId: caja.sucursalId || null,
        cajaId: caja.id,
        usuario,
        cajero,
        estado: 'vigente',
        usos: [],
        cancelacion: null
      };
      sena = nueva;
      const { id: _id, ...guardar } = nueva;
      tx.set(senaRef, { ...guardar, creadoEn: serverTimestamp() });

      if (equipoRef && equipo) {
        tx.update(equipoRef, {
          estado: 'reservado',
          reserva: { saldoFavorId: senaRef.id, numero, cliente: cliente.nombre, fecha }
        });
      }

      tx.update(cajaRef, { cantidadVentas: (Number(datosCaja.cantidadVentas) || 0) + 1 });
      if (registro) {
        registro.descripcion = `Ticket #${String(nroTicket).padStart(8, '0')} - Seña Nº ${numeroSaldoTexto(numero)} - ${descripcionBase}` +
          (equipo ? ` · reserva ${equipo.nombre} (IMEI ${equipo.imei})` : '');
      }
      this.auditoria.registrarEnTransaccion(tx, registro);
    });

    return { venta: { ...venta, id: ventaRef.id }, sena: sena! };
  }

  // =====================================================
  // ❌ CANCELAR UNA SEÑA (Despacho)
  // =====================================================

  /**
   * El cliente se arrepiente o no vuelve. El cajero elige:
   *  - 'devolucion': se le devuelve el saldo (sale de la caja: ticket 'devolucionsena' con importes negativos)
   *  - 'retenida':   la plata queda para el negocio (no mueve la caja)
   * En los dos casos, si reservaba un equipo en stock, el equipo vuelve a estar disponible.
   */
  async cancelarSena(
    caja: any | null,
    senaId: string,
    modo: 'devolucion' | 'retenida',
    medio: 'efectivo' | 'transferencia' | null,
    motivo: string,
    cajero: CajeroVenta | null
  ): Promise<{ venta: any | null; importe: number; equipoLiberado: string | null }> {
    const usuario = this.auditoria.getUsuarioActual();
    if (!usuario) throw new SaldoFavorError('No se pudo identificar al usuario. Volvé a iniciar sesión.');
    if (!cajero?.id) throw new SaldoFavorError('Elegí el cajero.');
    const motivoLimpio = limpiarTexto(motivo, MAX_MOTIVO_CANCELACION);
    if (motivoLimpio.length < 3) throw new SaldoFavorError('Anotá el motivo de la cancelación.');
    if (modo === 'devolucion') {
      if (!caja?.id) throw new SaldoFavorError('Para devolver la plata tiene que haber una caja abierta.');
      if (medio !== 'efectivo' && medio !== 'transferencia') throw new SaldoFavorError('Elegí cómo se le devuelve la plata.');
    }

    const senaRef = this.ref(senaId);
    const cajaRef = modo === 'devolucion' ? doc(this.firestore, 'Cajas', caja.id) : null;
    const contadorTicketsRef = doc(this.firestore, 'Contador Tickets', 'general');
    const ventaRef = modo === 'devolucion' ? doc(collection(this.firestore, 'Ventas')) : null;
    const previa = await this.obtener(senaId);
    const equipoRef = previa?.equipo?.id ? this.equipos.refEquipo(previa.equipo.id) : null;

    const registro = await this.auditoria.armarRegistro({
      accion: 'anular',
      entidad: 'SaldosFavor',
      entidadId: senaId,
      descripcion: `Canceló la seña Nº ${numeroSaldoTexto(previa?.numero)} de ${previa?.cliente?.nombre || '?'}: ` +
        (modo === 'devolucion' ? `se le devolvió el saldo por ${medio}` : 'la plata quedó para el negocio') + `. Motivo: ${motivoLimpio}`,
      extra: { modo, medio, cajero: nombreCajero(cajero) }
    });

    let venta: any = null;
    let importe = 0;
    let equipoLiberado: string | null = null;

    await runTransaction(this.firestore, async (tx) => {
      const senaSnap = await tx.get(senaRef);
      const cajaSnap = cajaRef ? await tx.get(cajaRef) : null;
      const contadorSnap = ventaRef ? await tx.get(contadorTicketsRef) : null;
      const equipoSnap = equipoRef ? await tx.get(equipoRef) : null;

      const s: any = senaSnap.exists() ? senaSnap.data() : null;
      if (!s || s.tipo !== 'sena') throw new SaldoFavorError('No se encontró la seña.');
      if (s.estado !== 'vigente' || !(r2(s.saldo) > 0)) throw new SaldoFavorError('La seña ya no está vigente (se usó, se canceló o se anuló).');
      importe = r2(s.saldo);
      if (cajaRef) {
        const datosCaja: any = cajaSnap?.exists() ? cajaSnap.data() : null;
        if (!datosCaja || datosCaja.abierta === false) throw new SaldoFavorError('La caja está cerrada. Abrí una caja para devolver la plata.');
        tx.update(cajaRef, { cantidadVentas: (Number(datosCaja.cantidadVentas) || 0) + 1 });
      }

      const fecha = new Date().toISOString();
      let nroTicket: number | null = null;
      if (ventaRef && medio) {
        nroTicket = (contadorSnap?.exists() ? Number((contadorSnap.data() as any).valor) || 0 : 0) + 1;
        tx.set(contadorTicketsRef, { valor: nroTicket }, { merge: true });
        const cli = s.cliente || {};
        venta = {
          fecha,
          tipoVenta: 'devolucionsena',
          tipoPrecio: cli.tipo === 'mayorista' ? 'mayorista' : 'minorista',
          cliente: cli.id ? { id: cli.id, dni: cli.dni ?? null, nombre: cli.nombre, tipo: cli.tipo || 'minorista' } : null,
          items: [{
            productoId: null, tipo: 'devolucionsena',
            nombre: `Devolución de seña Nº ${numeroSaldoTexto(s.numero)}`,
            cantidad: 1, precioUnitario: -importe, subtotal: -importe
          }],
          subtotal: -importe,
          total: -importe,
          metodoPago: medio,
          pagos: [{ metodo: medio, monto: -importe, porcentajeDescuento: 0, descuento: 0 }],
          sucursalId: caja.sucursalId || null,
          cajaId: caja.id,
          usuario,
          cajero,
          nroTicket,
          motivo: motivoLimpio,
          saldoFavor: { id: senaId, tipo: 'sena', numero: s.numero, nombre: cli.nombre || '', detalle: s.detalle || '' }
        };
        tx.set(ventaRef, venta);
      }

      tx.update(senaRef, {
        estado: 'cancelada',
        saldo: 0,
        cancelacion: {
          fecha, modo, importe, medio: modo === 'devolucion' ? medio : null,
          ventaId: ventaRef?.id || null, nroTicket, motivo: motivoLimpio, usuario, cajero
        }
      });

      const e: any = equipoSnap?.exists() ? equipoSnap.data() : null;
      if (equipoRef && e?.estado === 'reservado' && e.reserva?.saldoFavorId === senaId) {
        tx.update(equipoRef, { estado: 'disponible', reserva: null });
        equipoLiberado = [e.modelo, e.capacidad].filter(Boolean).join(' ') + (e.imei ? ` (IMEI ${e.imei})` : '');
      }
      if (registro && nroTicket) registro.descripcion = `Ticket #${String(nroTicket).padStart(8, '0')} - ${registro.descripcion}`;
      this.auditoria.registrarEnTransaccion(tx, registro);
    });

    return { venta: venta && ventaRef ? { ...venta, id: ventaRef.id } : null, importe, equipoLiberado };
  }

  // =====================================================
  // 🛒 USO EN UNA VENTA (dentro de la transacción de la venta)
  // =====================================================

  /** Fase de LECTURAS: cada seña / nota de crédito tiene que seguir vigente y con saldo suficiente */
  async leerParaVenta(tx: Transaction, aplicaciones: AplicacionSaldoFavor[]): Promise<LecturaUsoSaldo[]> {
    const lecturas: LecturaUsoSaldo[] = [];
    for (const a of aplicaciones) {
      const ref = this.ref(a.id);
      const snap = await tx.get(ref);
      const data = snap.exists() ? this.armar(snap.id, snap.data()) : null;
      if (!data || !usable(data)) {
        throw new SaldoFavorError(`La ${etiquetaSaldo(a).toLowerCase()} ya no está vigente (se usó o se canceló). Sacala y volvé a intentar.`);
      }
      if (r2(a.importe) > r2(data.saldo) + 0.009) {
        throw new SaldoFavorError(`A la ${etiquetaSaldo(a).toLowerCase()} le quedan $${r2(data.saldo).toFixed(2)}. Volvé a elegirla.`);
      }
      const equipoRef = data.equipo?.id ? this.equipos.refEquipo(data.equipo.id) : null;
      const equipoSnap = equipoRef ? await tx.get(equipoRef) : null;
      lecturas.push({ aplicacion: a, ref, data, equipoRef, equipoData: equipoSnap?.exists() ? equipoSnap.data() : null });
    }
    return lecturas;
  }

  /**
   * Fase de ESCRITURAS: descuenta el saldo y registra el uso.
   * Si una seña se termina de usar y su equipo NO se vende en esta venta, el equipo se libera.
   * @param equiposVendidos ids de los equipos que se venden en esta venta (esos los marca vendidos la venta)
   */
  escribirEnVenta(tx: Transaction, lecturas: LecturaUsoSaldo[], venta: { ventaId: string; nroTicket: number | null; fecha: string },
    equiposVendidos: Set<string>): string[] {
    const liberados: string[] = [];
    for (const l of lecturas) {
      const r = aplicarUso(l.data, { ventaId: venta.ventaId, nroTicket: venta.nroTicket, fecha: venta.fecha, importe: r2(l.aplicacion.importe), anulado: false });
      tx.update(l.ref, { saldo: r.saldo, estado: r.estado, usos: r.usos });
      const e = l.equipoData;
      if (l.equipoRef && e?.estado === 'reservado' && e.reserva?.saldoFavorId === l.data.id
        && r.estado === 'utilizada' && !equiposVendidos.has(l.equipoRef.id)) {
        tx.update(l.equipoRef, { estado: 'disponible', reserva: null });
        liberados.push([e.modelo, e.capacidad].filter(Boolean).join(' '));
      }
    }
    return liberados;
  }

  /** ¿Un equipo reservado se puede vender en esta venta? (solo si se usa la seña que lo reserva) */
  static puedeVenderReservado(equipo: any, aplicaciones: AplicacionSaldoFavor[]): boolean {
    return equipo?.estado === 'reservado' && aplicaciones.some(a => a.id === equipo.reserva?.saldoFavorId);
  }

  // =====================================================
  // 🧾 NOTA DE CRÉDITO (diferencia del plan canje de un minorista, dentro de la transacción de la venta)
  // =====================================================

  /** Fase de ESCRITURAS (el contador se lee antes con tx.get(refContador('notacredito'))) */
  escribirNotaCredito(tx: Transaction, contadorSnap: any, datos: {
    ventaId: string; nroTicket: number | null; fecha: string; importe: number; cliente: ClienteSaldoFavor; detalle: string;
    sucursalId: string | null; cajaId: string | null; usuario: UsuarioRegistro | null; cajero: CajeroVenta | null;
  }): { id: string; numero: number } {
    const importe = r2(datos.importe);
    if (!(importe > 0)) throw new SaldoFavorError('El importe de la nota de crédito tiene que ser mayor a 0.');
    if (!datos.cliente?.id) throw new SaldoFavorError('La nota de crédito tiene que ir a nombre de un cliente registrado.');
    const numero = (contadorSnap?.exists() ? Number((contadorSnap.data() as any).valor) || 0 : 0) + 1;
    tx.set(this.refContador('notacredito'), { valor: numero }, { merge: true });
    const nota: Omit<SaldoFavor, 'id'> = {
      tipo: 'notacredito',
      numero,
      fecha: datos.fecha,
      cliente: datos.cliente,
      importe,
      saldo: importe,
      moneda: 'ARS',
      detalle: limpiarTexto(datos.detalle, MAX_DETALLE_SALDO),
      equipo: null,
      ventaId: datos.ventaId,
      nroTicket: datos.nroTicket,
      sucursalId: datos.sucursalId,
      cajaId: datos.cajaId,
      usuario: datos.usuario,
      cajero: datos.cajero,
      estado: 'vigente',
      usos: [],
      cancelacion: null
    };
    tx.set(this.ref(datos.ventaId), { ...nota, creadoEn: serverTimestamp() });
    return { id: datos.ventaId, numero };
  }

  // =====================================================
  // ↩ ANULACIÓN DE TICKETS (la llama TicketsService.anular dentro de su transacción)
  // =====================================================

  static afectaSaldos(venta: any): boolean {
    return venta?.tipoVenta === 'sena'
      || venta?.canje?.diferencia?.medio === 'notacredito'
      || (Array.isArray(venta?.saldosFavor) && venta.saldosFavor.length > 0);
  }

  /** Fase de LECTURAS. Valida que se pueda anular. */
  async leerAnulacion(tx: Transaction, venta: any): Promise<LecturaAnulacionSaldos | null> {
    if (!SaldosFavorService.afectaSaldos(venta)) return null;
    const res: LecturaAnulacionSaldos = { sena: null, notaCredito: null, usados: [] };

    const leerEquipo = async (s: SaldoFavor | null) => {
      const ref = s?.equipo?.id ? this.equipos.refEquipo(s.equipo.id) : null;
      const snap = ref ? await tx.get(ref) : null;
      return { equipoRef: ref, equipoData: snap?.exists() ? snap.data() : null };
    };

    if (venta.tipoVenta === 'sena') {
      const ref = this.ref(venta.saldoFavor?.id || venta.id);
      const snap = await tx.get(ref);
      const data = snap.exists() ? this.armar(snap.id, snap.data()) : null;
      if (data && data.estado !== 'anulada') {
        if (data.estado === 'cancelada') {
          throw new SaldoFavorError(`La seña Nº ${numeroSaldoTexto(data.numero)} ya se canceló` +
            (data.cancelacion?.modo === 'devolucion' ? ' y se le devolvió la plata.' : '.') + ' No se puede anular el ticket.');
        }
        if (usosVigentes(data).length) {
          throw new SaldoFavorError(`La seña Nº ${numeroSaldoTexto(data.numero)} ya se usó en ` +
            usosVigentes(data).map(u => `el ticket #${String(u.nroTicket ?? '').padStart(8, '0')}`).join(', ') + '. Primero anulá esa venta.');
        }
        res.sena = { ref, data, ...(await leerEquipo(data)) };
      }
    }

    if (venta.canje?.diferencia?.medio === 'notacredito') {
      const ref = this.ref(venta.canje.diferencia.notaCredito?.id || venta.id);
      const snap = await tx.get(ref);
      const data = snap.exists() ? this.armar(snap.id, snap.data()) : null;
      if (data && data.estado !== 'anulada') {
        if (usosVigentes(data).length) {
          throw new SaldoFavorError(`La nota de crédito Nº ${numeroSaldoTexto(data.numero)} (diferencia del plan canje) ya se usó en ` +
            usosVigentes(data).map(u => `el ticket #${String(u.nroTicket ?? '').padStart(8, '0')}`).join(', ') + '. Primero anulá esa venta.');
        }
        res.notaCredito = { ref, data };
      }
    }

    for (const a of (Array.isArray(venta.saldosFavor) ? venta.saldosFavor : []) as AplicacionSaldoFavor[]) {
      const ref = this.ref(a.id);
      const snap = await tx.get(ref);
      const data = snap.exists() ? this.armar(snap.id, snap.data()) : null;
      if (!data || !(data.usos || []).some(u => u.ventaId === venta.id && !u.anulado)) continue;
      if (data.estado === 'cancelada' || data.estado === 'anulada') {
        throw new SaldoFavorError(`La ${etiquetaSaldo(data).toLowerCase()} que se usó en esta venta después se ${data.estado === 'cancelada' ? 'canceló' : 'anuló'}. ` +
          'No se puede anular la venta: resolvelo a mano con el cliente.');
      }
      res.usados.push({ ref, data, ...(await leerEquipo(data)) });
    }
    return res;
  }

  /**
   * Equipos que, al anular la venta, tienen que volver a "reservado" (y no a "disponible"):
   * los de las señas usadas en esta venta que se vendieron en ella.
   */
  static reservasAVolver(l: LecturaAnulacionSaldos | null, ventaId: string): Map<string, any> {
    const m = new Map<string, any>();
    for (const u of l?.usados || []) {
      const e = u.equipoData;
      if (u.equipoRef && e?.estado === 'vendido' && e.venta?.ventaId === ventaId) {
        m.set(u.equipoRef.id, { saldoFavorId: u.data.id, numero: u.data.numero, cliente: u.data.cliente?.nombre || '', fecha: u.data.fecha });
      }
    }
    return m;
  }

  /** Fase de ESCRITURAS. Devuelve un resumen para avisar. */
  escribirAnulacion(tx: Transaction, l: LecturaAnulacionSaldos, venta: any, motivo: string, usuario: UsuarioRegistro): string[] {
    const avisos: string[] = [];
    const marca = { fecha: new Date().toISOString(), usuario, motivo, ventaId: venta.id };

    if (l.sena) {
      tx.update(l.sena.ref, { estado: 'anulada', saldo: 0, anulacion: marca });
      avisos.push(`La seña Nº ${numeroSaldoTexto(l.sena.data.numero)} quedó anulada.`);
      const e = l.sena.equipoData;
      if (l.sena.equipoRef && e?.estado === 'reservado' && e.reserva?.saldoFavorId === l.sena.data.id) {
        tx.update(l.sena.equipoRef, { estado: 'disponible', reserva: null });
        avisos.push(`El equipo ${[e.modelo, e.capacidad].filter(Boolean).join(' ')} volvió a estar disponible.`);
      }
    }
    if (l.notaCredito) {
      tx.update(l.notaCredito.ref, { estado: 'anulada', saldo: 0, anulacion: marca });
      avisos.push(`La nota de crédito Nº ${numeroSaldoTexto(l.notaCredito.data.numero)} quedó anulada.`);
    }
    for (const u of l.usados) {
      const r = revertirUso(u.data, venta.id);
      tx.update(u.ref, { saldo: r.saldo, estado: r.estado, usos: r.usos });
      avisos.push(`La ${etiquetaSaldo(u.data).toLowerCase()} recuperó $${r.devuelto.toFixed(2)} y volvió a estar vigente.`);
      // La seña se había terminado de usar y liberó su equipo (que no se vendió en esta venta): se vuelve a reservar si sigue disponible
      const e = u.equipoData;
      if (u.equipoRef && e?.estado === 'disponible') {
        tx.update(u.equipoRef, {
          estado: 'reservado',
          reserva: { saldoFavorId: u.data.id, numero: u.data.numero, cliente: u.data.cliente?.nombre || '', fecha: u.data.fecha }
        });
        avisos.push(`El equipo ${[e.modelo, e.capacidad].filter(Boolean).join(' ')} volvió a quedar reservado.`);
      }
    }
    return avisos;
  }
}
