'use client'

// ============================================================================
// Sector Manager — dynamic dropdown management.
//  • Add new sectors (deduped, case-insensitive)
//  • Delete UNUSED sectors only — a sector referenced by any trade is locked
//    (store.removeSector enforces this; the UI shows the usage count + reason)
// ============================================================================

import { useState } from 'react'
import { Lock, Plus, Trash2, Unlock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useToast } from '@/hooks/use-toast'
import { sectorUsageCount, useFundStore } from '@/lib/store'

export function SectorManagerDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const sectors = useFundStore((s) => s.settings.sectors)
  const trades = useFundStore((s) => s.trades)
  const addSector = useFundStore((s) => s.addSector)
  const removeSector = useFundStore((s) => s.removeSector)
  const { toast } = useToast()

  const [newName, setNewName] = useState('')

  function handleAdd() {
    const res = addSector(newName)
    if (res.ok) {
      toast({ title: 'Sector added', description: newName.trim().toUpperCase() })
      setNewName('')
    } else {
      toast({ title: 'Could not add', description: res.error, variant: 'destructive' })
    }
  }

  function handleDelete(sector: string) {
    const res = removeSector(sector)
    if (res.ok) {
      toast({ title: 'Sector deleted', description: `"${sector}" removed from the dropdown.` })
    } else {
      toast({ title: 'Cannot delete sector', description: res.error, variant: 'destructive' })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Manage Sectors</DialogTitle>
          <DialogDescription className="text-slate-400">
            Add new sectors to the Trade Log dropdown, or delete unused ones. Sectors referenced by
            existing trades are locked to keep historical records intact.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                handleAdd()
              }
            }}
            placeholder="New sector name (e.g. REIT)"
            className="border-white/15 bg-white/5 text-white placeholder:text-slate-500"
          />
          <Button onClick={handleAdd} className="shrink-0 bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </div>

        <div className="kgf-scroll max-h-[46vh] overflow-y-auto rounded-lg border border-white/10">
          <ul className="divide-y divide-white/5">
            {sectors.map((s) => {
              const used = sectorUsageCount(trades, s)
              return (
                <li key={s} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div>
                    <p className="text-sm font-semibold text-white">{s}</p>
                    <p className="text-[11px] text-slate-400">
                      {used > 0 ? `used by ${used} trade${used > 1 ? 's' : ''}` : 'unused — deletable'}
                    </p>
                  </div>
                  {used > 0 ? (
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex cursor-not-allowed items-center gap-1 rounded p-1.5 text-slate-600">
                            <Lock className="h-3.5 w-3.5" />
                            <Trash2 className="h-3.5 w-3.5" />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="border-white/10 bg-[#0A2540] text-white">
                          Used by {used} trade{used > 1 ? 's' : ''} — cannot be deleted
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete sector ${s}`}
                      onClick={() => handleDelete(s)}
                      className="inline-flex items-center gap-1 rounded p-1.5 text-rose-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Unlock className="hidden h-3.5 w-3.5" />
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}
