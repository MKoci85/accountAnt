"use client";

import { desenvolver, mensajeDe } from "@/lib/resultado";
import { useOptimistic, useState, useTransition } from "react";
import { Sparkles, AlertTriangle } from "lucide-react";
import { SeccionColapsable } from "@/components/seccion-colapsable";
import {
  guardarLimitadorIA,
  type EstadoProveedorIA,
} from "@/app/actions/configuracion";
import {
  FilaProveedor,
  MensajeLinea,
  type Mensaje,
} from "@/components/configuracion-ia-proveedor";

/**
 * El limitador se muestra con `useOptimistic` sobre las props: cambia apenas se
 * toca, y al terminar la action vale lo que diga el servidor, así que un error
 * vuelve solo al valor guardado.
 */
export function ConfiguracionIaDialog({
  estado,
  limitador: limitadorGuardado,
}: {
  estado: EstadoProveedorIA;
  limitador: boolean;
}) {
  const [limitador, mostrarLimitador] = useOptimistic(limitadorGuardado);
  const [guardandoLimitador, startLimitador] = useTransition();
  const [mensajeGlobal, setMensajeGlobal] = useState<Mensaje | null>(null);

  function handleLimitador(activo: boolean) {
    setMensajeGlobal(null);
    startLimitador(async () => {
      mostrarLimitador(activo);
      try {
        desenvolver(await guardarLimitadorIA(activo));
      } catch (e) {
        setMensajeGlobal({
          ok: false,
          texto: mensajeDe(e, "No se pudo guardar"),
        });
      }
    });
  }

  return (
    <SeccionColapsable
      icono={Sparkles}
      titulo="Interpretación con IA"
      descripcion="Opcional. El estado de cuenta se lee con un parser propio; la IA es una red de seguridad por si aparece un formato distinto. Antes de cualquier consulta se quitan el número de tarjeta y los datos de contacto."
      abiertaPorDefecto
    >
      <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border/60 px-3 py-2.5">
        <input
          type="checkbox"
          checked={limitador}
          disabled={guardandoLimitador}
          onChange={(e) => handleLimitador(e.target.checked)}
          className="mt-0.5 h-3.5 w-3.5 accent-primary"
        />
        <span>
          <span className="text-[12.5px] font-medium">
            Frenar antes de pasarse de la cuota
          </span>
          <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
            Cuenta consultas por minuto y por día, y tokens por minuto, contra
            los límites del proveedor: así una consulta que el proveedor iba
            a rechazar no se gasta. Desactivarlo saca el freno pero el consumo
            se sigue contando.
          </span>
        </span>
      </label>

      {!estado.guardada && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <p className="text-[12px] text-muted-foreground">
            No hay API key configurada: las funciones con IA no están
            disponibles hasta que cargues una acá abajo.
          </p>
        </div>
      )}

      {mensajeGlobal && (
        <MensajeLinea mensaje={mensajeGlobal} className="mt-3" />
      )}

      <FilaProveedor estado={estado} />
    </SeccionColapsable>
  );
}
