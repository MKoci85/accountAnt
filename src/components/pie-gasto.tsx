import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  destinoSiguiente,
  type RevisionImportacion,
} from "@/components/encabezados-gasto";
import { formatearCantidadConUnidad } from "@/lib/precios-referencia";
import { formatearMonto, redondearCentavos } from "@/lib/formato";
import type { LineaConvertida } from "@/lib/lineas-gasto";

/**
 * Las líneas que se cargaron con cantidad o unidad pero son de una categoría
 * de servicio: se listan porque la conversión recién llega a la base cuando el
 * usuario guarda.
 */
export function AvisoLineasConvertidas({
  convertidas,
}: {
  convertidas: LineaConvertida[];
}) {
  if (convertidas.length === 0) return null;
  return (
    <div className="rounded-lg border border-dashed px-4 py-3 text-[12.5px] text-muted-foreground">
      <p className="font-medium text-foreground">
        {convertidas.length === 1
          ? "Una línea pasó a ser un servicio"
          : `${convertidas.length} líneas pasaron a ser servicios`}
      </p>
      <p className="mt-1">
        Su categoría está marcada como servicio, así que ya no llevan cantidad
        ni unidad: se muestran como un importe único, con el mismo monto de
        antes. Se guarda así cuando confirmes el gasto.
      </p>
      <ul className="mt-1.5 space-y-0.5">
        {convertidas.map((c) => (
          <li key={`${c.nombre}-${c.importe}`}>
            {c.nombre || "Sin detalle"}:{" "}
            {formatearCantidadConUnidad(c.cantidad, c.unidad)} ×{" "}
            {formatearMonto(c.precio)} → {formatearMonto(c.importe)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Total, cotejo contra el comprobante y botones del formulario de gasto.
 *
 * El total del comprobante se coteja, nunca se impone: borrar una línea a
 * propósito es un motivo legítimo para que no coincida, así que la diferencia
 * se muestra y guardar sigue permitido.
 */
export function PieGasto({
  total,
  totalComprobante,
  error,
  motivo,
  revision,
  gastoId,
  guardando,
  onGuardar,
  confirmarSalida,
}: {
  total: number;
  totalComprobante: number | null;
  error: string | null;
  /** Por qué todavía no se puede guardar; `null` = se puede. */
  motivo: string | null;
  revision?: RevisionImportacion;
  /** El gasto que se está editando, si no es uno nuevo. */
  gastoId?: number;
  guardando: boolean;
  onGuardar: () => void;
  confirmarSalida: (e: React.MouseEvent) => void;
}) {
  const diferencia =
    totalComprobante !== null && Math.abs(totalComprobante - total) > 1
      ? redondearCentavos(totalComprobante - total)
      : null;
  const esUltimoPaso = revision
    ? revision.paso === revision.gastoIds.length - 1
    : false;

  return (
    <>
      <div className="flex items-center justify-between px-1">
        <span className="text-sm text-muted-foreground">Total del gasto</span>
        <span className="text-xl font-semibold">{formatearMonto(total)}</span>
      </div>

      {diferencia !== null && totalComprobante !== null && (
        <p className="px-1 text-right text-[12.5px] text-muted-foreground">
          El comprobante dice{" "}
          <span className="font-medium text-foreground">
            {formatearMonto(totalComprobante)}
          </span>{" "}
          —{" "}
          {diferencia > 0
            ? `faltan ${formatearMonto(diferencia)}`
            : `hay ${formatearMonto(-diferencia)} de más`}
        </p>
      )}

      {error && <p className="px-1 text-sm text-destructive">{error}</p>}

      {motivo && (
        <p className="px-1 text-right text-[12.5px] text-muted-foreground">
          {motivo}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <Button
          variant="outline"
          nativeButton={false}
          render={
            <Link
              href={
                revision
                  ? "/estado-cuenta"
                  : gastoId !== undefined
                    ? `/gastos/${gastoId}`
                    : "/gastos"
              }
              onClick={confirmarSalida}
            />
          }
        >
          {revision ? "Salir de la revisión" : "Cancelar"}
        </Button>
        {revision && (
          <Button
            variant="outline"
            nativeButton={false}
            render={
              <Link href={destinoSiguiente(revision)} onClick={confirmarSalida} />
            }
          >
            {esUltimoPaso ? "Dejar como está" : "Saltear"}
          </Button>
        )}
        <Button
          className="gap-2"
          disabled={motivo !== null || guardando}
          onClick={onGuardar}
        >
          <Check className="h-4 w-4" />
          {guardando
            ? "Guardando..."
            : revision
              ? esUltimoPaso
                ? "Guardar y terminar"
                : "Guardar y siguiente"
              : gastoId !== undefined
                ? "Guardar cambios"
                : "Guardar gasto"}
        </Button>
      </div>
    </>
  );
}
