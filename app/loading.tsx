import { Radar } from "lucide-react";

export default function Loading() {
  return <div className="standalone surface" role="status"><Radar size={28} aria-hidden /> Cargando Watcher Pisos…</div>;
}
