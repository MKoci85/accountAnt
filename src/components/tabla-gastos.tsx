"use client";

import { Fragment } from "react";
import Link from "next/link";
import { Combine } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { aISO, formatearMonto, formatearFechaCorta, etiquetaDia } from "@/lib/formato";
import { EnlaceDeFila, FilaNavegable } from "@/components/fila-navegable";
import { EditarGastoAccion, BorrarGastoAccion } from "@/components/gasto-row-acciones";
import type { CampoFechaKey } from "@/lib/filtros-gastos";
import type { GastoResumen } from "@/lib/gastos-server";

const CATEGORIAS_VISIBLES = 3;

function etiquetaCuotas(g: GastoResumen) {
  if (g.enCuotas) {
    return `en ${g.enCuotas.cantidad} cuotas, ${g.enCuotas.pagadas} cobradas · no suma, suman sus cuotas`;
  }
  if (g.cuotaDe) return `cuota ${g.cuotaDe.numero} de ${g.cuotaDe.cantidad}`;
  return null;
}

function notaGasto(g: GastoResumen) {
  if (g.sinRevisar) return { texto: "guardado solo, sin revisar", aviso: true };
  if (g.emisorPendiente) return { texto: "comercio pendiente de mapear", aviso: true };
  if (g.sinComprobante) return { texto: "sin comprobante", aviso: false };
  return null;
}

function textoCarga(g: GastoResumen) {
  return g.creadoEn
    ? `cargado ${formatearFechaCorta(aISO(new Date(g.creadoEn)))}`
    : "sin fecha de carga";
}

/** Gastos seguidos de la misma fecha; la lista ya viene ordenada por fecha. */
function agruparPorDia(gastos: GastoResumen[]) {
  const dias: { fecha: string; gastos: GastoResumen[] }[] = [];
  for (const g of gastos) {
    const ultimo = dias.at(-1);
    if (ultimo?.fecha === g.fecha) ultimo.gastos.push(g);
    else dias.push({ fecha: g.fecha, gastos: [g] });
  }
  return dias;
}

function PuntoCategoria({ color }: { color: string | null }) {
  return (
    <span
      className="h-2 w-2 shrink-0 rounded-full bg-muted-foreground/50"
      style={color ? { backgroundColor: color } : undefined}
    />
  );
}

function CategoriasDelGasto({ gasto }: { gasto: GastoResumen }) {
  const visibles = gasto.categorias.slice(0, CATEGORIAS_VISIBLES);
  const resto = gasto.categorias.length - visibles.length;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-foreground/80">
      {visibles.map((c) => (
        <span key={c.id} className="flex items-center gap-1.5">
          <PuntoCategoria color={c.color} />
          {c.nombre}
        </span>
      ))}
      {resto > 0 && (
        <Link
          href={`/gastos/${gasto.id}`}
          tabIndex={-1}
          className="relative z-10 text-muted-foreground"
          title={gasto.categorias.slice(CATEGORIAS_VISIBLES).map((c) => c.nombre).join(", ")}
        >
          +{resto}
        </Link>
      )}
    </div>
  );
}

