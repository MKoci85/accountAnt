"use client";

import Link from "next/link";
import { Combine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatearMonto, formatearFechaCorta } from "@/lib/formato";
import { GastoRow } from "@/components/gasto-row";
import {
  VerGastoAccion,
  EditarGastoAccion,
  BorrarGastoAccion,
} from "@/components/gasto-row-acciones";
import type { CampoFechaKey } from "@/components/filtros-gastos";
import type { GastoResumen } from "@/lib/gastos-server";

function etiquetaCuotas(g: GastoResumen) {
  if (g.enCuotas) {
    return `en ${g.enCuotas.cantidad} cuotas, ${g.enCuotas.pagadas} cobradas · no suma, suman sus cuotas`;
  }
  if (g.cuotaDe) return `cuota ${g.cuotaDe.numero} de ${g.cuotaDe.cantidad}`;
  return null;
}

function notaGasto(g: GastoResumen) {
  if (g.sinRevisar) return "guardado solo, sin revisar";
  if (g.emisorPendiente) return "comercio pendiente de mapear";
  if (g.sinComprobante) return "sin comprobante";
  return null;
}

function textoCarga(g: GastoResumen) {
  return g.creadoEn
    ? `cargado ${formatearFechaCorta(g.creadoEn.slice(0, 10))}`
    : "sin fecha de carga";
}

function CategoriasDelGasto({ gasto }: { gasto: GastoResumen }) {
  return (
    <>
      {gasto.categorias.map((c) => (
        <Badge
          key={c.id}
          variant="secondary"
          style={c.color ? { backgroundColor: `${c.color}22`, color: c.color } : undefined}
        >
          {c.nombre}
        </Badge>
      ))}
    </>
  );
}

/** El modo "combinar" de la tabla: elegir gastos del mismo comercio y fecha. */
export type ModoCombinar = {
  activo: boolean;
  seleccionados: number[];
  esSeleccionable: (g: GastoResumen) => boolean;
  alternar: (id: number) => void;
  /** La selección se puede guardar. */
  valido: boolean;
  guardando: boolean;
  /** Entra al modo, o guarda si ya está en él. */
  onBoton: () => void;
};

/**
 * La lista de /gastos: una tabla en escritorio y tarjetas en el celular, que
 * no tiene modo combinar. Una compra en cuotas se ve en gris porque no suma:
 * suman sus cuotas.
 */
export function TablaGastos({
  gastos,
  campoFecha,
  combinar,
}: {
  gastos: GastoResumen[];
  campoFecha: CampoFechaKey;
  combinar: ModoCombinar;
}) {
  const { activo } = combinar;

  return (
    <>
      <Card className="hidden py-0 md:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {activo && <TableHead className="w-10 pl-5" />}
              <TableHead className={activo ? undefined : "pl-5"}>Fecha</TableHead>
              <TableHead>Comercio</TableHead>
              <TableHead>Categorías</TableHead>
              <TableHead>Ítems</TableHead>
              <TableHead className="text-right">Monto</TableHead>
              <TableHead className="pr-5 text-right" colSpan={3}>
                <Button
                  variant={activo ? "default" : "outline"}
                  size="sm"
                  className="h-6 gap-1 px-2 text-xs font-normal"
                  disabled={activo && (!combinar.valido || combinar.guardando)}
                  onClick={(e) => {
                    e.stopPropagation();
                    combinar.onBoton();
                  }}
                >
                  <Combine className="h-3 w-3" />
                  {activo ? (combinar.guardando ? "Guardando..." : "Guardar") : "Combinar"}
                </Button>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {gastos.map((g) => {
              const nota = notaGasto(g);
              const cuotas = etiquetaCuotas(g);
              const seleccionable = combinar.esSeleccionable(g);
              return (
                <GastoRow key={g.id} id={g.id}>
                  {activo && (
                    <TableCell className="w-10 pl-5" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={combinar.seleccionados.includes(g.id)}
                        disabled={!seleccionable}
                        onChange={() => combinar.alternar(g.id)}
                        className="h-4 w-4 disabled:cursor-not-allowed disabled:opacity-30"
                        aria-label="Seleccionar para combinar"
                        title={
                          seleccionable
                            ? undefined
                            : "Solo se puede combinar con gastos del mismo comercio y fecha"
                        }
                      />
                    </TableCell>
                  )}
                  <TableCell className={activo ? "text-muted-foreground" : "pl-5 text-muted-foreground"}>
                    {formatearFechaCorta(g.fecha)}
                    {campoFecha === "carga" && <div className="text-xs">{textoCarga(g)}</div>}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{g.emisorNombre}</div>
                    {cuotas && <div className="text-xs text-muted-foreground">{cuotas}</div>}
                    {nota && <div className="text-xs font-medium text-destructive">{nota}</div>}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <CategoriasDelGasto gasto={g} />
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{g.cantidadItems}</TableCell>
                  <TableCell
                    className={`text-right font-medium ${g.enCuotas ? "text-muted-foreground" : ""}`}
                  >
                    {formatearMonto(g.montoTotal)}
                  </TableCell>
                  <TableCell className="w-10">
                    <VerGastoAccion gastoId={g.id} />
                  </TableCell>
                  <TableCell className="w-10">
                    <EditarGastoAccion gastoId={g.id} />
                  </TableCell>
                  <TableCell className="w-10 pr-5">
                    <BorrarGastoAccion gastoId={g.id} />
                  </TableCell>
                </GastoRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      <div className="flex flex-col gap-2.5 md:hidden">
        {gastos.map((g) => {
          const nota = notaGasto(g);
          const cuotas = etiquetaCuotas(g);
          return (
            <Link key={g.id} href={`/gastos/${g.id}`}>
              <Card className="px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">{g.emisorNombre}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {formatearFechaCorta(g.fecha)} · {g.cantidadItems} {g.cantidadItems === 1 ? "ítem" : "ítems"}
                      {campoFecha === "carga" && ` · ${textoCarga(g)}`}
                    </div>
                    {cuotas && <div className="mt-0.5 text-xs text-muted-foreground">{cuotas}</div>}
                    {nota && (
                      <div className="mt-0.5 text-xs font-medium text-destructive">{nota}</div>
                    )}
                    <div className="mt-2 flex flex-wrap gap-1">
                      <CategoriasDelGasto gasto={g} />
                    </div>
                  </div>
                  <div
                    className={`shrink-0 text-[15px] font-medium ${g.enCuotas ? "text-muted-foreground" : ""}`}
                  >
                    {formatearMonto(g.montoTotal)}
                  </div>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </>
  );
}
