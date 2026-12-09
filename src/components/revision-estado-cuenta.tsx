"use client";

import {
  CheckCircle2,
  CircleAlert,
  CreditCard,
  Fuel,
  Store,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  ComercioDeLinea,
  type ComercioElegido,
} from "@/components/comercio-de-linea";
import { formatearMonto, formatearFechaCorta, parsearMonto } from "@/lib/formato";
import type { Categoria } from "@/db/tipos";
import type {
  AnalisisEstadoCuenta,
  LineaAnalizada,
} from "@/lib/cotejo-estado-cuenta-server";

export type LineaEditable = LineaAnalizada & {
  incluir: boolean;
  descripcionEditada: string;
  montoEditado: string;
  comercio: ComercioElegido;
  /** El usuario eligió otro comercio que el sugerido: se recuerda como alias. */
  comercioCambiado: boolean;
};

export type CuotaEsperada = AnalisisEstadoCuenta["cuotasEsperadas"][number];

function formatearPesos(monto: number) {
  return formatearMonto(monto, { decimales: 2 });
}

/** El monto que se va a importar, o `null` si lo tipeado no se entiende. */
export function montoFinal(linea: LineaEditable): number | null {
  const editado = parsearMonto(linea.montoEditado);
  return editado !== null && editado !== 0 ? editado : null;
}

function montoInvalido(linea: LineaEditable) {
  return linea.incluir && montoFinal(linea) === null;
}

export const GRUPOS = [
  {
    estado: "cuota_compra" as const,
    titulo: "Cuotas de compras en cuotas",
    descripcion:
      "Cuotas de compras registradas en cuotas. Cada una se importa como su gasto, con el comercio y las categorías de la compra; la compra en sí no suma.",
    icono: CreditCard,
  },
  {
    estado: "directo" as const,
    titulo: "Rubros directos",
    descripcion:
      "Combustible, telepeaje y suscripciones: se reconocen solos y no matchean con nada ya cargado.",
    icono: Fuel,
  },
  {
    estado: "faltante" as const,
    titulo: "Faltantes",
    descripcion:
      "No matchean con ningún gasto ya cargado. Se importan como gasto sin detalle de ítems.",
    icono: Store,
  },
  {
    estado: "ya_registrada" as const,
    titulo: "Ya registradas",
    descripcion:
      "Matchean con un gasto que ya está en la base. Se omiten salvo que las marques.",
    icono: CheckCircle2,
  },
  {
    estado: "sin_cotizacion" as const,
    titulo: "Sin cotización",
    descripcion:
      "Compras en dólares que el BCU no pudo convertir. Ingresá el monto en pesos a mano.",
    icono: CircleAlert,
  },
];

/**
 * La cuota de compra que representa una línea: la que el cotejo encontró sola
 * o la que el usuario eligió desde "Cuotas esperadas".
 */
function cuotaDeCompra(linea: LineaEditable, elegida: CuotaEsperada | null) {
  if (!elegida) return linea.cuotaCompra;
  return {
    numero: elegida.numero,
    cantidad: elegida.cantidad,
    emisorNombre: elegida.emisorNombre,
    importeCalculado: elegida.importeCalculado,
    nueva: null,
    fechaCompra: elegida.fechaCompra,
  };
}

function BadgeCuotaDeCompra({
  linea,
  elegida,
}: {
  linea: LineaEditable;
  elegida: CuotaEsperada | null;
}) {
  const deCompra = cuotaDeCompra(linea, elegida);
  if (!deCompra) return null;
  const monto = montoFinal(linea);
  const distinto =
    deCompra.importeCalculado !== null &&
    monto !== null &&
    Math.abs(monto - deCompra.importeCalculado) > 2;
  return (
    <Badge
      variant="secondary"
      className="h-auto shrink-0 whitespace-normal"
      title={
        deCompra.nueva
          ? `Convierte el gasto del ${formatearFechaCorta(deCompra.fechaCompra)} (${formatearPesos(deCompra.nueva.total)}) en una compra en ${deCompra.cantidad} cuotas${deCompra.nueva.interesPct > 0 ? ` con ${deCompra.nueva.interesPct}% de recargo` : ""}`
          : distinto
            ? `Calculada en ${formatearPesos(deCompra.importeCalculado!)}: las cuotas que faltan se recalculan con lo cobrado`
            : undefined
      }
    >
      cuota {deCompra.numero}/{deCompra.cantidad} de {deCompra.emisorNombre}
      {elegida && " · elegida"}
      {deCompra.nueva && " · convierte la compra"}
      {distinto && " · importe distinto"}
    </Badge>
  );
}

