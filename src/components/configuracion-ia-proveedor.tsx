"use client";

import { desenvolver, mensajeDe } from "@/lib/resultado";
import { useId, useState, useTransition } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  guardarApiKeyIA,
  borrarApiKeyIA,
  guardarModeloIA,
  guardarModelosRespaldoIA,
  guardarRpdIA,
  guardarTpmIA,
  guardarUrlProveedorIA,
  actualizarModelosProveedor,
  type EstadoProveedorIA,
} from "@/app/actions/configuracion";
import {
  configDe,
  parsearModelosRespaldo,
  respaldosSinPrincipal,
} from "@/lib/proveedores-ia";
import {
  cambiarModeloIA,
  guardarCantidadRespaldosIA,
  probarConexionIA,
} from "@/app/actions/ia";
import { AvisoClaveEnBackup } from "@/components/aviso-clave-en-backup";
import { EsperandoIA, BloqueoIA } from "@/components/esperando-ia";
import { LimitesProveedor } from "@/components/limites-proveedor-ia";

export type Mensaje = { ok: boolean; texto: string };

function formatearActualizado(iso: string): string {
  if (!iso) return "sin actualizar";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "sin actualizar";
  return `actualizado el ${d.toLocaleDateString("es-UY", {
    day: "numeric",
    month: "short",
  })}`;
}

/**
 * La ficha del proveedor de IA en /ajustes: key, modelo, endpoint, modelos de
 * respaldo y cuotas.
 */
