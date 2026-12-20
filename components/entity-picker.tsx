"use client";

import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { ENTITY_TYPES, isEntityTypeId, type EntityTypeId } from "@/lib/entities";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ALL = "__all";
const STORAGE_KEY = "regpilot.entity";

export function EntityPicker({
  value,
  onChange,
  allowAll = true,
  id = "entity-picker",
}: {
  value: EntityTypeId | null;
  onChange: (value: EntityTypeId | null) => void;
  allowAll?: boolean;
  id?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
      <label htmlFor={id} className="flex items-center gap-1.5 text-sm font-medium">
        <Building2 className="size-4 text-muted-foreground" aria-hidden />
        Your entity type
      </label>
      <Select
        value={value ?? (allowAll ? ALL : undefined)}
        onValueChange={(v) => onChange(isEntityTypeId(v) ? v : null)}
      >
        <SelectTrigger id={id} className="w-full sm:w-96">
          <SelectValue placeholder="Choose an entity type" />
        </SelectTrigger>
        <SelectContent>
          {allowAll ? <SelectItem value={ALL}>All entity types</SelectItem> : null}
          {ENTITY_TYPES.map((e) => (
            <SelectItem key={e.id} value={e.id}>
              {e.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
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
