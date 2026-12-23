"use client";

import { desenvolver } from "@/lib/resultado";
import { useState } from "react";
import { Merge, Pencil, Plus, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmisorDialog } from "@/components/emisor-dialog";
import { FusionarComerciosDialog } from "@/components/fusionar-comercios-dialog";
import { ConfirmarBorradoCatalogo } from "@/components/lista-catalogo";
import { PiePaginacion, usePaginacion } from "@/components/paginacion";
import { borrarEmisor } from "@/app/actions/emisores";
import type { Emisor, ProveedorCfe } from "@/db/tipos";

export function ComerciosTab({
  emisores,
  proveedores,
  porPagina,
  onCambiarPorPagina,
}: {
  emisores: Emisor[];
  proveedores: ProveedorCfe[];
  porPagina: number;
  onCambiarPorPagina: (porPagina: number) => void;
}) {
  const nombreProveedor = (id: number | null) =>
    proveedores.find((p) => p.id === id)?.nombre ?? null;

  const [filtro, setFiltro] = useState("");
  const texto = filtro.trim().toLowerCase();
  const filtrados = texto
    ? emisores.filter((e) =>
        [e.nombre, e.ruc, nombreProveedor(e.proveedorCfeId)]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(texto)
      )
    : emisores;
  const paginacion = usePaginacion(filtrados, porPagina);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editando, setEditando] = useState<Emisor | null>(null);
  const [fusionando, setFusionando] = useState<Emisor | null>(null);
  const [mensajeFusion, setMensajeFusion] = useState<string | null>(null);
  const [borrando, setBorrando] = useState<Emisor | null>(null);

  function abrir(emisor: Emisor | null) {
    setEditando(emisor);
    setDialogOpen(true);
  }

  function fusionado({
    emisor,
    gastosMovidos,
  }: {
    emisor: Emisor;
    gastosMovidos: number;
  }) {
    setFusionando(null);
    setMensajeFusion(
      `Fusionado en "${emisor.nombre}"${
        gastosMovidos
          ? `: ${gastosMovidos === 1 ? "1 gasto pasó" : `${gastosMovidos} gastos pasaron`} a ese comercio.`
          : "."
      }`
    );
  }

  return (
    <Card className="py-0">
      <div className="flex items-center justify-between border-b px-5 py-4">
        <span className="text-sm font-semibold">
          Comercios{" "}
          <span className="font-normal text-muted-foreground">
            ({filtrados.length})
          </span>
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5"
          onClick={() => abrir(null)}
        >
          <Plus className="h-3.5 w-3.5" />
          Nuevo comercio
        </Button>
      </div>
      <div className="border-b px-5 py-3">
        <Input
          value={filtro}
          placeholder="Buscar un comercio por nombre, RUC o proveedor"
          className="text-[13px]"
          onChange={(e) => {
            setFiltro(e.target.value);
            paginacion.alPrincipio();
          }}
        />
        {mensajeFusion && (
          <p className="mt-2 text-[12px] text-primary">{mensajeFusion}</p>
        )}
      </div>
      <div className="divide-y">
        {paginacion.paginaDatos.map((e) => (
          <div key={e.id} className="flex items-center justify-between px-5 py-3">
            <div>
              <div className="text-[13.5px] font-medium">{e.nombre}</div>
              <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                {e.ruc ? `RUC ${e.ruc}` : "Sin RUC"}
                {nombreProveedor(e.proveedorCfeId)
                  ? ` · ${nombreProveedor(e.proveedorCfeId)}`
                  : ""}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {e.ruc && !e.proveedorCfeId && (
                <Badge variant="secondary" className="bg-amber-500/15 text-amber-500">
                  Sin proveedor
                </Badge>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Editar ${e.nombre}`}
                onClick={() => abrir(e)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              {!e.esGenerico && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Fusionar ${e.nombre} con otro comercio`}
                  title="Fusionar con otro comercio que es el mismo"
                  onClick={() => {
                    setMensajeFusion(null);
                    setFusionando(e);
                  }}
                >
                  <Merge className="h-3.5 w-3.5" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Borrar ${e.nombre}`}
                onClick={() => setBorrando(e)}
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </div>
          </div>
        ))}
        {filtrados.length === 0 && (
          <div className="px-5 py-6 text-center text-sm text-muted-foreground">
            {emisores.length === 0
              ? "Todavía no hay comercios."
              : "Ningún comercio coincide con la búsqueda."}
          </div>
        )}
      </div>
      <PiePaginacion
        paginacion={paginacion}
        porPagina={porPagina}
        onCambiarPorPagina={onCambiarPorPagina}
      />

      {fusionando && (
        <FusionarComerciosDialog
          emisor={fusionando}
          emisores={emisores}
          onCerrar={() => setFusionando(null)}
          onFusionado={fusionado}
        />
      )}

      <EmisorDialog
        key={`emisor-${editando?.id ?? "nuevo"}`}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        emisorExistente={editando}
        proveedores={proveedores}
      />

      <ConfirmarBorradoCatalogo
        registro={borrando}
        sustantivo="comercio"
        onCerrar={() => setBorrando(null)}
        onConfirmar={async (emisor) => {
          desenvolver(await borrarEmisor(emisor.id));
        }}
      />
    </Card>
  );
}
