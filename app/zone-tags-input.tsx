"use client";

import { useMemo, useState } from "react";

type ZoneTag = {
  label: string;
  value: string;
};

export function ZoneTagsInput({ initialTags }: { initialTags: ZoneTag[] }) {
  const [tags, setTags] = useState(initialTags);
  const [value, setValue] = useState("");
  const serializedTags = useMemo(() => tags.map((tag) => tag.value).join("\n"), [tags]);

  function addTag(rawValue: string) {
    const nextValue = rawValue.trim();

    if (!nextValue) {
      return;
    }

    const normalized = normalizeForCompare(nextValue);

    setTags((currentTags) => {
      if (currentTags.some((tag) => normalizeForCompare(tag.value) === normalized)) {
        return currentTags;
      }

      return [...currentTags, { label: nextValue, value: nextValue }];
    });
    setValue("");
  }

  function removeTag(valueToRemove: string) {
    setTags((currentTags) => currentTags.filter((tag) => tag.value !== valueToRemove));
  }

  return (
    <div>
      <input type="hidden" name="zones" value={serializedTags} />
      <div className="flex min-h-12 flex-wrap items-center gap-2 rounded-md border border-[#d8c2aa] bg-[#fffdf9] px-2 py-2 focus-within:border-[#7b4e2e] focus-within:shadow-[0_0_0_2px_rgba(123,78,46,0.16)]">
        {tags.map((tag) => (
          <span
            key={tag.value}
            className="inline-flex items-center gap-2 rounded-md border border-[#d8c2aa] bg-[#fff8ed] px-2 py-1 text-sm font-semibold text-[#704626]"
          >
            {tag.label}
            <button
              type="button"
              onClick={() => removeTag(tag.value)}
              className="rounded px-1 text-[#8f6c4f] hover:bg-[#efe1d0] hover:text-[#2b2118]"
              aria-label={`Quitar ${tag.label}`}
            >
              x
            </button>
          </span>
        ))}
        <input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              addTag(value);
            }

            if (event.key === "Backspace" && !value && tags.length > 0) {
              setTags((currentTags) => currentTags.slice(0, -1));
            }
          }}
          onBlur={() => addTag(value)}
          className="min-w-40 flex-1 bg-transparent px-1 py-1 text-sm text-[#2b2118] outline-none"
          placeholder="Anade zona o codigo postal"
        />
      </div>
    </div>
  );
}

function normalizeForCompare(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
