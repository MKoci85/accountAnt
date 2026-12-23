import type { Metadata } from "next";
import { obtenerReporte } from "@/app/actions/reportes";
import { listarCategorias } from "@/app/actions/categorias";
import { listarEmisores } from "@/app/actions/emisores";
import { obtenerIADisponible } from "@/app/actions/configuracion";
import { ReportesView } from "@/components/reportes-view";
import { PageContainer } from "@/components/page-container";
import { consultaReporteDesdeURL, filtrosDeConsulta } from "@/lib/filtros-reporte";
import { hoyISO } from "@/lib/formato";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Reportes" };

export default async function ReportesPage({ searchParams }: PageProps<"/reportes">) {
  const params = new URLSearchParams();
  for (const [clave, valor] of Object.entries(await searchParams)) {
    const primero = Array.isArray(valor) ? valor[0] : valor;
    if (primero !== undefined) params.set(clave, primero);
  }
  const [categorias, emisores, ia] = await Promise.all([
    listarCategorias(),
    listarEmisores(),
    obtenerIADisponible(),
  ]);
  const hoy = hoyISO();
  const filtros = filtrosDeConsulta(
    consultaReporteDesdeURL(params, categorias, emisores),
    hoy
  );

  return (
    <PageContainer>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Reportes</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          En qué se va la plata y dónde hay margen para ahorrar.
        </p>
      </div>

      <ReportesView
        reporte={await obtenerReporte(filtros)}
        filtros={filtros}
        categorias={categorias}
        emisores={emisores}
        ia={ia}
        hoy={hoy}
      />
    </PageContainer>
  );
}