function resumenCategorias(g: GastoResumen) {
  const nombres = g.categorias.map((c) => c.nombre);
  if (nombres.length <= 2) return nombres.join(", ");
  return `${nombres.slice(0, 2).join(", ")} y ${nombres.length - 2} más`;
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
 * La lista de /gastos, agrupada por día: una tabla en escritorio y una lista
 * en el celular, que no tiene modo combinar. Una compra en cuotas se ve en
 * gris porque no suma: suman sus cuotas. Editar y borrar aparecen al pasar
 * el mouse; la fila entera abre el gasto.
 */
export function TablaGastos({
  gastos,
  campoFecha,
  hoy,
  combinar,
}: {
  gastos: GastoResumen[];
  campoFecha: CampoFechaKey;
  hoy: string;
  combinar: ModoCombinar;
}) {
  const { activo } = combinar;
  const dias = agruparPorDia(gastos);
  const columnas = activo ? 6 : 5;

  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              {activo && <TableHead className="w-8 pl-3" />}
              <TableHead className={`text-xs font-normal text-muted-foreground ${activo ? "" : "pl-3"}`}>
                Comercio
              </TableHead>
              <TableHead className="text-xs font-normal text-muted-foreground">Categorías</TableHead>
              <TableHead className="w-14 text-right text-xs font-normal text-muted-foreground">
                Ítems
              </TableHead>
              <TableHead className="w-28 text-right text-xs font-normal text-muted-foreground">
                Monto
              </TableHead>
              <TableHead className="w-24 pr-3 text-right">
                <Button
                  variant={activo ? "default" : "ghost"}
                  size="sm"
                  className="h-6 gap-1 px-2 text-xs font-normal text-muted-foreground"
                  disabled={activo && (!combinar.valido || combinar.guardando)}
                  onClick={combinar.onBoton}
                >
                  <Combine className="h-3 w-3" />
                  {activo ? (combinar.guardando ? "Guardando..." : "Guardar") : "Combinar"}
                </Button>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {dias.map((dia) => (
              <Fragment key={dia.fecha}>
                <TableRow className="border-0 hover:bg-transparent">
                  <TableCell
                    colSpan={columnas}
                    className="px-3 pt-5 pb-1.5 text-[12.5px] font-semibold text-foreground/80 first-letter:uppercase"
                  >
                    {etiquetaDia(dia.fecha, hoy)}
                  </TableCell>
                </TableRow>
                {dia.gastos.map((g) => {
                  const nota = notaGasto(g);
                  const cuotas = etiquetaCuotas(g);
                  const seleccionable = combinar.esSeleccionable(g);
                  return (
                    <FilaNavegable key={g.id} className="group border-border/60">
                      {activo && (
                        <TableCell className="relative z-10 w-8 pl-3">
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
                      <TableCell className={`py-2.5 whitespace-normal ${activo ? "" : "pl-3"}`}>
                        <EnlaceDeFila href={`/gastos/${g.id}`}>{g.emisorNombre}</EnlaceDeFila>
                        {cuotas && <div className="text-xs text-muted-foreground">{cuotas}</div>}
                        {nota && (
                          <div
                            className={`text-xs ${nota.aviso ? "text-amber-500" : "text-muted-foreground"}`}
                          >
                            {nota.texto}
                          </div>
                        )}
                        {campoFecha === "carga" && (
                          <div className="text-xs text-muted-foreground">{textoCarga(g)}</div>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <CategoriasDelGasto gasto={g} />
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        {g.cantidadItems}
                      </TableCell>
                      <TableCell
                        className={`text-right font-medium ${g.enCuotas ? "text-muted-foreground" : ""}`}
                      >
                        {formatearMonto(g.montoTotal)}
                      </TableCell>
                      <TableCell className="pr-3">
                        <div className="relative z-10 flex justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                          <EditarGastoAccion gastoId={g.id} />
                          <BorrarGastoAccion gastoId={g.id} />
                        </div>
                      </TableCell>
                    </FilaNavegable>
                  );
                })}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="md:hidden">
        {dias.map((dia) => (
          <div key={dia.fecha}>
            <div className="px-1 pt-4 pb-1 text-[12.5px] font-semibold text-foreground/80 first-letter:uppercase">
              {etiquetaDia(dia.fecha, hoy)}
            </div>
            <div className="divide-y divide-border/60">
              {dia.gastos.map((g) => {
                const nota = notaGasto(g);
                const cuotas = etiquetaCuotas(g);
                const categorias = resumenCategorias(g);
                const color = g.categorias.find((c) => c.color)?.color ?? null;
                return (
                  <Link
                    key={g.id}
                    href={`/gastos/${g.id}`}
                    className="flex items-center justify-between gap-3 px-1 py-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{g.emisorNombre}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        {categorias && <PuntoCategoria color={color} />}
                        <span className="truncate">
                          {[
                            categorias,
                            `${g.cantidadItems} ${g.cantidadItems === 1 ? "ítem" : "ítems"}`,
                            campoFecha === "carga" ? textoCarga(g) : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                      {cuotas && <div className="mt-0.5 text-xs text-muted-foreground">{cuotas}</div>}
                      {nota && (
                        <div
                          className={`mt-0.5 text-xs ${nota.aviso ? "text-amber-500" : "text-muted-foreground"}`}
                        >
                          {nota.texto}
                        </div>
                      )}
                    </div>
                    <div
                      className={`shrink-0 text-[15px] font-medium ${g.enCuotas ? "text-muted-foreground" : ""}`}
                    >
                      {formatearMonto(g.montoTotal)}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
