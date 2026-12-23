"use client";

import { desenvolver, mensajeDe } from "@/lib/resultado";
import { useOptimistic, useState, useTransition } from "react";
import { Sparkles, AlertTriangle } from "lucide-react";
import { Select } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { SeccionColapsable } from "@/components/seccion-colapsable";
import {
  guardarLimitadorIA,
  guardarProveedorActivoIA,
  type EstadoProveedorIA,
} from "@/app/actions/configuracion";
import { PROVEEDORES, configDe, type ProveedorIA } from "@/lib/proveedores-ia";
import {
  FilaProveedor,
  MensajeLinea,
  type Mensaje,
} from "@/components/configuracion-ia-proveedor";

/**
 * El proveedor activo y el limitador se muestran con `useOptimistic` sobre las
 * props: cambian apenas se tocan, y al terminar la action valen lo que diga el
 * servidor (las dos actions revalidan /ajustes), así que un error vuelve solo
 * al valor guardado. Las pestañas son controladas: con `defaultValue` atado
 * al proveedor activo, cambiarlo le pasaba otro default a un `Tabs` ya
 * montado, y Base UI se quejaba en la consola.
 */
export function ConfiguracionIaDialog({
  activo: activoGuardado,
  estados,
  limitador: limitadorGuardado,
  carpetaConClaves,
}: {
  activo: ProveedorIA;
  estados: EstadoProveedorIA[];
  limitador: boolean;
  carpetaConClaves: string | null;
}) {
  const [limitador, mostrarLimitador] = useOptimistic(limitadorGuardado);
  const [guardandoLimitador, startLimitador] = useTransition();
  const [activo, mostrarActivo] = useOptimistic(activoGuardado);
  const [cambiandoActivo, startCambioActivo] = useTransition();
  const [pestana, setPestana] = useState<ProveedorIA>(activoGuardado);
  const [mensajeGlobal, setMensajeGlobal] = useState<Mensaje | null>(null);

  function handleCambiarActivo(proveedor: ProveedorIA) {
    setMensajeGlobal(null);
    setPestana(proveedor);
    startCambioActivo(async () => {
      mostrarActivo(proveedor);
      try {
        desenvolver(await guardarProveedorActivoIA(proveedor));
        setMensajeGlobal({
          ok: true,
          texto: `Proveedor activo: ${configDe(proveedor).nombre}.`,
        });
      } catch (e) {
        setMensajeGlobal({
          ok: false,
          texto: mensajeDe(e, "No se pudo cambiar"),
        });
      }
    });
  }

  function handleLimitador(valor: boolean) {
    setMensajeGlobal(null);
    startLimitador(async () => {
      mostrarLimitador(valor);
      try {
        desenvolver(await guardarLimitadorIA(valor));
      } catch (e) {
        setMensajeGlobal({
          ok: false,
          texto: mensajeDe(e, "No se pudo guardar"),
        });
      }
    });
  }

  const estadoActivo = estados.find((e) => e.proveedor === activo);

  return (
    <SeccionColapsable
      icono={Sparkles}
      titulo="Interpretación con IA"
      descripcion="Opcional. El estado de cuenta se lee con un parser propio; la IA es una red de seguridad por si aparece un formato distinto. Antes de cualquier consulta se quitan el número de tarjeta y los datos de contacto."
      abiertaPorDefecto
    >
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="proveedor-activo-ia"
          className="text-xs font-medium text-muted-foreground"
        >
          Proveedor activo
        </label>
        <Select
          id="proveedor-activo-ia"
          value={activo}
          disabled={cambiandoActivo}
          onChange={(e) => handleCambiarActivo(e.target.value as ProveedorIA)}
          className="text-[13px]"
        >
          {PROVEEDORES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </Select>
        <p className="text-[11.5px] text-muted-foreground">
          Lee los tickets y los estados de cuenta, y es el que se propone al
          empezar una conversación con el asistente (también por WhatsApp).
          Las keys de los demás quedan guardadas.
        </p>
      </div>

      <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-border/60 px-3 py-2.5">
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
            los límites de cada proveedor: así una consulta que el proveedor
            iba a rechazar no se gasta. Desactivarlo saca el freno pero el
            consumo se sigue contando.
          </span>
        </span>
      </label>

      {estadoActivo && !estadoActivo.guardada && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <p className="text-[12px] text-muted-foreground">
            El proveedor activo no tiene API key configurada: la lectura de
            tickets y estados de cuenta con IA no está disponible hasta que
            cargues una acá abajo.
          </p>
        </div>
      )}

      {mensajeGlobal && (
        <MensajeLinea mensaje={mensajeGlobal} className="mt-3" />
      )}

      <Tabs
        value={pestana}
        onValueChange={(valor) => setPestana(valor as ProveedorIA)}
        className="mt-5"
      >
        <TabsList variant="line" className="flex-wrap">
          {estados.map((estado) => (
            <TabsTrigger key={estado.proveedor} value={estado.proveedor}>
              {configDe(estado.proveedor).nombre}
              {estado.proveedor === activo && (
                <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-primary" />
              )}
              {!estado.guardada && (
                <span className="ml-1 text-[10.5px] text-muted-foreground">
                  sin key
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        {estados.map((estado) => (
          <TabsContent key={estado.proveedor} value={estado.proveedor}>
            <FilaProveedor estado={estado} carpetaConClaves={carpetaConClaves} />
          </TabsContent>
        ))}
      </Tabs>
    </SeccionColapsable>
  );
}
