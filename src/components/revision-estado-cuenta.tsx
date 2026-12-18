"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  CopyCheck,
  CreditCard,
  FilePlus2,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  ComercioDeLinea,
  type ComercioElegido,
} from "@/components/comercio-de-linea";
import { diasEntre } from "@/lib/fechas";
import {
  esImporteValido,
  formatearFechaCorta,
  formatearFechaLarga,
  formatearMonto,
  parsearMonto,
  redondearCentavos,
} from "@/lib/formato";
import type { Categoria } from "@/db/tipos";
import type {
  AnalisisEstadoCuenta,
  EstadoLinea,
  GastoDeLinea,
  LineaAnalizada,
} from "@/lib/cotejo-estado-cuenta-server";

/** Lo que dice el usuario de un posible duplicado: es ese gasto, o es otra compra. */
export type DecisionDuplicado = "mismo" | "otra" | null;

export type LineaEditable = LineaAnalizada & {
  incluir: boolean;
  montoEditado: string;
  comercio: ComercioElegido;
  /** El usuario eligió otro comercio que el sugerido: se recuerda como alias. */
  comercioCambiado: boolean;
  decision: DecisionDuplicado;
};

export type CuotaEsperada = AnalisisEstadoCuenta["cuotasEsperadas"][number];

type EmisorBuscable = { id: number; nombre: string; ruc: string | null };

function formatearPesos(monto: number) {
  return formatearMonto(monto, { decimales: 2 });
}

/**
 * El monto que se va a importar, o `null` si lo tipeado no se entiende o no es
 * un importe de compra (cero, negativo o con más de dos decimales).
 */
export function montoFinal(linea: LineaEditable): number | null {
  const editado = parsearMonto(linea.montoEditado);
  return esImporteValido(editado) ? editado : null;
}

function montoInvalido(linea: LineaEditable) {
  return linea.incluir && montoFinal(linea) === null;
}

/** Las líneas que se van a crear como gasto. */
export function lineasAImportar(lineas: LineaEditable[]) {
  return lineas.filter((l) => l.incluir && montoFinal(l) !== null);
}

/** Los posibles duplicados sobre los que el usuario todavía no dijo nada. */
export function duplicadosSinDecidir(lineas: LineaEditable[]) {
  return lineas.filter((l) => l.estado === "posible_duplicado" && l.decision === null);
}

type Grupo = {
  clave: string;
  estados: EstadoLinea[];
  titulo: string;
  descripcion: string;
  icono: LucideIcon;
  /** Se muestra plegado: no hay nada que hacer salvo una excepción. */
  plegado?: boolean;
  /** Pide una decisión antes de poder importar. */
  destacado?: boolean;
};

export const GRUPOS: Grupo[] = [
  {
    clave: "duplicados",
    estados: ["posible_duplicado"],
    titulo: "¿Ya los tenías cargados?",
    descripcion:
      "Cada una se parece mucho a un gasto que ya tenés, pero no coincide del todo: el importe o la fecha difieren un poco (una propina, un ticket con una línea de más o de menos). Decidí cada una antes de importar.",
    icono: CopyCheck,
    destacado: true,
  },
  {
    clave: "sin_cotizacion",
    estados: ["sin_cotizacion"],
    titulo: "Falta el monto en pesos",
    descripcion:
      "Compras en dólares para las que el BCU no dio cotización. Escribí cuánto se cobró en pesos.",
    icono: CircleAlert,
    destacado: true,
  },
  {
    clave: "nuevos",
    estados: ["faltante", "directo"],
    titulo: "Para cargar",
    descripcion:
      "No hay ningún gasto parecido cargado. Se crea un gasto por línea, sin detalle de ítems: revisá el comercio y la categoría de cada uno.",
    icono: FilePlus2,
  },
  {
    clave: "cuotas",
    estados: ["cuota_compra"],
    titulo: "Cuotas de compras en cuotas",
    descripcion:
      "Cada una paga la cuota de una compra que tenés registrada en cuotas, con su comercio y sus categorías.",
    icono: CreditCard,
  },
  {
    clave: "ya_cargados",
    estados: ["ya_registrada"],
    titulo: "Ya cargados",
    descripcion:
      "Coinciden en fecha e importe con un gasto tuyo: no se crea nada y la línea queda vinculada a ese gasto. Marcá una sólo si es una compra distinta.",
    icono: CheckCircle2,
    plegado: true,
  },
];

const ETIQUETA_RUBRO: Record<string, string> = {
  combustible: "Combustible",
  telepeaje: "Telepeaje",
  suscripcion: "Suscripción",
  bancario: "Cargo del banco",
};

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

