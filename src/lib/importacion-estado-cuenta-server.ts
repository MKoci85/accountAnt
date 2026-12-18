import "server-only";

import { db } from "@/db";
import {
  gastos,
  gastoItems,
  emisores,
  itemsCatalogo,
  emisorAlias,
  estadoCuentaBorrador,
  estadosCuenta,
  movimientosEstadoCuenta,
  cuotasCompra,
} from "@/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  cuotaDe,
  movimientosDelRegistro,
  sinCuota,
  separarDescuentos,
  type MovimientoEstadoCuenta,
} from "@/lib/estado-cuenta";
import {
  aprenderTarjeta,
  crearPlan,
  pagarCuotaEnTx,
  vincularCuotasImportadas,
} from "@/lib/compras-cuotas-server";
import { ITEM_PAGO_TARJETA } from "@/lib/clasificacion-comercios";
import { obtenerCotizacionCacheada } from "@/lib/bcu";
import { formatearMonto, redondearCentavos } from "@/lib/formato";
import {
  cabeceraDe,
  cotejarMovimientos,
  leerMovimientosBorrador,
  type LineaAnalizada,
} from "@/lib/cotejo-estado-cuenta-server";

export type SeleccionImportacion = {
  indice: number;
  fecha: string;
  descripcion: string;
  montoPesos: number;
  /** El comercio elegido en la revisión; sin él se busca o se crea por `emisorNombre`. */
  emisorId?: number | null;
  emisorNombre: string;
  categoriaId: number;
  /** El texto del banco a recordar como alias del comercio de la línea. */
  aliasOriginal?: string;
};

/**
 * Lo que va al registro al importar, cotejado de nuevo acá sobre la lectura
 * guardada del PDF: a qué gasto apunta cada línea, y qué gasto se re-fecha al
 * cierre, no lo decide lo que mande el navegador. Se coteja antes de crear
 * los gastos nuevos, que si no se matchearían a sí mismos.
 * @returns null si el estado de cuenta ya no está en el registro
 */
async function registroDeImportacion(estadoCuentaId: number): Promise<{
  estadoCuentaId: number;
  cierre: string | null;
  tarjeta: string | null;
  lineas: LineaAnalizada[];
  descuentos: { movimiento: MovimientoEstadoCuenta; montoPesos: number | null }[];
} | null> {
  const fila = db
    .select({ movimientosJson: estadosCuenta.movimientosJson })
    .from(estadosCuenta)
    .where(eq(estadosCuenta.id, estadoCuentaId))
    .get();
  if (!fila) return null;
  const movimientos = leerMovimientosBorrador(fila.movimientosJson);
  const { lineas } = await cotejarMovimientos(movimientos, estadoCuentaId);
  const { descuentos } = separarDescuentos(movimientos);
  return {
    estadoCuentaId,
    ...cabeceraDe(estadoCuentaId),
    lineas,
    descuentos: await Promise.all(descuentos.map(descuentoEnPesos)),
  };
}

async function descuentoEnPesos(movimiento: MovimientoEstadoCuenta) {
  if (movimiento.moneda === "UYU") {
    return { movimiento, montoPesos: movimiento.monto };
  }
  const cotizacion = await obtenerCotizacionCacheada(movimiento.fecha);
  return {
    movimiento,
    montoPesos:
      cotizacion === null ? null : redondearCentavos(movimiento.monto * cotizacion),
  };
}

/**
 * Recuerda a qué comercio va un texto del banco. Si el texto ya apuntaba a
 * otro, se pisa: es el usuario corrigiendo el comercio en la revisión.
 */
function recordarAlias(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  emisorId: number,
  texto: string
) {
  const alias = sinCuota(texto);
  if (!alias) return;
  tx.insert(emisorAlias)
    .values({ emisorId, alias })
    .onConflictDoUpdate({ target: emisorAlias.alias, set: { emisorId } })
    .run();
}

/** Una línea que el usuario eligió como la cuota esperada de una compra. */
export type AsignacionCuota = { indice: number; cuotaId: number };

type ResultadoImportacion = {
  importados: number;
  /** Los gastos nuevos para revisar; las cuotas de compras no hace falta revisarlas. */
  gastoIds: number[];
  /** Cuotas de compras en cuotas que quedaron pagadas. */
  cuotas: number;
  /** Planes de cuotas que se corrigieron con lo que cobró el banco. */
  avisos: string[];
};

