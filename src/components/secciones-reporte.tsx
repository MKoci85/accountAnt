"use client";

import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { StatCard } from "@/components/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  GraficoCategorias,
  GraficoEvolucion,
  GraficoAhorroPotencial,
  categoriasVisibles,
} from "@/components/reportes-graficos";
import type { Reporte } from "@/app/actions/reportes";
import type { FiltrosReporte } from "@/db/tipos";
import { formatearMonto } from "@/lib/formato";

const MAX_FILAS_TABLA = 10;

function PieTabla({ mostradas, total }: { mostradas: number; total: number }) {
  if (total <= mostradas) return null;
  return (
    <p className="mt-2.5 text-[12px] text-muted-foreground">
      Mostrando {mostradas} de {total} — acotá el período o los filtros para ver
      el resto.
    </p>
  );
}

function enlaceAGastos(
  filtros: FiltrosReporte,
  extra: { emisor?: number; item?: { id: number; nombre: string } }
) {
  const params = new URLSearchParams({
    desde: filtros.desde,
    hasta: filtros.hasta,
  });
  if (extra.emisor !== undefined) params.set("emisor", String(extra.emisor));
  if (extra.item) {
    params.set("item", String(extra.item.id));
    params.set("itemNombre", extra.item.nombre);
  }
  return `/gastos?${params.toString()}`;
}

function FilaNavegable({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <TableRow className="cursor-pointer" onClick={() => router.push(href)}>
      {children}
    </TableRow>
  );
}

function SeccionCard({
  titulo,
  descripcion,
  children,
}: {
  titulo: string;
  descripcion?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="py-0">
      <div className="border-b px-5 py-4">
        <div className="text-[15px] font-semibold">{titulo}</div>
        {descripcion && (
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">{descripcion}</p>
        )}
      </div>
      <CardContent className="px-5 py-4">{children}</CardContent>
    </Card>
  );
}

/**
 * Los bloques de /reportes, todos derivados del mismo `Reporte`. Las filas de
 * las tablas llevan a /gastos con las fechas exactas del período, no con un
 * rango con nombre: los rangos de /gastos son relativos a hoy.
 */
