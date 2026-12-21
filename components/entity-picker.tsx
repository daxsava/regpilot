"use client";

import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { ENTITY_TYPES, isEntityTypeId, type EntityTypeId } from "@/lib/entities";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "regpilot.entity";

/** Entity types as a row of chips: one tap to switch, and the choice is always visible. */
export function EntityPicker({
  value,
  onChange,
  allowAll = true,
  counts,
  centered = false,
  id = "entity-picker",
}: {
  value: EntityTypeId | null;
  onChange: (value: EntityTypeId | null) => void;
  allowAll?: boolean;
  /** Optional number shown on each chip (e.g. obligations that apply). */
  counts?: Record<string, number>;
  centered?: boolean;
  id?: string;
}) {
  const options: { id: EntityTypeId | null; label: string; title: string }[] = [
    ...(allowAll ? [{ id: null, label: "All entities", title: "All entity types" }] : []),
    ...ENTITY_TYPES.map((e) => ({ id: e.id, label: e.short, title: e.label })),
  ];
  return (
    <div className="space-y-2">
      <p
        id={`${id}-label`}
        className={cn(
          "flex items-center gap-1.5 text-xs font-medium text-muted-foreground",
          centered && "sm:justify-center",
        )}
      >
        <Building2 className="size-3.5" aria-hidden />
        Your entity type
      </p>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        className={cn(
          "-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible",
          centered && "sm:justify-center",
        )}
      >
        {options.map((o) => {
          const active = value === o.id;
          const n = o.id ? counts?.[o.id] : undefined;
          return (
            <button
              key={o.id ?? "all"}
              type="button"
              role="radio"
              aria-checked={active}
              title={o.title}
              onClick={() => onChange(o.id)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm whitespace-nowrap transition-all",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "bg-card text-foreground hover:border-primary/40 hover:bg-accent",
              )}
            >
              {o.label}
              {n !== undefined ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                    active ? "bg-white/20" : "bg-muted text-muted-foreground",
                  )}
                >
                  {n}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Entity type remembered across pages and visits (localStorage). */
export function useStoredEntity(): [EntityTypeId | null, (v: EntityTypeId | null) => void] {
  const [value, setValue] = useState<EntityTypeId | null>(null);
  useEffect(() => {
    // Hydrate from localStorage after mount (not during render, to avoid SSR mismatch).
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (isEntityTypeId(stored)) setValue(stored);
  }, []);
  const update = (v: EntityTypeId | null) => {
    setValue(v);
    if (v) window.localStorage.setItem(STORAGE_KEY, v);
    else window.localStorage.removeItem(STORAGE_KEY);
  };
  return [value, update];
}
