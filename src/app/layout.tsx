import type { Metadata } from "next";
import { Nav } from "@/components/nav";
import { AvisoBandeja } from "@/components/aviso-bandeja";
import { obtenerResumenBandeja } from "@/app/actions/entrantes";
import { CLASES_HTML } from "./fuentes";
import "./globals.css";

export const metadata: Metadata = {
  title: { template: "%s · AccountAnt", default: "AccountAnt" },
  description: "Seguimiento personal de gastos hormiga",
};

/**
 * Lee la bandeja de entrada en cada pedido: prerenderizado, el aviso quedaría
 * congelado en lo que había al compilar.
 */
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const bandeja = await obtenerResumenBandeja();

  return (
    <html lang="es" className={CLASES_HTML}>
      <body className="min-h-full">
        <div className="flex min-h-screen">
          <Nav bandeja={bandeja.total} />
          <main className="min-w-0 flex-1 pb-20 md:pb-0">
            <AvisoBandeja
              total={bandeja.total}
              atrasados={bandeja.bloqueada ? bandeja.atrasados : 0}
            />
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
