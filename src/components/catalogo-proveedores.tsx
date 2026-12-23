"use client";

import { desenvolver } from "@/lib/resultado";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProveedorCfeDialog } from "@/components/proveedor-cfe-dialog";
import { ConfirmarBorradoCatalogo } from "@/components/lista-catalogo";
import { PiePaginacion, usePaginacion } from "@/components/paginacion";
import { borrarProveedorCfe } from "@/app/actions/proveedores-cfe";
import { buscarProcesador } from "@/lib/procesadores";
import type { Emisor, ProveedorCfe } from "@/db/tipos";

export function ProveedoresTab({
  proveedores,
  emisores,
  porPagina,
  onCambiarPorPagina,
}: {
  proveedores: ProveedorCfe[];
  /** Para contar cuántos comercios usa cada proveedor. */
  emisores: Emisor[];
  porPagina: number;
  onCambiarPorPagina: (porPagina: number) => void;
}) {
  const paginacion = usePaginacion(proveedores, porPagina);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editando, setEditando] = useState<ProveedorCfe | null>(null);
  const [borrando, setBorrando] = useState<ProveedorCfe | null>(null);

  function abrir(proveedor: ProveedorCfe | null) {
    setEditando(proveedor);
    setDialogOpen(true);
  }

  return (
    <Card className="py-0">
      <div className="flex items-center justify-between border-b px-5 py-4">
        <span className="text-sm font-semibold">
          Proveedores de CFE{" "}
          <span className="font-normal text-muted-foreground">
            ({proveedores.length})
          </span>
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5"
          onClick={() => abrir(null)}
        >
          <Plus className="h-3.5 w-3.5" />
          Nuevo proveedor
        </Button>
      </div>
      <div className="divide-y">
        {paginacion.paginaDatos.map((p) => {
          const comercios = emisores.filter((e) => e.proveedorCfeId === p.id).length;
          return (
            <div key={p.id} className="flex items-center justify-between px-5 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <div className="text-[13.5px] font-medium">{p.nombre}</div>
                  {!buscarProcesador(p.formato)?.soportado && (
                    <Badge variant="outline" className="text-[10.5px]">
                      sin detalle de ítems
                    </Badge>
                  )}
                  {p.probarSinMapeo && (
                    <Badge variant="outline" className="text-[10.5px]">
                      se prueba sin mapeo
                    </Badge>
                  )}
                </div>
                <div className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                  {p.urlConsulta}
                </div>
                <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                  {comercios === 1 ? "1 comercio" : `${comercios} comercios`}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Editar ${p.nombre}`}
                  onClick={() => abrir(p)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Borrar ${p.nombre}`}
                  onClick={() => setBorrando(p)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </div>
            </div>
          );
        })}
        {proveedores.length === 0 && (
          <div className="px-5 py-6 text-center text-sm text-muted-foreground">
            Todavía no hay proveedores de CFE.
          </div>
        )}
      </div>
      <PiePaginacion
        paginacion={paginacion}
        porPagina={porPagina}
        onCambiarPorPagina={onCambiarPorPagina}
      />

      <ProveedorCfeDialog
        key={`proveedor-${editando?.id ?? "nuevo"}`}
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditando(null);
        }}
        proveedorExistente={editando}
      />

      <ConfirmarBorradoCatalogo
        registro={borrando}
        sustantivo="proveedor de CFE"
        onCerrar={() => setBorrando(null)}
        onConfirmar={async (proveedor) => {
          desenvolver(await borrarProveedorCfe(proveedor.id));
        }}
      />
    </Card>
  );
}
