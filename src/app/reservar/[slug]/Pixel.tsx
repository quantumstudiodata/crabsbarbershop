import Script from "next/script";

/** Píxel de Meta de Crabs (conjunto de datos "Crabs"), para medir las citas que llegan de los anuncios. */
const PIXEL = "1149334014513887";

// Sin disablePushState el píxel mandaría también la dirección del comprobante (lleva la clave de la cita),
// y sin autoConfig en false recogería botones y campos por su cuenta.
const CODIGO = `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq.disablePushState=true;fbq('set','autoConfig',false,'${PIXEL}');fbq('init','${PIXEL}');fbq('track','PageView');`;

export function PixelMeta({ slug }: { slug: string }) {
  // La app atiende varios negocios: el píxel es solo del real.
  return slug === "crabs" ? <Script id="pixel-meta" strategy="afterInteractive">{CODIGO}</Script> : null;
}

/** Avisa a Meta que se agendó una cita (evento "Programar"). Donde no hay píxel no hace nada. */
export function avisarCita() {
  (window as { fbq?: (...a: unknown[]) => void }).fbq?.("track", "Schedule");
}
