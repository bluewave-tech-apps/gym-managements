import type { TourGraphicId } from "@/components/onboarding/tour-types";

/**
 * Pure inline geometric isometric/duotone SVG illustrations for onboarding popovers.
 * Uses only semantic CSS custom properties (--brand, --chart-2, --chart-4, --card,
 * --muted, --border, --foreground, --muted-foreground) so every illustration
 * automatically adapts to light/dark themes with zero external assets and zero CLS.
 */

const BASE_OPEN =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 116" fill="none" aria-hidden="true">';
const BASE_CLOSE = "</svg>";

const GRAPHICS: Record<TourGraphicId, string> = {
  "members-hero": `${BASE_OPEN}
    <g opacity="0.22">
      <circle cx="52" cy="24" r="2" fill="var(--brand)" />
      <circle cx="68" cy="24" r="2" fill="var(--brand)" />
      <circle cx="222" cy="88" r="2" fill="var(--chart-2)" />
      <circle cx="238" cy="88" r="2" fill="var(--chart-2)" />
      <path d="M22 92 L58 62 M224 22 L256 46" stroke="var(--border)" stroke-width="1.5" stroke-dasharray="3 4" />
    </g>
    <!-- Back stacked member card -->
    <g class="gym-svg-float-delay">
      <rect x="64" y="20" width="136" height="68" rx="10" transform="rotate(-6 132 54)" fill="var(--muted)" stroke="var(--border)" stroke-width="1.5" />
      <rect x="78" y="34" width="22" height="22" rx="6" transform="rotate(-6 89 45)" fill="color-mix(in oklch, var(--chart-2) 30%, transparent)" />
      <rect x="108" y="34" width="56" height="6" rx="3" transform="rotate(-6 136 37)" fill="var(--border)" />
      <rect x="108" y="46" width="38" height="5" rx="2.5" transform="rotate(-6 127 48)" fill="var(--border)" />
    </g>
    <!-- Front primary member card -->
    <g class="gym-svg-float">
      <rect x="72" y="24" width="144" height="72" rx="12" fill="var(--card)" stroke="color-mix(in oklch, var(--brand) 42%, var(--border))" stroke-width="1.75" />
      <circle cx="100" cy="54" r="15" fill="color-mix(in oklch, var(--brand) 16%, transparent)" />
      <circle cx="100" cy="50" r="5" fill="var(--brand)" />
      <path d="M90 64c1.5-5 5-7 10-7s8.5 2 10 7" fill="var(--brand)" opacity="0.85" />
      <rect x="124" y="41" width="64" height="8" rx="4" fill="var(--foreground)" opacity="0.82" />
      <rect x="124" y="55" width="44" height="6" rx="3" fill="var(--muted-foreground)" opacity="0.35" />
      <rect x="124" y="68" width="28" height="10" rx="5" fill="color-mix(in oklch, var(--chart-2) 22%, transparent)" />
      <circle cx="131" cy="73" r="2.5" fill="var(--chart-2)" />
      <rect x="157" y="68" width="38" height="10" rx="5" fill="color-mix(in oklch, var(--brand) 16%, transparent)" />
    </g>
    <!-- Verified floating badge -->
    <g>
      <circle cx="216" cy="30" r="16" fill="color-mix(in oklch, var(--brand) 22%, transparent)" class="gym-svg-pulse" />
      <circle cx="216" cy="30" r="11" fill="var(--brand)" />
      <path d="M211 30.5l3.2 3.2 6.8-6.8" stroke="var(--brand-foreground)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    </g>
    <!-- Floating QR mini pill -->
    <g class="gym-svg-float-delay">
      <rect x="44" y="62" width="36" height="36" rx="8" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <rect x="51" y="69" width="8" height="8" rx="1.5" fill="var(--brand)" />
      <rect x="65" y="69" width="8" height="8" rx="1.5" fill="var(--foreground)" opacity="0.7" />
      <rect x="51" y="83" width="8" height="8" rx="1.5" fill="var(--foreground)" opacity="0.7" />
      <rect x="65" y="83" width="4" height="4" rx="1" fill="var(--chart-2)" />
      <rect x="70" y="87" width="3" height="4" rx="0.8" fill="var(--brand)" />
    </g>
  ${BASE_CLOSE}`,

  "members-search": `${BASE_OPEN}
    <!-- Filter rows card -->
    <rect x="40" y="18" width="186" height="80" rx="12" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
    <!-- Filter pills -->
    <rect x="52" y="30" width="44" height="12" rx="6" fill="color-mix(in oklch, var(--brand) 18%, transparent)" />
    <rect x="102" y="30" width="38" height="12" rx="6" fill="var(--muted)" stroke="var(--border)" stroke-width="1" />
    <rect x="146" y="30" width="48" height="12" rx="6" fill="color-mix(in oklch, var(--chart-2) 20%, transparent)" />
    <!-- Result rows -->
    <rect x="52" y="52" width="140" height="14" rx="5" fill="color-mix(in oklch, var(--brand) 10%, var(--muted))" stroke="color-mix(in oklch, var(--brand) 38%, var(--border))" stroke-width="1.2" />
    <circle cx="62" cy="59" r="3.5" fill="var(--brand)" />
    <rect x="72" y="56.5" width="68" height="5" rx="2.5" fill="var(--foreground)" opacity="0.65" />
    <rect x="52" y="72" width="128" height="12" rx="5" fill="var(--muted)" />
    <circle cx="62" cy="78" r="3" fill="var(--muted-foreground)" opacity="0.4" />
    <rect x="72" y="75.5" width="54" height="5" rx="2.5" fill="var(--muted-foreground)" opacity="0.3" />
    <!-- Spotlight magnifier -->
    <g class="gym-svg-float">
      <circle cx="206" cy="56" r="24" fill="color-mix(in oklch, var(--brand) 14%, transparent)" class="gym-svg-pulse" />
      <circle cx="206" cy="56" r="19" fill="var(--card)" stroke="var(--brand)" stroke-width="3" />
      <circle cx="206" cy="56" r="12" fill="color-mix(in oklch, var(--brand) 12%, transparent)" />
      <path d="M220 70l14 14" stroke="var(--brand)" stroke-width="4.5" stroke-linecap="round" />
      <path d="M200 50a8 8 0 0 1 8-2" stroke="var(--brand)" stroke-width="2" stroke-linecap="round" opacity="0.7" />
    </g>
  ${BASE_CLOSE}`,

  "members-actions": `${BASE_OPEN}
    <!-- Connecting dashed paths -->
    <g stroke="color-mix(in oklch, var(--brand) 40%, var(--border))" stroke-width="1.8" stroke-dasharray="4 4" class="gym-svg-dash">
      <path d="M140 58 L70 34" />
      <path d="M140 58 L210 34" />
      <path d="M140 58 L70 84" />
      <path d="M140 58 L210 84" />
    </g>
    <!-- Satellite nodes -->
    <g class="gym-svg-float-delay">
      <rect x="44" y="18" width="52" height="30" rx="8" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <rect x="55" y="29" width="12" height="9" rx="2" fill="var(--chart-2)" opacity="0.85" />
      <rect x="71" y="29" width="14" height="4" rx="2" fill="var(--foreground)" opacity="0.55" />
      <rect x="71" y="35" width="10" height="3" rx="1.5" fill="var(--muted-foreground)" opacity="0.4" />
    </g>
    <g class="gym-svg-float">
      <rect x="184" y="18" width="52" height="30" rx="8" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <rect x="196" y="28" width="28" height="10" rx="5" fill="color-mix(in oklch, var(--chart-4) 30%, transparent)" />
      <circle cx="204" cy="33" r="2.5" fill="var(--chart-4)" />
    </g>
    <g class="gym-svg-float">
      <rect x="44" y="68" width="52" height="30" rx="8" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <path d="M63 87v-8m0 0l-3 3m3-3l3 3M77 79v8m0 0l-3-3m3 3l3-3" stroke="var(--brand)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </g>
    <g class="gym-svg-float-delay">
      <rect x="184" y="68" width="52" height="30" rx="8" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <circle cx="203" cy="83" r="4" fill="none" stroke="var(--chart-2)" stroke-width="2" />
      <circle cx="217" cy="83" r="4" fill="var(--brand)" />
    </g>
    <!-- Center Hub -->
    <circle cx="140" cy="58" r="24" fill="color-mix(in oklch, var(--brand) 16%, transparent)" class="gym-svg-pulse" />
    <circle cx="140" cy="58" r="18" fill="var(--brand)" />
    <path d="M132 58h16M140 50v16" stroke="var(--brand-foreground)" stroke-width="2.6" stroke-linecap="round" />
  ${BASE_CLOSE}`,

  "members-kpi": `${BASE_OPEN}
    <rect x="34" y="16" width="212" height="84" rx="12" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
    <!-- Top KPI pills -->
    <rect x="48" y="27" width="52" height="22" rx="6" fill="color-mix(in oklch, var(--brand) 12%, var(--muted))" />
    <rect x="55" y="33" width="22" height="4" rx="2" fill="var(--brand)" />
    <rect x="55" y="40" width="34" height="4" rx="2" fill="var(--foreground)" opacity="0.45" />
    <rect x="110" y="27" width="52" height="22" rx="6" fill="color-mix(in oklch, var(--chart-2) 16%, var(--muted))" />
    <rect x="117" y="33" width="26" height="4" rx="2" fill="var(--chart-2)" />
    <rect x="117" y="40" width="28" height="4" rx="2" fill="var(--foreground)" opacity="0.45" />
    <!-- Ascending animated bars -->
    <rect x="54" y="72" width="18" height="16" rx="4" fill="color-mix(in oklch, var(--brand) 38%, transparent)" class="gym-svg-bar" />
    <rect x="80" y="64" width="18" height="24" rx="4" fill="color-mix(in oklch, var(--brand) 58%, transparent)" class="gym-svg-bar" style="animation-delay:0.2s" />
    <rect x="106" y="58" width="18" height="30" rx="4" fill="var(--brand)" class="gym-svg-bar" style="animation-delay:0.4s" />
    <rect x="132" y="68" width="18" height="20" rx="4" fill="color-mix(in oklch, var(--chart-2) 72%, transparent)" class="gym-svg-bar" style="animation-delay:0.6s" />
    <rect x="158" y="50" width="18" height="38" rx="4" fill="var(--chart-2)" class="gym-svg-bar" style="animation-delay:0.8s" />
    <!-- Donut gauge -->
    <circle cx="208" cy="64" r="19" stroke="var(--muted)" stroke-width="7" />
    <circle cx="208" cy="64" r="19" stroke="var(--brand)" stroke-width="7" stroke-dasharray="84 40" stroke-linecap="round" transform="rotate(-90 208 64)" />
    <circle cx="208" cy="64" r="10" fill="var(--card)" />
    <circle cx="208" cy="64" r="3.5" fill="var(--chart-2)" />
  ${BASE_CLOSE}`,

  "members-wizard": `${BASE_OPEN}
    <!-- Connecting rail -->
    <rect x="44" y="54" width="192" height="6" rx="3" fill="var(--muted)" stroke="var(--border)" stroke-width="1" />
    <rect x="44" y="54" width="118" height="6" rx="3" fill="var(--brand)" />
    <!-- Step 1 done -->
    <g>
      <circle cx="48" cy="57" r="13" fill="var(--brand)" />
      <path d="M43 57.5l3 3 6-6" stroke="var(--brand-foreground)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
      <rect x="34" y="78" width="28" height="5" rx="2.5" fill="var(--muted-foreground)" opacity="0.55" />
    </g>
    <!-- Step 2 done -->
    <g>
      <circle cx="94" cy="57" r="13" fill="var(--brand)" />
      <path d="M89 57.5l3 3 6-6" stroke="var(--brand-foreground)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
      <rect x="80" y="78" width="28" height="5" rx="2.5" fill="var(--muted-foreground)" opacity="0.55" />
    </g>
    <!-- Step 3 active -->
    <g>
      <circle cx="140" cy="57" r="20" fill="color-mix(in oklch, var(--brand) 22%, transparent)" class="gym-svg-pulse" />
      <circle cx="140" cy="57" r="14" fill="var(--card)" stroke="var(--brand)" stroke-width="3" />
      <circle cx="140" cy="57" r="5" fill="var(--brand)" />
      <rect x="122" y="22" width="36" height="14" rx="7" fill="color-mix(in oklch, var(--brand) 16%, transparent)" />
      <rect x="129" y="27" width="22" height="4" rx="2" fill="var(--brand)" />
      <rect x="126" y="78" width="28" height="5" rx="2.5" fill="var(--brand)" />
    </g>
    <!-- Step 4 upcoming -->
    <g>
      <circle cx="186" cy="57" r="12" fill="var(--card)" stroke="var(--border)" stroke-width="2" />
      <circle cx="186" cy="57" r="3.5" fill="var(--muted-foreground)" opacity="0.45" />
      <rect x="172" y="78" width="28" height="5" rx="2.5" fill="var(--border)" />
    </g>
    <!-- Step 5 finish flag / check -->
    <g>
      <circle cx="232" cy="57" r="12" fill="color-mix(in oklch, var(--chart-2) 18%, var(--card))" stroke="var(--chart-2)" stroke-width="1.8" />
      <path d="M227 57.5l3 3 6-6" stroke="var(--chart-2)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.85" />
      <rect x="218" y="78" width="28" height="5" rx="2.5" fill="var(--border)" />
    </g>
  ${BASE_CLOSE}`,

  "members-profile": `${BASE_OPEN}
    <!-- Stacked tab dossier -->
    <rect x="116" y="22" width="128" height="72" rx="10" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
    <!-- Tab strip -->
    <rect x="126" y="30" width="28" height="8" rx="4" fill="var(--brand)" />
    <rect x="158" y="30" width="24" height="8" rx="4" fill="var(--muted)" />
    <rect x="186" y="30" width="24" height="8" rx="4" fill="var(--muted)" />
    <rect x="214" y="30" width="20" height="8" rx="4" fill="var(--muted)" />
    <!-- Detail lines -->
    <rect x="126" y="48" width="82" height="6" rx="3" fill="var(--foreground)" opacity="0.7" />
    <rect x="126" y="60" width="102" height="5" rx="2.5" fill="var(--muted-foreground)" opacity="0.35" />
    <rect x="126" y="70" width="66" height="5" rx="2.5" fill="var(--muted-foreground)" opacity="0.35" />
    <rect x="126" y="80" width="44" height="7" rx="3.5" fill="color-mix(in oklch, var(--chart-2) 26%, transparent)" />
    <!-- Overlapping ID / QR Card -->
    <g class="gym-svg-float">
      <rect x="34" y="18" width="96" height="80" rx="12" fill="var(--card)" stroke="color-mix(in oklch, var(--brand) 48%, var(--border))" stroke-width="1.75" />
      <circle cx="62" cy="46" r="14" fill="color-mix(in oklch, var(--brand) 16%, transparent)" />
      <circle cx="62" cy="43" r="4.5" fill="var(--brand)" />
      <path d="M53 55c1.5-4.5 4.5-6.5 9-6.5s7.5 2 9 6.5" fill="var(--brand)" />
      <!-- Mini QR -->
      <rect x="86" y="34" width="30" height="30" rx="5" fill="var(--muted)" stroke="var(--border)" stroke-width="1" />
      <rect x="91" y="39" width="7" height="7" rx="1" fill="var(--foreground)" opacity="0.8" />
      <rect x="104" y="39" width="7" height="7" rx="1" fill="var(--brand)" />
      <rect x="91" y="52" width="7" height="7" rx="1" fill="var(--brand)" />
      <rect x="104" y="52" width="3.5" height="3.5" rx="0.8" fill="var(--chart-2)" />
      <rect x="108" y="56" width="3" height="3" rx="0.8" fill="var(--foreground)" opacity="0.7" />
      <!-- Animated pulse on QR -->
      <rect x="86" y="34" width="30" height="30" rx="5" stroke="var(--brand)" stroke-width="1.5" class="gym-svg-pulse" />
      <!-- Status bar -->
      <rect x="48" y="72" width="68" height="12" rx="6" fill="color-mix(in oklch, var(--brand) 14%, transparent)" />
      <circle cx="57" cy="78" r="3" fill="var(--chart-2)" />
      <rect x="65" y="76" width="38" height="4" rx="2" fill="var(--brand)" opacity="0.8" />
    </g>
  ${BASE_CLOSE}`,

  "members-edit": `${BASE_OPEN}
    <rect x="52" y="18" width="154" height="80" rx="12" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
    <rect x="68" y="32" width="54" height="7" rx="3.5" fill="var(--foreground)" opacity="0.75" />
    <rect x="68" y="47" width="122" height="12" rx="4" fill="var(--muted)" stroke="var(--border)" stroke-width="1" />
    <rect x="68" y="65" width="90" height="12" rx="4" fill="color-mix(in oklch, var(--brand) 10%, var(--muted))" stroke="color-mix(in oklch, var(--brand) 42%, var(--border))" stroke-width="1.2" />
    <!-- Floating pencil badge -->
    <g class="gym-svg-float">
      <circle cx="204" cy="40" r="18" fill="var(--brand)" />
      <path d="M197 47l2-7 9-9 5 5-9 9-7 2z" fill="none" stroke="var(--brand-foreground)" stroke-width="2" stroke-linejoin="round" />
      <path d="M206 33l5 5" stroke="var(--brand-foreground)" stroke-width="2" />
    </g>
    <!-- Duplicate safety shield -->
    <g class="gym-svg-float-delay">
      <path d="M210 66l16 5.5v11c0 10-7 16.5-16 19.5-9-3-16-9.5-16-19.5v-11L210 66z" fill="var(--card)" stroke="var(--chart-2)" stroke-width="2" />
      <path d="M204 82l4 4 8-8" stroke="var(--chart-2)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    </g>
  ${BASE_CLOSE}`,

  "members-tags": `${BASE_OPEN}
    <!-- Floating colorful tag pills -->
    <g class="gym-svg-float">
      <rect x="38" y="24" width="84" height="30" rx="15" fill="color-mix(in oklch, var(--brand) 16%, var(--card))" stroke="var(--brand)" stroke-width="1.6" />
      <circle cx="55" cy="39" r="5" fill="var(--brand)" />
      <rect x="66" y="36" width="40" height="6" rx="3" fill="var(--brand)" opacity="0.85" />
    </g>
    <g class="gym-svg-float-delay">
      <rect x="136" y="18" width="96" height="30" rx="15" fill="color-mix(in oklch, var(--chart-2) 18%, var(--card))" stroke="var(--chart-2)" stroke-width="1.6" />
      <circle cx="153" cy="33" r="5" fill="var(--chart-2)" />
      <rect x="164" y="30" width="52" height="6" rx="3" fill="var(--chart-2)" />
    </g>
    <g class="gym-svg-float-delay">
      <rect x="64" y="64" width="92" height="30" rx="15" fill="color-mix(in oklch, var(--chart-4) 22%, var(--card))" stroke="var(--chart-4)" stroke-width="1.6" />
      <circle cx="81" cy="79" r="5" fill="var(--chart-4)" />
      <rect x="92" y="76" width="48" height="6" rx="3" fill="var(--foreground)" opacity="0.65" />
    </g>
    <g class="gym-svg-float">
      <rect x="168" y="60" width="76" height="30" rx="15" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <circle cx="185" cy="75" r="5" fill="var(--brand)" opacity="0.6" />
      <rect x="196" y="72" width="32" height="6" rx="3" fill="var(--muted-foreground)" opacity="0.55" />
    </g>
    <!-- Connecting spark -->
    <circle cx="128" cy="56" r="10" fill="color-mix(in oklch, var(--brand) 20%, transparent)" class="gym-svg-pulse" />
    <circle cx="128" cy="56" r="4.5" fill="var(--brand)" />
  ${BASE_CLOSE}`,

  "members-merge": `${BASE_OPEN}
    <!-- Duplicate card A -->
    <g class="gym-svg-float">
      <rect x="26" y="22" width="78" height="44" rx="9" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <circle cx="44" cy="40" r="8" fill="color-mix(in oklch, var(--chart-4) 30%, transparent)" />
      <rect x="57" y="34" width="36" height="5" rx="2.5" fill="var(--foreground)" opacity="0.6" />
      <rect x="57" y="44" width="26" height="4" rx="2" fill="var(--muted-foreground)" opacity="0.4" />
    </g>
    <!-- Duplicate card B -->
    <g class="gym-svg-float-delay">
      <rect x="26" y="62" width="78" height="36" rx="9" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <circle cx="44" cy="80" r="7" fill="color-mix(in oklch, var(--chart-2) 28%, transparent)" />
      <rect x="57" y="75" width="34" height="5" rx="2.5" fill="var(--foreground)" opacity="0.6" />
      <rect x="57" y="84" width="22" height="4" rx="2" fill="var(--muted-foreground)" opacity="0.4" />
    </g>
    <!-- Merge paths -->
    <g stroke="var(--brand)" stroke-width="2" stroke-dasharray="4 4" fill="none" class="gym-svg-dash">
      <path d="M106 44 C132 44 134 58 158 58" />
      <path d="M106 80 C132 80 134 58 158 58" />
    </g>
    <circle cx="136" cy="58" r="10" fill="var(--brand)" />
    <path d="M132 58h8m0 0l-3-3m3 3l-3 3" stroke="var(--brand-foreground)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    <!-- Master unified record -->
    <g class="gym-svg-float">
      <rect x="160" y="24" width="94" height="68" rx="12" fill="var(--card)" stroke="var(--brand)" stroke-width="2" />
      <circle cx="184" cy="50" r="11" fill="color-mix(in oklch, var(--brand) 16%, transparent)" />
      <circle cx="184" cy="47" r="3.8" fill="var(--brand)" />
      <path d="M176 57c1.5-4 4-5.5 8-5.5s6.5 1.5 8 5.5" fill="var(--brand)" />
      <rect x="202" y="42" width="40" height="6" rx="3" fill="var(--foreground)" opacity="0.75" />
      <rect x="202" y="52" width="28" height="4.5" rx="2.2" fill="var(--muted-foreground)" opacity="0.4" />
      <rect x="174" y="69" width="66" height="12" rx="6" fill="color-mix(in oklch, var(--chart-2) 22%, transparent)" />
      <circle cx="183" cy="75" r="2.8" fill="var(--chart-2)" />
      <rect x="190" y="73" width="38" height="4" rx="2" fill="var(--chart-2)" />
    </g>
  ${BASE_CLOSE}`,

  "members-import": `${BASE_OPEN}
    <!-- Spreadsheet grid -->
    <g class="gym-svg-float-delay">
      <rect x="28" y="20" width="84" height="76" rx="10" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <rect x="28" y="20" width="84" height="18" rx="10" fill="color-mix(in oklch, var(--chart-2) 24%, transparent)" />
      <rect x="38" y="46" width="28" height="7" rx="2" fill="var(--muted)" />
      <rect x="72" y="46" width="30" height="7" rx="2" fill="var(--muted)" />
      <rect x="38" y="59" width="28" height="7" rx="2" fill="color-mix(in oklch, var(--brand) 16%, transparent)" />
      <rect x="72" y="59" width="30" height="7" rx="2" fill="var(--muted)" />
      <rect x="38" y="72" width="28" height="7" rx="2" fill="var(--muted)" />
      <rect x="72" y="72" width="30" height="7" rx="2" fill="color-mix(in oklch, var(--chart-2) 20%, transparent)" />
    </g>
    <!-- Flow arrows -->
    <path d="M120 58h40" stroke="var(--brand)" stroke-width="2.4" stroke-dasharray="4 4" class="gym-svg-dash" />
    <path d="M150 51l8 7-8 7" stroke="var(--brand)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
    <!-- Imported member stack -->
    <g class="gym-svg-float">
      <rect x="168" y="24" width="84" height="22" rx="7" fill="var(--card)" stroke="color-mix(in oklch, var(--brand) 42%, var(--border))" stroke-width="1.5" />
      <circle cx="182" cy="35" r="5" fill="var(--brand)" />
      <rect x="192" y="32" width="46" height="5" rx="2.5" fill="var(--foreground)" opacity="0.65" />
      <rect x="168" y="50" width="84" height="22" rx="7" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <circle cx="182" cy="61" r="5" fill="var(--chart-2)" />
      <rect x="192" y="58" width="40" height="5" rx="2.5" fill="var(--foreground)" opacity="0.55" />
      <rect x="168" y="76" width="84" height="20" rx="7" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
      <circle cx="182" cy="86" r="4.5" fill="var(--muted-foreground)" opacity="0.5" />
      <rect x="192" y="84" width="34" height="4.5" rx="2.2" fill="var(--muted-foreground)" opacity="0.35" />
    </g>
  ${BASE_CLOSE}`,

  "members-settings": `${BASE_OPEN}
    <!-- Policy toggle panel -->
    <rect x="34" y="18" width="136" height="80" rx="12" fill="var(--card)" stroke="var(--border)" stroke-width="1.5" />
    <!-- Toggle 1 ON -->
    <rect x="48" y="32" width="60" height="6" rx="3" fill="var(--foreground)" opacity="0.68" />
    <rect x="124" y="28" width="30" height="14" rx="7" fill="var(--brand)" />
    <circle cx="147" cy="35" r="5" fill="var(--brand-foreground)" />
    <!-- Toggle 2 ON -->
    <rect x="48" y="55" width="52" height="6" rx="3" fill="var(--foreground)" opacity="0.55" />
    <rect x="124" y="51" width="30" height="14" rx="7" fill="var(--chart-2)" />
    <circle cx="147" cy="58" r="5" fill="var(--card)" />
    <!-- Toggle 3 OFF -->
    <rect x="48" y="78" width="64" height="6" rx="3" fill="var(--muted-foreground)" opacity="0.4" />
    <rect x="124" y="74" width="30" height="14" rx="7" fill="var(--muted)" stroke="var(--border)" stroke-width="1" />
    <circle cx="131" cy="81" r="4.5" fill="var(--muted-foreground)" opacity="0.6" />
    <!-- Auto-code badge -->
    <g class="gym-svg-float">
      <rect x="182" y="24" width="72" height="32" rx="9" fill="var(--card)" stroke="color-mix(in oklch, var(--brand) 48%, var(--border))" stroke-width="1.6" />
      <text x="218" y="44" text-anchor="middle" font-family="ui-monospace,monospace" font-size="11" font-weight="700" fill="var(--brand)">MEM-042</text>
    </g>
    <!-- Shield -->
    <g class="gym-svg-float-delay">
      <path d="M218 62l20 6.5v11.5c0 11.5-8.5 18-20 21.5-11.5-3.5-20-10-20-21.5V68.5L218 62z" fill="color-mix(in oklch, var(--brand) 12%, var(--card))" stroke="var(--brand)" stroke-width="1.8" />
      <path d="M211 81l5 5 9-9" stroke="var(--brand)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
    </g>
  ${BASE_CLOSE}`,
};

export function renderTourGraphicSvg(graphicId: TourGraphicId): string {
  return GRAPHICS[graphicId];
}
