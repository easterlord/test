"use client";

import React from "react";

/* ============================================================
   KGF FY 83/84 — White module header bar (black uppercase title)
   ============================================================ */

interface ModuleBarProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export function ModuleBar({ title, subtitle, actions }: ModuleBarProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-white px-4 py-3.5 shadow-[0_14px_34px_-18px_rgba(0,0,0,0.7)] md:px-6 md:py-4">
        <div className="flex items-center gap-3">
          <span aria-hidden className="h-6 w-1.5 shrink-0 bg-brand-orange" />
          <h1 className="text-base font-extrabold uppercase tracking-[0.08em] text-black md:text-xl">
            {title}
          </h1>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {subtitle ? (
        <p className="px-1 text-sm text-slate-400">{subtitle}</p>
      ) : null}
    </div>
  );
}
