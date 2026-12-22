"use client";

import { Interruptor } from "@/components/ui";
import { PERMISOS, REQUIERE, type Permiso } from "@/lib/permisos";

export type GrupoPermisos = { titulo: string; nota?: string; permisos: { clave: string; texto: string; detalle: string; puedeDar: boolean }[] };
export type OpcionPuesto = { valor: string; rol: string; texto: string; detalle: string; permisos: readonly string[]; asignable: boolean; activo?: boolean };

/**
 * Permisos por categoría, cada grupo con sus interruptores y una frase de qué hace cada uno. Lo que se hace desde
 * Movimientos se apaga sin Ver listado de movimientos.
 * Con `base` (lo que trae el puesto), lo distinto se marca como Cambiado y se puede volver a lo del puesto.
 */
export function EditorPermisos({ grupos, marcados, cambiar, soloLectura, base }: {
  grupos: GrupoPermisos[]; marcados: Set<string>; cambiar?: (s: Set<string>) => void; soloLectura?: boolean; base?: ReadonlySet<string>;
}) {
  const poner = (claves: string[], v: boolean) => {
    if (!cambiar) return;
    const n = new Set(marcados);
    for (const k of claves) (v ? n.add(k) : n.delete(k));
    cambiar(n);
  };
  const todas = grupos.flatMap((g) => g.permisos);
  // Sin el permiso que necesita, sale apagado y fijo.
  const falta = (k: string) => { const r = REQUIERE[k as Permiso]; return r && !marcados.has(r) ? r : null; };
  const activo = (k: string) => !falta(k) && marcados.has(k);
  const distintas = base ? todas.filter((x) => marcados.has(x.clave) !== base.has(x.clave)) : [];
  return (
    <div className="grupos-p">
      {!soloLectura && <input type="hidden" name="conPermisos" value="1" />}
      {!soloLectura && [...marcados].filter((k) => todas.some((x) => x.clave === k)).map((k) => <input key={k} type="hidden" name="permisos" value={k} />)}
      {grupos.map((g) => {
        const editables = g.permisos.filter((x) => x.puedeDar);
        const n = g.permisos.filter((x) => activo(x.clave)).length;
        // El encabezado está encendido mientras el grupo tenga algún permiso; al apagarlo se quitan todos.
        const alguno = editables.some((x) => marcados.has(x.clave));
        // En consulta no hay nada que tocar: la fila no es una etiqueta de formulario.
        const Fila = soloLectura ? "div" : "label";
        return (
          <details key={g.titulo} className="grupo-p">
            <summary>
              <span className="g-tit"><b>{g.titulo}</b><span className="muted">{n} de {g.permisos.length}</span></span>
              {!soloLectura && editables.length > 0 && (
                <span className="g-todos" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <Interruptor etiqueta={`Permisos de ${g.titulo}`} checked={alguno} onChange={(v) => poner(editables.map((x) => x.clave), v)} />
                </span>
              )}
            </summary>
            <div className="grupo-p-c">
              {g.nota && <small className="grupo-p-nota">{g.nota}</small>}
              {g.permisos.map((x) => {
                const cambiado = !!base && marcados.has(x.clave) !== base.has(x.clave);
                const f = falta(x.clave), si = activo(x.clave);
                return (
                  <Fila key={x.clave} className={`entre perm-l ${soloLectura ? "lectura" : ""}`}>
                    <span><span className="perm-t">{x.texto}{cambiado && <i className="perm-cambio">Cambiado</i>}</span>{x.detalle && <small className="perm-d">{x.detalle}</small>}{f && <small className="perm-dep">Necesita {PERMISOS[f]}</small>}</span>
                    {soloLectura
                      ? <span className={`chip-p ${si ? "si" : ""}`}>{si ? "Incluido" : "No incluido"}</span>
                      : <Interruptor etiqueta={x.texto} checked={si} disabled={!x.puedeDar || !!f} onChange={(v) => poner([x.clave], v)} />}
                  </Fila>
                );
              })}
            </div>
          </details>
        );
      })}
      {!soloLectura && base && distintas.length > 0 && cambiar && (
        <button type="button" className="bt sec chico perm-volver" onClick={() => cambiar(new Set([...[...marcados].filter((k) => !todas.some((x) => x.clave === k)), ...todas.filter((x) => base.has(x.clave)).map((x) => x.clave)]))}>
          Volver a lo del puesto ({distintas.length} {distintas.length === 1 ? "cambio" : "cambios"})
        </button>
      )}
      <p className="perm-titular"><b>Solo la Titular</b>Agregar o editar personas y sus permisos, dar descuentos mayores al límite y cambiar la configuración del negocio.</p>
    </div>
  );
}

/** Elegir puesto: las cuatro plantillas y los puestos del negocio. */
export function SelectorPuesto({ opciones, valor, cambiar }: { opciones: OpcionPuesto[]; valor: string; cambiar: (o: OpcionPuesto) => void }) {
  return (
    <div className="opciones-t chicas" role="radiogroup" aria-label="Puesto">
      {opciones.filter((o) => o.asignable || o.valor === valor).map((o) => (
        <label key={o.valor} className="opcion-t">
          <input type="radio" name="puesto" value={o.valor} checked={valor === o.valor} onChange={() => cambiar(o)} />
          <b>{o.texto}</b><small>{o.detalle || "Puesto personalizado"}</small>
        </label>
      ))}
    </div>
  );
}
