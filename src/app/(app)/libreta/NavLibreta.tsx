"use client";

import { useRouter } from "next/navigation";

/** Semana, Mes, Año o Por barbero, y las descargas. Cada vista elige su fecha en su propia tarjeta. */
export function NavLibreta({ vista, mes, anio, descargas, todas }: { vista: "semana" | "mes" | "anio" | "barberos"; mes: string; anio: string; descargas: React.ReactNode; /** Año y Por barbero son de la ganancia: solo para quien la ve. */ todas: boolean }) {
  const router = useRouter();
  const vistas: [typeof vista, string, string][] = [["semana", "Semana", "/libreta"], ["mes", "Mes", `/libreta?vista=mes&mes=${mes}`],
    ...(todas ? [["anio", "Año", `/libreta?vista=anio&anio=${anio}`], ["barberos", "Por barbero", `/libreta?vista=barberos&anio=${anio}`]] as [typeof vista, string, string][] : [])];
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
