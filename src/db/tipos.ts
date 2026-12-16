/**
 * Tipos de dominio compartidos entre capas: `lib/`, `app/actions/` y
 * `components/` los importan de acá y nunca unos de otros. Sólo tipos — este
 * módulo no tiene nada en runtime, así que importarlo desde un componente de
 * cliente no arrastra Drizzle ni la base.
 */
import type {
  categorias,
  conversacionesIA,
  emisores,
  gastosEntrantes,
  proveedoresCfe,
  registroChat,
  registroChatPasos,
  usoIA,
} from "@/db/schema";

export type Categoria = typeof categorias.$inferSelect;
export type Emisor = typeof emisores.$inferSelect;
export type ProveedorCfe = typeof proveedoresCfe.$inferSelect;
export type Entrante = typeof gastosEntrantes.$inferSelect;

/** Por dónde se conversa con el asistente: la web o WhatsApp. */
export type CanalChat = (typeof conversacionesIA.$inferSelect)["canal"];

/** Un turno del registro del chat, con el título de su conversación. */
export type TurnoRegistroChat = typeof registroChat.$inferSelect & {
  conversacionTitulo: string;
};
export type PasoRegistroChat = typeof registroChatPasos.$inferSelect;

/** Qué flujo gastó una consulta de IA; sólo diagnóstico, nunca filtra la cuota. */
export type OrigenUsoIA = (typeof usoIA.$inferInsert)["origen"];

/** Un ítem del catálogo con el nombre de su categoría por defecto resuelto. */
export type ItemCatalogoConCategoria = {
  id: number;
  nombre: string;
  marca: string | null;
  tamano: string | null;
  descripcion: string | null;
  categoriaId: number;
  categoriaNombre: string;
  /** Cómo se vende: lo deciden el ítem, no cada línea de gasto. */
  unidad: "un" | "kg" | "L";
};

/**
 * Una línea de comprobante (QR, PDF del proveedor o foto leída con IA) ya
 * resuelta contra el catálogo: `itemCatalogo` es null si no matcheó nada.
 */
export type ItemTicket = {
  nombreTicket: string;
  precio: number;
  tamanoTicket: string | null;
  unidadesTicket: number | null;
  pesoTicket: number | null;
  precioPorKiloTicket: number | null;
  itemCatalogo: ItemCatalogoConCategoria | null;
  /**
   * El alias de ticket por el que se reconoció `itemCatalogo`, si fue por uno
   * (y no por nombre o descripción). Es lo que hay que olvidar si el usuario
   * desvincula la línea: si no, el próximo escaneo la vuelve a reconocer mal.
   */
  aliasTicket?: string | null;
  categoriaSugerida: Categoria | null;
};

/** Lo que una captura le entrega al formulario de gasto para armar sus líneas. */
export type LineaDesdeTicket = ItemTicket & {
  bloqueada: boolean;
  /** Marca heredada de la última compra del ítem en ese comercio. */
  esHormiga?: boolean;
};

export type CompraEnCuotasDetalle = {
  compraId: number;
  cantidad: number;
  interesPct: number;
  total: number;
  tarjeta: string | null;
  cuotas: {
    id: number;
    numero: number;
    importeCalculado: number;
    importePagado: number | null;
    pagada: boolean;
    gastoId: number | null;
    fechaPago: string | null;
  }[];
};

export type CuotaDeCompraDetalle = {
  numero: number;
  cantidad: number;
  compraGastoId: number;
  fechaCompra: string;
};

export type GastoDetalle = {
  id: number;
  fecha: string;
  emisorId: number;
  emisorNombre: string;
  emisorRuc: string | null;
  tipoCfe: string | null;
  serie: string | null;
  numero: string | null;
  montoTotal: number | null;
  /**
   * Qué cuota es este gasto, según la línea del estado de cuenta que lo
   * vinculó; null si no es una cuota o si su estado de cuenta no se registró.
   */
  cuota: {
    numero: number;
    total: number;
    fechaCompra: string;
    estadoCuentaId: number;
  } | null;
  /** El plan, si el gasto es una compra en cuotas. */
  compraEnCuotas: CompraEnCuotasDetalle | null;
  /** Qué cuota es, si el gasto es la cuota de una compra registrada. */
  cuotaDeCompra: CuotaDeCompraDetalle | null;
  items: {
    id: number;
    itemCatalogoId: number | null;
    itemNombre: string | null;
    itemMarca: string | null;
    itemTamano: string | null;
    /** Cómo se vende hoy el ítem; `unidad` es cómo se guardó esta línea. */
    itemUnidad: "un" | "kg" | "L" | null;
    descripcion: string | null;
    categoriaId: number;
    categoriaNombre: string;
    cantidad: number;
    unidad: string;
    precio: number;
    esHormiga: boolean;
    esSobreprecio: boolean;
    esPrecioBase: boolean;
    esOferta: boolean;
    esPesoDesconocido: boolean;
  }[];
};

/** El recorte de `/reportes`: período, y opcionalmente categorías y comercios. */
export type FiltrosReporte = {
  desde: string;
  hasta: string;
  categoriaIds?: number[];
  emisorIds?: number[];
};
