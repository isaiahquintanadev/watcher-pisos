import { Bell, SlidersHorizontal } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { eventLabels, propertyTypes } from "@/lib/preferences";
import { madridDate } from "@/lib/format";
import { pushConfig } from "@/lib/push-config";
import { savePreferences } from "@/app/actions";
import { Shell } from "@/app/components/shell";
import { FeedbackForm } from "@/app/components/feedback-form";
import { DeviceSettings } from "@/app/components/pwa";

function Choices({ legend, name, options, selected }: {
  legend: string; name: string; options: (readonly [string, string])[]; selected: string[];
}) {
  return <fieldset><legend>{legend}</legend><div className="choices">
    {options.map(([value, text]) => <label key={value} className="choice">
      <input type="checkbox" name={name} value={value} defaultChecked={selected.includes(value)} />{text}
    </label>)}
  </div></fieldset>;
}

export default async function Page() {
  const user = await requireUser();
  const [zones, sources, subscriptions] = await Promise.all([
    prisma.zone.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    prisma.watchSource.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    prisma.pushSubscription.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { id: true, label: true, createdAt: true } }),
  ]);
  return <Shell role={user.role} path="/ajustes">
    <header className="page-heading"><h1>Ajustes</h1><p>Tus preferencias y avisos.</p></header>
    <div className="settings stack">
      <FeedbackForm action={savePreferences} label="Guardar preferencias">
        <section className="surface section-pad stack">
          <h2><SlidersHorizontal size={20} aria-hidden /> Qué quieres seguir</h2>
          <p className="muted">Si dejas un grupo sin marcar, se incluirán todas sus opciones.</p>
          <Choices legend="Zonas" name="zones" options={zones.map(({ slug, name }) => [slug, name])} selected={user.zoneSlugs} />
          <Choices legend="Tipos de inmueble" name="types" options={[...propertyTypes]} selected={user.propertyTypes} />
          <Choices legend="Agencias" name="sources" options={sources.map(({ key, name }) => [key, name])} selected={user.sourceKeys} />
          <div className="field-pair">
            <label>Precio mínimo (€)<input type="number" min={0} max={999999999} name="minPrice" defaultValue={user.minPrice ?? ""} placeholder="Sin mínimo" /></label>
            <label>Precio máximo (€)<input type="number" min={0} max={999999999} name="maxPrice" defaultValue={user.maxPrice ?? ""} placeholder="Sin máximo" /></label>
          </div>
        </section>
        <section className="surface section-pad stack">
          <h2><Bell size={20} aria-hidden /> Qué avisos quieres recibir</h2>
          <Choices legend="Tipos de aviso" name="events" options={Object.entries(eventLabels)} selected={user.notifyKinds} />
          <label className="choice"><input name="email" type="checkbox" defaultChecked={user.emailEnabled} /> Enviar avisos por correo</label>
          <p className="muted">Correo de avisos <strong>{user.emailDestination ?? user.email}</strong></p>
        </section>
      </FeedbackForm>
      <DeviceSettings publicKey={pushConfig()?.publicKey} devices={subscriptions.map(({ id, label, createdAt }) => ({ id, label, date: madridDate.format(createdAt) }))} />
      <a className="button ghost" href="/cdn-cgi/access/logout">Cerrar sesión</a>
    </div>
  </Shell>;
}
