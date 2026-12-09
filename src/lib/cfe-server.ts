import "server-only";

import {
  parsearQR,
  fechaISODesdeQR,
  detalleCorrespondeAlQR,
  type DatosQR,
} from "@/lib/cfe/qr";
import type { DetalleComprobante } from "@/lib/cfe/comprobante";
import { validarConDgi } from "@/lib/cfe/dgi";
import { consultarProcesador } from "@/lib/cfe/procesadores";
import { obtenerCotizacionCacheada } from "@/lib/bcu";
import type { ProveedorIA } from "@/lib/proveedores-ia";
import type { Emisor, ItemTicket } from "@/db/tipos";
import { formatearFechaLarga, hoyISO, redondearCentavos } from "@/lib/formato";
import { diasEntre, sumarDias } from "@/lib/fechas";
import { mensajeDe } from "@/lib/resultado";
import {
  obtenerEmisorPorRuc,
  obtenerEmisorConProveedor,
  crearEmisorPorRuc,
  completarEmisor,
  nombreProvisorio,
  buscarItemPorNombreExacto,
  sugerirCategoriaPorTexto,
  listarProveedoresParaProbar,
} from "@/lib/catalogo-server";
import { interpretarTicketConIA } from "@/lib/ia-server";
import type { FuenteIA, TicketCrudo } from "@/lib/ia-server";

export type ResultadoConsultaCFE = {
  datosQR: DatosQR;
  /** null cuando el QR trae la fecha en un formato que no se reconoce. */
  fechaISO: string | null;
  dgiMensaje: string;
  emisor: Emisor;
  emisorEsNuevo: boolean;
  items: ItemTicket[];
  total: number | null;
  errorProveedor: string | null;
  /**
   * Nombre del proveedor que trajo el detalle cuando el emisor no tenía uno y
   * se encontró probando los marcados: quedó asignado al emisor.
   */
  proveedorDetectado: string | null;
  monedaOriginal: string | null;
  totalMonedaOriginal: number | null;
  avisoMoneda: string | null;
};

export type RespuestaConsultaCFE =
  | { ok: true; resultado: ResultadoConsultaCFE }
  | { ok: false; error: string };

/**
 * Orquesta la lectura de un QR de CFE (o del link impreso equivalente): valida
 * contra DGI, matchea o crea el emisor por RUC, y si el emisor ya tiene un
 * proveedor de CFE mapeado, trae el detalle (ítems, total). Un comprobante que
 * DGI no confirma corta acá, antes de escribir nada.
 * @param qrTexto Contenido crudo del QR escaneado.
 * @returns Emisor y detalle del comprobante, o el motivo por el que no se pudo validar.
 */
export async function consultarCFE(qrTexto: string): Promise<RespuestaConsultaCFE> {
  let datosQR: DatosQR;
  try {
    datosQR = parsearQR(qrTexto);
  } catch (e) {
    return {
      ok: false,
      error: mensajeDe(e, "No se pudo leer el QR"),
    };
  }

  const validacion = await validarConDgi(datosQR).catch(() => null);
  if (!validacion) {
    return {
      ok: false,
      error:
        "No se pudo consultar a DGI para validar el comprobante. Probá de nuevo en un momento, o cargá el gasto a mano en el formulario.",
    };
  }
  if (!validacion.valido) {
    return {
      ok: false,
      error: `DGI no reconoce este comprobante: ${validacion.mensaje}`,
    };
  }

  const emisorExistente = await obtenerEmisorPorRuc(datosQR.ruc);
  let emisor =
    emisorExistente ??
    (await crearEmisorPorRuc({ ruc: datosQR.ruc, nombre: nombreProvisorio(datosQR.ruc) }));

  const consulta = await obtenerDetalle(emisor.id, datosQR);
  const { errorProveedor, proveedorDetectado } = consulta;
  let detalle = consulta.detalle;
  let monedaOriginal: string | null = null;
  let totalMonedaOriginal: number | null = null;
  let avisoMoneda: string | null = null;

  if (detalle) {
    emisor = await completarEmisor(emisor, {
      nombre: detalle.emisorNombre,
      proveedorCfeId: proveedorDetectado?.id ?? null,
    });
    if (detalle.total !== null && !Number.isFinite(detalle.total)) {
      detalle = { ...detalle, total: null };
    }
    if (detalle.moneda && detalle.moneda !== "UYU") {
      monedaOriginal = detalle.moneda;
      totalMonedaOriginal = detalle.total;
      const conversion = await convertirAPesos(detalle, datosQR.fecha);
      detalle = conversion.detalle;
      avisoMoneda = conversion.error;
    }
  }

  const items: ItemTicket[] = await Promise.all(
    (detalle?.items ?? []).map(async (item) =>
      resolverItemContraCatalogo({
        nombre: item.nombre,
        precio: item.precio,
        tamano: item.tamano,
        unidades: item.unidades,
        pesoTicket: item.pesoTicket,
        precioPorKiloTicket: item.precioPorKiloTicket,
      })
    )
  );

  return {
    ok: true,
    resultado: {
      datosQR,
      fechaISO: fechaISODesdeQR(datosQR.fecha),
      dgiMensaje: validacion.mensaje,
      emisor,
      emisorEsNuevo: !emisorExistente,
      items,
      total: detalle?.total ?? null,
      errorProveedor,
      proveedorDetectado: proveedorDetectado?.nombre ?? null,
      monedaOriginal,
      totalMonedaOriginal,
      avisoMoneda,
    },
  };
}

