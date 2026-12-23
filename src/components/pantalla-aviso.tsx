import type { ReactNode } from "react";
import { PageContainer } from "@/components/page-container";

/** Lo que se ve en lugar de una página que no se pudo mostrar. */
export function PantallaAviso({
  titulo,
  detalle,
  children,
}: {
  titulo: string;
  detalle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PageContainer maxWidth="3xl">
      <div className="flex flex-col gap-2 pt-10">
        <h1 className="text-xl font-semibold tracking-tight">{titulo}</h1>
        {detalle}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </PageContainer>
  );
}

/**
 * Cómo encontrar la causa. Un error del servidor llega sin su mensaje y con un
 * `digest`, que es el que queda en el log; uno del navegador trae el mensaje.
 */
export function DetalleDeError({ error }: { error: unknown }) {
  const digest =
    error instanceof Error && "digest" in error ? String(error.digest) : null;
  const mensaje = error instanceof Error ? error.message : String(error);
  return (
    <p className="text-[12.5px] text-muted-foreground">
      {digest ? (
        <>
          El detalle está en el log del servicio, con el código{" "}
          <code className="font-mono text-foreground">{digest}</code>.
        </>
      ) : (
        <>
          Detalle: <span className="break-words">{mensaje}</span>
        </>
      )}
    </p>
  );
}
