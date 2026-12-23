import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { listarGastos } from "@/app/actions/gastos";
import { listarCategorias } from "@/app/actions/categorias";
import { listarEmisores } from "@/app/actions/emisores";
import { GastosView } from "@/components/gastos-view";
import { PageContainer } from "@/components/page-container";
import { BotonCargarMovil } from "@/components/boton-cargar-movil";
import { hoyISO } from "@/lib/formato";
import { consultaDesdeURL } from "@/lib/filtros-gastos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Gastos" };

export default async function GastosPage({ searchParams }: PageProps<"/gastos">) {
  const params = new URLSearchParams();
  for (const [clave, valor] of Object.entries(await searchParams)) {
    const primero = Array.isArray(valor) ? valor[0] : valor;
    if (primero !== undefined) params.set(clave, primero);
  }
  const [listado, categorias, emisores] = await Promise.all([
    listarGastos(consultaDesdeURL(params)),
    listarCategorias(),
    listarEmisores(),
  ]);

  return (
    <PageContainer maxWidth="6xl">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Gastos</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {listado.registrados} {listado.registrados === 1 ? "registrado" : "registrados"} en total
          </p>
        </div>
        <Button
          size="lg"
          className="hidden md:inline-flex"
          nativeButton={false}
          render={<Link href="/gastos/nuevo">Cargar gasto</Link>}
        />
      </div>

      <GastosView
        listado={listado}
        categorias={categorias}
        emisores={emisores.filter((e) => !e.esGenerico)}
        hoy={hoyISO()}
      />

      <BotonCargarMovil />
    </PageContainer>
  );
}
