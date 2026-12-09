"use client";

import { desenvolver, mensajeDe } from "@/lib/resultado";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { AlertTriangle } from "lucide-react";
import { CuotasEsperadas } from "@/components/cuotas-esperadas";
import type { ComercioElegido } from "@/components/comercio-de-linea";
import { SubidaEstadoCuenta } from "@/components/subida-estado-cuenta";
import { AvisoBorrador, PausaPorBandeja } from "@/components/borrador-estado-cuenta";
import {
  GRUPOS,
  GrupoDeLineas,
  TotalesImportacion,
  montoFinal,
  type LineaEditable,
} from "@/components/revision-estado-cuenta";
import { sinCuota } from "@/lib/estado-cuenta";
import type { ProveedorIA } from "@/lib/proveedores-ia";
import {
  analizarEstadoCuenta,
  analizarEstadoCuentaConIA,
  descartarBorradorEstadoCuenta,
  importarMovimientos,
  retomarBorradorEstadoCuenta,
  type BorradorEstadoCuenta,
} from "@/app/actions/estado-cuenta";
import type { Categoria } from "@/db/tipos";
import { formatearFechaCorta } from "@/lib/formato";
import { LIMITE_SUBIDA_BYTES, excedeLimite, formatearTamano } from "@/lib/subidas";
import type {
  ConflictoConBandeja,
  AnalisisEstadoCuenta,
  LineaAnalizada,
} from "@/lib/cotejo-estado-cuenta-server";

/** Las líneas con el mismo texto del banco son el mismo comercio. */
function textoComercio(descripcion: string) {
  return sinCuota(descripcion).toLowerCase();
}

