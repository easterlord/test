"use client";

import React from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/* ============================================================
   KGF FY 83/84 — Form primitives (light tone for white dialogs)
   ============================================================ */

interface FieldShellProps {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}

export function FieldShell({ label, required, error, hint, className, children }: FieldShellProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-600">
        {label}
        {required ? <span className="ml-0.5 text-orange-600">*</span> : null}
      </Label>
      {children}
      {error ? (
        <p className="text-xs font-medium text-red-600">{error}</p>
      ) : hint ? (
        <p className="text-xs text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

interface TextFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  error?: string;
  hint?: string;
  listId?: string;
  listOptions?: readonly string[];
  className?: string;
  uppercase?: boolean;
}

export function TextField({
  label,
  value,
  onChange,
  required,
  error,
  hint,
  listId,
  listOptions,
  className,
  uppercase,
  ...inputProps
}: TextFieldProps) {
  const resolvedListId = listOptions && listOptions.length > 0 ? listId ?? `dl-${label.replace(/\W+/g, "-").toLowerCase()}` : undefined;
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} className={className}>
      <Input
        {...inputProps}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        list={resolvedListId}
        aria-invalid={!!error}
        className={cn(
          "h-9 border-slate-300 bg-white text-sm text-slate-900 focus-visible:ring-orange-500",
          uppercase && "uppercase",
          error && "border-red-400 focus-visible:ring-red-400"
        )}
      />
      {resolvedListId && listOptions ? (
        <datalist id={resolvedListId}>
          {listOptions.map((opt) => (
            <option key={opt} value={opt} />
          ))}
        </datalist>
      ) : null}
    </FieldShell>
  );
}

interface NumberFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "type"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  error?: string;
  hint?: string;
  prefix?: string;
  className?: string;
}

export function NumberField({
  label,
  value,
  onChange,
  required,
  error,
  hint,
  prefix,
  className,
  ...inputProps
}: NumberFieldProps) {
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} className={className}>
      <div className="relative">
        {prefix ? (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
            {prefix}
          </span>
        ) : null}
        <Input
          {...inputProps}
          type="number"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error}
          className={cn(
            "h-9 border-slate-300 bg-white text-sm text-slate-900 tabular-nums focus-visible:ring-orange-500",
            prefix && "pl-9",
            error && "border-red-400 focus-visible:ring-red-400"
          )}
        />
      </div>
    </FieldShell>
  );
}

interface SelectFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder = "Select…",
  required,
  error,
  hint,
  className,
}: SelectFieldProps) {
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} className={className}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          aria-invalid={!!error}
          className={cn(
            "h-9 border-slate-300 bg-white text-sm text-slate-900 focus:ring-orange-500",
            error && "border-red-400 focus:ring-red-400"
          )}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldShell>
  );
}

interface TextareaFieldProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
}

export function TextareaField({
  label,
  value,
  onChange,
  required,
  error,
  hint,
  className,
  ...textareaProps
}: TextareaFieldProps) {
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} className={className}>
      <Textarea
        {...textareaProps}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        className={cn(
          "min-h-[88px] resize-y border-slate-300 bg-white text-sm text-slate-900 focus-visible:ring-orange-500",
          error && "border-red-400 focus-visible:ring-red-400"
        )}
      />
    </FieldShell>
  );
}

/** Read-only auto-calculated value box shown inside forms */
export function AutoBox({
  label,
  display,
  hint,
  accent,
  className,
}: {
  label: string;
  display: string;
  hint?: string;
  accent?: boolean;
  className?: string;
}) {
  return (
    <FieldShell label={label} hint={hint} className={className}>
      <div
        className={cn(
          "flex h-9 items-center rounded-md border px-3 text-sm font-bold tabular-nums",
          accent
            ? "border-orange-300 bg-orange-50 text-orange-700"
            : "border-slate-200 bg-slate-100 text-slate-800"
        )}
      >
        {display}
      </div>
    </FieldShell>
  );
}
