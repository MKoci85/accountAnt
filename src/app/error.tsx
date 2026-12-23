"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { DetalleDeError, PantallaAviso } from "@/components/pantalla-aviso";

export default function ErrorDePagina({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <PantallaAviso
      titulo="No se pudo mostrar esta página"
      detalle={
        <>
          <p className="text-sm text-muted-foreground">
            Algo falló al cargarla. Si estabas guardando algo, fijate si quedó
            antes de volver a hacerlo.
          </p>
          <DetalleDeError error={error} />
        </>
      }
    >
      <Button onClick={() => retry()}>Reintentar</Button>
      <Button
        variant="outline"
        nativeButton={false}
        render={<Link href="/">Ir al inicio</Link>}
      />
    </PantallaAviso>
  );
}
