"use client";

import { useRouter } from "next/navigation";

/** Mes (la vista con la que abre), Semana, Año o Por barbero, y las descargas. Cada vista elige su fecha en su propia tarjeta. */
export function NavLibreta({ vista, mes, anio, descargas, todas = false, propias = false }: { vista: "semana" | "mes" | "anio" | "barberos"; mes: string; anio: string; descargas?: React.ReactNode; /** Año y Por barbero son de la ganancia: solo para quien la ve. */ todas?: boolean; /** Finanzas de quien atiende: su semana, su mes y su año. */ propias?: boolean }) {
  const router = useRouter();
  const vistas: [typeof vista, string, string][] = [["mes", "Mes", `/libreta?vista=mes&mes=${mes}`], ["semana", "Semana", "/libreta?vista=semana"],
    ...(todas || propias ? [["anio", "Año", `/libreta?vista=anio&anio=${anio}`]] as [typeof vista, string, string][] : []),
    ...(todas ? [["barberos", "Por barbero", `/libreta?vista=barberos&anio=${anio}`]] as [typeof vista, string, string][] : [])];
  return (
    <div className="entre nav-lib" style={{ flexWrap: "wrap", gap: 12 }}>
      <div className="fila selector-p">
        <nav className="seg" aria-label="Vista">
          {vistas.map(([k, t, h]) => <button type="button" key={k} aria-current={vista === k ? "page" : undefined} onClick={() => router.push(h)}>{t}</button>)}
        </nav>
      </div>
      {descargas}
    </div>
  );
}
