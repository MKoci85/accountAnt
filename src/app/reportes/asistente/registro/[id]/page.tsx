import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui/card";
import { PageContainer } from "@/components/page-container";
import {
  duracion,
  MigasRegistro,
  ResultadoTurno,
  tokens,
} from "@/components/registro-chat";
import { obtenerTurnoRegistro, type MensajeEnviadoLeido } from "@/lib/registro-chat-server";
import { formatearDiaHora } from "@/lib/formato";
import { estimarTokensMensaje, PROMPT_SISTEMA_CHAT } from "@/lib/chat-ia";
import { DECLARACIONES_HERRAMIENTAS } from "@/lib/chat-herramientas";
import type { PasoRegistroChat } from "@/db/tipos";

const LARGO_VISIBLE = 400;

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Turno del asistente" };

export default async function TurnoRegistroPage({
  params,
}: PageProps<"/reportes/asistente/registro/[id]">) {
  const { id } = await params;
  const turno = Number.isInteger(Number(id)) ? obtenerTurnoRegistro(Number(id)) : null;
  if (!turno) notFound();

  return (
    <PageContainer maxWidth="6xl">
      <MigasRegistro turnoId={turno.id} />

      <Card className="gap-2 px-5 py-4 text-[12.5px]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <ResultadoTurno resultado={turno.resultado} />
          <span>{formatearDiaHora(new Date(turno.inicio))}</span>
          <Link
            href={`/reportes/asistente/${turno.conversacionId}`}
            className="hover:text-foreground"
          >
            {turno.conversacionTitulo}
          </Link>
          <span>
            {turno.modeloRespuesta && turno.modeloRespuesta !== turno.modelo
              ? `${turno.modelo} → respondió ${turno.modeloRespuesta}`
              : turno.modelo}
          </span>
          <span>
            {turno.vueltas} {turno.vueltas === 1 ? "vuelta" : "vueltas"}
          </span>
          <span>{duracion(turno.duracionMs)}</span>
          <span>{tokens(turno.tokensEntrada, turno.tokensSalida, turno.tokensEstimados)}</span>
        </div>
        <p className="whitespace-pre-wrap">
          {turno.conAdjunto && <span className="text-muted-foreground">[con reporte] </span>}
          {turno.pregunta}
        </p>
        {turno.error && <p className="text-destructive">{turno.error}</p>}
      </Card>

      <Enviado
        mensajes={turno.mensajesEnviados}
        tokensFijos={turno.tokensFijos}
      />

      <h2 className="text-sm font-semibold">Ida y vuelta</h2>
      {turno.pasos.length === 0 ? (
        <Card className="px-5 py-6 text-center text-sm text-muted-foreground">
          Este turno no llegó a llamar al modelo.
        </Card>
      ) : (
        <ol className="flex flex-col gap-3">
          {turno.pasos.map((paso) => (
            <li key={paso.id}>
              <Paso paso={paso} />
            </li>
          ))}
        </ol>
      )}
    </PageContainer>
  );
}

function Enviado({
  mensajes,
  tokensFijos,
}: {
  mensajes: MensajeEnviadoLeido[];
  tokensFijos: number | null;
}) {
  if (mensajes.length === 0) {
    return (
      <Card className="px-5 py-4 text-[12.5px] text-muted-foreground">
        Este turno es anterior a que se registrara lo que se manda al modelo.
      </Card>
    );
  }
  const tokensMensajes = mensajes.reduce((acc, m) => acc + m.tokensEstimados, 0);
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">Lo que se manda en cada vuelta</h2>
      <p className="text-xs text-muted-foreground">
        Cada llamada al modelo lleva todo esto, más lo que se agregó en las vueltas anteriores
        del turno: lo que pidió el modelo y lo que le devolvieron las herramientas.
      </p>
      <Card className="gap-0 divide-y divide-border px-0 py-0 text-[12.5px]">
        <div className="flex flex-col gap-1 px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Fijo</span>
            <span>
              prompt del sistema y {DECLARACIONES_HERRAMIENTAS.length} herramientas
            </span>
            <span>{tokensFijos === null ? "–" : `~${tokensFijos.toLocaleString("es-UY")} tokens`}</span>
          </div>
          <details>
            <summary className="cursor-pointer text-[11.5px] text-muted-foreground marker:text-muted-foreground">
              Prompt del sistema (el de la versión actual de la app)
            </summary>
            <p className="mt-1.5 whitespace-pre-wrap text-[11.5px]">{PROMPT_SISTEMA_CHAT}</p>
          </details>
        </div>
        {mensajes.map((m, i) => (
          <MensajeDelHistorial key={i} mensaje={m} esPregunta={i === mensajes.length - 1} />
        ))}
        <div className="px-5 py-2 text-xs text-muted-foreground">
          {mensajes.length} {mensajes.length === 1 ? "mensaje" : "mensajes"}, ~
          {tokensMensajes.toLocaleString("es-UY")} tokens; con lo fijo, ~
          {(tokensMensajes + (tokensFijos ?? 0)).toLocaleString("es-UY")} tokens en la primera vuelta.
        </div>
      </Card>
    </section>
  );
}

