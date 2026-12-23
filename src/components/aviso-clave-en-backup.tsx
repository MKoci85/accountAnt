import { AlertTriangle } from "lucide-react";

/**
 * Va junto al campo donde se carga una API key o una credencial de WhatsApp.
 * @param carpeta la del backup si incluye las claves; `null` si no, y no se muestra nada.
 */
export function AvisoClaveEnBackup({ carpeta }: { carpeta: string | null }) {
  if (carpeta === null) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2"
    >
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
      <p className="min-w-0 text-[11.5px] text-muted-foreground">
        El backup está incluyendo las claves: si la guardás, ésta también va a
        quedar, sin cifrar, en <span className="break-all">{carpeta}</span>. Se
        desactiva más abajo, en Backup.
      </p>
    </div>
  );
}
