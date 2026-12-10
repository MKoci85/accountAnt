import Link from "next/link";
import { Plus } from "lucide-react";

/** "Cargar gasto" en el celular: flota sobre la barra de navegación de abajo. */
export function BotonCargarMovil() {
  return (
    <Link
      href="/gastos/nuevo"
      aria-label="Cargar gasto"
      className="fixed right-4 bottom-20 z-20 flex h-13 w-13 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-black/40 md:hidden"
    >
      <Plus className="h-5.5 w-5.5" />
    </Link>
  );
}
