import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PantallaAviso } from "@/components/pantalla-aviso";

export default function NoEncontrado() {
  return (
    <PantallaAviso
      titulo="Esto no existe"
      detalle={
        <p className="text-sm text-muted-foreground">
          Puede que se haya borrado o combinado con otro, o que el enlace esté
          mal.
        </p>
      }
    >
      <Button nativeButton={false} render={<Link href="/">Ir al inicio</Link>} />
      <Button
        variant="outline"
        nativeButton={false}
        render={<Link href="/gastos">Ver los gastos</Link>}
      />
    </PantallaAviso>
  );
}
