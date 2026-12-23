import { Badge } from "@/components/ui/badge";

export type TipoBadgeLinea =
  | "hormiga"
  | "sobreprecio"
  | "precioBase"
  | "pesoDesconocido"
  | "oferta";

const ESTILOS: Record<TipoBadgeLinea, string> = {
  hormiga: "bg-hormiga/10 text-hormiga",
  sobreprecio: "bg-sobreprecio/15 text-sobreprecio",
  precioBase: "bg-primary/15 text-primary",
  pesoDesconocido: "bg-amber-500/15 text-amber-500",
  oferta: "bg-chart-3/15 text-chart-3",
};

const ESTILO_NECESARIO = "bg-accent text-accent-foreground";

const ETIQUETAS: Record<TipoBadgeLinea, string> = {
  hormiga: "Hormiga",
  sobreprecio: "Sobreprecio",
  precioBase: "Subió de precio",
  pesoDesconocido: "Sin peso",
  oferta: "Oferta",
};

export function BadgeLinea({
  tipo,
  activo = true,
  etiquetaInactiva,
  className,
}: {
  tipo: TipoBadgeLinea;
  activo?: boolean;
  etiquetaInactiva?: string;
  className?: string;
}) {
  const etiqueta = activo
    ? ETIQUETAS[tipo]
    : (etiquetaInactiva ??
      (tipo === "hormiga" ? "Necesario" : ETIQUETAS[tipo]));
  const estilo = activo
    ? ESTILOS[tipo]
    : tipo === "hormiga"
      ? ESTILO_NECESARIO
      : "bg-muted text-muted-foreground";

  return (
    <Badge variant="secondary" className={`${estilo} ${className ?? ""}`.trim()}>
      {etiqueta}
    </Badge>
  );
}
