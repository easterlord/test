"use client";

import React from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

/* ============================================================
   KGF FY 83/84 — Reusable data table shell
   Sticky header · horizontal + vertical scroll · empty state
   ============================================================ */

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  align?: "left" | "right" | "center";
  cellClassName?: string;
  headerClassName?: string;
  /** Hide this column below the given breakpoint (wide ledgers) */
  hideBelow?: "md" | "lg" | "xl";
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Rendered instead of the table when there are no rows */
  empty?: React.ReactNode;
  maxHeightClass?: string;
  /** Minimum table width before horizontal scrolling kicks in */
  minWidthClass?: string;
}

const HIDE_BELOW: Record<string, string> = {
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
};

const ALIGN: Record<string, string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  maxHeightClass = "max-h-[620px]",
  minWidthClass = "min-w-[960px]",
}: DataTableProps<T>) {
  if (rows.length === 0 && empty) {
    return <>{empty}</>;
  }

  return (
    <div
      className={cn(
        "kgf-scroll overflow-auto rounded-md border border-navy-line bg-navy-panel/70",
        maxHeightClass
      )}
    >
      <Table className={cn("w-full text-sm", minWidthClass)}>
        <TableHeader className="sticky top-0 z-10">
          <TableRow className="border-navy-line bg-[#081f38] hover:bg-[#081f38]">
            {columns.map((col) => (
              <TableHead
                key={col.id}
                className={cn(
                  "h-10 whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.1em] text-slate-300",
                  ALIGN[col.align ?? "left"],
                  col.hideBelow ? HIDE_BELOW[col.hideBelow] : undefined,
                  col.headerClassName
                )}
              >
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, idx) => (
            <TableRow
              key={rowKey(row)}
              className={cn(
                "border-navy-line transition-colors hover:bg-white/[0.045]",
                idx % 2 === 1 ? "bg-white/[0.015]" : undefined
              )}
            >
              {columns.map((col) => (
                <TableCell
                  key={col.id}
                  className={cn(
                    "px-3 py-2.5 align-middle text-slate-200",
                    ALIGN[col.align ?? "left"],
                    col.hideBelow ? HIDE_BELOW[col.hideBelow] : undefined,
                    col.cellClassName
                  )}
                >
                  {col.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Standard empty-state panel for the tables */
export function TableEmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-md border border-dashed border-white/15 bg-navy-panel/40 px-6 py-12 text-center">
      {icon ? (
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/5 text-brand-orange [&>svg]:h-7 [&>svg]:w-7">
          {icon}
        </div>
      ) : null}
      <div>
        <p className="text-sm font-bold uppercase tracking-[0.12em] text-slate-200">{title}</p>
        <p className="mt-1 max-w-md text-sm text-slate-400">{description}</p>
      </div>
      {action}
    </div>
  );
}
