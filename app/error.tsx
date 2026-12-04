"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="standalone surface"><h1>No se pudo cargar la pantalla</h1><p>Vuelve a intentarlo en unos instantes.</p><button className="button accent" onClick={reset}>Reintentar</button></main>;
}
