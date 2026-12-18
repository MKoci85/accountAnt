"use server";

import { accion } from "@/lib/acciones-server";
import { db } from "@/db";
import { emisores, proveedoresCfe } from "@/db/schema";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { buscarProcesador, type FormatoProveedorCfe } from "@/lib/procesadores";
import { revalidarCatalogos } from "@/lib/revalidacion";

export async function listarProveedoresCfe() {
  return db.select().from(proveedoresCfe).orderBy(asc(proveedoresCfe.nombre));
}

function probarSiSoportado(formato: FormatoProveedorCfe, probar: boolean | undefined) {
  return Boolean(probar) && Boolean(buscarProcesador(formato)?.soportado);
}

/**
 * Busca un proveedor de CFE por nombre (case-insensitive) o lo crea si no existe.
 * Si ya existía y se pide `probarSinMapeo`, se le activa: elegirlo desde el
 * escáner o crearlo de nuevo con la marca es pedir eso mismo, y devolverlo
 * sin tocar dejaría el check sin efecto. Nunca se desactiva por esta vía.
 * @returns El proveedor existente o el recién creado.
 */
export const obtenerOCrearProveedorCfe = accion(async (datos: {
  nombre: string;
  urlConsulta: string;
  formato: FormatoProveedorCfe;
  probarSinMapeo?: boolean;
}) => {
  const nombreLimpio = datos.nombre.trim();
  const urlLimpia = datos.urlConsulta.trim();
  if (!nombreLimpio) throw new Error("El nombre del proveedor es obligatorio");
  if (!urlLimpia) throw new Error("La URL de consulta es obligatoria");

  const [existente] = await db
    .select()
    .from(proveedoresCfe)
    .where(sql`minusculas(${proveedoresCfe.nombre}) = ${nombreLimpio.toLowerCase()}`)
    .limit(1);
  if (existente) {
    if (existente.probarSinMapeo || !probarSiSoportado(existente.formato, datos.probarSinMapeo)) {
      return existente;
    }
    const [activado] = await db
      .update(proveedoresCfe)
      .set({ probarSinMapeo: true })
      .where(eq(proveedoresCfe.id, existente.id))
      .returning();
    revalidarCatalogos();
    return activado;
  }

  const [creado] = await db
    .insert(proveedoresCfe)
    .values({
      nombre: nombreLimpio,
      urlConsulta: urlLimpia,
      formato: datos.formato,
      probarSinMapeo: probarSiSoportado(datos.formato, datos.probarSinMapeo),
    })
    .returning();

  revalidarCatalogos();
  return creado;
});

export const editarProveedorCfe = accion(async (
  id: number,
  datos: {
    nombre: string;
    urlConsulta: string;
    formato: FormatoProveedorCfe;
    probarSinMapeo: boolean;
  }
) => {
  const nombreLimpio = datos.nombre.trim();
  const urlLimpia = datos.urlConsulta.trim();
  if (!nombreLimpio) throw new Error("El nombre del proveedor es obligatorio");
  if (!urlLimpia) throw new Error("La URL de consulta es obligatoria");

  const [choque] = await db
    .select({ nombre: proveedoresCfe.nombre })
    .from(proveedoresCfe)
    .where(
      and(
        sql`minusculas(${proveedoresCfe.nombre}) = ${nombreLimpio.toLowerCase()}`,
        ne(proveedoresCfe.id, id)
      )
    )
    .limit(1);
  if (choque) {
    throw new Error(`Ya existe un proveedor de CFE llamado "${choque.nombre}"`);
  }

  const [proveedor] = await db
    .update(proveedoresCfe)
    .set({
      nombre: nombreLimpio,
      urlConsulta: urlLimpia,
      formato: datos.formato,
      probarSinMapeo: probarSiSoportado(datos.formato, datos.probarSinMapeo),
    })
    .where(eq(proveedoresCfe.id, id))
    .returning();

  revalidarCatalogos();
  return proveedor;
});

export const borrarProveedorCfe = accion(async (id: number) => {
  const enUso = await db
    .select({ nombre: emisores.nombre })
    .from(emisores)
    .where(eq(emisores.proveedorCfeId, id));

  if (enUso.length > 0) {
    const nombres = enUso.slice(0, 3).map((e) => e.nombre).join(", ");
    const resto = enUso.length > 3 ? ` y ${enUso.length - 3} más` : "";
    throw new Error(
      `No se puede borrar: lo usan ${enUso.length} comercio(s) (${nombres}${resto})`
    );
  }

  await db.delete(proveedoresCfe).where(eq(proveedoresCfe.id, id));
  revalidarCatalogos();
});
