import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { TurnoRegistroChat } from "@/db/tipos";

export function MigasRegistro({ turnoId }: { turnoId?: number }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Link href="/reportes" className="hover:text-foreground">
        Reportes
      </Link>
      <span>/</span>
      <Link href="/reportes/asistente" className="hover:text-foreground">
        Asistente
      </Link>
      <span>/</span>
      {turnoId === undefined ? (
        <span className="font-medium text-foreground">Registro</span>
      ) : (
        <>
          <Link href="/reportes/asistente/registro" className="hover:text-foreground">
            Registro
          </Link>
          <span>/</span>
          <span className="font-medium text-foreground">Turno {turnoId}</span>
        </>
      )}
    </div>
  );
}

export function ResultadoTurno({ resultado }: { resultado: TurnoRegistroChat["resultado"] }) {
  if (resultado === "ok") return <Badge variant="secondary">ok</Badge>;
  if (resultado === "error") return <Badge variant="destructive">error</Badge>;
  return <Badge variant="outline">sin cerrar</Badge>;
}

export function duracion(ms: number | null): string {
  if (ms === null) return "–";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString("es-UY", { maximumFractionDigits: 1 })} s`;
}

/**
 * Tokens de un turno o paso: los que informó el proveedor si los hay, si no
 * la estimación de la app, marcada con "~".
 */
export function tokens(
  entrada: number | null,
  salida: number | null,
  estimados?: number,
): string {
  if (entrada !== null || salida !== null) {
    return `${(entrada ?? 0).toLocaleString("es-UY")} → ${(salida ?? 0).toLocaleString("es-UY")} tokens`;
  }
  return estimados ? `~${estimados.toLocaleString("es-UY")} tokens` : "–";
}
