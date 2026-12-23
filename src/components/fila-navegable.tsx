import Link from "next/link";
import { TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/**
 * Una fila de tabla que lleva a otra página. El enlace es el `EnlaceDeFila` de
 * su primera celda, que cubre la fila entera; lo que tenga su propio clic (un
 * botón, una casilla) o un `title` va por encima, con `relative z-10`.
 */
export function FilaNavegable({ className, ...props }: React.ComponentProps<typeof TableRow>) {
  return <TableRow className={cn("relative", className)} {...props} />;
}

/**
 * El enlace de una `FilaNavegable`. Al ser un `<a>` que ocupa toda la fila, el
 * Ctrl+clic, la rueda del mouse y el menú contextual los resuelve el navegador.
 */
export function EnlaceDeFila({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
    >
      {children}
    </Link>
  );
}