function FilaMovimiento({
  linea,
  elegida,
  categorias,
  emisores,
  actualizar,
  onElegirComercio,
}: {
  linea: LineaEditable;
  elegida: CuotaEsperada | null;
  categorias: Categoria[];
  emisores: { id: number; nombre: string; ruc: string | null }[];
  actualizar: (cambios: Partial<LineaEditable>) => void;
  onElegirComercio: (comercio: ComercioElegido) => void;
}) {
  const esDeCompra = !!linea.cuotaCompra || !!elegida;
  const invalido = montoInvalido(linea);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <input
        type="checkbox"
        checked={linea.incluir}
        onChange={(e) => actualizar({ incluir: e.target.checked })}
        className="h-4 w-4 shrink-0 accent-primary"
      />
      <span className="w-12 shrink-0 text-[12px] text-muted-foreground">
        {formatearFechaCorta(linea.fecha)}
      </span>
      <Input
        value={linea.descripcionEditada}
        onChange={(e) => actualizar({ descripcionEditada: e.target.value })}
        className="h-7 min-w-0 flex-1 text-[13px]"
      />

      {linea.cuota && !esDeCompra && (
        <Badge
          variant="outline"
          className="shrink-0"
          title={
            linea.fechaCompra
              ? `Compra del ${formatearFechaCorta(linea.fechaCompra)}: la cuota va en la fecha de cierre`
              : undefined
          }
        >
          cuota {linea.cuota.numero}/{linea.cuota.total}
        </Badge>
      )}

      <BadgeCuotaDeCompra linea={linea} elegida={elegida} />

      {linea.moneda === "USD" && (
        <Badge variant="outline" className="shrink-0">
          USD {linea.montoOriginal}
        </Badge>
      )}

      {esDeCompra ? (
        <span className="w-[7.5rem] shrink-0 text-[11.5px] text-muted-foreground">
          Las de la compra
        </span>
      ) : (
        <select
          value={linea.categoriaId ?? ""}
          onChange={(e) => actualizar({ categoriaId: Number(e.target.value) })}
          className="h-7 w-[7.5rem] shrink-0 rounded-md border border-input bg-background px-1.5 text-[12px]"
        >
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      )}

      <Input
        value={linea.montoEditado}
        onChange={(e) => actualizar({ montoEditado: e.target.value })}
        placeholder={linea.montoPesos === null ? "$ a mano" : undefined}
        aria-invalid={invalido}
        title={invalido ? "No se entiende el monto: no se va a importar" : undefined}
        className={`h-7 w-24 shrink-0 text-right text-[12px] ${
          invalido ? "border-destructive text-destructive" : ""
        }`}
      />

      {!esDeCompra && (
        <div className="flex w-full items-center gap-2 pl-[4.75rem]">
          <span className="shrink-0 text-[11.5px] text-muted-foreground">
            Comercio
          </span>
          <ComercioDeLinea
            id={`comercio-linea-${linea.indice}`}
            comercio={linea.comercio}
            emisores={emisores}
            onElegir={onElegirComercio}
          />
        </div>
      )}
    </div>
  );
}

