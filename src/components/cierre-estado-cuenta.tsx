"use client";

import { useState, useTransition } from "react";
import { CalendarClock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { desenvolver, mensajeDe } from "@/lib/resultado";
import { formatearFechaCorta, hoyISO } from "@/lib/formato";
import { fijarCierreEstadoCuenta } from "@/app/actions/estado-cuenta";
import type { ResultadoAnalisisEstadoCuenta } from "@/lib/estado-cuenta-server";

/**
 * El PDF no trae la fecha de cierre y sin ella no se puede seguir: de ella sale
 * la fecha de cada cuota, que si no caería en el mes de la compra. Se propone
 * la del último movimiento impreso (`cierreSugerido`), que suele ser un cargo
 * del cierre.
 */
export function CierreFaltante({
  estadoCuentaId,
  sugerido,
  movimientos,
  onFijado,
}: {
  estadoCuentaId: number;
  sugerido: string | null;
  movimientos: number;
  onFijado: (analisis: ResultadoAnalisisEstadoCuenta) => void;
}) {
  const [cierre, setCierre] = useState(sugerido ?? "");
  const [error, setError] = useState<string | null>(null);
  const [guardando, startGuardar] = useTransition();

  function confirmar() {
    setError(null);
    startGuardar(async () => {
      try {
        onFijado(desenvolver(await fijarCierreEstadoCuenta(estadoCuentaId, cierre)));
      } catch (e) {
        setError(mensajeDe(e, "No se pudo guardar la fecha de cierre"));
      }
    });
  }

  return (
    <Card className="gap-3 px-5 py-4.5 ring-amber-500/40">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <CalendarClock className="h-4 w-4 text-amber-500" />
        Falta la fecha de cierre
      </div>
      <p className="text-[12.5px] text-muted-foreground">
        Se leyeron {movimientos} {movimientos === 1 ? "línea" : "líneas"}, pero el PDF no
        trae la fecha de cierre del estado de cuenta. Sin ella no se puede seguir: es la
        fecha en la que se cargan las cuotas, que si no caerían en el mes de la compra.
        Buscala en el encabezado del resumen (&ldquo;Fecha de cierre&rdquo;) y, la próxima
        vez, imprimilo con el encabezado.
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          confirmar();
        }}
      >
        <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
          Fecha de cierre
          <Input
            type="date"
            value={cierre}
            max={hoyISO()}
            onChange={(e) => setCierre(e.target.value)}
            className="h-9 w-44"
            required
          />
        </label>
        <Button type="submit" disabled={!cierre || guardando}>
          {guardando ? "Guardando..." : "Confirmar y seguir"}
        </Button>
      </form>
      {sugerido && (
        <p className="text-[12px] text-muted-foreground">
          Propuesta: {formatearFechaCorta(sugerido)}, la del último movimiento impreso.
          Corregila si el resumen dice otra.
        </p>
      )}
      {error && <p className="text-[12px] text-destructive">{error}</p>}
    </Card>
  );
}