function MensajeDelHistorial({
  mensaje,
  esPregunta,
}: {
  mensaje: MensajeEnviadoLeido;
  esPregunta: boolean;
}) {
  const texto = mensaje.contenido;
  return (
    <div className="flex flex-col gap-1 px-5 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          {esPregunta ? "Pregunta" : mensaje.rol === "user" ? "Usuario" : "Asistente"}
        </span>
        <span>~{mensaje.tokensEstimados.toLocaleString("es-UY")} tokens</span>
        {mensaje.recortado && <span>recortado para que entre</span>}
      </div>
      {texto === null ? (
        <p className="text-muted-foreground">El mensaje ya no existe.</p>
      ) : texto.length <= LARGO_VISIBLE ? (
        <p className="whitespace-pre-wrap">{texto}</p>
      ) : (
        <details>
          <summary className="cursor-pointer whitespace-pre-wrap marker:text-muted-foreground">
            {texto.slice(0, LARGO_VISIBLE)}…{" "}
            <span className="text-[11.5px] text-muted-foreground">
              ({texto.length.toLocaleString("es-UY")} caracteres)
            </span>
          </summary>
          <pre tabIndex={0} className="mt-1.5 max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-2 text-[10.5px] leading-relaxed">
            {texto}
          </pre>
        </details>
      )}
    </div>
  );
}

function Paso({ paso }: { paso: PasoRegistroChat }) {
  const esModelo = paso.tipo === "modelo";
  return (
    <Card className="gap-2 px-5 py-3 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          {paso.orden}. {esModelo ? "Modelo" : `Herramienta ${paso.herramienta}`}
        </span>
        {esModelo && paso.modelo && <span>{paso.modelo}</span>}
        <span>{duracion(paso.duracionMs)}</span>
        {esModelo && paso.status !== null && <span>HTTP {paso.status}</span>}
        {esModelo && paso.finishReason && <span>{paso.finishReason}</span>}
        {esModelo && paso.tokensEstimados !== null && (
          <span>se mandaron ~{paso.tokensEstimados.toLocaleString("es-UY")} tokens</span>
        )}
        {esModelo && (paso.tokensEntrada !== null || paso.tokensSalida !== null) && (
          <span>el proveedor contó {tokens(paso.tokensEntrada, paso.tokensSalida)}</span>
        )}
        {!esModelo && paso.resultado && (
          <span>
            vuelve al modelo ~{estimarTokensMensaje(paso.resultado).toLocaleString("es-UY")} tokens
          </span>
        )}
      </div>
      {paso.error && <p className="text-destructive">{paso.error}</p>}
      {paso.texto && <p className="whitespace-pre-wrap">{paso.texto}</p>}
      {paso.llamadas && <Json titulo="Herramientas pedidas" json={paso.llamadas} abierto />}
      {paso.parametros && <Json titulo="Parámetros" json={paso.parametros} abierto />}
      {paso.resultado && <Json titulo="Resultado" json={paso.resultado} />}
    </Card>
  );
}

function formatearJson(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

function Json({ titulo, json, abierto }: { titulo: string; json: string; abierto?: boolean }) {
  const legible = formatearJson(json);
  return (
    <details open={abierto}>
      <summary className="cursor-pointer text-[11.5px] text-muted-foreground marker:text-muted-foreground">
        {titulo} ({json.length.toLocaleString("es-UY")} caracteres)
      </summary>
      <pre tabIndex={0} className="mt-1.5 max-h-96 overflow-auto rounded-md bg-muted/40 p-2 text-[10.5px] leading-relaxed">
        {legible}
      </pre>
    </details>
  );
}