/** Un grupo de la revisión (faltantes, ya registradas…), con su tilde general. */
export function GrupoDeLineas({
  grupo: { titulo, descripcion, icono: Icono },
  lineas,
  cuotaAsignadaDe,
  categorias,
  emisores,
  actualizar,
  marcarTodas,
  onElegirComercio,
}: {
  grupo: (typeof GRUPOS)[number];
  lineas: LineaEditable[];
  /** La cuota esperada que el usuario asignó a cada línea, por índice. */
  cuotaAsignadaDe: Map<number, CuotaEsperada | null>;
  categorias: Categoria[];
  emisores: { id: number; nombre: string; ruc: string | null }[];
  actualizar: (indice: number, cambios: Partial<LineaEditable>) => void;
  marcarTodas: (incluir: boolean) => void;
  onElegirComercio: (linea: LineaEditable, comercio: ComercioElegido) => void;
}) {
  const marcadas = lineas.filter((l) => l.incluir).length;

  return (
    <Card className="px-5 py-4.5">
      <div className="mb-1 flex items-center gap-2">
        <Icono className="h-4 w-4 text-muted-foreground" />
        <div className="text-sm font-semibold">{titulo}</div>
        <Badge variant="secondary">{lineas.length}</Badge>
      </div>
      <p className="mb-3 text-[12px] text-muted-foreground">{descripcion}</p>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-0.5 pb-1.5 text-[11px] font-medium text-muted-foreground/70">
        <input
          type="checkbox"
          aria-label={`Marcar o desmarcar las ${lineas.length} líneas de ${titulo.toLowerCase()}`}
          checked={marcadas === lineas.length}
          ref={(el) => {
            if (el) el.indeterminate = marcadas > 0 && marcadas < lineas.length;
          }}
          onChange={(e) => marcarTodas(e.target.checked)}
          className="h-4 w-4 shrink-0 accent-primary"
        />
        <span className="w-12 shrink-0">Fecha</span>
        <span className="min-w-0 flex-1">Descripción</span>
        <span className="w-[7.5rem] shrink-0">Categoría</span>
        <span className="w-24 shrink-0 text-right">Monto</span>
      </div>

      <div className="flex flex-col divide-y divide-border">
        {lineas.map((linea) => (
          <FilaMovimiento
            key={linea.indice}
            linea={linea}
            elegida={cuotaAsignadaDe.get(linea.indice) ?? null}
            categorias={categorias}
            emisores={emisores}
            actualizar={(cambios) => actualizar(linea.indice, cambios)}
            onElegirComercio={(comercio) => onElegirComercio(linea, comercio)}
          />
        ))}
      </div>
    </Card>
  );
}

/** La barra fija de abajo: cuánto se va a importar y el botón. */
export function TotalesImportacion({
  lineas,
  descuentos,
  puedeGuardarSinImportar,
  importando,
  onCancelar,
  onImportar,
}: {
  lineas: LineaEditable[];
  descuentos: AnalisisEstadoCuenta["descuentos"];
  /** El PDF quedó en el registro: importar sin nada tildado sólo lo guarda. */
  puedeGuardarSinImportar: boolean;
  importando: boolean;
  onCancelar: () => void;
  onImportar: () => void;
}) {
  const seleccionadas = lineas.filter((l) => l.incluir && montoFinal(l) !== null);
  const total = seleccionadas.reduce((acc, l) => acc + (montoFinal(l) ?? 0), 0);
  const conMontoInvalido = lineas.filter(montoInvalido).length;

  return (
    <Card className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div className="text-[13px]">
        <div className="font-medium">
          {seleccionadas.length} movimientos seleccionados
        </div>
        <div className="text-muted-foreground">Total {formatearPesos(total)}</div>
        {descuentos.cantidad > 0 && (
          <div className="text-muted-foreground">
            Descuentos: {formatearPesos(descuentos.pesos)}
            {descuentos.usdSinCotizacion > 0 &&
              ` + USD ${descuentos.usdSinCotizacion} sin cotización`}
          </div>
        )}
        {conMontoInvalido > 0 && (
          <div className="text-destructive">
            {conMontoInvalido}{" "}
            {conMontoInvalido === 1
              ? "tildada sin monto válido queda afuera"
              : "tildadas sin monto válido quedan afuera"}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={onCancelar} disabled={importando}>
          Cancelar
        </Button>
        <Button
          onClick={onImportar}
          disabled={(!seleccionadas.length && !puedeGuardarSinImportar) || importando}
        >
          {importando
            ? "Importando..."
            : seleccionadas.length
              ? "Importar seleccionados"
              : "Guardar sin importar"}
        </Button>
      </div>
    </Card>
  );
}
