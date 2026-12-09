"use client";

import { desenvolver, mensajeDe } from "@/lib/resultado";
import { useMemo, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { Combine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { combinarGastos, marcarGastosRevisados } from "@/app/actions/gastos";
import { GastosCombinablesDialog } from "@/components/gastos-combinables-dialog";
import {
  BarraFiltrosGastos,
  filtrarGastos,
  filtrosDesdeURL,
  type FiltrosGastos,
} from "@/components/filtros-gastos";
import { TablaGastos } from "@/components/tabla-gastos";
import { PiePaginacion, usePaginacion } from "@/components/paginacion";
import { agruparGastosCombinables } from "@/lib/duplicados";
import type { GastoResumen } from "@/lib/gastos-server";

/**
 * /gastos. Los filtros se leen de la URL una sola vez, al montar, y nunca se
 * escriben de vuelta: sincronizar al revés sería una entrada en el historial
 * por cada tecla del buscador.
 */
export function GastosView({
  gastos,
  categorias,
  emisores,
  combinablesDescartados,
}: {
  gastos: GastoResumen[];
  categorias: { id: number; nombre: string }[];
  emisores: { id: number; nombre: string }[];
  combinablesDescartados: string[];
}) {
  const params = useSearchParams();
  const [filtros, setFiltros] = useState<FiltrosGastos>(() =>
    filtrosDesdeURL(params)
  );
  const [porPagina, setPorPagina] = useState<number>(10);
  const [modoCombinar, setModoCombinar] = useState(false);
  const [seleccionados, setSeleccionados] = useState<number[]>([]);
  const [combinando, startCombinar] = useTransition();
  const [errorCombinar, setErrorCombinar] = useState<string | null>(null);
  const [errorRevisados, setErrorRevisados] = useState<string | null>(null);
  const [soloSinRevisar, setSoloSinRevisar] = useState(
    () => params.get("automaticos") !== null
  );
  const [marcandoRevisados, startMarcarRevisados] = useTransition();
  const cantidadSinRevisar = gastos.filter((g) => g.sinRevisar).length;
  const filtraSinRevisar = soloSinRevisar && cantidadSinRevisar > 0;
  const [combinablesOpen, setCombinablesOpen] = useState(
    () => params.get("combinables") !== null
  );

  const gruposCombinables = useMemo(() => {
    const porId = new Map(gastos.map((g) => [g.id, g]));
    return agruparGastosCombinables(
      gastos.map((g) => ({ ...g, enCuotas: !!g.enCuotas || !!g.cuotaDe })),
      new Set(combinablesDescartados)
    ).map(
      (ids) => ids.map((id) => porId.get(id)!)
    );
  }, [gastos, combinablesDescartados]);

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
    setSeleccionados((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  }

  const gastosSeleccionados = gastos.filter((g) => seleccionados.includes(g.id));
  const primerSeleccionado = gastosSeleccionados[0];
  const combinacionValida =
    gastosSeleccionados.length >= 2 &&
    gastosSeleccionados.every(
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
        desenvolver(await combinarGastos(seleccionados));
        setSeleccionados([]);
        setModoCombinar(false);
      } catch (e) {
        setErrorCombinar(
          mensajeDe(e, "No se pudieron combinar los gastos")
        );
      }
    });
  }

  const gastosFiltrados = useMemo(
    () =>
      filtraSinRevisar
        ? gastos.filter((g) => g.sinRevisar)
        : filtrarGastos(gastos, filtros, new Date()),
    [gastos, filtros, filtraSinRevisar]
  );
  const paginacion = usePaginacion(gastosFiltrados, porPagina);

  function aplicarFiltros(cambios: Partial<FiltrosGastos>) {
    setFiltros((prev) => ({ ...prev, ...cambios }));
    paginacion.alPrincipio();
  }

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
              onClick={() => {
                setSoloSinRevisar((v) => !v);
                paginacion.alPrincipio();
              }}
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
                  setSoloSinRevisar(false);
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

      {gastosFiltrados.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          {gastos.length === 0
            ? "Todavía no cargaste ningún gasto."
            : "Ningún gasto coincide con los filtros."}
        </Card>
      ) : (
        <>
          <TablaGastos
            gastos={paginacion.paginaDatos}
            campoFecha={filtros.campoFecha}
            combinar={{
              activo: modoCombinar,
              seleccionados,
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
            onCambiarPorPagina={setPorPagina}
            opciones={[10, 25, 50, 100]}
            className="px-1 text-sm"
          />
        </>
      )}
    </>
  );
}
