'use client'

// ============================================================================
// Route: / — INVESTOR PORTAL
// Root URL shows the Investor Login. KGF UID + password. First login forces a
// password change. There is NO link anywhere in this portal pointing to
// /finance — the admin portal is intentionally hidden (type the URL directly).
// ============================================================================

import { useFundStore } from '@/lib/store'
import { useInvestorSession } from '@/lib/auth-store'
import { useHydrated } from '@/components/kgf/shared'
import { InvestorLogin } from '@/components/investor-portal/investor-login'
import { ForceChangePassword } from '@/components/investor-portal/force-change-password'
import { InvestorDashboard } from '@/components/investor-portal/investor-dashboard'
import { Loader2 } from 'lucide-react'

export default function InvestorPortalPage() {
  const hydrated = useHydrated()
  const investorId = useInvestorSession((s) => s.investorId)
  const mustChangePassword = useFundStore(
    (s) => (investorId ? s.investors.find((i) => i.id === investorId)?.mustChangePassword : false) ?? false
  )
  const exists = useFundStore((s) =>
    investorId ? s.investors.some((i) => i.id === investorId) : false
  )

  if (!hydrated) {
    return (
      <main className="kgf-auth-bg flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#F97316]" />
      </main>
    )
  }

  // Session exists but the investor record vanished (e.g. cleared storage data).
  if (investorId && !exists) {
    return <InvestorLogin />
  }

  if (investorId && mustChangePassword) {
    return <ForceChangePassword investorId={investorId} />
  }

  if (investorId) {
    return <InvestorDashboard investorId={investorId} />
  }

  return <InvestorLogin />
}
