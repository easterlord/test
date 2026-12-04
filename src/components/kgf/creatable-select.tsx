"use client";

import React, { useMemo, useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { ChevronDown, Check, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/* ============================================================
   KGF FY 83/84 — CreatableSelect (combo-box with free typing)
   A searchable dropdown whose options list can be extended on
   the fly: type a value that does not exist yet and pick
   "＋ Add <value>" — onChange receives the new value.
   Used for Sector (Trade Log) and NEPSE tickers (valuation).
   ============================================================ */

interface CreatableSelectProps {
  /** Accessible label rendered above the trigger */
  label?: string;
  value: string;
  onChange: (value: string) => void;
  /** Option strings (already uppercased where relevant) */
  options: string[];
  /** Called when the user creates a brand-new value — persist it here */
  onCreate?: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  emptyHint?: string;
  disabled?: boolean;
  className?: string;
}

export function CreatableSelect({
  label,
  value,
  onChange,
  options,
  onCreate,
  placeholder = "Select or type…",
  required,
  error,
  hint,
  emptyHint = "No matches — type to create a new entry.",
  disabled,
  className,
}: CreatableSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const normalizedOptions = useMemo(
    () => Array.from(new Set(options.map((o) => o.trim()).filter(Boolean))),
    [options]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    if (!q) return normalizedOptions;
    return normalizedOptions.filter((o) => o.toUpperCase().includes(q));
  }, [normalizedOptions, search]);

  const canCreate = (() => {
    const q = search.trim();
    if (!q) return false;
    return !normalizedOptions.some((o) => o.toUpperCase() === q.toUpperCase());
  })();

  const commit = (next: string) => {
    onChange(next);
    setOpen(false);
    setSearch("");
  };

  return (
    <div className={cn("space-y-1.5", className)}>
      {label ? (
        <label className="block text-[11px] font-bold uppercase tracking-[0.08em] text-slate-600">
          {label}
          {required ? <span className="ml-0.5 text-orange-600">*</span> : null}
        </label>
      ) : null}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          disabled={disabled}
          aria-invalid={!!error}
          className={cn(
            "flex h-9 w-full items-center justify-between gap-2 rounded-md border px-3 text-sm transition-colors",
            "border-slate-300 bg-white text-slate-900 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-orange-500",
            error && "border-red-400 focus:ring-red-400",
            disabled && "cursor-not-allowed opacity-60"
          )}
        >
          <span className={cn("truncate", !value && "text-slate-400")}>
            {value || placeholder}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[var(--radix-popover-trigger-width)] min-w-[220px] p-0"
          onOpenAutoFocus={(e) => {
            // Focus the search input when the popover opens
            e.preventDefault();
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
        >
          <Command shouldFilter={false}>
            <div className="border-b border-slate-100">
              <CommandInput
                ref={inputRef}
                value={search}
                onValueChange={setSearch}
                placeholder="Type to search or create…"
                className="h-9 border-0 focus:ring-0"
              />
            </div>
            <CommandList className="max-h-56">
              {canCreate ? (
                <CommandGroup heading="Create new">
                  <CommandItem
                    value={`__create__${search}`}
                    onSelect={() => {
                      const clean = search.trim().toUpperCase();
                      onCreate?.(clean);
                      commit(clean);
                    }}
                    className="gap-2 text-orange-700 data-[selected=true]:bg-orange-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add “{search.trim().toUpperCase()}”
                  </CommandItem>
                </CommandGroup>
              ) : null}

              {filtered.length > 0 ? (
                <CommandGroup heading="Options">
                  {filtered.map((opt) => (
                    <CommandItem
                      key={opt}
                      value={opt}
                      onSelect={() => commit(opt)}
                      className="justify-between"
                    >
                      {opt}
                      {opt === value ? <Check className="h-3.5 w-3.5 text-orange-600" /> : null}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}

              {!canCreate && filtered.length === 0 ? (
                <CommandEmpty>{emptyHint}</CommandEmpty>
              ) : null}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {error ? (
        <p className="text-xs font-medium text-red-600">{error}</p>
      ) : hint ? (
        <p className="text-xs text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}
