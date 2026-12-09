import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { aISO, formatearFechaCorta, formatearMonto } from "@/lib/formato";
import type { BorradorEstadoCuenta } from "@/app/actions/estado-cuenta";
import type { ConflictoConBandeja } from "@/lib/cotejo-estado-cuenta-server";

type Acciones = {
  retomando: boolean;
  onRetomar: () => void;
  onDescartar: () => void;
};

/**
 * La importación chocó con comprobantes de la bandeja: se listan, y los
 * movimientos ya quedaron guardados como borrador para retomar sin volver a
 * subir el PDF.
 */
export function PausaPorBandeja({
  conflictos,
  retomando,
  onRetomar,
  onDescartar,
}: { conflictos: ConflictoConBandeja[] } & Acciones) {
  return (
    <Card className="gap-3 border-amber-500/20 bg-amber-500/5 px-5 py-4.5">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <AlertTriangle className="h-4 w-4 text-amber-500" />
        La importación quedó en pausa
      </div>
      <p className="text-[12.5px] text-muted-foreground">
        {conflictos.length === 1
          ? "Hay un comprobante sin confirmar en la bandeja que podría ser uno de estos movimientos."
          : `Hay ${conflictos.length} comprobantes sin confirmar en la bandeja que podrían ser movimientos de este estado de cuenta.`}{" "}
        Importar ahora los dejaría duplicados. Confirmalos o descartalos y
        después retomá: el estado de cuenta quedó guardado como borrador, no
        hace falta volver a subir el PDF.
      </p>
      <ul className="flex flex-col divide-y divide-amber-500/15 rounded-lg border border-amber-500/15 bg-card">
        {conflictos.map((c) => (
          <li
            key={c.entranteId}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-2.5"
          >
            <div className="min-w-0">
              <div className="text-[13px] font-medium">
                {c.comercio ?? "Comercio sin identificar"}
                {c.total !== null &&
                  ` · ${formatearMonto(c.total, { decimales: 2 })}`}
              </div>
              <div className="text-[11.5px] text-muted-foreground">
                {c.fecha ? formatearFechaCorta(c.fecha) : "sin fecha legible"}
                {c.movimientos.length > 0
                  ? ` · coincide con ${c.movimientos.join(", ")}`
                  : " · le faltan datos para descartarlo y cae dentro del período"}
              </div>
            </div>
            <Link
              href={c.revisable ? `/gastos/nuevo?entrante=${c.entranteId}` : "/bandeja"}
              className="text-[12.5px] font-medium text-primary hover:underline"
            >
              {c.revisable ? "Revisar y guardar" : "Ver en la bandeja"}
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onRetomar} disabled={retomando}>
          {retomando ? "Cruzando..." : "Ya los resolví: retomar"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDescartar} disabled={retomando}>
          Descartar el borrador
        </Button>
      </div>
    </Card>
  );
}

/** Un borrador pausado de antes, al volver a entrar a la página. */
export function AvisoBorrador({
  borrador,
  retomando,
  onRetomar,
  onDescartar,
}: { borrador: BorradorEstadoCuenta } & Acciones) {
  return (
    <Card className="flex-row flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div>
        <div className="text-sm font-semibold">
          Hay un estado de cuenta en borrador
        </div>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">
          {borrador.movimientos}{" "}
          {borrador.movimientos === 1 ? "movimiento" : "movimientos"}, subido el{" "}
          {formatearFechaCorta(aISO(new Date(borrador.creadoEn)))}. Quedó en
          pausa porque coincidía con comprobantes de la bandeja.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onRetomar} disabled={retomando}>
          {retomando ? "Cruzando..." : "Retomar"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDescartar} disabled={retomando}>
          Descartar
        </Button>
      </div>
    </Card>
  );
}
