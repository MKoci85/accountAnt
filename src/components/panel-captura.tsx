"use client";

import { useState } from "react";
import { ChevronDown, ScanLine } from "lucide-react";
import { EscanerComprobante } from "@/components/escaner-comprobante";
import { LectorTicketIA } from "@/components/lector-ticket-ia";
import type { ProveedorIA } from "@/lib/proveedores-ia";

/**
 * La columna de captura del formulario de gasto: el QR y la foto leída por IA.
 * En el celular se pliega detrás de un botón, en CSS puro (`hidden md:flex`):
 * sin hook de media query no hay dos instancias del escáner ni estado del
 * servidor que el cliente tenga que corregir.
 */
export function PanelCaptura({
  onComprobante,
  onTicketIA,
  proveedoresIA,
  proveedorActivoIA,
  aviso,
}: {
  onComprobante: React.ComponentProps<typeof EscanerComprobante>["onResuelto"];
  onTicketIA: React.ComponentProps<typeof LectorTicketIA>["onResuelto"];
  proveedoresIA: { id: ProveedorIA; nombre: string; modelo: string }[];
  proveedorActivoIA?: ProveedorIA;
  /** Qué pasó con la última captura, si hay algo que decir. */
  aviso: string | null;
}) {
  const [abierta, setAbierta] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        aria-expanded={abierta}
        onClick={() => setAbierta((v) => !v)}
        className="flex items-center gap-2 rounded-lg border bg-card px-5 py-3 text-left text-sm font-semibold md:hidden"
      >
        <ScanLine className="h-4 w-4 text-muted-foreground" />
        Cargar desde el ticket
        <span className="ml-auto text-[12px] font-normal text-muted-foreground">
          QR o foto
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
            abierta ? "rotate-180" : ""
          }`}
        />
      </button>
      <div
        className={
          abierta ? "flex flex-col gap-4" : "hidden md:flex md:flex-col md:gap-4"
        }
      >
        <EscanerComprobante onResuelto={onComprobante} />
        <LectorTicketIA
          proveedoresIA={proveedoresIA}
          proveedorActivoIA={proveedorActivoIA ?? proveedoresIA[0]?.id ?? "gemini"}
          onResuelto={onTicketIA}
        />
      </div>
      {aviso && (
        <p
          role="status"
          className="rounded-lg border bg-card px-4 py-2.5 text-[12.5px] text-muted-foreground"
        >
          {aviso}
        </p>
      )}
    </div>
  );
}
