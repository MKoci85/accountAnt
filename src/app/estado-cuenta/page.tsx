import type { Metadata } from "next";
import { listarCategorias } from "@/app/actions/categorias";
import { listarEmisores } from "@/app/actions/emisores";
import { obtenerIADisponible } from "@/app/actions/configuracion";
import {
  listarEstadosCuenta,
  obtenerBorradorEstadoCuenta,
} from "@/app/actions/estado-cuenta";
import { EstadoCuentaView } from "@/components/estado-cuenta-view";
import { PageContainer } from "@/components/page-container";
import { RegistroEstadosCuenta } from "@/components/registro-estados-cuenta";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Estado de cuenta" };

export default async function EstadosCuentaPage() {
  const [categorias, emisores, ia, borrador, estados] = await Promise.all([
    listarCategorias(),
    listarEmisores(),
    obtenerIADisponible(),
    obtenerBorradorEstadoCuenta(),
    listarEstadosCuenta(),
  ]);

  return (
    <PageContainer>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          Estado de cuenta
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Subí el PDF del resumen de la tarjeta. Cada línea se cruza con lo que
          ya cargaste: lo que ya está queda vinculado, lo que falta se carga y,
          si algo se parece a un gasto tuyo sin coincidir del todo, te pregunta
          antes. Imprimilo con el encabezado: la fecha de cierre hace falta.
        </p>
      </div>

      <EstadoCuentaView
        categorias={categorias}
        emisores={emisores.map(({ id, nombre, ruc }) => ({ id, nombre, ruc }))}
        hayApiKeyIA={ia?.lecturas ?? false}
        borradorInicial={borrador}
      />

      <RegistroEstadosCuenta estados={estados} />
    </PageContainer>
  );
}
