"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Card } from "@/components/ui/card";
import { SelectorComercio } from "@/components/selector-comercio";
import { EmisorDialog } from "@/components/emisor-dialog";
import {
  obtenerEmisor,
  obtenerOCrearEmisorGenerico,
} from "@/app/actions/emisores";
import { listarProveedoresCfe } from "@/app/actions/proveedores-cfe";
import { desenvolver, mensajeDe } from "@/lib/resultado";
import type { Emisor, ProveedorCfe } from "@/db/tipos";

/**
 * La tarjeta "Comercio" del formulario de gasto: el buscador, el atajo a la
 * compra puntual (comercio genérico) y la edición del comercio elegido sin
 * salir del formulario. El texto y el comercio elegido los guarda el
 * formulario, porque una captura también los escribe.
 */
export function ComercioDelGasto({
  query,
  emisor,
  onEscribir,
  onElegir,
}: {
  query: string;
  emisor: Emisor | null;
  /** El texto cambió: el formulario descarta el comercio elegido. */
  onEscribir: (query: string) => void;
  /** Elegido, creado o editado. */
  onElegir: (emisor: Emisor) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [aEditar, setAEditar] = useState<Emisor | null>(null);
  const [cargando, setCargando] = useState(false);
  const [proveedores, setProveedores] = useState<ProveedorCfe[]>([]);

  async function usarGenerico() {
    setError(null);
    try {
      onElegir(desenvolver(await obtenerOCrearEmisorGenerico()));
    } catch (e) {
      setError(mensajeDe(e, "No se pudo usar el comercio genérico"));
    }
  }

  async function abrirEdicion() {
    if (!emisor) return;
    setCargando(true);
    try {
      const [completo, lista] = await Promise.all([
        obtenerEmisor(emisor.id),
        listarProveedoresCfe(),
      ]);
      if (!completo) return;
      setProveedores(lista);
      setAEditar(completo);
      setDialogOpen(true);
    } finally {
      setCargando(false);
    }
  }

  return (
    <Card className="overflow-visible px-5 py-4.5">
      <div className="mb-2 text-[13px] font-semibold text-muted-foreground">
        Comercio
      </div>
      <SelectorComercio
        id="buscador-comercio"
        query={query}
        elegido={!!emisor}
        onEscribir={(valor) => {
          onEscribir(valor);
          setError(null);
        }}
        onElegir={onElegir}
        inputClassName="h-10 pl-8"
        panelClassName="top-11"
      />
      {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
      {!emisor && (
        <button
          type="button"
          onClick={usarGenerico}
          className="mt-2 text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
        >
          Compra puntual, sin comercio para catalogar
        </button>
      )}
      {emisor?.esGenerico && (
        <p className="mt-2 text-[12px] text-muted-foreground">
          Cargado como compra puntual (sin comercio específico).
        </p>
      )}
      {emisor && !emisor.esGenerico && (
        <button
          type="button"
          onClick={abrirEdicion}
          disabled={cargando}
          className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-60"
        >
          <Pencil className="h-3.5 w-3.5" />
          {cargando ? "Abriendo..." : "Editar comercio"}
        </button>
      )}

      <EmisorDialog
        key={`emisor-gasto-${aEditar?.id ?? "ninguno"}`}
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setAEditar(null);
        }}
        emisorExistente={aEditar}
        proveedores={proveedores}
        onCreado={onElegir}
        onEditado={onElegir}
      />
    </Card>
  );
}
