"use client";

/* ============================================================
   KGF FY 83/84 — Two-tone executive metric card
   Top header: solid white, black bold uppercase text
   Bottom body: solid bright orange, centered value
   ============================================================ */

interface DashboardCardProps {
  /** Card header label, rendered black-on-white in uppercase */
  label: string;
  /** Pre-formatted primary value, centered on the orange body */
  value: string;
  /** Optional supporting line beneath the value */
  sub?: string;
  /** Formula explanation surfaced as a native tooltip */
  info?: string;
}

export function DashboardCard({ label, value, sub, info }: DashboardCardProps) {
  // Auto-scale the value so long currency amounts never overflow
  const valueSize =
    value.length > 18
      ? "text-lg xl:text-xl"
      : value.length > 13
        ? "text-xl xl:text-2xl"
        : "text-2xl xl:text-[26px]";

  return (
    <div
      className="group overflow-hidden rounded-md border border-white/10 shadow-[0_14px_34px_-16px_rgba(0,0,0,0.65)] transition-transform duration-200 hover:-translate-y-0.5"
      title={info}
    >
      {/* White header bar — black bold uppercase */}
      <div className="flex items-center justify-between gap-2 bg-white px-3.5 py-2.5">
        <h3 className="truncate text-[11px] font-extrabold uppercase tracking-[0.12em] text-black md:text-xs">
          {label}
        </h3>
        <span
          aria-hidden
          className="h-2 w-2 shrink-0 bg-brand-orange transition-transform duration-200 group-hover:rotate-45"
        />
      </div>

      {/* Solid bright orange body — centered value */}
      <div className="flex min-h-[104px] flex-col items-center justify-center gap-1 bg-brand-orange px-3 py-5">
        <span
          className={`text-center font-extrabold leading-tight tracking-tight text-white tabular-nums ${valueSize}`}
        >
          {value}
        </span>
        {sub ? (
          <span className="max-w-full truncate text-center text-[11px] font-semibold uppercase tracking-wide text-white/85">
            {sub}
          </span>
        ) : null}
      </div>
    </div>
  );
}
