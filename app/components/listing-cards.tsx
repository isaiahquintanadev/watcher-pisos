"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownRight, ArrowUpRight, BedDouble, Bookmark, Check, ChevronRight, EyeOff, MapPin, RotateCcw, Ruler, X } from "lucide-react";
import { setPersonal, undoPersonal } from "@/app/actions";
import { detectedAgo, madridDate, money, number, publicUrl } from "@/lib/format";
import type { FeedView } from "@/lib/catalog";
import { ListingImage } from "./listing-image";

type Change = { kind: string; occurredAt: Date; oldPrice: number | null; newPrice: number | null };
type Personal = { seenAt: Date | null; savedAt: Date | null; dismissedAt: Date | null; notes: string | null };
export type Card = {
  id: string; title: string; zoneName: string; source: string; firstSeenAt: Date;
  url: string; imageUrl: string | null; price: number | null; area: number | null;
  rooms: number | null; unavailableSince: Date | null; personal: Personal[]; events: Change[];
};
type Operation = Parameters<typeof setPersonal>[1];
type Undo = { operation: Operation; changes: Awaited<ReturnType<typeof setPersonal>> };

export function ListingCards({ cards, names, view, now }: {
  cards: Card[]; names: Record<string, string>; view: FeedView; now: Date;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: Undo }>();
  const [busy, start] = useTransition();
  const ids = selected?.filter((id) => cards.some((card) => card.id === id)) ?? [];
  function change(operation: Operation, ids: string[], value: boolean, text: string) {
    start(async () => {
      try {
        const changes = await setPersonal(ids, operation, value);
        setNotice({ text, undo: changes.length ? { operation, changes } : undefined });
        setSelected(null);
        router.refresh();
      } catch {
        setNotice({ text: "No se pudo guardar el cambio. Inténtalo otra vez." });
      }
    });
  }

  return <>
    {view === "new" && cards.length > 0 && <div className="bulk">
      {selected ? <>
        <label className="check-inline"><input type="checkbox" checked={ids.length === cards.length} onChange={(event) => setSelected(event.target.checked ? cards.map((card) => card.id) : [])} /> Todos en esta página</label>
        <button className="button accent" disabled={!ids.length || busy} onClick={() => change("seen", ids, true, ids.length === 1 ? "Anuncio marcado como visto" : `${ids.length} anuncios marcados como vistos`)}>Marcar vistos ({ids.length})</button>
        <button className="button ghost" onClick={() => setSelected(null)}>Cancelar</button>
      </> : <button className="button ghost" onClick={() => setSelected([])}>Seleccionar varios</button>}
    </div>}
    <ul className="cards">
      {cards.map((card, index) => {
        const personal = card.personal[0];
        const changePrice = card.events[0];
        const original = publicUrl(card.url);
        const difference = changePrice?.oldPrice != null && changePrice.newPrice != null ? changePrice.newPrice - changePrice.oldPrice : null;
        return <li className="listing-card" key={card.id}>
          <div className="media-wrap">
            <Link href={`/anuncios/${card.id}`} aria-label={`Ver detalles de ${card.title}`} prefetch={false}>
              <ListingImage src={publicUrl(card.imageUrl, true)} eager={index < 2} />
            </Link>
            {selected && <label className="select-card"><input type="checkbox" aria-label={`Seleccionar ${card.title}`} checked={ids.includes(card.id)}
              onChange={(event) => setSelected(event.target.checked ? [...ids, card.id] : ids.filter((id) => id !== card.id))} /></label>}
            {view !== "unavailable" && <button type="button" className="save-card" disabled={busy} aria-pressed={Boolean(personal?.savedAt)}
              aria-label={personal?.savedAt ? `Quitar de guardados: ${card.title}` : `Guardar: ${card.title}`}
              onClick={() => change("saved", [card.id], !personal?.savedAt, personal?.savedAt ? "Anuncio quitado de guardados" : "Anuncio guardado")}>
              <Bookmark size={20} aria-hidden fill={personal?.savedAt ? "currentColor" : "none"} />
            </button>}
          </div>
          <div className="card-content">
            <div className="card-meta"><span><MapPin size={14} aria-hidden />{card.zoneName}</span><time dateTime={card.firstSeenAt.toISOString()} title={madridDate.format(card.firstSeenAt)}>{detectedAgo(card.firstSeenAt, now)}</time></div>
            <div className="price-row">
              <strong className="price">{money(card.price)}</strong>
              {difference !== null && <span className={difference < 0 ? "price-tag down" : "price-tag up"} title={madridDate.format(changePrice.occurredAt)}>
                {difference < 0 ? <ArrowDownRight size={14} aria-hidden /> : <ArrowUpRight size={14} aria-hidden />}
                <span>{difference < 0 ? "Bajó" : "Subió"} {money(Math.abs(difference))}</span>
              </span>}
            </div>
            <h2 className="card-title"><Link href={`/anuncios/${card.id}`} prefetch={false}>{card.title}</Link></h2>
            <p className="agency">{names[card.source] ?? card.source}</p>
            <div className="features">
              {card.area !== null && <span><Ruler size={16} aria-hidden />{number.format(card.area)} m²</span>}
              {card.rooms !== null && <span><BedDouble size={16} aria-hidden />{number.format(card.rooms)} hab.</span>}
              {card.unavailableSince && <span className="badge">No disponible desde <time dateTime={card.unavailableSince.toISOString()}>{madridDate.format(card.unavailableSince)}</time></span>}
              {view !== "unavailable" && personal?.dismissedAt && <span className="badge">Descartado</span>}
              {view !== "unavailable" && !personal?.dismissedAt && personal?.seenAt && <span className="badge">Visto</span>}
            </div>
            {view === "saved" && personal?.notes && <p className="note-preview">{personal.notes}</p>}
          </div>
          <div className="card-actions">
            {original && view !== "unavailable" ? <a href={original} rel="noreferrer" target="_blank" className="button original">Abrir original <ArrowUpRight size={16} aria-hidden /></a> : <Link className="button original" href={`/anuncios/${card.id}`}>Ver ficha <ChevronRight size={16} aria-hidden /></Link>}
            {view !== "unavailable" && (personal?.dismissedAt ?
              <button className="button subtle" disabled={busy} onClick={() => change("dismissed", [card.id], false, "Anuncio recuperado")}><RotateCcw size={16} aria-hidden /> Recuperar</button> :
              <button className="button subtle" disabled={busy} onClick={() => change("seen", [card.id], !personal?.seenAt, personal?.seenAt ? "Anuncio marcado como pendiente" : "Anuncio marcado como visto")}>
                {personal?.seenAt ? <EyeOff size={16} aria-hidden /> : <Check size={17} aria-hidden />} {personal?.seenAt ? "Pendiente" : "Marcar visto"}
              </button>)}
          </div>
        </li>;
      })}
    </ul>
    <div aria-live="polite">
      {notice && <div className="toast">
        <span>{notice.text}</span>
        {notice.undo && <button className="button" disabled={busy} onClick={() => start(async () => {
          try {
            const undo = notice.undo!;
            const count = await undoPersonal(undo.operation, undo.changes);
            setNotice({ text: count ? "Cambio deshecho" : "El estado ya había cambiado" });
            router.refresh();
          } catch { setNotice({ text: "No se pudo deshacer el cambio" }); }
        })}>Deshacer</button>}
        <button className="button icon-button" aria-label="Cerrar aviso" onClick={() => setNotice(undefined)}><X size={18} aria-hidden /></button>
      </div>}
    </div>
  </>;
}

