"use server";

import type { FiltrosReporte } from "@/db/tipos";
import { db } from "@/db";
import { categorias, emisores } from "@/db/schema";
import { leerAjuste } from "@/lib/config-server";
import { redondearCentavos } from "@/lib/formato";
import {
  itemsConSobreprecio,
  obtenerLineasConSobreprecio,
  totalesDeLineas,
} from "@/lib/reportes-server";

function porcentaje(parte: number, total: number) {
  return total > 0 ? Math.round((parte / total) * 100) : 0;
}

export type Reporte = Awaited<ReturnType<typeof obtenerReporte>>;

/**
 * Arma el reporte completo (resumen, categorías, ítems con sobreprecio,
 * comercios, evolución mensual, matriz hormiga×sobreprecio) recorriendo las
 * líneas de gasto del período una sola vez.
 * @param filtros Rango de fechas y filtros opcionales de categoría/emisor.
 */
export async function obtenerReporte(filtros: FiltrosReporte) {
  const lineas = await obtenerLineasConSobreprecio(filtros);
  const {
    totalGastado,
    totalHormiga,
    totalSobreprecio,
    potencialAhorro,
    cantidadGastos,
  } = totalesDeLineas(lineas);

  const porCategoria = new Map<
    number,
    {
      categoriaId: number;
      nombre: string;
      color: string | null;
      total: number;
      totalHormiga: number;
      cantidadLineas: number;
    }
  >();
  for (const linea of lineas) {
    let cat = porCategoria.get(linea.categoriaId);
    if (!cat) {
      cat = {
        categoriaId: linea.categoriaId,
        nombre: linea.categoriaNombre,
        color: linea.categoriaColor,
        total: 0,
        totalHormiga: 0,
        cantidadLineas: 0,
      };
      porCategoria.set(linea.categoriaId, cat);
    }
    cat.total += linea.total;
    if (linea.esHormiga) cat.totalHormiga += linea.total;
    cat.cantidadLineas += 1;
  }

  const categoriasOrdenadas = Array.from(porCategoria.values())
    .sort((a, b) => b.total - a.total)
    .map((c) => ({
      ...c,
      porcentajeDelTotal: porcentaje(c.total, totalGastado),
      porcentajeHormiga: porcentaje(c.totalHormiga, c.total),
    }));

  const itemsSobreprecio = itemsConSobreprecio(lineas);

  const porEmisor = new Map<
    number,
    {
      emisorId: number;
      nombre: string;
      total: number;
      totalHormiga: number;
      pagadoDeMas: number;
      visitas: Set<number>;
    }
  >();
  for (const linea of lineas) {
    let em = porEmisor.get(linea.emisorId);
    if (!em) {
      em = {
        emisorId: linea.emisorId,
        nombre: linea.emisorNombre,
        total: 0,
        totalHormiga: 0,
        pagadoDeMas: 0,
        visitas: new Set(),
      };
      porEmisor.set(linea.emisorId, em);
    }
    em.total += linea.total;
    if (linea.esHormiga) em.totalHormiga += linea.total;
    em.pagadoDeMas += linea.pagadoDeMas;
    em.visitas.add(linea.gastoId);
  }

  const comercios = Array.from(porEmisor.values())
    .map((e) => ({
      emisorId: e.emisorId,
      nombre: e.nombre,
      total: e.total,
      totalHormiga: e.totalHormiga,
      pagadoDeMas: e.pagadoDeMas,
      visitas: e.visitas.size,
      ticketPromedio: Math.round(e.total / e.visitas.size),
      porcentajeHormiga: porcentaje(e.totalHormiga, e.total),
    }))
    .sort((a, b) => b.total - a.total);

  const porMes = new Map<
    string,
    { mes: string; total: number; hormiga: number; sobreprecio: number; sobreprecioEnHormiga: number }
  >();
  for (const linea of lineas) {
    const mes = linea.fecha.slice(0, 7);
    let m = porMes.get(mes);
    if (!m) {
      m = { mes, total: 0, hormiga: 0, sobreprecio: 0, sobreprecioEnHormiga: 0 };
      porMes.set(mes, m);
    }
    m.total += linea.total;
    if (linea.esHormiga) m.hormiga += linea.total;
    m.sobreprecio += linea.pagadoDeMas;
    if (linea.esHormiga) m.sobreprecioEnHormiga += linea.pagadoDeMas;
  }

  let mesAnterior: number | null = null;
  const evolucionMensual = Array.from(porMes.values())
    .sort((a, b) => a.mes.localeCompare(b.mes))
    .map((m) => {
      const potencialAhorroMes = m.hormiga + m.sobreprecio - m.sobreprecioEnHormiga;
      const ahorroVsMesAnterior = mesAnterior == null ? null : potencialAhorroMes - mesAnterior;
      mesAnterior = potencialAhorroMes;
      return {
        mes: m.mes,
        total: m.total,
        hormiga: m.hormiga,
        necesario: m.total - m.hormiga,
        sobreprecio: m.sobreprecio,
        potencialAhorro: potencialAhorroMes,
        porcentajeHormiga: porcentaje(m.hormiga, m.total),
        ahorroVsMesAnterior,
      };
    });

  function sumaCuadrante(hormiga: boolean, sobreprecio: boolean) {
    return lineas
      .filter((l) => l.esHormiga === hormiga && l.esSobreprecio === sobreprecio)
      .reduce((acc, l) => acc + l.total, 0);
  }

  const matriz = {
    necesarioBuenPrecio: sumaCuadrante(false, false),
    necesarioCaro: sumaCuadrante(false, true),
    hormigaBuenPrecio: sumaCuadrante(true, false),
    hormigaCaro: sumaCuadrante(true, true),
  };

  return {
    filtros,
    resumen: {
      totalGastado,
      cantidadGastos,
      cantidadLineas: lineas.length,
      totalHormiga,
      porcentajeHormiga: porcentaje(totalHormiga, totalGastado),
      totalSobreprecio,
      porcentajeSobreprecio: porcentaje(totalSobreprecio, totalGastado),
      potencialAhorro,
      porcentajePotencialAhorro: porcentaje(potencialAhorro, totalGastado),
    },
    categorias: categoriasOrdenadas,
    itemsSobreprecio,
    comercios,
    evolucionMensual,
    matriz,
  };
}