function DetalleCuotaDeCompra({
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
    <p className="text-[12px] text-muted-foreground">
      Cuota {deCompra.numero} de {deCompra.cantidad} de{" "}
      <span className="text-foreground">{deCompra.emisorNombre}</span>
      {elegida && " (elegida a mano)"}
      {deCompra.nueva &&
        `. Convierte el gasto del ${formatearFechaCorta(deCompra.fechaCompra)} (${formatearPesos(deCompra.nueva.total)}) en una compra en ${deCompra.cantidad} cuotas${deCompra.nueva.interesPct > 0 ? ` con ${deCompra.nueva.interesPct}% de recargo` : ""}`}
      {distinto &&
        `. Se había calculado en ${formatearPesos(deCompra.importeCalculado!)}: las cuotas que faltan se recalculan con lo cobrado`}
      .
    </p>
  );
}

/** Fecha, rubro, dólares y cuota: lo que identifica la línea, en un renglón. */
function DatosDeLinea({ linea }: { linea: LineaEditable }) {
  const datos: string[] = [formatearFechaCorta(linea.fecha)];
  if (linea.rubro && ETIQUETA_RUBRO[linea.rubro]) datos.push(ETIQUETA_RUBRO[linea.rubro]);
  if (linea.moneda === "USD") {
    datos.push(
      `USD ${linea.montoOriginal}${linea.cotizacion ? ` a ${linea.cotizacion.toFixed(2)}` : ""}`
    );
  }
  if (linea.cuota) {
    datos.push(
      `cuota ${linea.cuota.numero}/${linea.cuota.total}${linea.fechaCompra ? `, compra del ${formatearFechaCorta(linea.fechaCompra)}` : ""}`
    );
  }
  return <p className="text-[12px] text-muted-foreground">{datos.join(" · ")}</p>;
}

function Importe({ linea }: { linea: LineaEditable }) {
  const monto = linea.montoPesos ?? montoFinal(linea);
  return (
    <span className="shrink-0 text-[13.5px] font-medium tabular-nums">
      {monto !== null ? formatearPesos(monto) : `USD ${linea.montoOriginal}`}
    </span>
  );
}

function CampoImporte({
  linea,
  actualizar,
}: {
  linea: LineaEditable;
  actualizar: (cambios: Partial<LineaEditable>) => void;
}) {
  const invalido = montoInvalido(linea);
  return (
    <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
      En pesos
      <Input
        value={linea.montoEditado}
        onChange={(e) => actualizar({ montoEditado: e.target.value })}
        placeholder="$ cobrado"
        inputMode="decimal"
        aria-invalid={invalido}
        className={`h-8 w-28 text-right text-[13px] ${invalido ? "border-destructive text-destructive" : ""}`}
      />
    </label>
  );
}

