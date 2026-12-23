"use client";

import { desenvolver, mensajeDe } from "@/lib/resultado";
import { useOptimistic, useState, useTransition } from "react";
import { DatabaseBackup } from "lucide-react";
import { Select } from "@/components/ui/select";
import { CampoTexto } from "@/components/configuracion-endpoints-dialog";
import { SeccionColapsable } from "@/components/seccion-colapsable";
import { guardarAjustesRespaldo } from "@/app/actions/configuracion";
import { formatearFechaCorta } from "@/lib/formato";
import {
  FRECUENCIAS_RESPALDO,
  RESPALDO_POR_DEFECTO,
  type AjustesRespaldo,
} from "@/lib/respaldo.mjs";
import type { EstadoRespaldo } from "@/lib/respaldo-server";

function fechaYHora(iso: string) {
  return `${formatearFechaCorta(iso.slice(0, 10))} a las ${iso.slice(11, 16)}`;
}

/** Dónde y cada cuánto se hace el backup, si lleva las claves y cómo salió el último. */
export function SeccionRespaldo({ estado }: { estado: EstadoRespaldo }) {
  const [ajustes, aplicar] = useOptimistic(
    estado.ajustes,
    (actuales, cambio: Partial<AjustesRespaldo>) => ({ ...actuales, ...cambio })
  );
  const [error, setError] = useState<string | null>(null);
  const [guardando, startGuardado] = useTransition();

  function cambiar(cambio: Partial<AjustesRespaldo>) {
    setError(null);
    startGuardado(async () => {
      aplicar(cambio);
      try {
        desenvolver(await guardarAjustesRespaldo(cambio));
      } catch (e) {
        setError(mensajeDe(e, "No se pudo guardar"));
      }
    });
  }

  return (
    <SeccionColapsable
      icono={DatabaseBackup}
      titulo="Backup"
      descripcion="Una copia de la base, las fotos de la bandeja y los estados de cuenta. La hace el servicio, que se fija cada una hora si toca. Se conservan las 14 más recientes y la primera de cada mes del último año."
      abiertaPorDefecto={estado.error !== null}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1 text-[12.5px]">
          <p>
            <span className="text-muted-foreground">Último backup: </span>
            <span className="font-medium">
              {estado.ultimoCorrecto
                ? `${fechaYHora(estado.ultimoCorrecto)}, ${estado.conClaves ? "con" : "sin"} las claves`
                : "todavía no se hizo ninguno"}
            </span>
          </p>
          {estado.destino && (
            <p className="break-all text-muted-foreground">En {estado.destino}</p>
          )}
          {estado.pendiente && (
            <p className="text-muted-foreground">
              El próximo se hace dentro de la hora, si el servicio está corriendo.
            </p>
          )}
          {estado.error && (
            <p className="text-destructive">
              {estado.ultimoIntento && `Intento del ${fechaYHora(estado.ultimoIntento)}: `}
              {estado.error}
            </p>
          )}
        </div>

        <CampoTexto
          etiqueta="Carpeta"
          valor={estado.ajustes.carpeta}
          porDefecto={RESPALDO_POR_DEFECTO.carpeta}
          ayuda="La ruta completa. Conviene que esté en otro disco o sincronizada con la nube. Al cambiarla se hace un backup nuevo ahí; los anteriores quedan donde estaban."
          onGuardar={(carpeta) => guardarAjustesRespaldo({ carpeta }).then(desenvolver)}
        />

        <div className="flex flex-col gap-2 rounded-lg border border-border/60 px-3.5 py-3">
          <label htmlFor="respaldo-frecuencia" className="text-[12.5px] font-medium">
            Cada cuánto
          </label>
          <Select
            id="respaldo-frecuencia"
            value={ajustes.cadaDias}
            disabled={guardando}
            onChange={(e) => cambiar({ cadaDias: Number(e.target.value) })}
            className="h-9 w-auto self-start text-[12.5px]"
          >
            {FRECUENCIAS_RESPALDO.map(({ dias, etiqueta }) => (
              <option key={dias} value={dias}>
                {etiqueta}
              </option>
            ))}
          </Select>
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border/60 px-3 py-2.5">
          <input
            type="checkbox"
            checked={ajustes.incluirClaves}
            disabled={guardando}
            onChange={(e) => cambiar({ incluirClaves: e.target.checked })}
            className="mt-0.5 h-3.5 w-3.5 accent-primary"
          />
          <span>
            <span className="text-[12.5px] font-medium">
              Incluir las API keys y las credenciales de WhatsApp
            </span>
            <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
              Al restaurar no hay que volver a cargarlas. Van sin cifrar: quien
              pueda abrir la carpeta puede usarlas, y con la key de un proveedor
              pago, gastar su saldo. Si después lo desactivás, los backups que ya
              las tienen no cambian, salvo el de hoy, que se rehace.
            </span>
          </span>
        </label>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    </SeccionColapsable>
  );
}
