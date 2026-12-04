"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Copy, KeyRound } from "lucide-react";

/* ============================================================
   KGF FY 83/84 — Temporary credentials dialog
   Shown ONCE after: adding an investor, importing investors,
   or resetting a password. The temp password is not stored in
   plain text, so this is the only chance to hand it over.
   ============================================================ */

export interface CredentialEntry {
  kgfUid: string;
  name: string;
  tempPassword: string;
}

interface CredentialsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  entries: CredentialEntry[];
}

export function CredentialsDialog({
  open,
  onOpenChange,
  title,
  description,
  entries,
}: CredentialsDialogProps) {
  const [copied, setCopied] = useState(false);

  const copyAll = async () => {
    const text = entries
      .map((e) => `${e.kgfUid}\t${e.name}\t${e.tempPassword}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — user can still read the values */
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-white text-slate-900">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-extrabold uppercase tracking-[0.08em] text-black">
            <KeyRound className="h-4 w-4 text-orange-600" /> {title}
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-500">
            {description}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border border-orange-200 bg-orange-50/60 p-3">
          <ul className="space-y-2">
            {entries.map((e) => (
              <li key={e.kgfUid} className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-extrabold tracking-wide text-slate-900">
                    {e.kgfUid}
                  </p>
                  <p className="truncate text-xs text-slate-500">{e.name}</p>
                </div>
                <code className="rounded bg-white px-2.5 py-1 font-mono text-sm font-bold text-orange-700 shadow-sm">
                  {e.tempPassword}
                </code>
              </li>
            ))}
          </ul>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            onClick={copyAll}
            className="border-slate-300 text-slate-700 hover:bg-slate-100"
          >
            <Copy className="mr-1.5 h-4 w-4" /> {copied ? "Copied!" : "Copy All"}
          </Button>
          <Button
            onClick={() => onOpenChange(false)}
            className="bg-brand-orange font-bold text-white hover:bg-brand-orange-hover"
          >
            I&apos;ve Saved the Password(s)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