export function EstadoCuentaView({
  categorias,
  emisores,
  proveedoresIA,
  proveedorActivoIA,
  borradorInicial,
}: {
  categorias: Categoria[];
  emisores: { id: number; nombre: string; ruc: string | null }[];
  proveedoresIA: { id: ProveedorIA; nombre: string; modelo: string }[];
  proveedorActivoIA: ProveedorIA;
  borradorInicial: BorradorEstadoCuenta | null;
}) {
  const hayApiKeyIA = proveedoresIA.length > 0;
  const [analisis, setAnalisis] = useState<AnalisisEstadoCuenta | null>(null);
  const [lineas, setLineas] = useState<LineaEditable[]>([]);
  const [borrador, setBorrador] = useState(borradorInicial);
  const [conflictos, setConflictos] = useState<ConflictoConBandeja[]>([]);
  const [retomando, startRetomar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [asignaciones, setAsignaciones] = useState<Record<number, number>>({});
  const [ocultas, setOcultas] = useState<number[]>([]);
  const importadosURL = Number(useSearchParams().get("importados"));
  const [resultado, setResultado] = useState<string | null>(
    Number.isInteger(importadosURL) && importadosURL > 0
      ? `Listo: ${importadosURL} ${importadosURL === 1 ? "movimiento importado y revisado" : "movimientos importados y revisados"}.`
      : null,
  );
  const [analizando, setAnalizando] = useState(false);
  const [analizadoConIA, setAnalizadoConIA] = useState(false);
  const [importando, startImportacion] = useTransition();
  const router = useRouter();

  /**
   * Muestra un análisis ya cotejado. Si choca con la bandeja no se muestran
   * las líneas: los movimientos quedaron en borrador del lado del servidor y
   * lo que hay para hacer es resolver esos comprobantes.
   */
  function mostrarAnalisis(resultado: AnalisisEstadoCuenta) {
    if (resultado.conflictosBandeja.length) {
      setConflictos(resultado.conflictosBandeja);
      setBorrador({
        creadoEn: new Date().toISOString(),
        movimientos: resultado.lineas.length,
      });
      setAnalisis(null);
      setLineas([]);
      return;
    }
    setConflictos([]);
    setAsignaciones({});
    setOcultas([]);
    setAnalisis(resultado);
    setLineas(
      resultado.lineas.map((l) => ({
        ...l,
        incluir:
          l.estado === "directo" ||
          l.estado === "faltante" ||
          l.estado === "cuota_compra",
        descripcionEditada: l.descripcion,
        montoEditado: l.montoPesos !== null ? String(l.montoPesos) : "",
        comercio: { id: l.emisorId, nombre: l.emisorSugerido },
        comercioCambiado: false,
      })),
    );
  }

  function handleRetomar() {
    setError(null);
    setResultado(null);
    startRetomar(async () => {
      try {
        const r = await retomarBorradorEstadoCuenta();
        if (!r || !r.lineas.length) {
          setBorrador(null);
          setConflictos([]);
          setError("El borrador ya no está: subí el PDF de nuevo.");
          return;
        }
        setAnalizadoConIA(r.conIA);
        mostrarAnalisis(r);
      } catch (err) {
        setError(
          mensajeDe(err, "No se pudo retomar el borrador"),
        );
      }
    });
  }

  function handleDescartarBorrador() {
    if (!window.confirm("¿Descartar el estado de cuenta en borrador?")) return;
    startRetomar(async () => {
      setError(null);
      try {
        desenvolver(await descartarBorradorEstadoCuenta());
      } catch (e) {
        setError(mensajeDe(e, "No se pudo descartar el borrador"));
        return;
      }
      setBorrador(null);
      setConflictos([]);
      setAnalisis(null);
      setLineas([]);
    });
  }

  async function handleArchivo(file: File, proveedorIA: ProveedorIA | null) {
    if (
      borrador &&
      !window.confirm(
        "Hay un estado de cuenta en borrador. Subir otro lo reemplaza. ¿Seguir?",
      )
    ) {
      return;
    }

    setError(null);
    setAviso(null);
    setResultado(null);
    setAnalizando(true);
    try {
      if (excedeLimite(file)) {
        setError(
          `El PDF pesa ${formatearTamano(file.size)} y el máximo es ${formatearTamano(LIMITE_SUBIDA_BYTES)}. Imprimí solo el detalle de movimientos, sin los adjuntos del resumen.`,
        );
        setAnalisis(null);
        return;
      }

      const conIA = proveedorIA !== null;
      const resultado = proveedorIA
        ? await analizarEstadoCuentaConIA(
            { buffer: await file.arrayBuffer(), nombreArchivo: file.name },
            proveedorIA,
          )
        : await analizarEstadoCuenta(await file.arrayBuffer(), file.name);

      if (resultado.errorIA) {
        setError(resultado.errorIA);
        setAnalisis(null);
        return;
      }
      setAviso(resultado.aviso ?? null);
      setAnalizadoConIA(resultado.conIA);

      if (!resultado.lineas.length) {
        setError(
          conIA
            ? "La IA no encontró movimientos en el PDF."
            : hayApiKeyIA
              ? 'No se encontraron movimientos en el PDF. ¿Es el detalle del estado de cuenta? Probá marcando "Analizar con IA".'
              : "No se encontraron movimientos en el PDF. ¿Es el detalle del estado de cuenta?",
        );
        setAnalisis(null);
        return;
      }
      setBorrador(null);
      mostrarAnalisis(resultado);
    } catch (err) {
      setError(
        mensajeDe(err, "No se pudo leer el PDF"),
      );
      setAnalisis(null);
    } finally {
      setAnalizando(false);
    }
  }

  function marcarGrupo(estado: LineaAnalizada["estado"], incluir: boolean) {
    setLineas((prev) =>
      prev.map((l) => (l.estado === estado ? { ...l, incluir } : l)),
    );
  }

  function actualizar(indice: number, cambios: Partial<LineaEditable>) {
    setLineas((prev) =>
      prev.map((l) => (l.indice === indice ? { ...l, ...cambios } : l)),
    );
  }

  const seleccionadas = lineas.filter(
    (l) => l.incluir && montoFinal(l) !== null,
  );

  const cuotaAsignadaDe = new Map(
    Object.entries(asignaciones).map(([cuotaId, indice]) => [
      indice,
      analisis?.cuotasEsperadas.find((e) => e.cuotaId === Number(cuotaId)) ?? null,
    ]),
  );

  function elegirComercio(linea: LineaEditable, comercio: ComercioElegido) {
    const texto = textoComercio(linea.descripcion);
    setLineas((prev) =>
      prev.map((l) =>
        textoComercio(l.descripcion) === texto && !l.cuotaCompra
          ? { ...l, comercio, comercioCambiado: true }
          : l,
      ),
    );
  }

  function asignarCuota(cuotaId: number, indice: number | null) {
    setAsignaciones((prev) => {
      const siguiente = { ...prev };
      if (indice === null) delete siguiente[cuotaId];
      else siguiente[cuotaId] = indice;
      return siguiente;
    });
    if (indice !== null) actualizar(indice, { incluir: true });
  }

  function handleImportar() {
    setError(null);
    startImportacion(async () => {
      try {
        const seleccion = seleccionadas.map((l) => ({
          indice: l.indice,
          fecha: l.fecha,
          descripcion: l.descripcionEditada.trim() || l.descripcion,
          montoPesos: montoFinal(l)!,
          emisorId: l.comercio.id,
          emisorNombre: l.comercio.nombre,
          categoriaId: l.categoriaId ?? categorias[0].id,
          aliasOriginal:
            l.emisorDesdeTexto || (l.comercioCambiado && l.rubro === null)
              ? l.descripcion
              : undefined,
        }));
        const estadoCuentaId = analisis?.estadoCuentaId ?? null;
        const elegidas = new Set(seleccion.map((l) => l.indice));
        const r = desenvolver(await importarMovimientos(
          seleccion,
          estadoCuentaId ?? undefined,
          Object.entries(asignaciones)
            .filter(([, indice]) => elegidas.has(indice))
            .map(([cuotaId, indice]) => ({ indice, cuotaId: Number(cuotaId) })),
        ));
        setBorrador(null);
        if (!r.gastoIds.length) {
          const cuotas =
            r.cuotas > 0
              ? `${r.cuotas === 1 ? "Se registró 1 cuota" : `Se registraron ${r.cuotas} cuotas`} de compras en cuotas.`
              : estadoCuentaId === null
                ? "No había movimientos para importar."
                : "Estado de cuenta guardado en el registro, sin gastos nuevos.";
          setResultado([cuotas, ...r.avisos].join(" "));
          setAnalisis(null);
          setLineas([]);
          return;
        }
        const cola = r.gastoIds.join(",");
        router.push(
          `/gastos/${r.gastoIds[0]}/editar?revision=${cola}&paso=0${
            analizadoConIA ? "&detalle=1" : ""
          }`,
        );
      } catch (err) {
        setError(mensajeDe(err, "No se pudo importar"));
      }
    });
  }

  function handleCancelar() {
    setAnalisis(null);
    setLineas([]);
    setError(null);
    setResultado(null);
  }

  const accionesBorrador = {
    retomando,
    onRetomar: handleRetomar,
    onDescartar: handleDescartarBorrador,
  };

  return (
    <div className="flex flex-col gap-5">
      <SubidaEstadoCuenta
        proveedoresIA={proveedoresIA}
        proveedorActivoIA={proveedorActivoIA}
        analizando={analizando}
        onArchivo={handleArchivo}
        error={error}
        aviso={aviso}
        resultado={resultado}
      />

      {conflictos.length > 0 && (
        <PausaPorBandeja conflictos={conflictos} {...accionesBorrador} />
      )}

      {borrador && !analisis && conflictos.length === 0 && (
        <AvisoBorrador borrador={borrador} {...accionesBorrador} />
      )}

      {analisis && (
        <>
          {analisis.gastosEnRango > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3.5 py-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <p className="text-[12.5px] text-muted-foreground">
                Ya hay <strong>{analisis.gastosEnRango} gastos</strong> cargados
                entre el {formatearFechaCorta(analisis.desde!)} y el{" "}
                {formatearFechaCorta(analisis.hasta!)}. Las líneas que matchean
                por fecha y monto aparecen abajo como <em>ya registradas</em> y
                vienen desmarcadas.
              </p>
            </div>
          )}

          <CuotasEsperadas
            esperadas={analisis.cuotasEsperadas.filter(
              (e) => !ocultas.includes(e.cuotaId),
            )}
            lineas={lineas.map((l) => ({
              indice: l.indice,
              fecha: l.fecha,
              descripcion: l.descripcion,
              montoPesos: l.montoPesos,
            }))}
            asignaciones={asignaciones}
            onAsignar={asignarCuota}
            onOcultar={(cuotaId) => setOcultas((prev) => [...prev, cuotaId])}
          />

          {GRUPOS.map((grupo) => {
            const delGrupo = lineas.filter((l) => l.estado === grupo.estado);
            if (!delGrupo.length) return null;
            return (
              <GrupoDeLineas
                key={grupo.estado}
                grupo={grupo}
                lineas={delGrupo}
                cuotaAsignadaDe={cuotaAsignadaDe}
                categorias={categorias}
                emisores={emisores}
                actualizar={actualizar}
                marcarTodas={(incluir) => marcarGrupo(grupo.estado, incluir)}
                onElegirComercio={elegirComercio}
              />
            );
          })}

          <TotalesImportacion
            lineas={lineas}
            descuentos={analisis.descuentos}
            puedeGuardarSinImportar={analisis.estadoCuentaId !== null}
            importando={importando}
            onCancelar={handleCancelar}
            onImportar={handleImportar}
          />
        </>
      )}
    </div>
  );
}
