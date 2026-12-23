import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listarCategorias } from "@/app/actions/categorias";
import { obtenerIADisponible } from "@/app/actions/configuracion";
import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  obtenerEntranteParaRevision,
  obtenerResumenBandeja,
} from "@/app/actions/entrantes";
import { NuevoGastoForm } from "@/components/nuevo-gasto-form";
import { PageContainer } from "@/components/page-container";
import { leerAjuste } from "@/lib/config-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Cargar gasto" };

/**
 * Con `?entrante=N` abre la revisión de un comprobante de la bandeja. Uno que
 * ya se resolvió o se descartó manda de vuelta a la bandeja en vez de abrir un
 * formulario vacío que parece el suyo.
 */
export default async function NuevoGastoPage({
  searchParams,
}: {
  searchParams: Promise<{ entrante?: string }>;
}) {
  const entranteId = Number((await searchParams).entrante);
  const [categorias, ia, bandeja, entrante, umbralCuotas] = await Promise.all([
    listarCategorias(),
    obtenerIADisponible(),
    obtenerResumenBandeja(),
    Number.isInteger(entranteId) && entranteId > 0
      ? obtenerEntranteParaRevision(entranteId)
      : null,
    leerAjuste("umbralCompraEnCuotas"),
  ]);
  if (entranteId && !entrante) redirect("/bandeja");

  return (
    <PageContainer maxWidth="6xl">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span>Inicio</span>
        <span>/</span>
        <h1 className="font-medium text-foreground">Cargar gasto</h1>
      </div>

      {!entrante && bandeja.bloqueada ? (
        <Card className="items-start gap-3 px-5 py-5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Lock className="h-4 w-4 text-muted-foreground" />
            La carga de gastos está bloqueada
          </div>
          <p className="text-sm text-muted-foreground">
            {bandeja.atrasados === 1
              ? "Queda 1 comprobante de un mes anterior"
              : `Quedan ${bandeja.atrasados} comprobantes de un mes anterior`}{" "}
            en la bandeja de entrada. Hasta que se guarden o se descarten no se
            pueden cargar gastos nuevos, para que ese mes no quede incompleto.
          </p>
          <Button
            nativeButton={false}
            render={<Link href="/bandeja">Ir a la bandeja</Link>}
          />
        </Card>
      ) : (
        <NuevoGastoForm
          categorias={categorias}
          hayApiKeyIA={ia?.lecturas ?? false}
          entranteInicial={entrante ?? undefined}
          umbralCuotas={umbralCuotas}
        />
      )}
    </PageContainer>
  );
}
