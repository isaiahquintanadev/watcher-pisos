"use client";

import { useEffect, useState, useTransition } from "react";
import { Bell, Download, RefreshCw, Smartphone, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { removeDevice } from "@/app/ajustes/actions";

type InstallPrompt = Event & { prompt: () => Promise<unknown> };

export function PwaLifecycle() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let active = true;
    let cleanup = () => {};
    void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((registration) => {
      if (!active) return;
      const update = () => {
        if (registration.waiting && navigator.serviceWorker.controller) setWaiting(registration.waiting);
      };
      const observe = () => {
        const installing = registration.installing;
        installing?.addEventListener("statechange", update);
      };
      const controllerChange = () => {
        if (navigator.serviceWorker.controller && hadController) window.location.reload();
      };
      const hadController = Boolean(navigator.serviceWorker.controller);
      registration.addEventListener("updatefound", observe);
      navigator.serviceWorker.addEventListener("controllerchange", controllerChange);
      window.addEventListener("focus", update);
      observe();
      update();
      cleanup = () => {
        registration.removeEventListener("updatefound", observe);
        window.removeEventListener("focus", update);
        navigator.serviceWorker.removeEventListener("controllerchange", controllerChange);
      };
    }).catch(() => undefined);
    return () => { active = false; cleanup(); };
  }, []);
  return waiting && <div className="pwa-update">
    <button className="button accent" onClick={() => waiting.postMessage({ type: "ACTIVATE" })}>
      <RefreshCw size={17} aria-hidden /> Actualizar Watcher Pisos
    </button>
  </div>;
}

function decodeKey(key: string) {
  const normalized = key.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")), (character) => character.charCodeAt(0));
}

export function DeviceSettings({ publicKey, devices }: {
  publicKey?: string; devices: { id: string; label: string; date: string }[];
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [message, setMessage] = useState("");
  const [label, setLabel] = useState("");
  const [install, setInstall] = useState<InstallPrompt | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstall(event as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  function subscribe() {
    if (!publicKey || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setMessage("Este navegador no admite avisos aquí. En iPhone, instala la app y ábrela desde la pantalla de inicio.");
      return;
    }
    start(async () => {
      try {
        if (await Notification.requestPermission() !== "granted") {
          setMessage("Permite las notificaciones en los ajustes del navegador para activar este dispositivo.");
          return;
        }
        const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
        const active = registration.active ? registration : await navigator.serviceWorker.ready;
        const subscription = await active.pushManager.getSubscription() ?? await active.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: decodeKey(publicKey),
        });
        const response = await fetch("/api/dispositivos", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...subscription.toJSON(), label: label.trim() || "Este navegador" }),
        });
        if (response.status !== 204) throw new Error(response.redirected ? "session" : "subscription");
        setMessage("Avisos activados en este dispositivo.");
        router.refresh();
      } catch {
        setMessage("No se pudieron activar los avisos. Reabre la app y revisa los permisos del navegador.");
      }
    });
  }

  return <>
    <section className="surface section-pad stack">
      <h2><Bell size={20} aria-hidden /> Dispositivos con avisos</h2>
      <p className="muted">Activa los avisos en cada dispositivo en el que quieras recibirlos.</p>
      {publicKey ? <div className="device-add">
        <label>Nombre del dispositivo<input value={label} maxLength={60} onChange={(event) => setLabel(event.target.value)} placeholder="Mi teléfono…" autoComplete="off" /></label>
        <button className="button accent" disabled={busy} onClick={subscribe}>{busy ? "Guardando…" : "Activar en este dispositivo"}</button>
      </div> : <p className="callout">Los avisos push no están disponibles en este momento.</p>}
      <p role="status">{message}</p>
      {devices.length ? <ul className="device-list">
        {devices.map((device) => <li key={device.id}><span><Smartphone size={18} aria-hidden /> <strong>{device.label}</strong> <small>{device.date}</small></span>
          <button className="button icon-button" disabled={busy} aria-label={`Desactivar avisos en ${device.label}`} onClick={() => start(async () => {
            try {
              await removeDevice(device.id);
              setMessage("Dispositivo desactivado.");
              router.refresh();
            } catch { setMessage("No se pudo desactivar el dispositivo."); }
          })}><Trash2 size={17} aria-hidden /></button>
        </li>)}
      </ul> : <p className="muted">Todavía no hay dispositivos activados.</p>}
    </section>
    <section className="surface section-pad stack">
      <h2><Download size={20} aria-hidden /> Instalar Watcher Pisos</h2>
      {install && <button className="button accent" onClick={() => void install.prompt().finally(() => setInstall(null))}>Instalar aplicación</button>}
      <p><strong>iPhone.</strong> Abre Watcher Pisos en Safari, toca Compartir y elige «Añadir a pantalla de inicio». Abre la app desde su icono para activar los avisos.</p>
      <p><strong>Android y ordenador.</strong> Abre el menú del navegador y elige «Instalar» o «Añadir a pantalla de inicio», según el navegador.</p>
    </section>
  </>;
}
