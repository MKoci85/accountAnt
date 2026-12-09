"use client";

import { desenvolver, mensajeDe } from "@/lib/resultado";
import { useMemo, useRef, useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { buscarEmisores } from "@/app/actions/emisores";
import { crearGasto, editarGasto } from "@/app/actions/gastos";
import type { EntranteParaRevision } from "@/app/actions/entrantes";
import { HistorialPreciosDialog } from "@/components/historial-precios-dialog";
import { ComercioDelGasto } from "@/components/comercio-del-gasto";
import { ItemsDelGasto } from "@/components/items-del-gasto";
import { PanelCaptura } from "@/components/panel-captura";
import { AvisoLineasConvertidas, PieGasto } from "@/components/pie-gasto";
import {
  DialogosItem,
  type PedidoItem,
} from "@/components/dialogos-item";
import {
  EncabezadoEntrante,
  EncabezadoRevision,
  destinoSiguiente,
  type RevisionImportacion,
} from "@/components/encabezados-gasto";
import {
  CompraEnCuotasDialog,
  type DatosCompraEnCuotas,
} from "@/components/compra-en-cuotas-dialog";
import { hoyISO, redondearCentavos } from "@/lib/formato";
import {
  lineasDesdeGasto,
  lineasDesdeTicket,
  montoDeLinea,
  motivoNoGuardable,
  normalizarLineasDeServicio,
  type LineaGasto,
} from "@/lib/lineas-gasto";
import { useLineasGasto } from "@/hooks/use-lineas-gasto";
import { useReferenciasPrecio } from "@/hooks/use-referencias-precio";
import { useAvisoSalida } from "@/hooks/use-aviso-salida";
import type { ProveedorIA } from "@/lib/proveedores-ia";
import type {
  Categoria,
  Emisor,
  GastoDetalle,
  ItemCatalogoConCategoria,
  LineaDesdeTicket,
} from "@/db/tipos";
import type { ResultadoTicketIA } from "@/lib/cfe-server";

function huellaFormulario(
  fecha: string,
  emisorId: number | null,
  lineas: LineaGasto[]
): string {
  return JSON.stringify([
    fecha,
    emisorId,
    lineas.map((l) => [
      l.item.id,
      l.item.nombre,
      l.categoriaId,
      l.cantidad,
      l.precio,
      l.unidad,
      l.esHormiga,
      l.esSobreprecio,
      l.esPrecioBase,
      l.esOferta,
      l.esPesoDesconocido,
    ]),
  ]);
}

type DatosCfe = { tipoCfe: string; serie: string; numero: string };

/**
 * Las categorías del servidor más las creadas en este formulario: es la única
 * lista del servidor que una vista completa a mano. Una categoría creada desde
 * el diálogo de ítem tiene que poder elegirse en el acto, y al editar un gasto
 * la action no revalida esta página, así que las props no la traerían. Una
 * que ya llegó en las props no se repite.
 */
function conCategoriasCreadas(
  delServidor: Categoria[],
  creadas: Categoria[]
): Categoria[] {
  const faltan = creadas.filter((c) => !delServidor.some((s) => s.id === c.id));
  if (faltan.length === 0) return delServidor;
  return [...delServidor, ...faltan].sort((a, b) =>
    a.nombre.localeCompare(b.nombre)
  );
}

function avisoDeAgregado(previas: number, agregadas: number): string {
  return `Se ${agregadas === 1 ? "agregó 1 ítem" : `agregaron ${agregadas} ítems`} a ${
    previas === 1 ? "la línea que ya estaba" : `las ${previas} que ya estaban`
  }.`;
}

export function NuevoGastoForm({
  categorias,
  gastoInicial,
  revision,
  entranteInicial,
  proveedoresIA = [],
  proveedorActivoIA,
  umbralCuotas,
}: {
  categorias: Categoria[];
  gastoInicial?: GastoDetalle;
  revision?: RevisionImportacion;
  /** Comprobante de la bandeja de entrada con el que se precarga el gasto. */
  entranteInicial?: EntranteParaRevision;
  proveedoresIA?: { id: ProveedorIA; nombre: string; modelo: string }[];
  proveedorActivoIA?: ProveedorIA;
  /** Desde este total, al guardar un gasto nuevo se pregunta si fue en cuotas. */
  umbralCuotas?: number;
}) {
  const [categoriasCreadas, setCategoriasCreadas] = useState<Categoria[]>([]);
  const categoriasList = useMemo(
    () => conCategoriasCreadas(categorias, categoriasCreadas),
    [categorias, categoriasCreadas]
  );

  const [fecha, setFecha] = useState(
    gastoInicial?.fecha ?? entranteInicial?.fecha ?? hoyISO()
  );

  const [emisorQuery, setEmisorQuery] = useState(
    gastoInicial?.emisorNombre ??
      entranteInicial?.emisor?.nombre ??
      entranteInicial?.comercio ??
      ""
  );
  const [emisorSeleccionado, setEmisorSeleccionado] = useState<Emisor | null>(
    gastoInicial
      ? {
          id: gastoInicial.emisorId,
          nombre: gastoInicial.emisorNombre,
          ruc: gastoInicial.emisorRuc,
          proveedorCfeId: null,
          esGenerico: false,
        }
      : (entranteInicial?.emisor ?? null)
  );

  const [itemQuery, setItemQuery] = useState("");
  const buscadorItemRef = useRef<HTMLInputElement | null>(null);
  const [inicio] = useState(() =>
    normalizarLineasDeServicio(
      gastoInicial
        ? lineasDesdeGasto(gastoInicial, revision?.detalle)
        : entranteInicial
          ? lineasDesdeTicket(entranteInicial.lineas).map((linea, i) => ({
              ...linea,
              key: `entrante-${i}`,
            }))
          : [],
      categorias
    )
  );
  const lineasGasto = useLineasGasto(
    inicio.lineas,
    categoriasList,
    emisorSeleccionado?.id ?? null,
    gastoInicial === undefined
  );
  const { lineas } = lineasGasto;
  const precios = useReferenciasPrecio(
    lineasGasto.claveIds,
    fecha,
    gastoInicial?.id
  );

  const [datosCfe, setDatosCfe] = useState<DatosCfe | null>(
    entranteInicial?.datosCfe ?? null
  );
  const [totalComprobante, setTotalComprobante] = useState<number | null>(
    entranteInicial?.total ?? null
  );
  const [avisoCaptura, setAvisoCaptura] = useState<string | null>(null);

  const [pedidoItem, setPedidoItem] = useState<PedidoItem | null>(null);
  const [historialItem, setHistorialItem] = useState<{
    id: number;
    nombre: string;
  } | null>(null);

  const [guardando, startGuardado] = useTransition();
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null);
  const [preguntaCuotas, setPreguntaCuotas] = useState(false);

  const confirmarSalida = useAvisoSalida(
    huellaFormulario(fecha, emisorSeleccionado?.id ?? null, lineas),
    guardando
  );

  function seleccionarEmisor(e: Emisor) {
    setEmisorSeleccionado(e);
    setEmisorQuery(e.nombre);
  }

  function agregarLinea(item: ItemCatalogoConCategoria) {
    lineasGasto.agregarDeCatalogo(item);
    setItemQuery("");
    buscadorItemRef.current?.focus();
  }

  function agregarLineaLibre() {
    const categoria =
      categoriasList.find((c) => c.esServicio) ?? categoriasList[0];
    if (categoria) lineasGasto.agregarLibre(categoria);
  }

  /** @returns true si había líneas antes, o sea si la captura fue un agregado. */
  function sumarLineasDeCaptura(nuevas: LineaGasto[]): boolean {
    const { previas, agregadas } = lineasGasto.sumarCaptura(nuevas);
    setAvisoCaptura(previas === 0 ? null : avisoDeAgregado(previas, agregadas));
    return previas > 0;
  }

  /**
   * Si ya había líneas, la captura se agrega: el encabezado del gasto es el de
   * la primera, sólo se completa lo que todavía falta, y el total a cotejar es
   * la suma de los comprobantes — si alguna parte no trajo total, ya no hay
   * contra qué.
   */
  function handleComprobanteResuelto(datos: {
    emisor: Emisor;
    tipoCfe: string;
    serie: string;
    numero: string;
    fecha: string;
    lineas: LineaDesdeTicket[];
    total: number | null;
    avisoMoneda: string | null;
  }) {
    const total = datos.avisoMoneda ? null : datos.total;
    const cfe = { tipoCfe: datos.tipoCfe, serie: datos.serie, numero: datos.numero };
    const esAgregado = sumarLineasDeCaptura(lineasDesdeTicket(datos.lineas));
    if (!esAgregado) {
      seleccionarEmisor(datos.emisor);
      setDatosCfe(cfe);
      setFecha(datos.fecha);
      setTotalComprobante(total);
      return;
    }

    if (!emisorSeleccionado) {
      seleccionarEmisor(datos.emisor);
    } else if (emisorSeleccionado.id !== datos.emisor.id) {
      setAvisoCaptura(
        (previo) =>
          `${previo ?? ""} Ese comprobante es de ${datos.emisor.nombre}, pero el gasto sigue a nombre de ${emisorSeleccionado.nombre}.`
      );
    }
    if (!datosCfe) setDatosCfe(cfe);
    setTotalComprobante(
      totalComprobante !== null && total !== null
        ? redondearCentavos(totalComprobante + total)
        : null
    );
  }

  /**
   * El total que el modelo leyó impreso en la foto se coteja contra las líneas
   * igual que el del QR: no está validado, pero un importe leído con un dígito
   * de menos es justo lo que esa diferencia deja ver. En un agregado se suma
   * al anterior, y si alguna parte no trajo total ya no hay contra qué. El
   * comercio ya elegido (o a medio escribir) no se pisa.
   */
  async function handleTicketIAResuelto(ticket: ResultadoTicketIA) {
    const hayComercio = emisorSeleccionado !== null || emisorQuery.trim() !== "";
    const esAgregado = sumarLineasDeCaptura(
      lineasDesdeTicket(
        ticket.items.map((item) => ({
          nombreTicket: item.nombreTicket,
          precio: item.precio,
          tamanoTicket: item.tamanoTicket,
          unidadesTicket: item.unidadesTicket,
          pesoTicket: item.pesoTicket,
          precioPorKiloTicket: item.precioPorKiloTicket,
          itemCatalogo: item.itemCatalogo,
          aliasTicket: item.aliasTicket,
          categoriaSugerida: item.categoriaSugerida,
          bloqueada: item.itemCatalogo !== null,
        }))
      )
    );
    setTotalComprobante(
      !esAgregado
        ? ticket.total
        : totalComprobante !== null && ticket.total !== null
          ? redondearCentavos(totalComprobante + ticket.total)
          : null
    );
    if (ticket.fecha && !esAgregado) setFecha(ticket.fecha);

    if (ticket.comercio && !(esAgregado && hayComercio)) {
      setEmisorQuery(ticket.comercio);
      const encontrados = await buscarEmisores(ticket.comercio);
      const exacto = encontrados.find(
        (e) => e.nombre.toLowerCase() === ticket.comercio.toLowerCase()
      );
      if (exacto) seleccionarEmisor(exacto);
    }
  }

  function handleCategoriaCreada(categoria: Categoria) {
    setCategoriasCreadas((prev) => [...prev, categoria]);
  }

  const total = lineas.reduce(
    (acc, l) => acc + montoDeLinea(l.precio) * l.cantidad,
    0
  );

  const motivo = motivoNoGuardable(fecha, emisorSeleccionado !== null, lineas);

  async function persistirGasto(cuotas?: DatosCompraEnCuotas) {
    if (!emisorSeleccionado) return;
    const items = lineas.map((l) => ({
      itemCatalogoId: l.item.id > 0 ? l.item.id : null,
      descripcion: l.item.id > 0 ? null : l.item.nombre,
      categoriaId: l.categoriaId,
      cantidad: l.cantidad,
      unidad: l.unidad,
      precio: montoDeLinea(l.precio),
      esHormiga: l.esHormiga,
      esSobreprecio: precios.sobreprecioDeLinea(l),
      sobreprecioResuelto: true,
      esPrecioBase: l.esPrecioBase,
      esOferta: l.esOferta,
      esPesoDesconocido: l.esPesoDesconocido,
    }));
    if (gastoInicial) {
      desenvolver(await editarGasto(gastoInicial.id, {
        emisorId: emisorSeleccionado.id,
        fecha,
        items,
        redirigirA: revision ? destinoSiguiente(revision) : undefined,
      }));
    } else {
      desenvolver(await crearGasto({
        emisorId: emisorSeleccionado.id,
        fecha,
        items,
        ...(datosCfe ?? {}),
        entranteId: entranteInicial?.id,
        cuotas,
      }));
    }
  }

  function handleGuardarGasto() {
    if (!emisorSeleccionado || motivo !== null) return;
    if (!gastoInicial && umbralCuotas !== undefined && total >= umbralCuotas) {
      setPreguntaCuotas(true);
      return;
    }
    setErrorGuardado(null);
    startGuardado(async () => {
      try {
        await persistirGasto();
      } catch (e) {
        setErrorGuardado(mensajeDe(e, "No se pudo guardar el gasto"));
      }
    });
  }

  const contenido = (
    <div
      className={
        gastoInicial
          ? "grid grid-cols-1 gap-5"
          : "grid grid-cols-1 gap-5 lg:grid-cols-[340px_1fr]"
      }
    >
      {!gastoInicial && (
        <PanelCaptura
          onComprobante={handleComprobanteResuelto}
          onTicketIA={handleTicketIAResuelto}
          proveedoresIA={proveedoresIA}
          proveedorActivoIA={proveedorActivoIA}
          aviso={avisoCaptura}
        />
      )}

      <div className="flex flex-col gap-4">
        <Card className="overflow-visible px-5 py-4.5">
          <div className="mb-2 text-[13px] font-semibold text-muted-foreground">
            Fecha
          </div>
          <Input
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className="h-10 max-w-[180px]"
          />
        </Card>

        <ComercioDelGasto
          query={emisorQuery}
          emisor={emisorSeleccionado}
          onEscribir={(valor) => {
            setEmisorQuery(valor);
            setEmisorSeleccionado(null);
          }}
          onElegir={seleccionarEmisor}
        />

        <ItemsDelGasto
          lineasGasto={lineasGasto}
          precios={precios}
          categorias={categoriasList}
          esEdicion={gastoInicial !== undefined}
          query={itemQuery}
          onQueryChange={setItemQuery}
          inputRef={buscadorItemRef}
          onAgregar={agregarLinea}
          onAgregarLibre={agregarLineaLibre}
          onCrearItem={(nombre) => setPedidoItem({ modo: "nuevo", nombre })}
          onCrearItemParaLinea={(linea) =>
            setPedidoItem({ modo: "paraLinea", linea })
          }
          onEditarItem={(linea) =>
            setPedidoItem({ modo: "editar", item: linea.item })
          }
          onHistorial={(linea) =>
            setHistorialItem({ id: linea.item.id, nombre: linea.item.nombre })
          }
        />

        <AvisoLineasConvertidas convertidas={inicio.convertidas} />

        <PieGasto
          total={total}
          totalComprobante={totalComprobante}
          error={errorGuardado}
          motivo={motivo}
          revision={revision}
          gastoId={gastoInicial?.id}
          guardando={guardando}
          onGuardar={handleGuardarGasto}
          confirmarSalida={confirmarSalida}
        />
      </div>

      <DialogosItem
        pedido={pedidoItem}
        onCerrar={() => setPedidoItem(null)}
        categorias={categoriasList}
        onCategoriaCreada={handleCategoriaCreada}
        onCreado={(item, lineaKey) =>
          lineaKey ? lineasGasto.vincular(lineaKey, item) : agregarLinea(item)
        }
        onEditado={lineasGasto.itemEditado}
      />

      <CompraEnCuotasDialog
        open={preguntaCuotas}
        onOpenChange={setPreguntaCuotas}
        titulo="¿Lo pagaste en cuotas?"
        descripcion="Si fue en cuotas, la compra no suma entera hoy: suma cada cuota en el mes en que la cobra el banco."
        inicial={{ total: redondearCentavos(total) }}
        etiquetaConfirmar="Guardar en cuotas"
        alternativa={{ etiqueta: "Fue en un pago", onClick: () => persistirGasto() }}
        onConfirmar={(datos) => persistirGasto(datos)}
      />

      <HistorialPreciosDialog
        itemCatalogoId={historialItem?.id ?? null}
        nombreItem={historialItem?.nombre ?? ""}
        open={historialItem !== null}
        onOpenChange={(open) => {
          if (!open) setHistorialItem(null);
        }}
        permitirMarcar={false}
      />
    </div>
  );

  const encabezado = entranteInicial ? (
    <EncabezadoEntrante entrante={entranteInicial} />
  ) : revision ? (
    <EncabezadoRevision revision={revision} />
  ) : null;

  if (!encabezado) return contenido;
  return (
    <div className="flex flex-col gap-5">
      {encabezado}
      {contenido}
    </div>
  );
}
