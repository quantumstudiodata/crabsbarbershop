// Reseñas de Google de Crabs, copiadas a mano de su ficha en Google Maps (solo las de 5 estrellas).
// Se muestran con el nombre y la inicial del apellido; los comentarios van como los escribieron,
// sin emojis y con errores de dedo corregidos. No se actualizan solas: para agregar una, se agrega aquí.

export type ResenaGoogle = { nombre: string; texto: string; estrellas: number };

const CRABS: ResenaGoogle[] = [
  { nombre: "Héctor P.", estrellas: 5, texto: "Muy buen servicio y atención, tengo casi 3 años yendo a cortarme el cabello con Andy, y en todo este tiempo jamás he tenido una sola queja, súper amables las chicas." },
  { nombre: "Clariizaa R.", estrellas: 5, texto: "Excelente atención de las chicas, llevo a mi hijo desde que es pequeño con ellas y tienen mucha paciencia y calidad en sus cortes." },
  { nombre: "Miguel U.", estrellas: 5, texto: "Buen ambiente, buena música, cortan muy bien y rápido y buena atención al cliente." },
  { nombre: "Iriana B.", estrellas: 5, texto: "Muy buen trato, me encantó el corte que me hizo Andy." },
  { nombre: "El Werever32", estrellas: 5, texto: "Buen ambiente y excelentes cortes de pelo." },
  { nombre: "Trance Dubber", estrellas: 5, texto: "Excelente servicio, cortan muy bien el cabello. Barbero Andrea recomendada, saludos." },
  { nombre: "Daniela R.", estrellas: 5, texto: "Excelente corte de cabello a mi novio." },
  { nombre: "Sergio F.", estrellas: 5, texto: "Excelente servicio." },
];

// Ficha de Crabs' BarberShop en Google Maps.
const ENLACE_CRABS = "https://www.google.com/maps?cid=8283368381559443058";

/** Reseñas de Google del negocio, si las tiene. "crabs" es la dirección real; "crabs-barberia" la de prueba. */
export function resenasGoogle(slug: string): { resenas: ResenaGoogle[]; enlace: string } | null {
  return slug === "crabs" || slug === "crabs-barberia" ? { resenas: CRABS, enlace: ENLACE_CRABS } : null;
}

/** Dirección y TikTok de Crabs mientras no los escriban en Ajustes, y su ficha de Google Maps. */
export function ubicacionFija(slug: string): { direccion: string; mapa: string; tiktok: string } {
  return slug === "crabs" || slug === "crabs-barberia" ? { direccion: "Av. Primero de Mayo 801, Tampico, Tamaulipas", mapa: ENLACE_CRABS, tiktok: "crabs.barbershop" } : { direccion: "", mapa: "", tiktok: "" };
}