/**
 * Crea un gasto por cada línea elegida y deja el estado de cuenta en el
 * registro con cada línea vinculada a su gasto. Sin fecha de cierre no se
 * importa nada: de ella sale la fecha de cada cuota, y sin ella las cuotas
 * caerían en el mes de la compra. Sin líneas elegidas sólo registra: un
 * estado de cuenta con todo ya cargado también se guarda. Una línea que no se
 * importa y tiene un gasto (`ya_registrada`, o un `posible_duplicado` que el
 * usuario dijo que es ese gasto) queda vinculada a él. Una cuota que se cruzó
 * con un gasto cargado con la fecha de compra mueve ese gasto a la fecha de
 * cierre, como se fechan las cuotas.
 *
 * Una línea que es cuota de una compra en cuotas (cruzada acá, del lado del
 * servidor, o elegida a mano en `asignaciones`) no crea un gasto suelto: paga
 * esa cuota, con el comercio y las categorías de la compra. Si la compra era
 * todavía un gasto común, primero se convierte.
 */
export async function importarMovimientos(
  seleccion: SeleccionImportacion[],
  estadoCuentaId?: number,
  asignaciones: AsignacionCuota[] = []
): Promise<ResultadoImportacion> {
  const registro =
    estadoCuentaId === undefined ? null : await registroDeImportacion(estadoCuentaId);
  if (!registro) {
    throw new Error(
      "Este estado de cuenta ya no está en el registro: volvé a subir el PDF."
    );
  }
  if (registro.cierre === null) {
    throw new Error(
      "Falta la fecha de cierre del estado de cuenta: ingresala antes de importar."
    );
  }
  const { cierre } = registro;

  const analizadas = new Map(registro.lineas.map((l) => [l.indice, l]));
  const asignadaA = new Map<number, number>();
  for (const a of asignaciones) {
    const linea = analizadas.get(a.indice);
    if (!linea || linea.gastoExistenteId !== null) {
      throw new Error(
        "Una línea elegida como cuota ya no está disponible: volvé a subir el estado de cuenta"
      );
    }
    if ([...asignadaA.values()].includes(a.cuotaId)) {
      throw new Error("La misma cuota quedó elegida para dos líneas");
    }
    asignadaA.set(a.indice, a.cuotaId);
  }
  const esCuota = (indice: number) =>
    asignadaA.has(indice) || !!analizadas.get(indice)?.cuotaCompra;

  const [itemGenerico] = await db
    .select()
    .from(itemsCatalogo)
    .where(sql`minusculas(${itemsCatalogo.nombre}) = ${ITEM_PAGO_TARJETA.toLowerCase()}`)
    .limit(1);

  const emisorIdPorNombre = new Map<string, number>();
  const existentes = await db
    .select({ id: emisores.id, nombre: emisores.nombre })
    .from(emisores)
    .orderBy(asc(emisores.id));
  for (const emisor of existentes) {
    const clave = emisor.nombre.toLowerCase();
    if (!emisorIdPorNombre.has(clave)) emisorIdPorNombre.set(clave, emisor.id);
  }

  const elegidos = [
    ...new Set(
      seleccion.flatMap((l) =>
        !esCuota(l.indice) && l.emisorId != null ? [l.emisorId] : []
      )
    ),
  ];
  if (elegidos.length) {
    const existen = new Set(
      db
        .select({ id: emisores.id })
        .from(emisores)
        .where(inArray(emisores.id, elegidos))
        .all()
        .map((e) => e.id)
    );
    if (elegidos.some((id) => !existen.has(id))) {
      throw new Error("Uno de los comercios elegidos ya no existe: volvé a subir el estado de cuenta");
    }
  }

  for (const linea of seleccion) {
    if (esCuota(linea.indice) || linea.emisorId != null) continue;
    const clave = linea.emisorNombre.toLowerCase();
    if (emisorIdPorNombre.has(clave)) continue;
    const [creado] = await db
      .insert(emisores)
      .values({ nombre: linea.emisorNombre })
      .returning();
    emisorIdPorNombre.set(clave, creado.id);
  }

  const gastoIds: number[] = [];
  const creados = new Map<number, number>();
  const avisos: string[] = [];
  let cuotas = 0;

  db.transaction((tx) => {
    for (const linea of seleccion) {
      if (esCuota(linea.indice)) {
        const analizada = analizadas.get(linea.indice)!;
        const asignada = asignadaA.get(linea.indice);
        const enLinea = asignada === undefined ? analizada.cuotaCompra : null;
        let cuotaId = asignada ?? enLinea?.cuotaId ?? null;
        let compraNueva: number | null = null;
        if (cuotaId === null && enLinea?.nueva) {
          compraNueva = crearPlan(tx, enLinea.compraGastoId, {
            total: enLinea.nueva.total,
            cantidad: enLinea.cantidad,
            interesPct: enLinea.nueva.interesPct,
          });
          cuotaId =
            tx
              .select({ id: cuotasCompra.id })
              .from(cuotasCompra)
              .where(
                and(
                  eq(cuotasCompra.compraId, compraNueva),
                  eq(cuotasCompra.numero, enLinea.numero)
                )
              )
              .get()?.id ?? null;
        }
        if (cuotaId === null) continue;

        const importe = linea.montoPesos;
        const pago = pagarCuotaEnTx(tx, cuotaId, {
          importe,
          fecha: cierre,
        });
        if (compraNueva !== null) vincularCuotasImportadas(tx, compraNueva);
        aprenderTarjeta(tx, pago.compraId, registro.tarjeta);
        creados.set(linea.indice, pago.gastoId);
        cuotas += 1;
        if (pago.interesAjustado !== null) {
          avisos.push(
            `${pago.emisorNombre}: la cuota ${pago.numero}/${pago.cantidad} se cobró ${formatearMonto(importe, { decimales: 2 })}; las que faltan se recalcularon con un recargo de ${pago.interesAjustado}%.`
          );
        }
        if (linea.aliasOriginal) {
          recordarAlias(tx, pago.emisorId, linea.aliasOriginal);
        }
        continue;
      }

      const emisorId =
        linea.emisorId ?? emisorIdPorNombre.get(linea.emisorNombre.toLowerCase())!;

      const gasto = tx
        .insert(gastos)
        .values({
          fecha: linea.fecha,
          emisorId,
          montoTotal: linea.montoPesos,
          creadoEn: new Date().toISOString(),
        })
        .returning()
        .get();

      gastoIds.push(gasto.id);
      creados.set(linea.indice, gasto.id);

      tx.insert(gastoItems)
        .values({
          gastoId: gasto.id,
          itemCatalogoId: itemGenerico?.id ?? null,
          descripcion: linea.descripcion,
          categoriaId: linea.categoriaId,
          cantidad: 1,
          precio: linea.montoPesos,
          esHormiga: false,
          esSobreprecio: false,
        })
        .run();

      if (linea.aliasOriginal) {
        recordarAlias(tx, emisorId, linea.aliasOriginal);
      }
    }

    for (const l of registro.lineas) {
      if (creados.has(l.indice) || l.gastoExistenteId === null) continue;
      if (!l.fechaCompra || !cuotaDe(l.descripcion)) continue;
      tx.update(gastos)
        .set({ fecha: l.fecha })
        .where(and(eq(gastos.id, l.gastoExistenteId), eq(gastos.fecha, l.fechaCompra)))
        .run();
    }
    tx.delete(movimientosEstadoCuenta)
      .where(eq(movimientosEstadoCuenta.estadoCuentaId, registro.estadoCuentaId))
      .run();
    const filas = movimientosDelRegistro(registro.lineas, creados, registro.descuentos);
    if (filas.length) {
      tx.insert(movimientosEstadoCuenta)
        .values(
          filas.map((f) => ({ ...f, estadoCuentaId: registro.estadoCuentaId }))
        )
        .run();
    }
    tx.update(estadosCuenta)
      .set({ importadoEn: new Date().toISOString() })
      .where(eq(estadosCuenta.id, registro.estadoCuentaId))
      .run();
  });

  db.delete(estadoCuentaBorrador).run();

  return { importados: seleccion.length, gastoIds, cuotas, avisos };
}