export function SeccionesReporte({
  reporte,
  filtros,
}: {
  reporte: Reporte;
  filtros: FiltrosReporte;
}) {
  const { resumen, matriz } = reporte;
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total gastado"
          value={formatearMonto(resumen.totalGastado)}
          hint={`${resumen.cantidadGastos} ${resumen.cantidadGastos === 1 ? "gasto" : "gastos"} · ${resumen.cantidadLineas} ${resumen.cantidadLineas === 1 ? "ítem" : "ítems"}`}
        />
        <StatCard
          label="Gasto hormiga"
          value={formatearMonto(resumen.totalHormiga)}
          hint={`${resumen.porcentajeHormiga}% del total`}
          tone="accent"
        />
        <StatCard
          label="Pagado de más"
          value={formatearMonto(resumen.totalSobreprecio)}
          hint={`${resumen.porcentajeSobreprecio}% del total`}
          tone="accent"
        />
        <StatCard
          label="Podrías ahorrar"
          value={formatearMonto(resumen.potencialAhorro)}
          hint={`${resumen.porcentajePotencialAhorro}% del total del período`}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SeccionCard
          titulo="En qué gastás"
          descripcion="Distribución por categoría, con cuánto de cada una es gasto hormiga."
        >
          <GraficoCategorias categorias={reporte.categorias} />
          <div className="mt-3 flex flex-col gap-2">
            {categoriasVisibles(reporte.categorias).map((c) => (
              <div key={c.clave} className="flex items-center gap-2.5 text-[13px]">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: c.color }}
                />
                <span className="flex-1 truncate">{c.nombre}</span>
                {c.porcentajeHormiga !== null && c.porcentajeHormiga > 0 && (
                  <span className="text-[11.5px] text-destructive">
                    {c.porcentajeHormiga}% hormiga
                  </span>
                )}
                <span className="font-medium">{formatearMonto(c.total)}</span>
                <span className="w-9 text-right text-[11.5px] text-muted-foreground">
                  {c.porcentajeDelTotal}%
                </span>
              </div>
            ))}
          </div>
        </SeccionCard>

        <SeccionCard
          titulo="Cómo viene evolucionando"
          descripcion="Gasto necesario vs. hormiga, mes a mes."
        >
          <GraficoEvolucion evolucion={reporte.evolucionMensual} />
          <div className="mt-3 flex items-center justify-center gap-4 text-[12px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: "var(--chart-1)" }}
              />
              Necesario
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: "var(--chart-2)" }}
              />
              Hormiga
            </span>
          </div>
        </SeccionCard>
      </div>

      {reporte.evolucionMensual.length > 1 && (
        <SeccionCard
          titulo="Cuánto dejaste de ahorrar"
          descripcion="Gasto hormiga + sobreprecio de cada mes: lo que se podría haber ahorrado comprando mejor."
        >
          <GraficoAhorroPotencial evolucion={reporte.evolucionMensual} />
          {(() => {
            const ultimo = reporte.evolucionMensual[reporte.evolucionMensual.length - 1];
            if (ultimo.ahorroVsMesAnterior == null) return null;
            const empeoro = ultimo.ahorroVsMesAnterior > 0;
            const sinCambio = ultimo.ahorroVsMesAnterior === 0;
            return (
              <p className="mt-3 text-center text-[13px]">
                {sinCambio ? (
                  <span className="text-muted-foreground">
                    Mismo ahorro potencial que el mes anterior.
                  </span>
                ) : (
                  <>
                    <span className={empeoro ? "font-medium text-destructive" : "font-medium text-accent-foreground"}>
                      {empeoro ? "+" : "−"}
                      {formatearMonto(Math.abs(ultimo.ahorroVsMesAnterior))}
                    </span>{" "}
                    <span className="text-muted-foreground">
                      {empeoro
                        ? "más sobre la mesa que el mes anterior"
                        : "menos sobre la mesa que el mes anterior — buen mes"}
                    </span>
                  </>
                )}
              </p>
            );
          })()}
        </SeccionCard>
      )}

      <SeccionCard
        titulo="Dónde está el ahorro más fácil"
        descripcion="Cruce entre lo evitable (hormiga) y lo que se pagó caro. El cuadrante rojo es plata que se recupera sin resignar nada necesario."
      >
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: "Hormiga y caro", valor: matriz.hormigaCaro, destacar: true, nota: "evitable y mal comprado" },
            { label: "Hormiga, buen precio", valor: matriz.hormigaBuenPrecio, destacar: false, nota: "evitable" },
            { label: "Necesario, caro", valor: matriz.necesarioCaro, destacar: false, nota: "comprable más barato" },
            { label: "Necesario, buen precio", valor: matriz.necesarioBuenPrecio, destacar: false, nota: "gasto sano" },
          ].map((c) => (
            <div
              key={c.label}
              className={`rounded-lg px-4 py-3 ring-1 ${
                c.destacar
                  ? "bg-destructive/10 ring-destructive/30"
                  : "bg-muted/40 ring-border"
              }`}
            >
              <div className="text-[12px] text-muted-foreground">{c.label}</div>
              <div
                className={`mt-1 text-xl font-semibold ${c.destacar ? "text-destructive" : ""}`}
              >
                {formatearMonto(c.valor)}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">{c.nota}</div>
            </div>
          ))}
        </div>
      </SeccionCard>

      {reporte.itemsSobreprecio.length > 0 && (
        <SeccionCard
          titulo="Qué estás pagando de más"
          descripcion="Productos comprados por encima de su precio más bajo conocido, y dónde conseguirlos mejor."
        >
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ítem</TableHead>
                  <TableHead className="text-right">Compras caras</TableHead>
                  <TableHead className="text-right">Pagado</TableHead>
                  <TableHead className="text-right">De más</TableHead>
                  <TableHead>Más barato en</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reporte.itemsSobreprecio.slice(0, MAX_FILAS_TABLA).map((i) => (
                  <FilaNavegable
                    key={i.itemCatalogoId}
                    href={enlaceAGastos(filtros, { item: { id: i.itemCatalogoId, nombre: i.nombre } })}
                  >
                    <TableCell>
                      <div className="font-medium">{i.nombre}</div>
                      {i.marca && (
                        <div className="text-[11.5px] text-muted-foreground">{i.marca}</div>
                      )}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {i.comprasConSobreprecio}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatearMonto(i.totalPagado)}
                    </TableCell>
                    <TableCell className="text-right font-medium text-destructive">
                      +{formatearMonto(i.pagadoDeMas)}
                    </TableCell>
                    <TableCell>
                      <div className="text-[12.5px]">{i.dondeEstaMasBarato}</div>
                      <div className="text-[11.5px] text-muted-foreground">
                        a {formatearMonto(i.precioMinimoConocido)}{" "}
                        {i.unidadReferencia}
                      </div>
                    </TableCell>
                  </FilaNavegable>
                ))}
              </TableBody>
            </Table>
          </div>
          <PieTabla
            mostradas={MAX_FILAS_TABLA}
            total={reporte.itemsSobreprecio.length}
          />
        </SeccionCard>
      )}

      <SeccionCard
        titulo="Dónde comprás"
        descripcion="Cuánto dejás en cada comercio, con qué frecuencia y qué proporción es gasto hormiga."
      >
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Comercio</TableHead>
                <TableHead className="text-right">Visitas</TableHead>
                <TableHead className="text-right">Ticket prom.</TableHead>
                <TableHead className="text-right">Hormiga</TableHead>
                <TableHead className="text-right">De más</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reporte.comercios.slice(0, MAX_FILAS_TABLA).map((c) => (
                <FilaNavegable
                  key={c.emisorId}
                  href={enlaceAGastos(filtros, { emisor: c.emisorId })}
                >
                  <TableCell className="font-medium">{c.nombre}</TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {c.visitas}
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {formatearMonto(c.ticketPromedio)}
                  </TableCell>
                  <TableCell className="text-right">
                    {c.porcentajeHormiga > 0 ? (
                      <Badge
                        variant="secondary"
                        className="bg-destructive/10 text-destructive"
                      >
                        {c.porcentajeHormiga}%
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {c.pagadoDeMas > 0 ? (
                      <span className="text-destructive">
                        +{formatearMonto(c.pagadoDeMas)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-medium">
                    {formatearMonto(c.total)}
                  </TableCell>
                </FilaNavegable>
              ))}
            </TableBody>
          </Table>
        </div>
        <PieTabla
          mostradas={MAX_FILAS_TABLA}
          total={reporte.comercios.length}
        />
      </SeccionCard>
    </>
  );
}