type Detalle = {
  detalle: DetalleComprobante | null;
  errorProveedor: string | null;
  proveedorDetectado: { id: number; nombre: string } | null;
};

/**
 * El detalle del comprobante: del proveedor mapeado al emisor, o — si no
 * tiene — del primero de los marcados para probar que lo reconozca. Un
 * proveedor mapeado que falla no da pie a probar otros: el mapeo es del
 * usuario, y que hoy no conteste no lo desmiente.
 */
async function obtenerDetalle(emisorId: number, datosQR: DatosQR): Promise<Detalle> {
  const conProveedor = await obtenerEmisorConProveedor(emisorId);
  if (conProveedor?.urlConsulta && conProveedor.formato) {
    try {
      return {
        detalle: await consultarProcesador(
          conProveedor.urlConsulta,
          datosQR,
          conProveedor.formato
        ),
        errorProveedor: null,
        proveedorDetectado: null,
      };
    } catch (e) {
      return {
        detalle: null,
        errorProveedor:
          mensajeDe(e, "No se pudo consultar el proveedor"),
        proveedorDetectado: null,
      };
    }
  }

  const candidatos = await listarProveedoresParaProbar();
  const respuestas = await Promise.all(
    candidatos.map((p) =>
      consultarProcesador(p.urlConsulta, datosQR, p.formato)
        .then((d) => (detalleCorrespondeAlQR(d, datosQR) ? d : null))
        .catch(() => null)
    )
  );
  const i = respuestas.findIndex((r) => r !== null);
  if (i >= 0) {
    return {
      detalle: respuestas[i],
      errorProveedor: null,
      proveedorDetectado: { id: candidatos[i].id, nombre: candidatos[i].nombre },
    };
  }

  const sinMapeo = "Este emisor todavía no tiene un proveedor de CFE mapeado";
  return {
    detalle: null,
    errorProveedor:
      candidatos.length === 0
        ? sinMapeo
        : `${sinMapeo} (se probó con ${listaDeNombres(candidatos.map((c) => c.nombre))} y no lo reconoció ninguno)`,
    proveedorDetectado: null,
  };
}

