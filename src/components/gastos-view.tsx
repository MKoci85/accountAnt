"use client";

import { desenvolver, mensajeDe } from "@/lib/resultado";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Combine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { combinarGastos, marcarGastosRevisados } from "@/app/actions/gastos";
import { GastosCombinablesDialog } from "@/components/gastos-combinables-dialog";
import { BarraFiltrosGastos } from "@/components/filtros-gastos";
import { TablaGastos } from "@/components/tabla-gastos";
import { PiePaginacion } from "@/components/paginacion";
import {
  OPCIONES_POR_PAGINA,
  consultaAURL,
  consultaDesdeURL,
  type ConsultaGastos,
  type FiltrosGastos,
} from "@/lib/filtros-gastos";
import type { listarGastos } from "@/app/actions/gastos";
import type { GastoResumen } from "@/lib/gastos-server";

/** Lo que se tipea (búsqueda, fechas a mano) espera a que se deje de tipear. */
const DEMORA_TIPEO_MS = 350;

/**
 * /gastos. Filtra y pagina en el servidor: la consulta vive en la URL, la
 * página la lee y manda sólo los gastos que se ven. Los filtros también se
 * guardan acá, para que el buscador responda al tipear sin esperar al
 * servidor; se escriben en la URL con `replace`, así que no dejan una entrada
 * en el historial por tecla. Si la URL cambia por otro lado (el link "Gastos"
 * del menú), los filtros se vuelven a leer de ella.
 */
