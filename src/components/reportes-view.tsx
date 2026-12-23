"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Copy, MessageSquare, Sparkles, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { exportarReporteJSON, type Reporte } from "@/app/actions/reportes";
import { FiltroDropdown, FiltroMultiple } from "@/components/filtros-reporte";
import { SeccionesReporte } from "@/components/secciones-reporte";
import { DialogoAnalizarIA } from "@/components/dialogo-analizar-ia";
import type { IADisponible } from "@/app/actions/configuracion";
import {
  consultaReporteAURL,
  consultaReporteDesdeURL,
  periodoDeConsulta,
  RANGOS_REPORTE,
  type ConsultaReporte,
} from "@/lib/filtros-reporte";
import type { Categoria, Emisor, FiltrosReporte } from "@/db/tipos";

/** Una fecha escrita a mano espera a que se deje de tipear. */
const DEMORA_TIPEO_MS = 350;

/**
 * /reportes. Los filtros viven en la URL: la página la lee, calcula el reporte y
 * lo manda junto con los `filtros` con los que lo calculó, que son los que usan
 * los enlaces, el JSON y el asistente. También se guardan acá, para que los
 * controles respondan sin esperar al servidor; se escriben con `replace` y, si la
 * URL cambia por otro lado (el link "Reportes" del menú), se vuelven a leer.
 */
export function ReportesView({
  reporte,
  filtros,
  categorias,
  emisores,
  ia,
  hoy,
}: {
  reporte: Reporte;
  filtros: FiltrosReporte;
  categorias: Categoria[];
  emisores: Emisor[];
  ia: IADisponible | null;
  /** Fecha ISO de hoy según el servidor, contra la que se resuelven los rangos. */
  hoy: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [consulta, setConsulta] = useState(() =>
    consultaReporteDesdeURL(params, categorias, emisores)
  );
  const [urlVista, setUrlVista] = useState(() => params.toString());
  const [urlEscrita, setUrlEscrita] = useState(urlVista);
  const urlActual = params.toString();
  if (urlActual !== urlVista) {
    setUrlVista(urlActual);
    if (urlActual !== urlEscrita) {
      setConsulta(consultaReporteDesdeURL(params, categorias, emisores));
      setUrlEscrita(urlActual);
    }
  }
  const periodo = periodoDeConsulta(consulta, hoy);

  const [cargando, startNavegar] = useTransition();
  const demora = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(demora.current), []);

  function aplicar(cambios: Partial<ConsultaReporte>, demorar = false) {
    const nueva = { ...consulta, ...cambios };
    const url = consultaReporteAURL(nueva).toString();
    setConsulta(nueva);
    setUrlEscrita(url);
    clearTimeout(demora.current);
    const ir = () =>
      startNavegar(() =>
        router.replace(url ? `/reportes?${url}` : "/reportes", { scroll: false })
      );
    if (demorar) demora.current = setTimeout(ir, DEMORA_TIPEO_MS);
    else ir();
  }

  function cambiarFecha(cambio: Partial<ConsultaReporte["periodo"]>) {
    aplicar({ rango: "personalizado", periodo: { ...periodo, ...cambio } }, true);
  }

  const [copiado, setCopiado] = useState(false);
  const [analizando, setAnalizando] = useState(false);

  async function copiarJSON() {
    const json = await exportarReporteJSON(filtros);
    await navigator.clipboard.writeText(json);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  const sinDatos = reporte.resumen.cantidadLineas === 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          <FiltroDropdown
            etiqueta="Período"
            valor={consulta.rango === "personalizado" ? "Personalizado" : consulta.rango}
            opciones={RANGOS_REPORTE.map((r) => ({ valor: r.key, label: r.label }))}
            onCambio={(valor) => {
              const rango = RANGOS_REPORTE.find((r) => r.key === valor)?.key;
              if (rango) aplicar({ rango });
            }}
          />
          <FiltroMultiple
            etiqueta="Categorías"
            etiquetaVacio="Todas"
            seleccionados={consulta.categoriaIds}
            opciones={categorias.map((c) => ({ id: c.id, nombre: c.nombre }))}
            onCambio={(categoriaIds) => aplicar({ categoriaIds })}
          />
          <FiltroMultiple
            etiqueta="Comercios"
            etiquetaVacio="Todos"
            seleccionados={consulta.emisorIds}
            opciones={emisores.map((e) => ({ id: e.id, nombre: e.nombre }))}
            onCambio={(emisorIds) => aplicar({ emisorIds })}
          />
          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              aria-label="Desde"
              value={periodo.desde}
              max={periodo.hasta || undefined}
              onChange={(e) => cambiarFecha({ desde: e.target.value })}
              className="h-8 w-[9.5rem] text-[13px]"
            />
            <span className="text-[12.5px] text-muted-foreground">a</span>
            <Input
              type="date"
              aria-label="Hasta"
              value={periodo.hasta}
              min={periodo.desde || undefined}
              onChange={(e) => cambiarFecha({ hasta: e.target.value })}
              className="h-8 w-[9.5rem] text-[13px]"
            />
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={copiarJSON}
            disabled={sinDatos}
          >
            {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copiado ? "Copiado" : "Copiar JSON para IA"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => setAnalizando(true)}
            disabled={sinDatos || ia === null}
            title={
              ia === null
                ? "No hay ninguna API key configurada. Cargá una en Ajustes."
                : "Mandar este reporte al asistente"
            }
          >
            <Sparkles className="h-4 w-4" />
            Analizar con IA
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            nativeButton={false}
            render={
              <Link href="/reportes/asistente">
                <MessageSquare className="h-4 w-4" />
                Asistente
              </Link>
            }
          />
        </div>
      </div>

      {analizando && (
        <DialogoAnalizarIA
          open
          onOpenChange={setAnalizando}
          filtros={filtros}
          ia={ia}
        />
      )}

      {sinDatos ? (
        <Card>
          <CardContent className="px-5 py-12 text-center text-sm text-muted-foreground">
            No hay gastos cargados en este período.
          </CardContent>
        </Card>
      ) : (
        <div className={cargando ? "flex flex-col gap-5 opacity-60" : "flex flex-col gap-5"}>
          <SeccionesReporte reporte={reporte} filtros={filtros} />

          <p className="flex items-center gap-2 px-1 text-[12.5px] text-muted-foreground">
            <TrendingDown className="h-3.5 w-3.5" />
            Copiá el JSON y pegalo en un chat con una IA para que te arme un plan de
            ahorro con estos datos.
          </p>
        </div>
      )}
    </div>
  );
}
