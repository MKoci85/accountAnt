import type { Metadata } from "next";
import {
  obtenerEstadoIA,
  obtenerLimitadorIA,
  obtenerConfigAvanzada,
  obtenerAjustesBandeja,
} from "@/app/actions/configuracion";
import { ConfiguracionIaDialog } from "@/components/configuracion-ia-dialog";
import { obtenerEstadoWhatsapp } from "@/app/actions/whatsapp";
import { ConfiguracionWhatsapp } from "@/components/configuracion-whatsapp";
import { ConfiguracionBandeja } from "@/components/configuracion-bandeja";
import { ConfiguracionUmbralesDialog } from "@/components/configuracion-umbrales-dialog";
import { ConfiguracionEndpointsDialog } from "@/components/configuracion-endpoints-dialog";
import { SeccionRespaldo } from "@/components/seccion-respaldo";
import { obtenerEstadoRespaldo } from "@/lib/respaldo-server";
import { PageContainer } from "@/components/page-container";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Ajustes" };

export default async function AjustesPage() {
  const estadoIA = await obtenerEstadoIA();
  const limitador = await obtenerLimitadorIA();
  const configAvanzada = await obtenerConfigAvanzada();
  const ajustesBandeja = await obtenerAjustesBandeja();
  const whatsapp = await obtenerEstadoWhatsapp();
  const respaldo = await obtenerEstadoRespaldo();
  const carpetaConClaves = respaldo.ajustes.incluirClaves
    ? respaldo.ajustes.carpeta
    : null;

  return (
    <PageContainer>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Ajustes</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Configuración de la app.
        </p>
      </div>

      <ConfiguracionIaDialog
        activo={estadoIA.activo}
        estados={estadoIA.estados}
        limitador={limitador}
        carpetaConClaves={carpetaConClaves}
      />

      <ConfiguracionBandeja ajustes={ajustesBandeja} />
      <ConfiguracionWhatsapp estado={whatsapp} carpetaConClaves={carpetaConClaves} />
      <SeccionRespaldo estado={respaldo} />
      <ConfiguracionUmbralesDialog inicial={configAvanzada} />
      <ConfiguracionEndpointsDialog inicial={configAvanzada} />
    </PageContainer>
  );
}
