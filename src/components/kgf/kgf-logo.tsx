/* ============================================================
   KGF FY 83/84 — Stylized circular fund insignia (SVG placeholder)
   ============================================================ */

interface KgfLogoProps {
  className?: string;
  /** "light" = navy artwork on light backgrounds · "dark" = white artwork on navy */
  variant?: "light" | "dark";
}

export function KgfLogo({ className = "h-40 w-40", variant = "light" }: KgfLogoProps) {
  const ink = variant === "light" ? "#0A2540" : "#FFFFFF";
  const soft = variant === "light" ? "#0A2540" : "#FFFFFF";
  const orange = "#FF7A00";

  return (
    <svg
      viewBox="0 0 200 200"
      role="img"
      aria-label="KGF circular fund logo"
      className={className}
    >
      <defs>
        <path id="kgf-arc-bottom" d="M 36 112 A 66 66 0 0 0 164 112" fill="none" />
        <path id="kgf-arc-top" d="M 42 96 A 60 60 0 0 1 158 96" fill="none" />
      </defs>

      {/* Outer ring */}
      <circle cx="100" cy="100" r="90" fill="none" stroke={ink} strokeWidth="9" />

      {/* Orange accent arcs on the outer ring */}
      <circle
        cx="100"
        cy="100"
        r="90"
        fill="none"
        stroke={orange}
        strokeWidth="9"
        strokeLinecap="butt"
        strokeDasharray="72 494"
        transform="rotate(-118 100 100)"
      />
      <circle
        cx="100"
        cy="100"
        r="90"
        fill="none"
        stroke={orange}
        strokeWidth="9"
        strokeLinecap="butt"
        strokeDasharray="30 536"
        transform="rotate(88 100 100)"
      />

      {/* Inner ring */}
      <circle cx="100" cy="100" r="74" fill="none" stroke={soft} strokeWidth="2.5" opacity="0.55" />

      {/* Center monogram */}
      <text
        x="100"
        y="102"
        textAnchor="middle"
        dominantBaseline="central"
        fill={ink}
        fontSize="52"
        fontWeight="800"
        letterSpacing="3"
        style={{ fontFamily: "var(--font-inter), sans-serif" }}
      >
        KGF
      </text>

      {/* Curved bottom caption */}
      <text
        fill={soft}
        fontSize="10.5"
        fontWeight="600"
        letterSpacing="2.6"
        opacity="0.72"
        style={{ fontFamily: "var(--font-inter), sans-serif" }}
      >
        <textPath href="#kgf-arc-bottom" startOffset="50%" textAnchor="middle">
          INVESTMENT FUND · FY 83/84
        </textPath>
      </text>

      {/* Curved top caption */}
      <text
        fill={orange}
        fontSize="10.5"
        fontWeight="700"
        letterSpacing="3.2"
        style={{ fontFamily: "var(--font-inter), sans-serif" }}
      >
        <textPath href="#kgf-arc-top" startOffset="50%" textAnchor="middle">
          CAPITAL · GROWTH · TRUST
        </textPath>
      </text>

      {/* Accent dots */}
      <circle cx="100" cy="24" r="4" fill={orange} />
      <circle cx="100" cy="176" r="4" fill={ink} opacity="0.6" />
    </svg>
  );
}
