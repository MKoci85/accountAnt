"use client";

import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Reporte } from "@/app/actions/reportes";
import { formatearMonto } from "@/lib/formato";

const COLORES_SIN_ASIGNAR = [
  "#79b4bd",
  "#8fae87",
  "#a180ab",
  "#7f97c9",
  "#b58a6a",
  "#6ba587",
];

export const MAX_CATEGORIAS_VISIBLES = 6;

export type CategoriaVisible = {
  clave: string;
  nombre: string;
  total: number;
  color: string;
  porcentajeDelTotal: number;
  porcentajeHormiga: number | null;
};

/**
 * Las categorías que se dibujan, con las demás juntas en "Otras". A una sin
 * color propio le toca uno que no use otra de las que se ven; el ocre no está
 * entre ellos porque es el de lo hormiga.
 */
export function categoriasVisibles(
  categorias: Reporte["categorias"],
): CategoriaVisible[] {
  const principales = categorias.slice(0, MAX_CATEGORIAS_VISIBLES);
  const usados = new Set(principales.map((c) => c.color?.toLowerCase()));
  const libres = COLORES_SIN_ASIGNAR.filter((c) => !usados.has(c));
  const sinColor = principales.filter((c) => !c.color);
  const visibles = principales.map((c) => ({
    clave: String(c.categoriaId),
    nombre: c.nombre,
    total: c.total,
    color: c.color ?? libres[sinColor.indexOf(c)],
    porcentajeDelTotal: c.porcentajeDelTotal,
    porcentajeHormiga: c.porcentajeHormiga,
  }));

  const resto = categorias.slice(MAX_CATEGORIAS_VISIBLES);
  if (!resto.length) return visibles;

  return [
    ...visibles,
    {
      clave: "otras",
      nombre: `Otras (${resto.length})`,
      total: resto.reduce((acc, c) => acc + c.total, 0),
      color: "var(--muted-foreground)",
      porcentajeDelTotal: resto.reduce(
        (acc, c) => acc + c.porcentajeDelTotal,
        0,
      ),
      porcentajeHormiga: null,
    },
  ];
}

function nombreMes(mesISO: string) {
  const [anio, mes] = mesISO.split("-").map(Number);
  return new Date(anio, mes - 1, 1).toLocaleDateString("es-UY", {
    month: "short",
    year: "2-digit",
  });
}

function etiquetaEje(valor: number) {
  if (valor < 1000) return String(valor);
  return `${(valor / 1000).toLocaleString("es-UY", { maximumFractionDigits: 2 })}k`;
}

const estiloTooltip = {
  backgroundColor: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "0.5rem",
  fontSize: "12.5px",
  color: "var(--popover-foreground)",
};

export function GraficoCategorias({
  categorias,
}: {
  categorias: Reporte["categorias"];
}) {
  if (!categorias.length) return null;

  const datos = categoriasVisibles(categorias);

  return (
    <ResponsiveContainer width="100%" height={240}>
      <PieChart>
        <Pie
          data={datos}
          dataKey="total"
          nameKey="nombre"
          innerRadius={55}
          outerRadius={95}
          paddingAngle={2}
          stroke="var(--card)"
        >
          {datos.map((d) => (
            <Cell key={d.clave} fill={d.color} />
          ))}
        </Pie>
        <Tooltip
          contentStyle={estiloTooltip}
          formatter={(valor) => formatearMonto(Number(valor))}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function GraficoEvolucion({
  evolucion,
}: {
  evolucion: Reporte["evolucionMensual"];
}) {
  if (!evolucion.length) return null;

  const datos = evolucion.map((m) => ({
    mes: nombreMes(m.mes),
    Necesario: m.necesario,
    Hormiga: m.hormiga,
  }));

  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={datos}>
        <XAxis
          dataKey="mes"
          stroke="var(--muted-foreground)"
          fontSize={11.5}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          stroke="var(--muted-foreground)"
          fontSize={11.5}
          tickLine={false}
          axisLine={false}
          tickFormatter={etiquetaEje}
        />
        <Tooltip
          contentStyle={estiloTooltip}
          cursor={{ fill: "var(--muted)", opacity: 0.4 }}
          formatter={(valor) => formatearMonto(Number(valor))}
        />
        <Bar dataKey="Necesario" stackId="g" fill="var(--chart-1)" radius={[0, 0, 0, 0]} />
        <Bar dataKey="Hormiga" stackId="g" fill="var(--hormiga)" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function GraficoAhorroPotencial({
  evolucion,
}: {
  evolucion: Reporte["evolucionMensual"];
}) {
  if (!evolucion.length) return null;

  const datos = evolucion.map((m) => ({
    mes: nombreMes(m.mes),
    "Podrías haber ahorrado": m.potencialAhorro,
  }));

  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={datos}>
        <XAxis
          dataKey="mes"
          stroke="var(--muted-foreground)"
          fontSize={11.5}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          stroke="var(--muted-foreground)"
          fontSize={11.5}
          tickLine={false}
          axisLine={false}
          tickFormatter={etiquetaEje}
        />
        <Tooltip
          contentStyle={estiloTooltip}
          cursor={{ fill: "var(--muted)", opacity: 0.4 }}
          formatter={(valor) => formatearMonto(Number(valor))}
        />
        <Bar
          dataKey="Podrías haber ahorrado"
          fill="var(--hormiga)"
          radius={[4, 4, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