export function GastosView({
  listado,
  categorias,
  emisores,
  hoy,
}: {
  listado: Awaited<ReturnType<typeof listarGastos>>;
  categorias: { id: number; nombre: string }[];
  emisores: { id: number; nombre: string }[];
  /** Fecha ISO de hoy según el servidor, para los encabezados "Hoy" y "Ayer". */
  hoy: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [filtros, setFiltros] = useState<FiltrosGastos>(
    () => consultaDesdeURL(params).filtros
  );
  const [soloSinRevisar, setSoloSinRevisar] = useState(
    () => consultaDesdeURL(params).soloSinRevisar
  );
  const [urlVista, setUrlVista] = useState(() => params.toString());
  const [urlEscrita, setUrlEscrita] = useState(urlVista);
  const urlActual = params.toString();
  if (urlActual !== urlVista) {
    setUrlVista(urlActual);
    if (urlActual !== urlEscrita) {
      const consulta = consultaDesdeURL(params);
      setFiltros(consulta.filtros);
      setSoloSinRevisar(consulta.soloSinRevisar);
      setUrlEscrita(urlActual);
    }
  }
  const porPagina = consultaDesdeURL(params).porPagina;

  const [cargando, startNavegar] = useTransition();
  const demora = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(demora.current), []);

  function navegar(consulta: ConsultaGastos, demorar = false) {
    const url = consultaAURL(consulta).toString();
    setUrlEscrita(url);
    clearTimeout(demora.current);
    const ir = () =>
      startNavegar(() =>
        router.replace(url ? `/gastos?${url}` : "/gastos", { scroll: false })
      );
    if (demorar) demora.current = setTimeout(ir, DEMORA_TIPEO_MS);
    else ir();
  }

  const [modoCombinar, setModoCombinar] = useState(false);
  const [seleccionados, setSeleccionados] = useState<GastoResumen[]>([]);
  const [combinando, startCombinar] = useTransition();
  const [errorCombinar, setErrorCombinar] = useState<string | null>(null);
  const [errorRevisados, setErrorRevisados] = useState<string | null>(null);
  const [marcandoRevisados, startMarcarRevisados] = useTransition();
  const cantidadSinRevisar = listado.sinRevisar;
  const filtraSinRevisar = soloSinRevisar && cantidadSinRevisar > 0;
  const [combinablesOpen, setCombinablesOpen] = useState(
    () => params.get("combinables") !== null
  );
  const gruposCombinables = listado.gruposCombinables;

  function activarModoCombinar() {
    setErrorCombinar(null);
    setSeleccionados([]);
    setModoCombinar(true);
  }

  function cancelarModoCombinar() {
    setErrorCombinar(null);
    setSeleccionados([]);
    setModoCombinar(false);
  }

  function alternarSeleccion(id: number) {
    setErrorCombinar(null);
    setSeleccionados((prev) => {
      if (prev.some((g) => g.id === id)) return prev.filter((g) => g.id !== id);
      const gasto = listado.gastos.find((g) => g.id === id);
      return gasto ? [...prev, gasto] : prev;
    });
  }

  const primerSeleccionado = seleccionados[0];
  const combinacionValida =
    seleccionados.length >= 2 &&
    seleccionados.every(
      (g) =>
        g.emisorId === primerSeleccionado.emisorId &&
        g.fecha === primerSeleccionado.fecha
    );

  function esSeleccionable(g: GastoResumen) {
    if (!primerSeleccionado) return true;
    return (
      g.emisorId === primerSeleccionado.emisorId &&
      g.fecha === primerSeleccionado.fecha
    );
  }

  function handleCombinar() {
    if (!modoCombinar) {
      activarModoCombinar();
      return;
    }
    if (!combinacionValida) return;
    setErrorCombinar(null);
    startCombinar(async () => {
      try {
        desenvolver(await combinarGastos(seleccionados.map((g) => g.id)));
        setSeleccionados([]);
        setModoCombinar(false);
      } catch (e) {
        setErrorCombinar(
          mensajeDe(e, "No se pudieron combinar los gastos")
        );
      }
    });
  }

  function aplicarFiltros(cambios: Partial<FiltrosGastos>) {
    const nuevos = { ...filtros, ...cambios };
    setFiltros(nuevos);
    navegar(
      { filtros: nuevos, soloSinRevisar, pagina: 1, porPagina },
      "busqueda" in cambios || "periodo" in cambios
    );
  }

  function verSoloSinRevisar(valor: boolean) {
    setSoloSinRevisar(valor);
    navegar({ filtros, soloSinRevisar: valor, pagina: 1, porPagina });
  }

  const paginacion = {
    total: listado.total,
    paginaActual: listado.pagina,
    totalPaginas: listado.totalPaginas,
    paginaDatos: listado.gastos,
    setPagina: (pagina: number) =>
      navegar({ filtros, soloSinRevisar, pagina, porPagina }),
  };

  return (
    <>
      {cantidadSinRevisar > 0 && (
        <Card className="flex-row flex-wrap items-center justify-between gap-3 border-amber-500/20 bg-amber-500/5 px-5 py-3.5">
          <div>
            <div className="text-sm font-semibold">
              {cantidadSinRevisar === 1
                ? "1 gasto se guardó solo"
                : `${cantidadSinRevisar} gastos se guardaron solos`}
            </div>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">
              Vinieron de un comprobante con todo reconocido. Ya cuentan como
              gastos; revisalos por si alguno era hormiga. Editar y guardar uno
              lo da por revisado.
            </p>
            {errorRevisados && (
              <p className="mt-1 text-[12.5px] text-destructive">{errorRevisados}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => verSoloSinRevisar(!filtraSinRevisar)}
            >
              {filtraSinRevisar ? "Ver todos los gastos" : "Ver sólo esos"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={marcandoRevisados}
              onClick={() =>
                startMarcarRevisados(async () => {
                  setErrorRevisados(null);
                  try {
                    desenvolver(await marcarGastosRevisados());
                  } catch (e) {
                    setErrorRevisados(mensajeDe(e, "No se pudieron marcar como revisados"));
                    return;
                  }
                  if (soloSinRevisar) verSoloSinRevisar(false);
                })
              }
            >
              Marcar como revisados
            </Button>
          </div>
        </Card>
      )}

      <BarraFiltrosGastos
        filtros={filtros}
        onCambiar={aplicarFiltros}
        categorias={categorias}
        emisores={emisores}
      />

      {gruposCombinables.length > 0 && !modoCombinar && (
        <Card className="flex-row flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2 text-sm">
            <Combine className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              {gruposCombinables.length === 1
                ? "Hay 1 grupo de gastos del mismo comercio y fecha que se podría combinar."
                : `Hay ${gruposCombinables.length} grupos de gastos del mismo comercio y fecha que se podrían combinar.`}
            </span>
          </div>
          <Button variant="outline" size="sm" onClick={() => setCombinablesOpen(true)}>
            Revisar
          </Button>
        </Card>
      )}

      <GastosCombinablesDialog
        open={combinablesOpen}
        onOpenChange={setCombinablesOpen}
        grupos={gruposCombinables}
      />

      {modoCombinar && (
        <Card className="flex-row flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="text-sm">
            {seleccionados.length === 0 && (
              <span className="text-muted-foreground">
                Elegí dos o más gastos del mismo comercio y fecha para combinarlos.
              </span>
            )}
            {seleccionados.length === 1 && (
              <span className="text-muted-foreground">
                Elegí otro gasto del mismo comercio y fecha para combinar.
              </span>
            )}
            {seleccionados.length >= 2 && (
              <span className="font-medium">{seleccionados.length} seleccionados</span>
            )}
            {errorCombinar && (
              <span className="ml-2 text-destructive">{errorCombinar}</span>
            )}
          </div>
          <Button variant="outline" size="sm" onClick={cancelarModoCombinar}>
            Cancelar
          </Button>
        </Card>
      )}

      <div
        className={`flex flex-col gap-6 transition-opacity ${cargando ? "opacity-60" : ""}`}
        aria-busy={cargando}
      >
        {listado.gastos.length === 0 ? (
          <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
            {listado.registrados === 0
              ? "Todavía no cargaste ningún gasto."
              : "Ningún gasto coincide con los filtros."}
          </Card>
        ) : (
          <>
            <TablaGastos
              gastos={listado.gastos}
              campoFecha={filtros.campoFecha}
              hoy={hoy}
              combinar={{
                activo: modoCombinar,
                seleccionados: seleccionados.map((g) => g.id),
                esSeleccionable,
                alternar: alternarSeleccion,
                valido: combinacionValida,
                guardando: combinando,
                onBoton: handleCombinar,
              }}
            />

            <PiePaginacion
              paginacion={paginacion}
              porPagina={porPagina}
              onCambiarPorPagina={(n) =>
                navegar({ filtros, soloSinRevisar, pagina: 1, porPagina: n })
              }
              opciones={OPCIONES_POR_PAGINA}
              className="px-1 text-sm"
            />
          </>
        )}
      </div>
    </>
  );
}
