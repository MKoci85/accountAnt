import type { Metadata } from "next";
import Link from "next/link";
import { listarConversaciones } from "@/app/actions/chat-ia";
import { obtenerIADisponible } from "@/app/actions/configuracion";
import { ChatIAView } from "@/components/chat-ia-view";
import { PageContainer } from "@/components/page-container";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Asistente" };

export default async function AsistentePage() {
  const [conversaciones, ia] = await Promise.all([
    listarConversaciones(),
    obtenerIADisponible(),
  ]);

  return (
    <PageContainer maxWidth="6xl">
      <Encabezado />
      <ChatIAView
        conversaciones={conversaciones}
        conversacionActiva={null}
        ia={ia}
      />
    </PageContainer>
  );
}

export function Encabezado() {
  return (
    <div>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/reportes" className="hover:text-foreground">
          Reportes
        </Link>
        <span>/</span>
        <h1 className="font-medium text-foreground">Asistente</h1>
        <Link
          href="/reportes/asistente/registro"
          className="ml-auto text-xs hover:text-foreground"
        >
          Registro
        </Link>
      </div>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Conversá sobre tus gastos con el modelo de IA que elijas al empezar cada
        conversación. Adjuntale un reporte para que razone sobre esos números.
      </p>
    </div>
  );
}
