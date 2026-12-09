"use client";

import { useReducer } from "react";
import {
  registrarAliasTicket,
  borrarAliasTicket,
} from "@/app/actions/items-catalogo";
import { obtenerHormigaHeredada } from "@/app/actions/gastos";
import { usePedido } from "@/hooks/use-pedido";
import {
  aUnidadDelItem,
  aplicarHormigaHeredada,
  claveIdsDeCatalogo,
  desvincularDeCatalogo,
  idItemProvisorio,
  lineaDeCatalogo,
  lineaLibreNueva,
  normalizarLineasDeServicio,
  type LineaGasto,
} from "@/lib/lineas-gasto";
import type { Categoria, ItemCatalogoConCategoria } from "@/db/tipos";

type AliasRegistrado = NonNullable<LineaGasto["aliasRegistrado"]>;

type Accion =
  | { tipo: "agregar"; lineas: LineaGasto[] }
  | { tipo: "reemplazarTodas"; lineas: LineaGasto[] }
  | { tipo: "reemplazar"; key: string; linea: LineaGasto }
  | { tipo: "quitar"; key: string }
  | { tipo: "renombrar"; key: string; nombre: string; idProvisorio: number }
  | { tipo: "itemEditado"; item: ItemCatalogoConCategoria }
  | {
      tipo: "vincular";
      key: string;
      item: ItemCatalogoConCategoria;
      alias: AliasRegistrado | null;
    }
  | {
      tipo: "actualizar";
      key: string;
      cambios: Partial<LineaGasto>;
      categorias: Categoria[];
    }
  | { tipo: "heredarHormiga"; emisorId: number | null; hormigas: Set<number> };

/**
 * Todas las escrituras sobre las líneas del formulario. Es puro: lo que no lo
 * es (un id provisorio nuevo, la marca de tiempo de la clave) llega ya
 * resuelto en la acción, porque React puede llamar dos veces a un reducer.
 */
function reducirLineas(lineas: LineaGasto[], accion: Accion): LineaGasto[] {
  const enLinea = (key: string, cambiar: (l: LineaGasto) => LineaGasto) =>
    lineas.map((l) => (l.key === key ? cambiar(l) : l));

  switch (accion.tipo) {
    case "agregar":
      return [...lineas, ...accion.lineas];
    case "reemplazarTodas":
      return accion.lineas;
    case "reemplazar":
      return enLinea(accion.key, () => accion.linea);
    case "quitar":
      return lineas.filter((l) => l.key !== accion.key);
    case "renombrar":
      return enLinea(accion.key, (l) => ({
        ...l,
        item: {
          ...l.item,
          id: l.item.id > 0 ? accion.idProvisorio : l.item.id,
          nombre: accion.nombre,
          marca: null,
          tamano: l.origenTicket?.tamano ?? null,
        },
      }));
    case "itemEditado":
      return lineas.map((l) =>
        l.item.id === accion.item.id
          ? aUnidadDelItem(
              {
                ...l,
                item: accion.item,
                categoriaId: accion.item.categoriaId,
                categoriaNombre: accion.item.categoriaNombre,
              },
              l.item.unidad === accion.item.unidad ? l.unidad : accion.item.unidad
            )
          : l
      );
    case "vincular":
      return enLinea(accion.key, (l) =>
        aUnidadDelItem(
          {
            ...l,
            item: accion.item,
            categoriaId: accion.item.categoriaId,
            categoriaNombre: accion.item.categoriaNombre,
            genericaEditable: false,
            aliasRegistrado: accion.alias ?? l.aliasRegistrado,
          },
          accion.item.unidad
        )
      );
    case "actualizar":
      return enLinea(accion.key, (l) => {
        const actualizada = { ...l, ...accion.cambios };
        if (
          accion.cambios.unidad &&
          accion.cambios.unidad !== l.unidad &&
          accion.cambios.cantidad === undefined
        ) {
          actualizada.cantidad = 1;
        }
        return normalizarLineasDeServicio([actualizada], accion.categorias)
          .lineas[0];
      });
    case "heredarHormiga":
      return aplicarHormigaHeredada(lineas, accion.emisorId, accion.hormigas);
  }
}

/**
 * Las líneas del formulario de gasto y las operaciones que las escriben.
 *
 * También resuelve la hormiga heredada (`obtenerHormigaHeredada`): es la única
 * escritura sobre las líneas que no sale de un gesto del usuario. No corre al
 * editar un gasto ya guardado.
 * @param categorias las vigentes, para normalizar las líneas de servicio.
 * @param emisorId el comercio elegido, o `null`.
 * @param heredarHormiga si se aplica la hormiga heredada.
 */
