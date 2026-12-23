"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Receipt,
  BarChart3,
  Settings2,
  CreditCard,
  Inbox,
  Repeat,
  SlidersHorizontal,
} from "lucide-react";

type Enlace = { href: string; label: string; icon: typeof Receipt };

const grupos: { titulo: string | null; links: Enlace[] }[] = [
  { titulo: null, links: [{ href: "/", label: "Inicio", icon: LayoutDashboard }] },
  {
    titulo: "Registrar",
    links: [
      { href: "/gastos", label: "Gastos", icon: Receipt },
      { href: "/bandeja", label: "Bandeja", icon: Inbox },
      { href: "/gastos-fijos", label: "Fijos", icon: Repeat },
      { href: "/estado-cuenta", label: "Tarjeta", icon: CreditCard },
    ],
  },
  {
    titulo: "Analizar",
    links: [{ href: "/reportes", label: "Reportes", icon: BarChart3 }],
  },
  {
    titulo: "Configurar",
    links: [
      { href: "/catalogos", label: "Catálogos", icon: Settings2 },
      { href: "/ajustes", label: "Ajustes", icon: SlidersHorizontal },
    ],
  },
];

const linksMobile = grupos
  .flatMap((g) => g.links)
  .filter((l) => l.href !== "/ajustes" && l.href !== "/bandeja");

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** @param bandeja comprobantes esperando en la bandeja de entrada. */
export function Nav({ bandeja }: { bandeja: number }) {
  const pathname = usePathname();

  return (
    <>
      <aside className="hidden md:sticky md:top-0 md:flex md:h-screen md:w-52 md:shrink-0 md:flex-col md:gap-7 border-r border-sidebar-border/60 bg-sidebar px-4 py-6 text-sidebar-foreground">
        <div className="flex items-center gap-2 px-2">
          <span
            aria-hidden
            className="marca-hormiga h-7 w-7 shrink-0 bg-sidebar-primary"
          />
          <span className="text-base font-semibold tracking-tight">
            AccountAnt
          </span>
        </div>

        {grupos.map((grupo) => (
          <nav
            key={grupo.titulo ?? "inicio"}
            aria-label={grupo.titulo ?? "Principal"}
            className="flex flex-col gap-px"
          >
            {grupo.titulo && (
              <div className="px-2.5 pb-1.5 text-xs text-sidebar-foreground/60">
                {grupo.titulo}
              </div>
            )}
            {grupo.links.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-sm font-medium transition-colors ${
                    active
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                  {href === "/bandeja" && bandeja > 0 && (
                    <span className="ml-auto text-xs text-amber-500">{bandeja}</span>
                  )}
                </Link>
              );
            })}
          </nav>
        ))}

        <div className="mt-auto px-2.5 text-xs text-sidebar-foreground/60">
          Uso local
        </div>
      </aside>

      <nav
        aria-label="Menú"
        className="md:hidden fixed inset-x-0 bottom-0 z-10 flex items-center justify-around border-t border-border bg-sidebar px-2 py-2 text-sidebar-foreground"
      >
        {linksMobile.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex flex-col items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-medium ${
                active
                  ? "text-sidebar-accent-foreground"
                  : "text-sidebar-foreground/60"
              }`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