/**
 * Exporta el reporte como JSON autocontenido (con contexto y glosario) para
 * ser leído por un agente de IA que no conoce la app.
 * @param filtros Rango de fechas y filtros opcionales de categoría/emisor.
 * @returns El reporte serializado en JSON.
 */
export async function exportarReporteJSON(filtros: FiltrosReporte) {
  const reporte = await obtenerReporte(filtros);
  const mesesVentana = await leerAjuste("ventanaMesesReferencia");

  const [todasCategorias, todosEmisores] = await Promise.all([
    db.select({ id: categorias.id, nombre: categorias.nombre }).from(categorias),
    db.select({ id: emisores.id, nombre: emisores.nombre }).from(emisores),
  ]);

  const nombresCategorias = filtros.categoriaIds?.length
    ? todasCategorias
        .filter((c) => filtros.categoriaIds!.includes(c.id))
        .map((c) => c.nombre)
    : null;
  const nombresEmisores = filtros.emisorIds?.length
    ? todosEmisores.filter((e) => filtros.emisorIds!.includes(e.id)).map((e) => e.nombre)
    : null;

  return JSON.stringify(
    {
      contexto: {
        descripcion:
          "Reporte de gastos personales de un usuario en Uruguay. El objetivo es identificar en qué se puede ahorrar.",
        moneda: "UYU (pesos uruguayos)",
        nota: "Los montos pueden tener hasta 2 decimales (centésimos).",
        periodo: {
          desde: reporte.filtros.desde,
          hasta: reporte.filtros.hasta,
        },
        filtrosAplicados: {
          categorias: nombresCategorias ?? "todas",
          comercios: nombresEmisores ?? "todos",
        },
      },
      glosario: {
        gastoHormiga:
          "Compra pequeña e impulsiva, marcada manualmente por el usuario como evitable (no necesaria). Es el foco principal de ahorro.",
        oferta: "Línea que el usuario marcó como comprada en oferta o promoción. Su precio no se usa como precio de referencia de ese producto: es un precio circunstancial, y tomarlo como referencia haría que toda compra posterior a precio normal apareciera como sobreprecio. El gasto sí cuenta en los totales.",
        sobreprecio: `Línea de gasto donde se pagó un precio mayor al precio de referencia de ese mismo producto (el mínimo pagado en cualquier comercio dentro de los últimos ${mesesVentana} meses, sin contar ofertas). Se marca automáticamente al cargar el gasto, o a mano por el usuario. Si el usuario confirma que fue una suba general (no una mala compra), esa línea deja de contar como sobreprecio y pasa a ser la nueva referencia: las compras anteriores más baratas dejan de contar, aunque una compra más barata posterior vuelve a serlo.`,
        comparacionPorUnidadDeMedida:
          "Cada línea de gasto tiene una unidad: 'un' (piezas), 'kg' o 'L'. Cuando es kg o L, el campo 'precio' NO es el monto pagado sino el precio POR KILO (o por litro), y 'cantidad' es el peso de esa compra — el monto pagado es precio × cantidad. Esto es lo que hace comparables los productos de peso variable (frutas y verduras, quesos y fiambres, carne, panificados al peso), donde cada compra pesa distinto: 0,150 kg de cebolla a $14,85 y 0,400 kg a $40 son el mismo precio por kilo ($99 vs $100), y comparar los montos pagados marcaría la segunda compra como cara sólo porque pesa más. Los precios de referencia se agrupan por producto Y unidad, nunca se mezcla un precio por kilo con uno por pieza. En 'itemsConSobreprecio', 'precioMinimoConocido' viene en la unidad que indica 'unidadReferencia'.",
        pagadoDeMas:
          "Diferencia en pesos entre lo que se pagó y lo que habría costado al mínimo histórico conocido de ese producto, a igual tamaño (la referencia por unidad de medida se reexpande al tamaño de cada línea antes de restar). Es plata recuperable comprando en otro lado.",
        potencialAhorro:
          "Suma del gasto hormiga (evitable por completo) más el sobreprecio del gasto necesario (recuperable comprando al mejor precio). No se cuenta dos veces el sobreprecio de las líneas que ya son hormiga.",
        compraEnCuotas:
          "Una compra pagada en cuotas con tarjeta no suma en la fecha de la compra: suma cada cuota en el mes en que la cobra el banco, repartida entre las categorías de la compra. Lo que se paga por encima del precio aparece como 'Recargo de financiación', en la categoría de gastos bancarios: es el costo de haber financiado la compra.",
        matriz:
          "Cruce de los dos flags. El cuadrante 'hormigaCaro' es el ahorro más fácil: compras evitables que además se pagaron caro.",
        ahorroVsMesAnterior:
          "En 'evolucionMensual', diferencia del 'potencialAhorro' de ese mes contra el mes anterior. Positivo significa que ese mes se dejó MÁS plata sobre la mesa que el anterior (empeoró); negativo significa que se ahorró más que el mes anterior (mejoró). Null en el primer mes del período, que no tiene mes previo con el cual compararse.",
      },
      resumen: {
        ...reporte.resumen,
        totalGastado: redondearCentavos(reporte.resumen.totalGastado),
        totalHormiga: redondearCentavos(reporte.resumen.totalHormiga),
        totalSobreprecio: redondearCentavos(reporte.resumen.totalSobreprecio),
        potencialAhorro: redondearCentavos(reporte.resumen.potencialAhorro),
      },
      gastoPorCategoria: reporte.categorias.map((c) => ({
        ...c,
        total: redondearCentavos(c.total),
        totalHormiga: redondearCentavos(c.totalHormiga),
      })),
      itemsConSobreprecio: reporte.itemsSobreprecio.map((i) => ({
        ...i,
        totalPagado: redondearCentavos(i.totalPagado),
        pagadoDeMas: redondearCentavos(i.pagadoDeMas),
        precioMinimoConocido: redondearCentavos(i.precioMinimoConocido),
        precioPagadoMax: redondearCentavos(i.precioPagadoMax),
      })),
      comercios: reporte.comercios.map((e) => ({
        ...e,
        total: redondearCentavos(e.total),
        totalHormiga: redondearCentavos(e.totalHormiga),
        pagadoDeMas: redondearCentavos(e.pagadoDeMas),
      })),
      evolucionMensual: reporte.evolucionMensual.map((m) => ({
        ...m,
        total: redondearCentavos(m.total),
        hormiga: redondearCentavos(m.hormiga),
        necesario: redondearCentavos(m.necesario),
        sobreprecio: redondearCentavos(m.sobreprecio),
        potencialAhorro: redondearCentavos(m.potencialAhorro),
        ahorroVsMesAnterior:
          m.ahorroVsMesAnterior == null
            ? null
            : redondearCentavos(m.ahorroVsMesAnterior),
      })),
      matrizHormigaSobreprecio: {
        necesarioBuenPrecio: redondearCentavos(reporte.matriz.necesarioBuenPrecio),
        necesarioCaro: redondearCentavos(reporte.matriz.necesarioCaro),
        hormigaBuenPrecio: redondearCentavos(reporte.matriz.hormigaBuenPrecio),
        hormigaCaro: redondearCentavos(reporte.matriz.hormigaCaro),
      },
      preguntaSugerida:
        "En base a estos datos, ¿qué plan concreto de ahorro me propondrías para el próximo mes? Priorizá acciones específicas (qué dejar de comprar, dónde cambiar de comercio) por sobre consejos genéricos.",
    },
    null,
    2
  );
}
