"use client";

import { useState } from "react";
import { Building2 } from "lucide-react";

export function ListingImage({ src, eager = false }: { src: string | null; eager?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  return <span className="listing-photo">
    <Building2 size={29} strokeWidth={1.4} aria-hidden className="photo-placeholder" />
    {src && failed !== src &&
      // La imagen viene del anuncio original. Se reserva espacio y se prescinde de un proxy local.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} width={480} height={300} loading={eager ? "eager" : "lazy"} decoding="async" alt=""
        referrerPolicy="no-referrer" onError={() => setFailed(src)} />}
  </span>;
}
