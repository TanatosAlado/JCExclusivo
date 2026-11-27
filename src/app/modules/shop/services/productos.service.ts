import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { addDoc, collection, collectionData, doc, Firestore, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from '@angular/fire/firestore';
import { Producto, StockSucursal, VarianteProducto } from '../models/producto.model';
import { ProductosCacheService } from '../../despacho/services/productos-cache.service';
import { AuditoriaService } from 'src/app/shared/services/auditoria.service';
import { fotosDe } from 'src/app/shared/utils/fotos';


/** Variante que no se pudo guardar al editar un producto (el resto sí se guardó) */
export interface VarianteOmitida {
  id: string | null;
  detalle: string;
  motivo: string;
}

export interface ResultadoGuardadoProducto {
  omitidas: VarianteOmitida[];
}

@Injectable({
  providedIn: 'root'
})
export class ProductosService {

  constructor(
    private firestore: Firestore,
    private productosCache: ProductosCacheService,
    private auditoria: AuditoriaService
  ) { }

  /** Copia del producto sin campos que no se auditan */
  private datosAuditables(producto: any): any {
    const { variantes, ...resto } = producto || {};
    return resto;
  }

   obtenerProductos(): Observable<Producto[]> {
    const ref = collection(this.firestore, 'productos');
    return collectionData(ref, { idField: 'id' }) as Observable<Producto[]>;
  }

  async agregarProducto(producto: Producto): Promise<any> {

    const ref = collection(this.firestore, 'productos');

    // Convertimos a objeto plano
    const productoPlano = {
      ...producto,
      stockSucursales: producto.stockSucursales || [] // asegurar que sea array simple
    };

    const docRef = await addDoc(ref, productoPlano);

    this.auditoria.registrar({
      accion: 'crear',
      entidad: 'productos',
      entidadId: docRef.id,
      descripcion: `Creó el producto "${producto.descripcion || ''}"`,
      despues: this.datosAuditables(productoPlano)
    });

    return docRef;
  }

  async editarProducto(producto: Producto): Promise<void> {
    const antes = await this.auditoria.capturar('productos', producto.id);
    const productoRef = doc(this.firestore, `productos/${producto.id}`);
    await updateDoc(productoRef, { ...producto });

    this.auditoria.registrar({
      accion: 'modificar',
      entidad: 'productos',
      entidadId: producto.id,
      descripcion: `Modificó el producto "${producto.descripcion || antes?.descripcion || ''}"`,
      antes,
      despues: this.datosAuditables(producto)
    });
  }

  async eliminarProducto(id: string): Promise<void> {
    // No se borra para siempre: se mueve a 'ProductosEliminados' (recuperable)
    await this.archivarProducto(id, 'Eliminado desde la lista de productos');
  }

  /**
   * Mueve un producto/variante a la colección 'ProductosEliminados' (con todos sus datos,
   * quién y cuándo) y lo saca de 'productos', en una sola operación.
   * Así el resto de la app (tienda, despacho, reportes) no lo ve, pero se puede recuperar.
   */
  private async archivarProducto(id: string, motivo: string, desdeProductoId: string | null = null): Promise<void> {
    const ref = doc(this.firestore, 'productos', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const datos: any = snap.data();
    const usuario = this.auditoria.getUsuarioActual();

    const batch = writeBatch(this.firestore);
    batch.set(doc(this.firestore, 'ProductosEliminados', id), {
      ...datos,
      id,
      eliminado: {
        fecha: new Date().toISOString(),
        usuario: usuario || null,
        motivo,
        desdeProductoId
      }
    });
    batch.delete(ref);
    await batch.commit();

    await this.auditoria.registrar({
      accion: 'eliminar',
      entidad: 'productos',
      entidadId: id,
      descripcion: `${motivo}: "${datos.descripcion || id}"` +
        (datos.color ? ` (color ${datos.color})` : '') + (datos.modelo ? ` (modelo ${datos.modelo})` : '') +
        ' — quedó en ProductosEliminados',
      antes: datos
    });
  }

  obtenerDestacados(): Observable<Producto[]> {
    const ref = collection(this.firestore, 'productos');
    const q = query(ref, where('destacado', '==', true));
    return collectionData(q) as Observable<Producto[]>;
  }

  /** Actualiza el producto (y sus variantes) y lo registra en auditoría */
  /**
   * Guarda el producto y sus variantes. Si alguna variante no se pudo guardar (por ejemplo, porque
   * otra persona la quitó mientras estaba abierta la edición), NO corta: sigue con las demás y
   * devuelve cuáles quedaron afuera para avisar.
   */
  async actualizarProducto(producto: Producto): Promise<ResultadoGuardadoProducto> {
    const antes = await this.auditoria.capturar('productos', producto.id);

    const resultado = await this.actualizarProductoSinAuditar(producto);

    this.auditoria.registrar({
      accion: 'modificar',
      entidad: 'productos',
      entidadId: producto.id,
      descripcion: `Modificó el producto "${producto.descripcion || antes?.descripcion || ''}"` +
        (producto.variantes?.length ? ` (con ${producto.variantes.length} variantes)` : ''),
      antes,
      despues: this.datosAuditables(producto),
      ...(resultado.omitidas.length ? { extra: { variantesOmitidas: resultado.omitidas } } : {})
    });

    return resultado;
  }

  private async actualizarProductoSinAuditar(producto: Producto): Promise<ResultadoGuardadoProducto> {
    const omitidas: VarianteOmitida[] = [];

    // =====================================================
    // 1️⃣ ACTUALIZAR EL DOCUMENTO ACTUAL
    // =====================================================

    const productoRef = doc(
      this.firestore,
      'productos',
      producto.id
    );

    const datosProducto = {
      codigoBarras: producto.codigoBarras || '',
      descripcion: producto.descripcion || '',
      subdescripcion: producto.subdescripcion || '',

      precioCosto: producto.precioCosto ?? 0,
      precioSinImpuestos: producto.precioSinImpuestos ?? 0,

      ventaMinorista: producto.ventaMinorista ?? false,
      precioMinorista: producto.precioMinorista ?? 0,

      ventaMayorista: producto.ventaMayorista ?? false,
      precioMayorista: producto.precioMayorista ?? 0,

      moneda: producto.moneda || 'ARS',

      imagen: producto.imagen || '',
      // Galería (si viene; si no, no se toca la que ya tenga)
      ...(Array.isArray(producto.imagenes) ? { imagenes: producto.imagenes } : {}),

      rubro: producto.rubro || '',
      subrubro: producto.subrubro || '',
      marca: producto.marca || '',

      destacado: producto.destacado ?? false,

      oferta: producto.oferta ?? false,
      precioOferta: producto.oferta
        ? producto.precioOferta ?? 0
        : null,

      stockMinimo: producto.stockMinimo ?? 0,

      stockMayorista: producto.stockMayorista ?? 0,

      stockSucursales:
        producto.stockSucursales || [],

      // IMPORTANTE:
      // mantenemos la relación con el padre
      productoPadre:
        producto.productoPadre || null,

      tipoVariantes:
        producto.tipoVariantes || 'none',

      // 🎨 Color a elección (familias). Si no viene, no se toca lo que tenga.
      ...(Array.isArray((producto as any).familiasColor) ? { familiasColor: (producto as any).familiasColor } : {}),

      // 📝 Pedir observaciones al cliente (ej. número de funda)
      ...(typeof (producto as any).pideObservaciones === 'boolean' ? { pideObservaciones: (producto as any).pideObservaciones } : {})
    };

    await updateDoc(
      productoRef,
      datosProducto
    );

    // =====================================================
    // 2️⃣ SI NO ES UN PRODUCTO CON VARIANTES,
    //    TERMINAMOS
    // =====================================================

    if (
      !producto.productoPadre ||
      !producto.variantes
    ) {

      await this.productosCache.actualizarProducto(producto);

      return { omitidas };
    }


    // =====================================================
    // 3️⃣ OBTENER VARIANTES ACTUALES DE FIRESTORE
    // =====================================================

    const variantesFirestore =
      await this.obtenerVariantesPorProductoPadre(
        producto.productoPadre
      );


    // =====================================================
    // 4️⃣ ACTUALIZAR / CREAR VARIANTES
    // =====================================================

    const idsVigentes = new Set(variantesFirestore.map(v => v.id));

    for (const variante of producto.variantes) {
     try {

      // ---------------------------------------------------
      // ✏️ VARIANTE EXISTENTE
      // ---------------------------------------------------

      if (variante.id) {

        // La quitaron mientras estaba abierta la edición: se saltea (no se recrea) y se avisa al final
        if (!idsVigentes.has(variante.id) && variante.id !== producto.id) {
          omitidas.push({ id: variante.id, detalle: this.detalleVariante(variante), motivo: 'ya no existe (la quitaron mientras se editaba)' });
          continue;
        }

        const varianteRef = doc(
          this.firestore,
          'productos',
          variante.id
        );

        await updateDoc(
          varianteRef,
          {
            modelo: variante.modelo || null,

            color: variante.color || null,

            codigoBarras:
              variante.codigoBarras || '',

            precioCosto:
              variante.precioCosto ??
              producto.precioCosto ??
              0,

            precioMinorista:
              variante.precioMinorista ??
              producto.precioMinorista ??
              0,

            precioMayorista:
              variante.precioMayorista ??
              producto.precioMayorista ??
              0,

            moneda:
              variante.moneda ??
              producto.moneda ??
              'ARS',

            imagen:
              variante.imagen ||
              producto.imagen ||
              '',

            // La galería es la misma para toda la familia
            ...(Array.isArray(producto.imagenes) ? { imagenes: producto.imagenes } : {}),

            stockMayorista:
              Number(variante.stockMayorista) || 0,

            stockSucursales:
              variante.stockSucursales || []
          }
        );
        await this.productosCache.actualizarProducto(variante);

      }

      // ---------------------------------------------------
      // 🆕 VARIANTE NUEVA
      // ---------------------------------------------------

      else {

        const productosRef =
          collection(
            this.firestore,
            'productos'
          );

        const nuevaVariante = {

          productoPadre:
            producto.productoPadre,

          nombre:
            `${producto.descripcion} - ${variante.color || ''}`.trim(),

          descripcion:
            producto.descripcion || '',

          subdescripcion:
            producto.subdescripcion || '',

          modelo:
            variante.modelo || null,

          color:
            variante.color || null,

          codigoBarras:
            variante.codigoBarras || '',

          precioCosto:
            variante.precioCosto ??
            producto.precioCosto ??
            0,

          precioSinImpuestos:
            producto.precioSinImpuestos ?? 0,

          precioMinorista:
            variante.precioMinorista ??
            producto.precioMinorista ??
            0,

          precioMayorista:
            variante.precioMayorista ??
            producto.precioMayorista ??
            0,

          moneda:
            variante.moneda ??
            producto.moneda ??
            'ARS',

          ventaMinorista:
            producto.ventaMinorista ?? false,

          ventaMayorista:
            producto.ventaMayorista ?? false,

          imagenes: Array.isArray(producto.imagenes) ? producto.imagenes : [],

          oferta:
            producto.oferta ?? false,

          precioOferta:
            producto.oferta
              ? producto.precioOferta ?? 0
              : null,

          destacado:
            producto.destacado ?? false,

          imagen:
            variante.imagen ||
            producto.imagen ||
            '',

          rubro:
            producto.rubro || '',

          subrubro:
            producto.subrubro || '',

          marca:
            producto.marca || '',

          stockMayorista:
            Number(variante.stockMayorista) || 0,

          stockSucursales:
            variante.stockSucursales || [],

          tipoVariantes:
            producto.tipoVariantes || 'color',

          fechaAlta:
            new Date()
        };

        const nuevaRef =
          await addDoc(
            productosRef,
            nuevaVariante
          );

        await updateDoc(
          nuevaRef,
          {
            id: nuevaRef.id
          }
        );

        // 💾 Agregamos el ID generado por Firebase
        const varianteNuevaCache = {
          ...nuevaVariante,
          id: nuevaRef.id
        };

        await this.productosCache.actualizarProducto(
          varianteNuevaCache
        );

        console.log(
          '🆕 Nueva variante creada:',
          nuevaRef.id
        );
      }
     } catch (err: any) {
      // Una variante que falla no corta el resto: se anota y se sigue
      console.error('No se pudo guardar una variante:', variante?.id, err);
      omitidas.push({
        id: variante?.id || null,
        detalle: this.detalleVariante(variante),
        motivo: err?.code === 'not-found' ? 'ya no existe (la quitaron mientras se editaba)' : (err?.message || 'error al guardar')
      });
     }
    }


    // =====================================================
    // 5️⃣ QUITAR VARIANTES
    //    SOLO las que el usuario eliminó a propósito (tachito + confirmación).
    //    Antes se borraba "todo lo que no vino en el formulario": si se guardaba
    //    antes de que cargaran las variantes, se borraban TODAS (y el producto mismo).
    //    Ahora: nunca el producto que se está editando, nunca por omisión, y no se
    //    borran: se mueven a 'ProductosEliminados' (recuperables).
    // =====================================================

    const idsEnFirestore = new Set(variantesFirestore.map(v => v.id));
    const aEliminar = [...new Set((producto as any).variantesEliminadas || [])]
      .filter((id: any) => typeof id === 'string' && id !== producto.id && idsEnFirestore.has(id)) as string[];

    for (const id of aEliminar) {
      await this.archivarProducto(id, `Variante quitada al editar "${producto.descripcion || ''}"`, producto.id);
      await this.productosCache.eliminarProducto(id);
    }


    // =====================================================
    // 6️⃣ CACHE
    // =====================================================

    await this.productosCache.actualizarProducto(
      producto
    );

    return { omitidas };
  }

  /** Texto corto para avisar qué variante quedó afuera: "16 Pro · #000000 · JC0001" */
  private detalleVariante(v: any): string {
    return [v?.modelo, v?.color, String(v?.codigoBarras || '').trim()].filter(Boolean).join(' · ') || (v?.id || 'variante nueva');
  }


  async actualizarStockProducto(
      id: string,
      stockSucursales: StockSucursal[],
      stockMayorista: number
  ): Promise<void> {

      const antes = await this.auditoria.capturar('productos', id);
      const docRef = doc(this.firestore, 'productos', id);

      await updateDoc(docRef, {
          stockSucursales,
          stockMayorista
      });

      this.auditoria.registrar({
        accion: 'modificar',
        entidad: 'productos',
        entidadId: id,
        descripcion: `Modificó el stock de "${antes?.descripcion || id}"`,
        antes,
        despues: { stockSucursales, stockMayorista }
      });
  }

  obtenerProductosAgrupados(): Observable<Producto[]> {
    const ref = collection(this.firestore, 'productos');

    return collectionData(ref, { idField: 'id' }).pipe(
      map((productos: any[]) => {

        const agrupados: { [key: string]: any } = {};

        productos.forEach(p => {

          const clave = p.productoPadre || p.id;

          // 🔧 NORMALIZAMOS stockSucursales
          let stockSucursalesArray: any[] = [];

          if (p.stockSucursales) {
            if (Array.isArray(p.stockSucursales)) {
              stockSucursalesArray = p.stockSucursales;
            } else {
              stockSucursalesArray = Object.entries(p.stockSucursales).map(
                ([sucursalId, cantidad]: any) => ({
                  sucursalId,
                  cantidad: Number(cantidad) || 0
                })
              );
            }
          }

          // 🔢 stock minorista
          const stockTotal = stockSucursalesArray.reduce(
            (acc: number, s: any) => acc + (s.cantidad || 0),
            0
          );

          // 🧱 PRODUCTO PADRE
          if (!agrupados[clave]) {
            agrupados[clave] = {
              id: clave,
              productoPadre: p.productoPadre || null,
              nombre: p.nombre,
              descripcion: p.descripcion,
              rubro: p.rubro,
              subrubro: p.subrubro,
              marca: p.marca,
              imagen: p.imagen,
              imagenes: fotosDe(p),
              codigoBarras: p.codigoBarras ?? null, 
              moneda: p.moneda || 'ARS',
              destacado: p.destacado,
              oferta: p.oferta,
              precioOferta: p.precioOferta,
              precioMayorista: p.precioMayorista ?? null,
              precioMinorista: p.precioMinorista ?? null,
              ventaMayorista: p.ventaMayorista ?? true,
              ventaMinorista: p.ventaMinorista ?? true,
              stockMayorista: p.stockMayorista ?? 0,
              tipoVariantes: p.tipoVariantes || 'none',
              // Producto sin variantes: su stock por sucursal (el carrito lo controla con esto)
              stockSucursales: p.productoPadre ? [] : stockSucursalesArray,
              stockTotal,
              // 🎨 Color a elección (solo productos sin variantes)
              familiasColor: !p.productoPadre && Array.isArray(p.familiasColor) ? p.familiasColor : [],
              // 📝 Observaciones del cliente (ej. número de funda)
              pideObservaciones: !p.productoPadre && p.pideObservaciones === true,
              variantes: []
            };
          }

          // 🧬 VARIANTES
          if (p.productoPadre) {
            agrupados[clave].variantes.push({
              id: p.id,
              modelo: p.modelo || null,
              color: p.color || null,
              imagen: p.imagen || agrupados[clave].imagen,
              codigoBarras: p.codigoBarras ?? null,
              moneda: p.moneda || 'ARS',
              stockSucursales: stockSucursalesArray,
              stockTotal,
              stockMayorista: p.stockMayorista ?? 0,
              precioMinorista: p.precioMinorista,
              precioMayorista: p.precioMayorista,
              precioOferta: p.precioOferta,
              oferta: p.oferta
            });
          }
        });

        Object.values(agrupados).forEach((producto: any) => {

          // Si tiene variantes, el stock del padre es la suma
          if (producto.variantes.length > 0) {

            producto.stockTotal = producto.variantes.reduce(
              (acc: number, variante: any) => acc + (variante.stockTotal || 0),
              0
            );

            producto.stockMayorista = producto.variantes.reduce(
              (acc: number, variante: any) => acc + (variante.stockMayorista || 0),
              0
            );

          }

          producto.stockGlobal =
            (producto.stockTotal || 0) +
            (producto.stockMayorista || 0);

        });

        return Object.values(agrupados);
      })
    );
  }




  getProductoAgrupadoById(id: string): Observable<Producto | undefined> {
  return this.obtenerProductosAgrupados().pipe(
    map(productos =>
      productos.find(p => p.id === id || p.variantes?.some(v => v.id === id))
    )
  );
}

  async obtenerVariantesPorProductoPadre(productoPadre: string): Promise<VarianteProducto[]> {

    const productosRef = collection(this.firestore, 'productos');

    const consulta = query(
      productosRef,
      where('productoPadre', '==', productoPadre)
    );

    const snapshot = await getDocs(consulta);

    return snapshot.docs.map(doc => {

      const data = doc.data() as any;

      return {
        id: doc.id,
        modelo: data.modelo || null,
        color: data.color || null,
        codigoBarras: data.codigoBarras || '',
        precioCosto: data.precioCosto || 0,
        precioMinorista: data.precioMinorista || 0,
        precioMayorista: data.precioMayorista || 0,
        moneda: data.moneda || 'ARS',
        stockMayorista: data.stockMayorista || 0,
        stockSucursales: data.stockSucursales || [],
        imagen: data.imagen || ''
      };

    });

  }

    private async sincronizarVariantes(producto: Producto): Promise<void> {

    if (!producto.productoPadre) {
      console.warn('⚠️ El producto no tiene productoPadre');
      return;
    }

    const productosRef = collection(this.firestore, 'productos');

    const consulta = query(
      productosRef,
      where('productoPadre', '==', producto.productoPadre)
    );

    const snapshot = await getDocs(consulta);

    // Variantes que existen actualmente en Firestore
    const variantesFirestore = snapshot.docs.map(docSnap => ({
      id: docSnap.id,
      data: docSnap.data()
    }));

    // Variantes que quedaron en el formulario
    const variantesFormulario = producto.variantes || [];

    /*
    * ============================================================
    * 1️⃣ ACTUALIZAR VARIANTES EXISTENTES
    * ============================================================
    */

    for (const variante of variantesFormulario) {

      if (!variante.id) {
        continue;
      }

      const varianteRef = doc(
        this.firestore,
        'productos',
        variante.id
      );

      await updateDoc(varianteRef, {

        modelo: variante.modelo || null,
        color: variante.color || null,
        codigoBarras: variante.codigoBarras || '',
        imagen: variante.imagen || null,

        precioCosto: variante.precioCosto ?? 0,
        precioMinorista: variante.precioMinorista ?? 0,
        precioMayorista: variante.precioMayorista ?? 0,
        moneda: variante.moneda || producto.moneda || 'ARS',

        stockMayorista: Number(variante.stockMayorista) || 0,

        stockSucursales: variante.stockSucursales || [],

        productoPadre: producto.productoPadre,
        tipoVariantes: producto.tipoVariantes || 'color'

      });

      console.log(
        '✏️ Variante actualizada:',
        variante.id
      );
    }


    /*
    * ============================================================
    * 2️⃣ CREAR VARIANTES NUEVAS
    * ============================================================
    */

    for (const variante of variantesFormulario) {

      if (variante.id) {
        continue;
      }

      const nuevaVarianteRef = doc(
        collection(this.firestore, 'productos')
      );

      await setDoc(nuevaVarianteRef, {

        id: nuevaVarianteRef.id,

        codigoBarras: variante.codigoBarras || '',
        modelo: variante.modelo || null,
        color: variante.color || null,
        imagen: variante.imagen || null,

        precioCosto: variante.precioCosto ?? 0,
        precioMinorista: variante.precioMinorista ?? 0,
        precioMayorista: variante.precioMayorista ?? 0,
        moneda: variante.moneda || producto.moneda || 'ARS',

        stockMayorista: Number(variante.stockMayorista) || 0,

        stockSucursales: variante.stockSucursales || [],

        productoPadre: producto.productoPadre,
        tipoVariantes: producto.tipoVariantes || 'color',

        descripcion: producto.descripcion,
        subdescripcion: producto.subdescripcion,
        rubro: producto.rubro,
        subrubro: producto.subrubro,
        marca: producto.marca,

        ventaMinorista: producto.ventaMinorista,
        ventaMayorista: producto.ventaMayorista,

        destacado: producto.destacado,
        oferta: producto.oferta,

        precioSinImpuestos: producto.precioSinImpuestos,
        stockMinimo: producto.stockMinimo

      });

      console.log(
        '🆕 Nueva variante creada:',
        nuevaVarianteRef.id
      );
    }


    /*
    * ============================================================
    * 3️⃣ (DESACTIVADO) Eliminar variantes que no vinieron en el formulario.
    *    Era peligroso: si el formulario llegaba sin variantes, borraba todas.
    *    Las variantes se quitan solo con actualizarProducto + variantesEliminadas.
    * ============================================================
    */
    void variantesFirestore;
  }


}