export function FilaProveedor({
  estado,
  carpetaConClaves,
}: {
  estado: EstadoProveedorIA;
  carpetaConClaves: string | null;
}) {
  const id = useId();
  const config = configDe(estado.proveedor);
  const [apiKey, setApiKey] = useState("");
  const [modelo, setModelo] = useState(estado.modelo);
  const [respaldos, setRespaldos] = useState(estado.respaldos.join(", "));
  const [respaldosGuardados, setRespaldosGuardados] = useState(respaldos);
  const [cantidad, setCantidad] = useState(String(estado.cantidadRespaldos));
  const [cantidadGuardada, setCantidadGuardada] = useState(
    estado.cantidadRespaldos,
  );
  const [url, setUrl] = useState(estado.url || estado.urlPorDefecto);
  const [tpm, setTpm] = useState(estado.tpm ? String(estado.tpm) : "");
  const [rpd, setRpd] = useState(estado.rpd ? String(estado.rpd) : "");
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const modeloEfectivo = modelo.trim() || estado.modeloPorDefecto;
  const respaldosPorDefecto = respaldosSinPrincipal(
    modeloEfectivo,
    estado.respaldosPorDefecto,
  ).join(", ");
  const [guardando, startGuardado] = useTransition();
  const [probando, startPrueba] = useTransition();
  const [modelosSugeridos, setModelosSugeridos] = useState(
    estado.catalogo?.modelos ?? [],
  );
  const [actualizadoEn, setActualizadoEn] = useState(
    estado.catalogo?.actualizadoEn ?? "",
  );
  const [actualizando, startActualizacion] = useTransition();
  const idDatalist = `modelos-${estado.proveedor}`;

  function handleActualizarModelos() {
    setMensaje(null);
    startActualizacion(async () => {
      try {
        const r = desenvolver(await actualizarModelosProveedor(estado.proveedor));
        if (r.ok) {
          setModelosSugeridos(r.modelos);
          setActualizadoEn(new Date().toISOString());
        }
        setMensaje({ ok: r.ok, texto: r.mensaje });
      } catch (e) {
        setMensaje({ ok: false, texto: mensajeDe(e, "No se pudo actualizar la lista de modelos") });
      }
    });
  }

  function handleGuardar() {
    setMensaje(null);
    startGuardado(async () => {
      try {
        const key = apiKey.trim();
        if (key) desenvolver(await guardarApiKeyIA(estado.proveedor, key));
        const mostrarRespaldos = (texto: string) => {
          setRespaldos(texto);
          setRespaldosGuardados(texto);
        };
        const cantidadEscrita = cantidad.trim()
          ? Number(cantidad)
          : estado.cantidadRespaldosPorDefecto;
        let cantidadNueva =
          cantidadEscrita !== cantidadGuardada ? cantidadEscrita : null;
        let avisoRespaldo: string | null = null;
        if (respaldos.trim() !== respaldosGuardados) {
          if (modelo.trim() !== estado.modelo) {
            desenvolver(await guardarModeloIA(estado.proveedor, modelo));
          }
          const respaldosLimpios = respaldosSinPrincipal(
            modeloEfectivo,
            parsearModelosRespaldo(respaldos),
          );
          desenvolver(await guardarModelosRespaldoIA(
            estado.proveedor,
            respaldosLimpios.join(", "),
          ));
          mostrarRespaldos(
            respaldos.trim() ? respaldosLimpios.join(", ") : respaldosPorDefecto,
          );
          if (
            cantidadNueva === null &&
            respaldosLimpios.length > 0 &&
            respaldosLimpios.length !== cantidadGuardada
          ) {
            cantidadNueva = Math.min(
              respaldosLimpios.length,
              estado.maxCantidadRespaldos,
            );
          }
        } else if (modelo.trim() !== estado.modelo) {
          const r = desenvolver(await cambiarModeloIA(estado.proveedor, modelo));
          avisoRespaldo = r.aviso;
          mostrarRespaldos(r.respaldos.join(", "));
        }
        if (cantidadNueva !== null) {
          const r = desenvolver(await guardarCantidadRespaldosIA(
            estado.proveedor,
            cantidad.trim() || cantidadNueva !== cantidadEscrita
              ? cantidadNueva
              : null,
          ));
          avisoRespaldo = [avisoRespaldo, r.aviso].filter(Boolean).join(" ");
          mostrarRespaldos(r.respaldos.join(", "));
          setCantidad(String(cantidadNueva));
          setCantidadGuardada(cantidadNueva);
        }
        if (url.trim() !== (estado.url || estado.urlPorDefecto)) {
          desenvolver(await guardarUrlProveedorIA(estado.proveedor, url));
          if (!url.trim()) setUrl(estado.urlPorDefecto);
        }
        if (numeroOVacio(tpm) !== estado.tpm) {
          desenvolver(await guardarTpmIA(
            estado.proveedor,
            modelo.trim() || estado.modeloPorDefecto,
            numeroOVacio(tpm),
          ));
        }
        if (numeroOVacio(rpd) !== estado.rpd) {
          desenvolver(await guardarRpdIA(estado.proveedor, numeroOVacio(rpd)));
        }
        setApiKey("");
        setMensaje({
          ok: true,
          texto: [
            key ? "Key y ajustes guardados." : "Cambios guardados.",
            avisoRespaldo,
          ]
            .filter(Boolean)
            .join(" "),
        });
      } catch (e) {
        setMensaje({
          ok: false,
          texto: mensajeDe(e, "No se pudo guardar"),
        });
      }
    });
  }

  function handleProbar() {
    setMensaje(null);
    startPrueba(async () => {
      const r = await probarConexionIA(
        estado.proveedor,
        apiKey.trim() || undefined,
      );
      setMensaje({ ok: r.ok, texto: r.mensaje });
    });
  }

  function handleBorrar() {
    setMensaje(null);
    startGuardado(async () => {
      try {
        desenvolver(await borrarApiKeyIA(estado.proveedor));
        setApiKey("");
        setMensaje({ ok: true, texto: "API key borrada." });
      } catch (e) {
        setMensaje({
          ok: false,
          texto: mensajeDe(e, "No se pudo borrar"),
        });
      }
    });
  }

  const modeloEsDefault = estado.modelo === estado.modeloPorDefecto;
  const urlEsDefault = url.trim() === estado.urlPorDefecto;

  return (
    <div className="relative mt-3 flex flex-col gap-2.5 rounded-lg border border-border/60 px-3.5 py-3">
      {probando && <BloqueoIA texto="Probando conexión…" />}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-medium">{config.nombre}</span>
        <span className="text-[11.5px] text-muted-foreground">
          {estado.guardada ? `key ${estado.enmascarada}` : "sin key"}
        </span>
        {config.urlKeys && (
          <a
            href={config.urlKeys}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"
          >
            obtener key <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      <div className="grid items-start gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${id}-key`}
            className="text-[11.5px] text-muted-foreground"
          >
            API key
          </label>
          <Input
            id={`${id}-key`}
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              estado.guardada
                ? "Dejar vacío para conservar la actual"
                : "API key"
            }
            className="text-[13px]"
          />
          {apiKey.trim() && <AvisoClaveEnBackup carpeta={carpetaConClaves} />}
        </div>
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${id}-modelo`}
            className="text-[11.5px] text-muted-foreground"
          >
            Modelo
          </label>
          <Input
            id={`${id}-modelo`}
            value={modelo}
            onChange={(e) => setModelo(e.target.value)}
            placeholder={estado.modeloPorDefecto}
            spellCheck={false}
            className="font-mono text-[12px]"
            list={estado.catalogo ? idDatalist : undefined}
            autoComplete="off"
          />
          {estado.catalogo && (
            <datalist id={idDatalist}>
              {[
                ...new Set([
                  ...(config.modelosRecomendados ?? []),
                  ...modelosSugeridos,
                ]),
              ].map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          )}
          {!modeloEsDefault && (
            <p className="text-[11.5px] text-muted-foreground">
              Default:{" "}
              <span className="font-mono">{estado.modeloPorDefecto}</span> —
              vaciá el campo y guardá para volver a él.
            </p>
          )}
          {estado.catalogo && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <button
                type="button"
                onClick={handleActualizarModelos}
                disabled={actualizando}
                className="flex items-center gap-1 text-[11.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3 w-3 ${actualizando ? "animate-spin" : ""}`}
                />
                {actualizando ? "Actualizando…" : "Actualizar modelos"}
              </button>
              <a
                href={estado.catalogo.urlListado}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"
              >
                ver catálogo <ExternalLink className="h-3 w-3" />
              </a>
              <span className="text-[11.5px] text-muted-foreground">
                {modelosSugeridos.length > 0
                  ? `${modelosSugeridos.length} disponibles · ${formatearActualizado(actualizadoEn)}`
                  : "sin sugerencias todavía"}
              </span>
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-1">
          <label
            htmlFor={`${id}-endpoint`}
            className="text-[11.5px] text-muted-foreground"
          >
            {config.formato === "gemini" ? (
              <>
                Endpoint — base, se le agrega{" "}
                <span className="font-mono">/modelo:generateContent</span>
              </>
            ) : (
              "Endpoint — completo, se usa tal cual"
            )}
          </label>
          <Input
            id={`${id}-endpoint`}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={estado.urlPorDefecto}
            spellCheck={false}
            className="font-mono text-[12px]"
          />
          {!urlEsDefault && (
            <p className="text-[11.5px] break-all text-muted-foreground">
              Default por código:{" "}
              <span className="font-mono">{estado.urlPorDefecto}</span> — vaciá
              el campo y guardá para volver a él.
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${id}-cantidad`}
            className="text-[11.5px] text-muted-foreground"
          >
            Cantidad de respaldos
          </label>
          <Input
            id={`${id}-cantidad`}
            type="number"
            inputMode="numeric"
            min={0}
            max={estado.maxCantidadRespaldos}
            step={1}
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value)}
            placeholder={String(estado.cantidadRespaldosPorDefecto)}
            className="text-[13px] tabular-nums"
          />
          <p className="text-[11.5px] text-muted-foreground">
            De 0 a {estado.maxCantidadRespaldos}. Si faltan, al guardar se
            prueban modelos del catálogo y se suman los que responden. Default:{" "}
            {estado.cantidadRespaldosPorDefecto}.
          </p>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label
            htmlFor={`${id}-respaldos`}
            className="text-[11.5px] text-muted-foreground"
          >
            Modelos de respaldo
          </label>
          <Input
            id={`${id}-respaldos`}
            value={respaldos}
            onChange={(e) => setRespaldos(e.target.value)}
            placeholder="Ninguno"
            spellCheck={false}
            autoComplete="off"
            className="font-mono text-[12px]"
          />
          <p className="text-[11.5px] text-muted-foreground">
            Separados por coma, en el orden en que se prueban. Las lecturas de
            fotos y PDF y el chat saltan a ellos cuando el modelo elegido está
            saturado, agotó su cuota o ya no existe, y avisan cuál respondió.
            {respaldosPorDefecto && (
              <>
                {" "}
                Default:{" "}
                <span className="font-mono">{respaldosPorDefecto}</span>{" "}
                — vaciá el campo y guardá para volver a él.
              </>
            )}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={handleGuardar} disabled={guardando || probando}>
          {guardando ? "Guardando..." : "Guardar"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={handleProbar}
          disabled={probando || (!apiKey.trim() && !estado.guardada)}
        >
          {probando ? <EsperandoIA texto="Probando…" /> : "Probar conexión"}
        </Button>
        {estado.guardada && (
          <Button
            size="sm"
            variant="ghost"
            onClick={handleBorrar}
            disabled={guardando || probando}
          >
            Borrar key
          </Button>
        )}
      </div>

      <LimitesProveedor
        estado={estado}
        tpm={tpm}
        onTpm={setTpm}
        rpd={rpd}
        onRpd={setRpd}
      />

      {config.avisoPrivacidad && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
          <p className="text-[11.5px] text-muted-foreground">
            {config.avisoPrivacidad}
          </p>
        </div>
      )}

      {mensaje && <MensajeLinea mensaje={mensaje} />}
    </div>
  );
}

function numeroOVacio(valor: string): number | null {
  const limpio = valor.trim();
  if (!limpio) return null;
  const n = Number(limpio);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

export function MensajeLinea({
  mensaje,
  className = "",
}: {
  mensaje: Mensaje;
  className?: string;
}) {
  return (
    <p
      className={`flex items-center gap-1.5 text-xs ${
        mensaje.ok ? "text-primary" : "text-destructive"
      } ${className}`}
    >
      {mensaje.ok ? (
        <CheckCircle2 className="h-3.5 w-3.5" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5" />
      )}
      {mensaje.texto}
    </p>
  );
}