export function useLineasGasto(
  inicial: LineaGasto[],
  categorias: Categoria[],
  emisorId: number | null,
  heredarHormiga: boolean
) {
  const [lineas, despachar] = useReducer(reducirLineas, inicial);

  const claveIds = claveIdsDeCatalogo(lineas);
  usePedido(
    heredarHormiga ? `${emisorId ?? ""}|${claveIds}` : null,
    () => {
      const ids = claveIds.split(",").filter(Boolean).map(Number);
      return emisorId !== null && ids.length
        ? obtenerHormigaHeredada(emisorId, ids)
        : Promise.resolve<number[]>([]);
    },
    (hormigas) =>
      despachar({ tipo: "heredarHormiga", emisorId, hormigas: new Set(hormigas) })
  );

  /**
   * Vincula una línea de ticket a un ítem del catálogo (elegido del buscador o
   * recién creado). Si el ticket la nombraba distinto, aprende ese texto como
   * alias del ítem, y lo anota en la línea para poder borrarlo si se deshace.
   */
  function vincular(key: string, item: ItemCatalogoConCategoria) {
    const linea = lineas.find((l) => l.key === key);
    const textoTicket = linea?.item.nombre.trim() ?? "";
    const registraAlias =
      linea !== undefined &&
      linea.item.id <= 0 &&
      !linea.genericaEditable &&
      textoTicket !== "" &&
      textoTicket.toLowerCase() !== item.nombre.trim().toLowerCase();
    if (registraAlias) {
      registrarAliasTicket(item.id, textoTicket).catch(() => {});
    }
    despachar({
      tipo: "vincular",
      key,
      item,
      alias: registraAlias ? { itemCatalogoId: item.id, texto: textoTicket } : null,
    });
  }

  /**
   * Deshace una vinculación equivocada: la línea vuelve a mostrar el texto del
   * ticket y su buscador, sin perder cantidad ni precio. Sólo se ofrece en
   * líneas venidas de un ticket — una agregada a mano no tiene nada que
   * restaurar y se quita y se vuelve a agregar.
   *
   * También borra el alias que vinculó la línea — el que acababa de aprender,
   * o el aprendido en otra carga por el que se la reconoció sola: si no, el
   * próximo escaneo del mismo comercio volvería a reconocer mal esta línea,
   * que es justo lo que el usuario está corrigiendo.
   */
  function desvincular(key: string) {
    const linea = lineas.find((l) => l.key === key);
    if (!linea?.origenTicket) return;
    if (linea.aliasRegistrado) {
      borrarAliasTicket(
        linea.aliasRegistrado.itemCatalogoId,
        linea.aliasRegistrado.texto
      ).catch(() => {});
    }
    despachar({ tipo: "reemplazar", key, linea: desvincularDeCatalogo(linea) });
  }

  /**
   * Suma al gasto las líneas de una captura (QR o foto). Con el form vacío es
   * la carga de siempre; con líneas ya cargadas las agrega al final, que es lo
   * que permite un ticket largo en dos fotos. No se agrupan contra las que ya
   * estaban: si las dos fotos se pisan, una línea repetida tiene que verse
   * para poder quitarla, no esconderse dentro de una cantidad.
   * @returns cuántas líneas había antes (0 = no fue un agregado) y cuántas se
   * sumaron.
   */
  function sumarCaptura(nuevas: LineaGasto[]) {
    const previas = lineas.length;
    const normalizadas = normalizarLineasDeServicio(nuevas, categorias).lineas;
    despachar(
      previas === 0
        ? { tipo: "reemplazarTodas", lineas: normalizadas }
        : { tipo: "agregar", lineas: normalizadas }
    );
    return { previas, agregadas: normalizadas.length };
  }

  return {
    lineas,
    claveIds,
    agregarDeCatalogo: (item: ItemCatalogoConCategoria) =>
      despachar({ tipo: "agregar", lineas: [lineaDeCatalogo(item)] }),
    agregarLibre: (categoria: Categoria) =>
      despachar({ tipo: "agregar", lineas: [lineaLibreNueva(categoria)] }),
    quitar: (key: string) => despachar({ tipo: "quitar", key }),
    renombrar: (key: string, nombre: string) =>
      despachar({ tipo: "renombrar", key, nombre, idProvisorio: idItemProvisorio() }),
    itemEditado: (item: ItemCatalogoConCategoria) =>
      despachar({ tipo: "itemEditado", item }),
    actualizar: (key: string, cambios: Partial<LineaGasto>) =>
      despachar({ tipo: "actualizar", key, cambios, categorias }),
    vincular,
    desvincular,
    sumarCaptura,
  };
}