function listaDeNombres(nombres: string[]) {
  return nombres.length === 1
    ? nombres[0]
    : `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
}

async function convertirAPesos(
  detalle: DetalleComprobante,
  fechaQR: string
): Promise<{ detalle: DetalleComprobante; error: string | null }> {
  if (detalle.moneda !== "USD") {
    return {
      detalle,
      error: `El comprobante está en ${detalle.moneda}, todavía no se puede convertir automáticamente a pesos. Cargá el monto a mano.`,
    };
  }

  const fechaISO = fechaISODesdeQR(fechaQR);
  const cotizacion = fechaISO ? await obtenerCotizacionCacheada(fechaISO) : null;
  if (!cotizacion) {
    return {
      detalle,
      error:
        "El comprobante está en USD y no se pudo obtener la cotización del BCU. Cargá el monto en pesos a mano.",
    };
  }

  const aPesos = (monto: number) => redondearCentavos(monto * cotizacion);
  return {
    detalle: {
      ...detalle,
      total: detalle.total !== null ? aPesos(detalle.total) : null,
      items: detalle.items.map((item) => ({
        ...item,
        precio: aPesos(item.precio),
        precioPorKiloTicket:
          item.precioPorKiloTicket !== null ? aPesos(item.precioPorKiloTicket) : null,
      })),
    },
    error: null,
  };
}

/**
 * Busca un ítem de ticket en el catálogo (nombre, alias o descripción) y, si no
 * está, le sugiere una categoría por el texto.
 */
export async function resolverItemContraCatalogo(item: {
  nombre: string;
  precio: number;
  tamano: string | null;
  unidades: number | null;
  pesoTicket: number | null;
  precioPorKiloTicket: number | null;
}): Promise<ItemTicket> {
  const encontrado = await buscarItemPorNombreExacto(item.nombre);
  const itemCatalogo = encontrado?.item ?? null;
  return {
    nombreTicket: item.nombre,
    precio: item.precio,
    tamanoTicket: item.tamano,
    unidadesTicket: item.unidades,
    pesoTicket: item.pesoTicket,
    precioPorKiloTicket: item.precioPorKiloTicket,
    itemCatalogo,
    aliasTicket: encontrado?.alias ?? null,
    categoriaSugerida: itemCatalogo
      ? null
      : await sugerirCategoriaPorTexto(item.nombre),
  };
}

export type ResultadoTicketIA = {
  comercio: string;
  fecha: string;
  /** El total impreso que leyó el modelo, o null si no lo encontró. */
  total: number | null;
  items: ItemTicket[];
};

/**
 * Lee una foto de ticket o nota de pedido con IA y devuelve sus ítems ya
 * resueltos contra el catálogo, listos para precargar el formulario de gasto.
 * @param fuente Imagen o texto del ticket.
 * @param proveedor Proveedor de IA a usar; sin esto, el activo.
 * @returns El ticket interpretado, o el error si la IA no pudo leerlo.
 */
export async function interpretarTicket(
  fuente: FuenteIA,
  proveedor?: ProveedorIA
): Promise<{
  ok: boolean;
  ticket?: ResultadoTicketIA;
  error?: string;
  aviso?: string;
}> {
  const r = await interpretarTicketConIA(fuente, proveedor);
  if (!r.ok || !r.ticket) {
    return { ok: false, error: r.error ?? "La IA no pudo interpretar el ticket" };
  }

  const avisos = [r.aviso, avisoDeFechaLeida(r.ticket.fecha, hoyISO())].filter(Boolean);
  return {
    ok: true,
    ticket: await resolverTicket(r.ticket),
    aviso: avisos.length ? avisos.join(" ") : undefined,
  };
}

/**
 * Una fecha leída con IA a más de un año de hoy, o en el futuro, casi seguro
 * es un año mal leído: una nota a mano con "14/10" se guardó como 2012 sin que
 * nada lo dijera, y un gasto así queda fuera de todos los reportes del mes.
 * No se corrige sola —el papel es el que sabe—, sólo se avisa.
 */
function avisoDeFechaLeida(fecha: string, hoy: string): string | null {
  if (!fecha) return null;
  if (fecha > sumarDias(hoy, 1)) {
    return `La fecha leída (${formatearFechaLarga(fecha)}) es futura: revisala contra el papel.`;
  }
  if (diasEntre(fecha, hoy) > 365) {
    return `La fecha leída (${formatearFechaLarga(fecha)}) es de hace más de un año: revisala contra el papel.`;
  }
  return null;
}

async function resolverTicket(ticket: TicketCrudo): Promise<ResultadoTicketIA> {
  const items = await Promise.all(
    ticket.items.map((item) =>
      resolverItemContraCatalogo({
        nombre: item.nombre,
        precio: item.precio,
        tamano: null,
        unidades: item.cantidad,
        pesoTicket: item.peso,
        precioPorKiloTicket: item.precioPorKilo,
      })
    )
  );

  return { comercio: ticket.comercio, fecha: ticket.fecha, total: ticket.total, items };
}