/** Comercio y categoría con que se va a crear el gasto. */
function DestinoDelGasto({
  linea,
  categorias,
  emisores,
  actualizar,
  onElegirComercio,
}: {
  linea: LineaEditable;
  categorias: Categoria[];
  emisores: EmisorBuscable[];
  actualizar: (cambios: Partial<LineaEditable>) => void;
  onElegirComercio: (comercio: ComercioElegido) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-[12px] text-muted-foreground">Comercio</span>
        <ComercioDeLinea
          id={`comercio-linea-${linea.indice}`}
          comercio={linea.comercio}
          emisores={emisores}
          onElegir={onElegirComercio}
        />
      </div>
      <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
        Categoría
        <select
          value={linea.categoriaId ?? ""}
          onChange={(e) => actualizar({ categoriaId: Number(e.target.value) })}
          className="h-7 max-w-[11rem] rounded-md border border-input bg-background px-1.5 text-[12px] text-foreground"
        >
          {linea.categoriaId === null && <option value="">Elegí una</option>}
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

type PropsFila = {
  linea: LineaEditable;
  elegida: CuotaEsperada | null;
  categorias: Categoria[];
  emisores: EmisorBuscable[];
  actualizar: (cambios: Partial<LineaEditable>) => void;
  onElegirComercio: (comercio: ComercioElegido) => void;
};

/** Una línea que se va a crear como gasto (o una cuota que se va a pagar). */
function FilaParaCargar({
  linea,
  elegida,
  categorias,
  emisores,
  actualizar,
  onElegirComercio,
}: PropsFila) {
  const esDeCompra = !!linea.cuotaCompra || !!elegida;
  const sinCotizacion = linea.estado === "sin_cotizacion";
  return (
    <div className="flex gap-3 py-3">
      <input
        type="checkbox"
        checked={linea.incluir}
        onChange={(e) => actualizar({ incluir: e.target.checked })}
        aria-label={`Cargar ${linea.descripcion}`}
        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
      />
      <div className={`flex min-w-0 flex-1 flex-col gap-2 ${linea.incluir ? "" : "opacity-50"}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-words text-[13.5px] font-medium">{linea.descripcion}</p>
            <DatosDeLinea linea={linea} />
          </div>
          <Importe linea={linea} />
        </div>
        {sinCotizacion && <CampoImporte linea={linea} actualizar={actualizar} />}
        {esDeCompra ? (
          <DetalleCuotaDeCompra linea={linea} elegida={elegida} />
        ) : (
          linea.incluir && (
            <DestinoDelGasto
              linea={linea}
              categorias={categorias}
              emisores={emisores}
              actualizar={actualizar}
              onElegirComercio={onElegirComercio}
            />
          )
        )}
      </div>
    </div>
  );
}

function EnlaceAGasto({ gasto }: { gasto: GastoDeLinea }) {
  return (
    <Link
      href={`/gastos/${gasto.id}`}
      target="_blank"
      className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
    >
      ver
      <ArrowUpRight className="h-3 w-3" />
    </Link>
  );
}

/** En qué no coincide un gasto parecido con la línea, en palabras. */
function diferencias(linea: LineaEditable, gasto: GastoDeLinea): string {
  const partes: string[] = [];
  if (linea.montoPesos !== null) {
    const diferencia = redondearCentavos(linea.montoPesos - gasto.total);
    if (Math.abs(diferencia) >= 0.01) {
      partes.push(
        `el banco cobró ${formatearPesos(Math.abs(diferencia))} ${diferencia > 0 ? "más" : "menos"}`
      );
    }
  }
  const dias = Math.min(
    ...[linea.fecha, linea.fechaCompra].flatMap((f) => (f ? [diasEntre(f, gasto.fecha)] : []))
  );
  if (dias > 0) partes.push(`${dias} ${dias === 1 ? "día" : "días"} de diferencia`);
  if (linea.emisorId !== null && linea.comercio.nombre !== gasto.comercio) {
    partes.push("otro comercio");
  }
  return partes.join(", ");
}

function FilaPosibleDuplicado({
  linea,
  categorias,
  emisores,
  actualizar,
  onElegirComercio,
}: PropsFila) {
  const gasto = linea.gastoExistente!;
  const opcion = (valor: "mismo" | "otra", texto: string) => (
    <button
      type="button"
      aria-pressed={linea.decision === valor}
      onClick={() => actualizar({ decision: valor, incluir: valor === "otra" })}
      className={`rounded-md border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
        linea.decision === valor
          ? "border-primary bg-primary text-primary-foreground"
          : "border-input bg-background hover:bg-muted"
      }`}
    >
      {texto}
    </button>
  );
  return (
    <div className="flex flex-col gap-2.5 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-[13.5px] font-medium">{linea.descripcion}</p>
          <DatosDeLinea linea={linea} />
        </div>
        <Importe linea={linea} />
      </div>
      <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-[12.5px]">
        <p>
          <span className="text-muted-foreground">Se parece a </span>
          <span className="font-medium">{gasto.comercio}</span>
          <span className="text-muted-foreground">
            {" "}· {formatearFechaCorta(gasto.fecha)} · {formatearPesos(gasto.total)}{" "}
          </span>
          <EnlaceAGasto gasto={gasto} />
        </p>
        {diferencias(linea, gasto) && (
          <p className="text-[12px] text-muted-foreground">{diferencias(linea, gasto)}</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {opcion("mismo", "Es ese gasto")}
        {opcion("otra", "Es otra compra: cargarla")}
      </div>
      {linea.decision === "mismo" && (
        <p className="text-[12px] text-muted-foreground">
          No se crea nada: la línea queda vinculada a ese gasto.
        </p>
      )}
      {linea.decision === "otra" && (
        <DestinoDelGasto
          linea={linea}
          categorias={categorias}
          emisores={emisores}
          actualizar={actualizar}
          onElegirComercio={onElegirComercio}
        />
      )}
    </div>
  );
}

function FilaYaCargada({ linea, actualizar }: PropsFila) {
  const gasto = linea.gastoExistente;
  return (
    <div className="flex gap-3 py-2.5">
      <input
        type="checkbox"
        checked={linea.incluir}
        onChange={(e) => actualizar({ incluir: e.target.checked })}
        aria-label={`Cargar ${linea.descripcion} como otro gasto`}
        title="Cargarla igual, como otro gasto"
        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
      />
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <div className="min-w-0">
          <p className="break-words text-[13px]">{linea.descripcion}</p>
          <p className="text-[12px] text-muted-foreground">
            {formatearFechaCorta(linea.fecha)}
            {gasto && (
              <>
                {" "}· es <span className="text-foreground">{gasto.comercio}</span> del{" "}
                {formatearFechaCorta(gasto.fecha)} <EnlaceAGasto gasto={gasto} />
              </>
            )}
            {linea.incluir && " · se carga como otro gasto"}
          </p>
        </div>
        <Importe linea={linea} />
      </div>
    </div>
  );
}

/** Un grupo de la revisión, con su tilde general cuando aplica. */
export function GrupoDeLineas({
  grupo,
  lineas,
  cuotaAsignadaDe,
  categorias,
  emisores,
  actualizar,
  marcarTodas,
  onElegirComercio,
}: {
  grupo: Grupo;
  lineas: LineaEditable[];
  /** La cuota esperada que el usuario asignó a cada línea, por índice. */
  cuotaAsignadaDe: Map<number, CuotaEsperada | null>;
  categorias: Categoria[];
  emisores: EmisorBuscable[];
  actualizar: (indice: number, cambios: Partial<LineaEditable>) => void;
  marcarTodas: (incluir: boolean) => void;
  onElegirComercio: (linea: LineaEditable, comercio: ComercioElegido) => void;
}) {
  const [abierto, setAbierto] = useState(!grupo.plegado);
  const { titulo, descripcion, icono: Icono } = grupo;
  const marcadas = lineas.filter((l) => l.incluir).length;
  const esDuplicados = grupo.estados.includes("posible_duplicado");
  const pendientes = esDuplicados ? duplicadosSinDecidir(lineas).length : 0;
  const Fila = esDuplicados
    ? FilaPosibleDuplicado
    : grupo.estados.includes("ya_registrada")
      ? FilaYaCargada
      : FilaParaCargar;
  const total = lineas.reduce((acc, l) => acc + (l.montoPesos ?? 0), 0);

  return (
    <Card
      className={`gap-0 overflow-visible px-5 py-4 ${
        grupo.destacado ? "ring-amber-500/40" : ""
      }`}
    >
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="flex w-full items-center gap-2 text-left"
      >
        <Icono
          className={`h-4 w-4 shrink-0 ${grupo.destacado ? "text-amber-500" : "text-muted-foreground"}`}
        />
        <span className="text-sm font-semibold">{titulo}</span>
        <Badge variant="secondary">{lineas.length}</Badge>
        <span className="ml-auto text-[12px] tabular-nums text-muted-foreground">
          {pendientes > 0
            ? `${pendientes} sin decidir`
            : formatearPesos(redondearCentavos(total))}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${abierto ? "" : "-rotate-90"}`}
        />
      </button>

      {abierto && (
        <>
          <p className="mt-1.5 text-[12.5px] text-muted-foreground">{descripcion}</p>
          {!esDuplicados && lineas.length > 1 && (
            <label className="mt-3 flex w-fit cursor-pointer items-center gap-3 text-[12px] text-muted-foreground">
              <input
                type="checkbox"
                checked={marcadas === lineas.length}
                ref={(el) => {
                  if (el) el.indeterminate = marcadas > 0 && marcadas < lineas.length;
                }}
                onChange={(e) => marcarTodas(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-primary"
              />
              {marcadas === lineas.length ? "Desmarcar todas" : "Marcar todas"}
            </label>
          )}
          <div className="mt-1 flex flex-col divide-y divide-border">
            {lineas.map((linea) => (
              <Fila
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
        </>
      )}
    </Card>
  );
}

function Dato({ valor, texto, tono }: { valor: number; texto: string; tono?: "aviso" }) {
  return (
    <div
      className={`rounded-lg border px-3 py-2 ${
        tono === "aviso" && valor > 0
          ? "border-amber-500/30 bg-amber-500/5"
          : "border-border bg-muted/30"
      }`}
    >
      <div className="text-lg font-semibold tabular-nums leading-tight">{valor}</div>
      <div className="text-[11.5px] text-muted-foreground">{texto}</div>
    </div>
  );
}

/**
 * Qué estado de cuenta es y qué se encontró en él, de un vistazo: reemplaza
 * al aviso con la cantidad de gastos del período, que sumaba también los
 * pagados en efectivo o con otra tarjeta y no decía nada útil.
 */
export function ResumenAnalisis({
  analisis,
  lineas,
  nombreArchivo,
}: {
  analisis: AnalisisEstadoCuenta;
  lineas: LineaEditable[];
  nombreArchivo: string | null;
}) {
  const { cabecera } = analisis;
  const contar = (...estados: EstadoLinea[]) =>
    lineas.filter((l) => estados.includes(l.estado)).length;
  const titulo = [cabecera.banco ?? "Estado de cuenta", cabecera.tarjeta && `tarjeta ···${cabecera.tarjeta}`]
    .filter(Boolean)
    .join(" · ");
  const compras = lineas.filter((l) => !l.cuota).map((l) => l.fecha).sort();

  return (
    <Card className="gap-3 px-5 py-4">
      <div>
        <div className="text-sm font-semibold">{titulo}</div>
        <p className="text-[12.5px] text-muted-foreground">
          {cabecera.cierre && <>Cierre {formatearFechaLarga(cabecera.cierre)}</>}
          {compras.length > 0 &&
            ` · compras del ${formatearFechaCorta(compras[0])} al ${formatearFechaCorta(compras[compras.length - 1])}`}
          {nombreArchivo && ` · ${nombreArchivo}`}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Dato valor={lineas.length} texto="líneas en el PDF" />
        <Dato valor={contar("ya_registrada")} texto="ya estaban cargadas" />
        <Dato
          valor={contar("posible_duplicado", "sin_cotizacion")}
          texto="para revisar"
          tono="aviso"
        />
        <Dato valor={contar("faltante", "directo", "cuota_compra")} texto="nuevas para cargar" />
      </div>
      {analisis.descuentos.cantidad > 0 && (
        <p className="text-[12px] text-muted-foreground">
          Además trae {analisis.descuentos.cantidad}{" "}
          {analisis.descuentos.cantidad === 1 ? "descuento" : "descuentos"} por{" "}
          {formatearPesos(analisis.descuentos.pesos)}
          {analisis.descuentos.usdSinCotizacion > 0 &&
            ` y USD ${analisis.descuentos.usdSinCotizacion} sin cotización`}
          , que no se cargan como gastos.
        </p>
      )}
    </Card>
  );
}

/** La barra fija de abajo: qué va a pasar al importar, y el botón. */
export function TotalesImportacion({
  lineas,
  importando,
  error,
  onCancelar,
  onImportar,
}: {
  lineas: LineaEditable[];
  importando: boolean;
  error: string | null;
  onCancelar: () => void;
  onImportar: () => void;
}) {
  const seleccionadas = lineasAImportar(lineas);
  const total = seleccionadas.reduce((acc, l) => acc + (montoFinal(l) ?? 0), 0);
  const conMontoInvalido = lineas.filter(montoInvalido).length;
  const vinculadas = lineas.filter(
    (l) =>
      !l.incluir &&
      (l.estado === "ya_registrada" ||
        (l.estado === "posible_duplicado" && l.decision === "mismo"))
  ).length;
  const pendientes = duplicadosSinDecidir(lineas).length;

  const resumen = seleccionadas.length
    ? `Se ${seleccionadas.length === 1 ? "carga 1 gasto" : `cargan ${seleccionadas.length} gastos`} por ${formatearPesos(redondearCentavos(total))}`
    : "No se carga ningún gasto nuevo";

  return (
    <Card className="sticky bottom-20 z-10 flex-row flex-wrap items-center justify-between gap-3 px-5 py-3.5 shadow-lg md:bottom-4">
      <div className="min-w-0 text-[13px]">
        <div className="font-medium">{resumen}</div>
        {vinculadas > 0 && (
          <div className="text-[12px] text-muted-foreground">
            {vinculadas === 1
              ? "1 línea queda vinculada a un gasto que ya tenés"
              : `${vinculadas} líneas quedan vinculadas a gastos que ya tenés`}
          </div>
        )}
        {pendientes > 0 && (
          <div className="text-[12px] font-medium text-amber-600">
            {pendientes === 1
              ? "Falta decidir 1 posible duplicado"
              : `Falta decidir ${pendientes} posibles duplicados`}
          </div>
        )}
        {conMontoInvalido > 0 && (
          <div className="text-[12px] text-destructive">
            {conMontoInvalido === 1
              ? "1 marcada sin un monto en pesos válido queda afuera"
              : `${conMontoInvalido} marcadas sin un monto en pesos válido quedan afuera`}
          </div>
        )}
        {error && <div className="text-[12px] text-destructive">{error}</div>}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={onCancelar} disabled={importando}>
          Cancelar
        </Button>
        <Button onClick={onImportar} disabled={pendientes > 0 || importando}>
          {importando
            ? "Importando..."
            : seleccionadas.length
              ? `Cargar ${seleccionadas.length === 1 ? "1 gasto" : `${seleccionadas.length} gastos`}`
              : "Guardar en el registro"}
        </Button>
      </div>
    </Card>
  );
}
