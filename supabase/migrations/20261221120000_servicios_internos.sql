-- Servicios internos (pedido de Luis, 21-dic-2026).
-- Igual que una categoria interna, pero para un servicio suelto: se agenda y se
-- cobra en el panel, pero el sitio web no lo muestra, no se reserva desde la
-- web y Mariet (api/bot-reply.php) no lo conoce. Primer uso: las manicures
-- permanente y semipermanente, que Luis solo ofrece a clientas antiguas.
-- La marca se cambia en la agenda: Administración → Servicios → (servicio) →
-- ✎ Editar → "Ocultar en la web".

alter table public.services add column if not exists interno boolean not null default false;
