import type { Metadata } from "next";
import Link from "next/link";
import { X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { PageContainer } from "@/components/page-container";
import {
  duracion,
  MigasRegistro,
  ResultadoTurno,
  tokens,
} from "@/components/registro-chat";
import { VaciarRegistroChatButton } from "@/components/vaciar-registro-chat-button";
import { listarRegistroChat } from "@/lib/registro-chat-server";
import { formatearDiaHora } from "@/lib/formato";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Registro del asistente" };

function enlace(filtros: { conversacion?: number; errores?: boolean }) {
  const params = new URLSearchParams();
  if (filtros.conversacion !== undefined) params.set("conversacion", String(filtros.conversacion));
  if (filtros.errores) params.set("errores", "1");
  const consulta = params.toString();
  return `/reportes/asistente/registro${consulta ? `?${consulta}` : ""}`;
}

export default async function RegistroChatPage({
  searchParams,
}: PageProps<"/reportes/asistente/registro">) {
  const params = await searchParams;
  const primero = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const idConversacion = Number(primero(params.conversacion));
  const conversacion = Number.isInteger(idConversacion) && idConversacion > 0 ? idConversacion : undefined;
  const soloErrores = primero(params.errores) === "1";

  const { turnos, total } = listarRegistroChat({ conversacionId: conversacion, soloErrores });
  const tituloFiltrado =
    conversacion !== undefined ? turnos.find((t) => t.conversacionId === conversacion)?.conversacionTitulo : undefined;

  return (
    <PageContainer maxWidth="6xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <MigasRegistro />
          <p className="mt-1.5 text-sm text-muted-foreground">
            Cada pregunta al asistente, con lo que pidió el modelo, las consultas que hizo y lo que
            le devolvió la app. Los turnos que fallaron también quedan acá. Se guardan 30 días.
          </p>
        </div>
        <VaciarRegistroChatButton deshabilitado={total === 0 && !conversacion && !soloErrores} />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Link
          href={enlace({ conversacion })}
          className={cn(
            "rounded-md border px-2.5 py-1",
            !soloErrores ? "border-primary/40 bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          Todos
        </Link>
        <Link
          href={enlace({ conversacion, errores: true })}
          className={cn(
            "rounded-md border px-2.5 py-1",
            soloErrores ? "border-primary/40 bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          Sólo errores
        </Link>
        {conversacion !== undefined && (
          <Link
            href={enlace({ errores: soloErrores })}
            className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-muted-foreground hover:text-foreground"
          >
            Conversación: {tituloFiltrado ?? `#${conversacion}`}
            <X className="h-3 w-3" />
          </Link>
        )}
      </div>

      {turnos.length === 0 ? (
        <Card className="px-5 py-6 text-center text-sm text-muted-foreground">
          {conversacion !== undefined || soloErrores
            ? "Nada coincide con el filtro."
            : "Todavía no hay nada registrado. Cada pregunta al asistente se anota acá."}
        </Card>
      ) : (
        <Card className="gap-0 divide-y divide-border px-0 py-0">
          {turnos.map((t) => (
            <div key={t.id} className="flex flex-col gap-1 px-4 py-2.5 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <ResultadoTurno resultado={t.resultado} />
                <span>{formatearDiaHora(new Date(t.inicio))}</span>
                <Link
                  href={enlace({ conversacion: t.conversacionId, errores: soloErrores })}
                  className="max-w-[16rem] truncate hover:text-foreground"
                >
                  {t.conversacionTitulo}
                </Link>
                <span>
                  {t.modeloRespuesta && t.modeloRespuesta !== t.modelo
                    ? `${t.modelo} → respondió ${t.modeloRespuesta}`
                    : t.modelo}
                </span>
                <span>
                  {t.vueltas} {t.vueltas === 1 ? "vuelta" : "vueltas"}
                </span>
                <span>{duracion(t.duracionMs)}</span>
                <span>{tokens(t.tokensEntrada, t.tokensSalida, t.tokensEstimados)}</span>
              </div>
              <Link
                href={`/reportes/asistente/registro/${t.id}`}
                className="line-clamp-2 hover:underline"
              >
                {t.conAdjunto && <span className="text-muted-foreground">[con reporte] </span>}
                {t.pregunta}
              </Link>
              {t.error && <p className="text-destructive">{t.error}</p>}
            </div>
          ))}
        </Card>
      )}
      {total > turnos.length && (
        <p className="text-xs text-muted-foreground">
          Se muestran los {turnos.length} más recientes de {total}.
        </p>
      )}
    </PageContainer>
  );
}
