"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Check, Copy, MessageSquare, Sparkles, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  obtenerReporte,
  exportarReporteJSON,
  type Reporte,
} from "@/app/actions/reportes";
import {
  FiltroDropdown,
  FiltroMultiple,
  etiquetaPeriodo,
  rangos,
  resolverRango,
} from "@/components/filtros-reporte";
import { SeccionesReporte } from "@/components/secciones-reporte";
import { DialogoAnalizarIA } from "@/components/dialogo-analizar-ia";
import type { ProveedorDisponibleIA } from "@/app/actions/configuracion";
import type { ProveedorIA } from "@/lib/proveedores-ia";
import { hoyISO } from "@/lib/formato";
import type { Categoria, Emisor, FiltrosReporte } from "@/db/tipos";

export function ReportesView({
  reporteInicial,
  categorias,
  emisores,
  proveedoresIA,
  proveedorActivoIA,
}: {
  reporteInicial: Reporte;
  categorias: Categoria[];
  emisores: Emisor[];
  proveedoresIA: ProveedorDisponibleIA[];
  proveedorActivoIA: ProveedorIA;
}) {
  const [periodo, setPeriodo] = useState(() => resolverRango("mes"));
  const [categoriaIds, setCategoriaIds] = useState<number[]>([]);
  const [emisorIds, setEmisorIds] = useState<number[]>([]);
  const [reporte, setReporte] = useState(reporteInicial);
  const [cargando, startCarga] = useTransition();
  const [copiado, setCopiado] = useState(false);
  const [analizando, setAnalizando] = useState(false);

  const filtros: FiltrosReporte = {
    desde: periodo.desde || "1900-01-01",
    hasta: periodo.hasta || hoyISO(),
    categoriaIds,
    emisorIds,
  };

  const claveFiltros = JSON.stringify(filtros);
  useEffect(() => {
    startCarga(async () => {
      setReporte(await obtenerReporte(JSON.parse(claveFiltros)));
    });
  }, [claveFiltros]);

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
            valor={etiquetaPeriodo(periodo)}
            opciones={rangos.map((r) => ({ valor: r.label, label: r.label }))}
            onCambio={(label) => {
              const rango = rangos.find((r) => r.label === label);
              if (rango) setPeriodo(resolverRango(rango.key));
            }}
          />
          <FiltroMultiple
            etiqueta="Categorías"
            etiquetaVacio="Todas"
            seleccionados={categoriaIds}
            opciones={categorias.map((c) => ({ id: c.id, nombre: c.nombre }))}
            onCambio={setCategoriaIds}
          />
          <FiltroMultiple
            etiqueta="Comercios"
            etiquetaVacio="Todos"
            seleccionados={emisorIds}
            opciones={emisores.map((e) => ({ id: e.id, nombre: e.nombre }))}
            onCambio={setEmisorIds}
          />
          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              value={periodo.desde}
              max={periodo.hasta || undefined}
              onChange={(e) => setPeriodo((p) => ({ ...p, desde: e.target.value }))}
              className="h-8 w-[9.5rem] text-[13px]"
            />
            <span className="text-[12.5px] text-muted-foreground">a</span>
            <Input
              type="date"
              value={periodo.hasta}
              min={periodo.desde || undefined}
              onChange={(e) => setPeriodo((p) => ({ ...p, hasta: e.target.value }))}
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
            disabled={sinDatos || proveedoresIA.length === 0}
            title={
              proveedoresIA.length === 0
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
          proveedores={proveedoresIA}
          proveedorActivo={proveedorActivoIA}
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
