import "server-only";

import { revalidatePath } from "next/cache";

/**
 * Revalidación por dominio: cada función nombra todas las pantallas que
 * muestran ese dato, así que una pantalla nueva que lo muestre se agrega acá y
 * no en cada acción que lo escribe.
 */

/**
 * Gastos: la lista, el dashboard, los reportes y los gastos fijos (que muestran
 * su último pago).
 * @param gastoId también la ficha de ese gasto.
 */
export function revalidarGastos(gastoId?: number) {
  revalidatePath("/");
  revalidatePath("/gastos");
  revalidatePath("/reportes");
  revalidatePath("/gastos-fijos");
  if (gastoId !== undefined) revalidatePath(`/gastos/${gastoId}`);
}

/**
 * Catálogo (categorías, ítems, comercios, proveedores de CFE): su pantalla, el
 * formulario de carga y todo lo que muestra gastos, que los nombra.
 */
export function revalidarCatalogos() {
  revalidatePath("/catalogos");
  revalidatePath("/gastos/nuevo");
  revalidarGastos();
}

/**
 * La bandeja se ve desde el aviso del layout, que está en todas las pantallas,
 * y un comprobante puede haber terminado como gasto: se revalida todo.
 */
export function revalidarBandeja() {
  revalidatePath("/", "layout");
}
