"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icono } from "@/components/Icono";

// En el celular el menú es una fila que se desliza: ahí van los nombres cortos.
const CORTO: Record<string, string> = { "Configuración del negocio": "Negocio" };

export function NavAjustes({ links }: { links: [string, string, string][] }) {
  const ruta = usePathname();
  const nav = useRef<HTMLElement>(null);
  // En el celular, la pestaña elegida queda a la vista aunque esté al final.
  useEffect(() => {
    const n = nav.current, a = n?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (n && a && n.scrollWidth > n.clientWidth) n.scrollTo({ left: Math.max(0, a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2) });
  }, [ruta]);
  return (
    <nav className="glass ajustes-nav" aria-label="Ajustes" ref={nav}>
      <span className="lab" style={{ padding: "8px 11px 6px" }}>Ajustes</span>
      {links.map(([h, t, i]) => (
        <Link key={h} href={h} aria-current={ruta === h ? "page" : undefined}>
          <Icono n={i} /><span className="aj-largo">{t}</span><span className="aj-corto">{CORTO[t] ?? t}</span>
        </Link>
      ))}
    </nav>
  );
}
