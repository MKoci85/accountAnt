import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/page-container";
import { BotonCargarMovil } from "@/components/boton-cargar-movil";
import { obtenerResumenDashboard } from "@/app/actions/gastos";
import { contarGruposItemsSimilares } from "@/app/actions/items-catalogo";
import { obtenerResumenBandeja } from "@/app/actions/entrantes";
import {
  formatearMonto,
  formatearFechaLarga,
  formatearFechaCorta,
  nombreMes,
  redondearCentavos,
} from "@/lib/formato";

export const dynamic = "force-dynamic";

function TotalGrande({ monto }: { monto: number }) {
  const [entero, centavos] = formatearMonto(monto).split(",");
  return (
    <div className="mt-1.5 text-[38px] font-semibold leading-tight tracking-[-0.025em] md:text-[46px]">
      {entero}
      {centavos && (
        <span className="text-[22px] tracking-[-0.01em] text-muted-foreground md:text-[26px]">
          ,{centavos}
        </span>
      )}
    </div>
  );
}

export default async function Home() {
  const [resumen, gruposItemsSimilares, bandeja] = await Promise.all([
    obtenerResumenDashboard(),
    contarGruposItemsSimilares(),
    obtenerResumenBandeja(),
  ]);
  const necesario = redondearCentavos(resumen.totalMes - resumen.totalHormiga);
  const anchoHormiga =
    resumen.totalMes > 0
      ? Math.max((resumen.totalHormiga / resumen.totalMes) * 100, resumen.totalHormiga > 0 ? 1 : 0)
      : 0;

  const revisiones = [
    {
      cantidad: bandeja.total,
      href: "/bandeja",
      texto: bandeja.total === 1 ? "Comprobante en la bandeja" : "Comprobantes en la bandeja",
      detalle: bandeja.bloqueada
        ? "hay de un mes anterior: la carga manual está bloqueada"
        : "todavía no son gastos",
      urgente: bandeja.bloqueada,
    },
    {
      cantidad: resumen.gastosSinRevisar,
      href: "/gastos?automaticos=1",
      texto: resumen.gastosSinRevisar === 1 ? "Gasto guardado solo" : "Gastos guardados solos",
      detalle: "miralos por si alguno era hormiga",
      urgente: false,
    },
    {
      cantidad: resumen.emisoresPendientes,
      href: "/catalogos?comercios=1",
      texto:
        resumen.emisoresPendientes === 1
          ? "Comercio sin proveedor de CFE"
          : "Comercios sin proveedor de CFE",
      detalle: "falta completar el proveedor",
      urgente: false,
    },
    {
      cantidad: resumen.gruposGastosCombinables,
      href: "/gastos?combinables=1",
      texto:
        resumen.gruposGastosCombinables === 1
          ? "Grupo de gastos para combinar"
          : "Grupos de gastos para combinar",
      detalle: "mismo comercio y misma fecha",
      urgente: false,
    },
    {
      cantidad: gruposItemsSimilares,
      href: "/catalogos?similares=1",
      texto:
        gruposItemsSimilares === 1
          ? "Grupo de ítems similares"
          : "Grupos de ítems similares",
      detalle: "mismo nombre, marca y presentación",
      urgente: false,
    },
  ].filter((r) => r.cantidad > 0);

  return (
    <PageContainer maxWidth="6xl" gap={7}>
      <div>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[13px] text-muted-foreground">
              {formatearFechaLarga(new Date())}
            </div>
            <TotalGrande monto={resumen.totalMes} />
            <div className="mt-1.5 text-sm text-muted-foreground">
              gastados en {nombreMes().toLowerCase()} · {resumen.cantidadGastosMes}{" "}
              {resumen.cantidadGastosMes === 1 ? "gasto" : "gastos"}
              {resumen.cuotasPorPagar.cuotas > 0 &&
                ` · ${formatearMonto(resumen.cuotasPorPagar.pesos)} en cuotas por pagar`}
            </div>
          </div>
          <Button
            size="lg"
            className="hidden md:inline-flex"
            nativeButton={false}
            render={<Link href="/gastos/nuevo">Cargar gasto</Link>}
          />
        </div>

        {resumen.totalMes > 0 && (
          <div className="mt-6">
            <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary" style={{ width: `${100 - anchoHormiga}%` }} />
              {anchoHormiga > 0 && (
                <div className="h-full bg-destructive" style={{ width: `${anchoHormiga}%` }} />
              )}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-destructive" />
                Hormiga
                <span className="font-semibold text-foreground">
                  {formatearMonto(resumen.totalHormiga)}
                </span>
                · {resumen.porcentajeHormiga}%
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-primary" />
                Necesario
                <span className="font-semibold text-foreground">{formatearMonto(necesario)}</span>
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
        <section className="min-w-0 lg:order-none order-last">
          <div className="mb-1.5 flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold">Gastos recientes</h2>
            <Link href="/gastos" className="text-[13px] text-primary hover:underline">
              Ver todos
            </Link>
          </div>
          {resumen.gastosRecientes.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              Todavía no cargaste ningún gasto este mes.
            </p>
          ) : (
            <div className="divide-y divide-border/60">
              {resumen.gastosRecientes.map((g) => {
                const color = g.categorias.find((c) => c.color)?.color;
                const nombres = g.categorias.map((c) => c.nombre);
                return (
                  <Link
                    key={g.id}
                    href={`/gastos/${g.id}`}
                    className="group grid grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-3 py-3"
                  >
                    <span className="text-[13px] text-muted-foreground">
                      {formatearFechaCorta(g.fecha)}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium group-hover:text-accent-foreground">
                        {g.emisorNombre}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-muted-foreground/50"
                          style={color ? { backgroundColor: color } : undefined}
                        />
                        <span className="truncate">
                          {nombres.length > 0 &&
                            `${nombres.slice(0, 2).join(", ")}${nombres.length > 2 ? ` y ${nombres.length - 2} más` : ""} · `}
                          {g.cantidadItems} {g.cantidadItems === 1 ? "ítem" : "ítems"}
                          {g.sinComprobante && " · sin comprobante"}
                          {g.enCuotas && ` · en ${g.enCuotas.cantidad} cuotas, no suma`}
                          {g.cuotaDe && ` · cuota ${g.cuotaDe.numero}/${g.cuotaDe.cantidad}`}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`text-right text-sm font-medium ${g.enCuotas ? "text-muted-foreground" : ""}`}
                    >
                      {formatearMonto(g.montoTotal)}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <section className="min-w-0">
          <h2 className="mb-1.5 text-[15px] font-semibold">Para revisar</h2>
          {revisiones.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">Nada pendiente.</p>
          ) : (
            <div className="divide-y divide-border/60">
              {revisiones.map((r) => (
                <Link
                  key={r.href}
                  href={r.href}
                  className="group grid grid-cols-[36px_minmax(0,1fr)_16px] items-center gap-2.5 py-3"
                >
                  <span
                    className={`text-xl font-semibold tracking-tight ${r.urgente ? "text-destructive" : ""}`}
                  >
                    {r.cantidad}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium group-hover:text-accent-foreground">
                      {r.texto}
                    </div>
                    <div className="mt-px text-[12.5px] text-muted-foreground">{r.detalle}</div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground/60" />
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <BotonCargarMovil />
    </PageContainer>
  );
}
