"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileUp, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EsperandoIA, BloqueoIA } from "@/components/esperando-ia";
import { LIMITE_SUBIDA_BYTES, formatearTamano } from "@/lib/subidas";

/**
 * La tarjeta de /estado-cuenta donde se sube el PDF, con la opción de leerlo
 * con IA. Sólo elige el archivo: leerlo y mostrar el resultado
 * es de la vista. Con `compacta` (mientras se revisa uno) queda en un
 * renglón, para que la revisión empiece arriba de todo.
 */
export function SubidaEstadoCuenta({
  hayApiKeyIA,
  analizando,
  onArchivo,
  error,
  aviso,
  resultado,
  compacta = false,
}: {
  compacta?: boolean;
  hayApiKeyIA: boolean;
  analizando: boolean;
  onArchivo: (archivo: File, conIA: boolean) => void;
  error: string | null;
  aviso: string | null;
  resultado: string | null;
}) {
  const [usarIA, setUsarIA] = useState(false);
  const iaHabilitada = usarIA && hayApiKeyIA;
  const inputRef = useRef<HTMLInputElement | null>(null);

  const entrada = (
    <input
      ref={inputRef}
      type="file"
      accept="application/pdf"
      className="hidden"
      onChange={(e) => {
        const archivo = e.target.files?.[0];
        e.target.value = "";
        if (archivo) onArchivo(archivo, iaHabilitada);
      }}
    />
  );
  const mensajes = (
    <>
      {error && <p className="mt-2.5 text-xs text-destructive">{error}</p>}
      {aviso && <p className="mt-2.5 text-xs text-muted-foreground">{aviso}</p>}
      {resultado && (
        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-primary">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {resultado}
        </p>
      )}
    </>
  );

  if (compacta) {
    return (
      <Card className="relative gap-0 px-5 py-3">
        {analizando && <BloqueoIA texto="Analizando…" />}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12.5px] text-muted-foreground">
            Revisando un estado de cuenta. ¿Era otro archivo?
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => inputRef.current?.click()}
            disabled={analizando}
          >
            <FileUp className="h-3.5 w-3.5" />
            Subir otro PDF
          </Button>
        </div>
        {entrada}
        {mensajes}
      </Card>
    );
  }

  return (
    <Card className="relative px-5 py-4.5">
      {analizando && <BloqueoIA texto="Analizando con IA…" />}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="text-sm font-semibold">
          Estado de cuenta de la tarjeta
        </span>
        {hayApiKeyIA ? (
          <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted-foreground">
            <input
              type="checkbox"
              checked={usarIA}
              onChange={(e) => setUsarIA(e.target.checked)}
              disabled={analizando}
              className="h-3.5 w-3.5 accent-primary"
            />
            <Sparkles className="h-3.5 w-3.5" />
            Analizar con IA
          </label>
        ) : (
          <span
            className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground/60"
            title="Requiere una API key de IA configurada en Ajustes"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Analizar con IA ·{" "}
            <Link href="/ajustes" className="font-medium text-primary hover:underline">
              configurar
            </Link>
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={analizando}
        className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-input bg-muted/40 px-3 py-7 text-center hover:bg-muted/60 disabled:opacity-60"
      >
        <FileUp className="h-6 w-6 text-muted-foreground" />
        <div className="text-[13px] font-medium text-muted-foreground">
          {analizando ? (
            <EsperandoIA texto="Analizando..." />
          ) : (
            "Subir el PDF del estado de cuenta"
          )}
        </div>
        <div className="text-[11px] text-muted-foreground/70">
          Imprimí solo el detalle, sin tus datos personales · máx.{" "}
          {formatearTamano(LIMITE_SUBIDA_BYTES)}
        </div>
      </button>
      {entrada}
      {iaHabilitada && (
        <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            El texto del PDF se manda a tu proveedor de IA, con el número de
            tarjeta, el mail y la cédula ocultos antes de salir.
          </p>
        </div>
      )}
      {mensajes}
    </Card>
  );
}
