import { Brand } from "@/app/components/shell";

export default function Page() {
  return <main className="standalone surface">
    <Brand />
    <h1>Necesitas acceso</h1>
    <p>Entra con tu correo autorizado en Cloudflare Access. Si ya has entrado y sigues viendo esta pantalla, solicita acceso a la persona que administra Watcher Pisos.</p>
    <a className="button accent" href="/cdn-cgi/access/logout">Volver a iniciar sesión</a>
  </main>;
}