export function DetailActions({ id, personal }: { id: string; personal?: Personal }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [result, setResult] = useState<{ message: string; undo?: Undo }>();
  function change(operation: Operation, value: boolean) {
    start(async () => {
      try {
        const changes = await setPersonal([id], operation, value);
        setResult({ message: "Cambio guardado", undo: changes.length ? { operation, changes } : undefined });
        router.refresh();
      } catch { setResult({ message: "No se pudo guardar el cambio" }); }
    });
  }
  return <div className="detail-actions">
    <button className="button" disabled={busy} onClick={() => change("saved", !personal?.savedAt)}><Bookmark size={17} aria-hidden />{personal?.savedAt ? "Quitar de guardados" : "Guardar"}</button>
    <button className="button" disabled={busy} onClick={() => change("seen", !personal?.seenAt)}><Check size={17} aria-hidden />{personal?.seenAt ? "Marcar pendiente" : "Marcar visto"}</button>
    <button className="button" disabled={busy} onClick={() => change("dismissed", !personal?.dismissedAt)}>{personal?.dismissedAt ? "Recuperar" : "Descartar"}</button>
    {result && <div className="action-feedback">
      <span role="status">{result.message}</span>
      {result.undo && <button className="button ghost" disabled={busy} onClick={() => start(async () => {
        try {
          const undo = result.undo!;
          const count = await undoPersonal(undo.operation, undo.changes);
          setResult({ message: count ? "Cambio deshecho" : "El estado ya había cambiado" });
          router.refresh();
        } catch { setResult({ message: "No se pudo deshacer el cambio" }); }
      })}>Deshacer</button>}
    </div>}
  </div>;
}
