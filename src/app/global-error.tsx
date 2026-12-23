"use client";

import { Button } from "@/components/ui/button";
import { DetalleDeError, PantallaAviso } from "@/components/pantalla-aviso";
import { CLASES_HTML } from "./fuentes";
import "./globals.css";

/**
 * Reemplaza al layout raíz cuando es él el que falla, por ejemplo porque no
 * pudo leer la base. No ofrece ir al inicio: usa el mismo layout y fallaría igual.
 */
export default function ErrorGlobal({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <html lang="es" className={CLASES_HTML}>
      <body className="min-h-full">
        <title>AccountAnt</title>
        <main>
          <PantallaAviso
            titulo="La app no pudo cargar"
            detalle={
              <>
                <p className="text-sm text-muted-foreground">
                  Falló algo que usan todas las pantallas; lo más probable es
                  que no se haya podido leer la base. Si sigue al reintentar,
                  reiniciá el servicio.
                </p>
                <DetalleDeError error={error} />
              </>
            }
          >
            <Button onClick={() => retry()}>Reintentar</Button>
          </PantallaAviso>
        </main>
      </body>
    </html>
  );
}
