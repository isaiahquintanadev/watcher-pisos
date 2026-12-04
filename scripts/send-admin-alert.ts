import "dotenv/config";
import { createTransporter } from "@/lib/notifications";

const transport = createTransporter();
const to = process.env.WATCHER_ADMIN_EMAIL;
if (transport && to) {
  await transport.sendMail({
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
    to, subject: "Watcher Pisos · PostgreSQL no responde",
    text: "PostgreSQL lleva más de diez minutos sin estar disponible. Revisa el miniPC y el estado del servicio.",
    disableFileAccess: true, disableUrlAccess: true,
  });
}
