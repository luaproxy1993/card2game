function svgToDataUrl(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.trim());
}

/**
 * High-craft editorial SVG portraits & atmospheric scene backdrops
 * Zero external image dependencies, crisp at any DPR.
 */
export const DEMO_ART = {
  studyBackdrop: svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#111915"/>
      <stop offset="55%" stop-color="#1a221c"/>
      <stop offset="100%" stop-color="#0d110e"/>
    </linearGradient>
    <radialGradient id="lamp" cx="68%" cy="34%" r="48%">
      <stop offset="0%" stop-color="#f5c97a" stop-opacity="0.34"/>
      <stop offset="45%" stop-color="#c98e42" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#0d110e" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="windowGlow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#3c5560" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#182529" stop-opacity="0.1"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="720" fill="url(#bg)"/>
  <!-- Tall Gothic arched window -->
  <path d="M130 560 L130 200 Q245 70 360 200 L360 560 Z" fill="url(#windowGlow)" stroke="#3e4b41" stroke-width="4"/>
  <line x1="245" y1="125" x2="245" y2="560" stroke="#2c382f" stroke-width="3"/>
  <line x1="130" y1="300" x2="360" y2="300" stroke="#2c382f" stroke-width="3"/>
  <line x1="130" y1="430" x2="360" y2="430" stroke="#2c382f" stroke-width="3"/>
  <!-- Rain streaks on glass -->
  <g stroke="#9dc0cc" stroke-opacity="0.22" stroke-width="1.5">
    <line x1="168" y1="210" x2="152" y2="310"/>
    <line x1="212" y1="180" x2="196" y2="290"/>
    <line x1="286" y1="220" x2="270" y2="340"/>
    <line x1="322" y1="260" x2="306" y2="395"/>
    <line x1="185" y1="370" x2="168" y2="480"/>
  </g>
  <!-- Bookshelves -->
  <g fill="#221c16" stroke="#362c22" stroke-width="2">
    <rect x="440" y="90" width="700" height="470"/>
    <line x1="440" y1="190" x2="1140" y2="190" stroke="#4a3a29" stroke-width="8"/>
    <line x1="440" y1="300" x2="1140" y2="300" stroke="#4a3a29" stroke-width="8"/>
    <line x1="440" y1="410" x2="1140" y2="410" stroke="#4a3a29" stroke-width="8"/>
  </g>
  <!-- Book spines -->
  <g opacity="0.72">
    <rect x="462" y="118" width="22" height="68" fill="#5b2824"/>
    <rect x="488" y="110" width="18" height="76" fill="#2d4235"/>
    <rect x="510" y="124" width="26" height="62" fill="#7c5d32"/>
    <rect x="542" y="116" width="20" height="70" fill="#3a2f2a"/>
    <rect x="568" y="120" width="24" height="66" fill="#633a28"/>
    <rect x="615" y="114" width="19" height="72" fill="#2f3f48"/>
    <rect x="640" y="122" width="28" height="64" fill="#6c4b27"/>
    <rect x="860" y="216" width="22" height="80" fill="#592d29"/>
    <rect x="888" y="226" width="26" height="70" fill="#283d32"/>
    <rect x="920" y="218" width="20" height="78" fill="#7f6237"/>
    <rect x="946" y="228" width="28" height="68" fill="#3c312b"/>
    <rect x="984" y="220" width="22" height="76" fill="#513626"/>
  </g>
  <!-- Brass desk lamp glow -->
  <rect width="1200" height="720" fill="url(#lamp)"/>
  <!-- Heavy oak table -->
  <rect x="0" y="548" width="1200" height="172" fill="#17120e"/>
  <line x1="0" y1="548" x2="1200" y2="548" stroke="#6d5131" stroke-width="2" opacity="0.6"/>
  <!-- Banker's lamp silhouette -->
  <path d="M840 465 L930 465 L948 500 L822 500 Z" fill="#2c5b43" stroke="#cfa15a" stroke-width="2"/>
  <rect x="880" y="500" width="10" height="48" fill="#b78c49"/>
  <ellipse cx="885" cy="548" rx="34" ry="7" fill="#8b6935"/>
  <!-- Floating dust motes -->
  <g fill="#f5d28c" opacity="0.45">
    <circle cx="760" cy="310" r="2"/>
    <circle cx="810" cy="250" r="1.5"/>
    <circle cx="690" cy="380" r="1.8"/>
    <circle cx="920" cy="340" r="1.4"/>
    <circle cx="610" cy="290" r="1.3"/>
  </g>
</svg>
  `),

  studyPortrait: svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 720">
  <defs>
    <linearGradient id="pbg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1d2720"/>
      <stop offset="100%" stop-color="#121614"/>
    </linearGradient>
    <radialGradient id="rim" cx="72%" cy="28%" r="55%">
      <stop offset="0%" stop-color="#f3c778" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#121614" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="hair" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#261f1e"/>
      <stop offset="100%" stop-color="#120f10"/>
    </linearGradient>
    <linearGradient id="coat" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#2a3d33"/>
      <stop offset="100%" stop-color="#15211b"/>
    </linearGradient>
  </defs>
  <rect width="560" height="720" rx="18" fill="url(#pbg)"/>
  <rect width="560" height="720" rx="18" fill="url(#rim)"/>
  <!-- Editorial brass frame -->
  <rect x="18" y="18" width="524" height="684" rx="12" fill="none" stroke="#c89b54" stroke-opacity="0.38" stroke-width="1.5"/>
  <!-- Hair back -->
  <path d="M170 250 Q152 400 176 520 L388 520 Q412 395 390 250 Q368 125 280 120 Q192 125 170 250 Z" fill="url(#hair)"/>
  <!-- Shoulders & British wool cardigan -->
  <path d="M105 702 Q125 535 205 495 L355 495 Q435 535 455 702 Z" fill="url(#coat)"/>
  <!-- Cream blouse collar & ribbon -->
  <path d="M236 485 L280 578 L324 485 Z" fill="#efe4cf"/>
  <path d="M266 518 L280 536 L294 518 L288 564 L280 554 L272 564 Z" fill="#8b2f35"/>
  <!-- Neck -->
  <path d="M254 410 L254 494 Q280 510 306 494 L306 410 Z" fill="#efd4be"/>
  <path d="M254 432 Q280 448 306 432 L306 456 Q280 468 254 456 Z" fill="#d8b398" opacity="0.5"/>
  <!-- Face -->
  <path d="M206 270 Q204 388 280 426 Q356 388 354 270 Q352 178 280 176 Q208 178 206 270 Z" fill="#f5deca"/>
  <!-- Subtle warm cheek blush -->
  <ellipse cx="235" cy="342" rx="18" ry="8" fill="#d8877c" opacity="0.24"/>
  <ellipse cx="325" cy="342" rx="18" ry="8" fill="#d8877c" opacity="0.24"/>
  <!-- Eyes (cool amber-hazel, poised gaze) -->
  <g>
    <path d="M225 304 Q244 294 262 303" fill="none" stroke="#241c1a" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="244" cy="309" rx="11" ry="8" fill="#2d231f"/>
    <circle cx="244" cy="309" r="5" fill="#9c6f3c"/>
    <circle cx="248" cy="305" r="2.2" fill="#fff7e6"/>
    <path d="M298 303 Q316 294 335 304" fill="none" stroke="#241c1a" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="316" cy="309" rx="11" ry="8" fill="#2d231f"/>
    <circle cx="316" cy="309" r="5" fill="#9c6f3c"/>
    <circle cx="320" cy="305" r="2.2" fill="#fff7e6"/>
  </g>
  <!-- Thin gold-rimmed glasses -->
  <g fill="none" stroke="#cfa15a" stroke-width="2" opacity="0.9">
    <circle cx="244" cy="312" r="25"/>
    <circle cx="316" cy="312" r="25"/>
    <line x1="269" y1="310" x2="291" y2="310"/>
  </g>
  <!-- Nose & composed slight smirk -->
  <path d="M280 318 L277 346 L283 349" fill="none" stroke="#cfa487" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M265 376 Q282 384 298 373" fill="none" stroke="#b76c65" stroke-width="2.4" stroke-linecap="round"/>
  <!-- Front bangs & hair pin -->
  <path d="M188 264 Q212 162 282 154 Q358 160 374 264 Q354 205 322 204 Q306 254 282 208 Q254 256 232 205 Q204 218 188 264 Z" fill="url(#hair)"/>
  <rect x="330" y="218" width="28" height="5" rx="2.5" transform="rotate(24 330 218)" fill="#d6a75a"/>
  <!-- Antique book in hand -->
  <rect x="160" y="566" width="240" height="118" rx="6" fill="#5e2a25" stroke="#c89b54" stroke-width="2"/>
  <line x1="184" y1="566" x2="184" y2="684" stroke="#c89b54" stroke-opacity="0.55" stroke-width="1.5"/>
  <text x="280" y="632" text-anchor="middle" fill="#e8cfa0" font-family="Georgia, serif" font-size="14" letter-spacing="3">ARCHIVUM · VII</text>
</svg>
  `),

  stationBackdrop: svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0b0c12"/>
      <stop offset="60%" stop-color="#151722"/>
      <stop offset="100%" stop-color="#0c0d11"/>
    </linearGradient>
    <radialGradient id="lamp1" cx="28%" cy="32%" r="36%">
      <stop offset="0%" stop-color="#f2b263" stop-opacity="0.45"/>
      <stop offset="50%" stop-color="#c46b38" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#0b0c12" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="lamp2" cx="76%" cy="36%" r="30%">
      <stop offset="0%" stop-color="#80b8c9" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#0b0c12" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="720" fill="url(#sky)"/>
  <!-- Canopy roof -->
  <polygon points="0,0 1200,0 1200,150 0,210" fill="#111218"/>
  <!-- Iron pillars -->
  <rect x="290" y="170" width="20" height="360" fill="#1d2029"/>
  <rect x="780" y="145" width="16" height="340" fill="#191c25"/>
  <!-- Platform 7 hanging sign -->
  <rect x="210" y="190" width="180" height="58" rx="4" fill="#181b22" stroke="#d99f52" stroke-width="2"/>
  <text x="300" y="226" text-anchor="middle" fill="#f3d6a4" font-family="Georgia, serif" font-size="22" letter-spacing="4">PLATFORM 07</text>
  <!-- Distant train silhouette -->
  <rect x="520" y="340" width="680" height="145" rx="8" fill="#141821" stroke="#2d3444"/>
  <g fill="#f0c078" opacity="0.55">
    <rect x="560" y="372" width="64" height="44" rx="4"/>
    <rect x="648" y="372" width="64" height="44" rx="4"/>
    <rect x="736" y="372" width="64" height="44" rx="4"/>
    <rect x="824" y="372" width="64" height="44" rx="4"/>
  </g>
  <!-- Wet platform reflection -->
  <polygon points="0,500 1200,470 1200,720 0,720" fill="#12141b"/>
  <line x1="0" y1="528" x2="1200" y2="495" stroke="#d99f52" stroke-width="4" opacity="0.55"/>
  <rect width="1200" height="720" fill="url(#lamp1)"/>
  <rect width="1200" height="720" fill="url(#lamp2)"/>
  <!-- Rain -->
  <g stroke="#b8d0dc" stroke-opacity="0.22" stroke-width="1.2">
    <line x1="120" y1="60" x2="90" y2="210"/>
    <line x1="250" y1="90" x2="220" y2="250"/>
    <line x1="420" y1="40" x2="385" y2="220"/>
    <line x1="610" y1="110" x2="575" y2="290"/>
    <line x1="870" y1="70" x2="835" y2="250"/>
    <line x1="1040" y1="120" x2="1005" y2="300"/>
  </g>
</svg>
  `),

  stationPortrait: svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 720">
  <defs>
    <linearGradient id="sbg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#191b24"/>
      <stop offset="100%" stop-color="#0d0e14"/>
    </linearGradient>
    <radialGradient id="srim" cx="25%" cy="32%" r="60%">
      <stop offset="0%" stop-color="#efae5e" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#0d0e14" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="560" height="720" rx="18" fill="url(#sbg)"/>
  <rect width="560" height="720" rx="18" fill="url(#srim)"/>
  <rect x="18" y="18" width="524" height="684" rx="12" fill="none" stroke="#e0a458" stroke-opacity="0.32" stroke-width="1.5"/>
  <!-- Trench coat & high collar -->
  <path d="M88 702 Q115 518 205 478 L355 478 Q445 518 472 702 Z" fill="#1b212c"/>
  <path d="M188 475 L254 575 L210 620 L158 518 Z" fill="#262f3e"/>
  <path d="M372 475 L306 575 L350 620 L402 518 Z" fill="#262f3e"/>
  <!-- Brass buttons & badge -->
  <circle cx="242" cy="608" r="5" fill="#d4a056"/>
  <circle cx="318" cy="608" r="5" fill="#d4a056"/>
  <rect x="330" y="540" width="44" height="16" rx="3" fill="#d4a056" opacity="0.85"/>
  <!-- Neck & shirt -->
  <path d="M250 404 L250 488 L310 488 L310 404 Z" fill="#e6cab2"/>
  <path d="M242 478 L280 546 L318 478 Z" fill="#dad4c8"/>
  <path d="M274 494 L286 494 L284 562 L276 562 Z" fill="#5e242c"/>
  <!-- Face -->
  <path d="M204 260 Q205 384 280 422 Q355 384 356 260 Q352 174 280 172 Q208 174 204 260 Z" fill="#eed3bc"/>
  <!-- Hair -->
  <path d="M192 268 Q190 156 280 146 Q370 156 368 268 Q356 206 324 198 Q290 228 248 198 Q214 208 192 268 Z" fill="#171920"/>
  <!-- Stationmaster peaked cap -->
  <path d="M174 188 Q280 122 386 188 L374 218 Q280 198 186 218 Z" fill="#181f2b" stroke="#cfa15a" stroke-width="2"/>
  <path d="M180 214 Q280 242 380 214 L372 228 Q280 250 188 228 Z" fill="#0d1016"/>
  <circle cx="280" cy="182" r="9" fill="#d9a559"/>
  <!-- Eyes (sharp, watchful) -->
  <g>
    <path d="M225 294 L264 298" stroke="#18181f" stroke-width="3.2" stroke-linecap="round"/>
    <ellipse cx="244" cy="306" rx="9" ry="6" fill="#1e222b"/>
    <circle cx="246" cy="304" r="2" fill="#f3d6a4"/>
    <path d="M296 298 L335 294" stroke="#18181f" stroke-width="3.2" stroke-linecap="round"/>
    <ellipse cx="316" cy="306" rx="9" ry="6" fill="#1e222b"/>
    <circle cx="318" cy="304" r="2" fill="#f3d6a4"/>
  </g>
  <path d="M280 310 L277 344 L285 347" fill="none" stroke="#c39d82" stroke-width="2" stroke-linecap="round"/>
  <path d="M262 374 Q280 378 298 372" fill="none" stroke="#9e6d61" stroke-width="2.4" stroke-linecap="round"/>
  <!-- Warm brass lantern in corner -->
  <rect x="392" y="542" width="62" height="96" rx="10" fill="#f2b263" fill-opacity="0.22" stroke="#d9a559" stroke-width="2.5"/>
  <circle cx="423" cy="590" r="18" fill="#f7c873" opacity="0.65"/>
</svg>
  `),

  manorBackdrop: svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f4eee2"/>
      <stop offset="100%" stop-color="#e5dac6"/>
    </linearGradient>
    <radialGradient id="inkWash" cx="75%" cy="25%" r="55%">
      <stop offset="0%" stop-color="#b83b2a" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="#f4eee2" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="720" fill="url(#paper)"/>
  <rect width="1200" height="720" fill="url(#inkWash)"/>
  <!-- Architectural hall arches in fine ink -->
  <g fill="none" stroke="#3c342b" stroke-opacity="0.22" stroke-width="2">
    <path d="M120 620 L120 220 Q280 90 440 220 L440 620"/>
    <path d="M440 620 L440 220 Q600 90 760 220 L760 620"/>
    <path d="M760 620 L760 220 Q920 90 1080 220 L1080 620"/>
    <line x1="60" y1="620" x2="1140" y2="620"/>
  </g>
  <!-- Subtle perspective chessboard floor -->
  <g stroke="#5a4f42" stroke-opacity="0.16" stroke-width="1.5">
    <line x1="600" y1="480" x2="80" y2="720"/>
    <line x1="600" y1="480" x2="360" y2="720"/>
    <line x1="600" y1="480" x2="600" y2="720"/>
    <line x1="600" y1="480" x2="840" y2="720"/>
    <line x1="600" y1="480" x2="1120" y2="720"/>
  </g>
  <!-- Vermilion wax seal watermark -->
  <circle cx="965" cy="185" r="54" fill="none" stroke="#b83b2a" stroke-opacity="0.28" stroke-width="3"/>
  <circle cx="965" cy="185" r="44" fill="none" stroke="#b83b2a" stroke-opacity="0.2" stroke-width="1.5"/>
  <text x="965" y="194" text-anchor="middle" fill="#b83b2a" fill-opacity="0.34" font-family="Songti SC, serif" font-size="28">契</text>
</svg>
  `),

  manorPortrait: svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 720">
  <defs>
    <linearGradient id="mbg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f2eadb"/>
      <stop offset="100%" stop-color="#dfd3be"/>
    </linearGradient>
  </defs>
  <rect width="560" height="720" rx="18" fill="url(#mbg)"/>
  <rect x="18" y="18" width="524" height="684" rx="12" fill="none" stroke="#b83b2a" stroke-opacity="0.35" stroke-width="1.5"/>
  <!-- Vermilion seal stamp -->
  <rect x="448" y="46" width="56" height="56" rx="6" fill="#b83b2a" fill-opacity="0.88"/>
  <text x="476" y="83" text-anchor="middle" fill="#f7efe2" font-family="Songti SC, serif" font-size="28">周</text>
  <!-- Structured charcoal suit -->
  <path d="M98 702 Q122 522 208 484 L352 484 Q438 522 462 702 Z" fill="#23201d"/>
  <path d="M238 484 L280 598 L322 484 Z" fill="#f5efe4"/>
  <path d="M274 504 L286 504 L285 592 L275 592 Z" fill="#9c2f24"/>
  <!-- Neck & Face -->
  <path d="M254 406 L254 488 L306 488 L306 406 Z" fill="#ebd1bc"/>
  <path d="M206 266 Q208 384 280 422 Q352 384 354 266 Q350 176 280 174 Q210 176 206 266 Z" fill="#f4dcc8"/>
  <!-- Sleek low bun hair -->
  <circle cx="280" cy="148" r="36" fill="#211d1b"/>
  <path d="M196 266 Q198 164 280 156 Q362 164 364 266 Q348 202 316 196 Q280 218 244 196 Q212 202 196 266 Z" fill="#211d1b"/>
  <!-- Sharp calm eyes -->
  <g>
    <path d="M225 298 Q244 290 263 298" fill="none" stroke="#1e1a18" stroke-width="2.8" stroke-linecap="round"/>
    <ellipse cx="244" cy="306" rx="9" ry="6" fill="#231e1b"/>
    <circle cx="247" cy="304" r="1.8" fill="#ffffff"/>
    <path d="M297 298 Q316 290 335 298" fill="none" stroke="#1e1a18" stroke-width="2.8" stroke-linecap="round"/>
    <ellipse cx="316" cy="306" rx="9" ry="6" fill="#231e1b"/>
    <circle cx="319" cy="304" r="1.8" fill="#ffffff"/>
  </g>
  <path d="M280 314 L278 345 L284 348" fill="none" stroke="#c8a084" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M262 374 Q280 379 298 372" fill="none" stroke="#a65249" stroke-width="2.4" stroke-linecap="round"/>
  <!-- Leather trust dossier -->
  <rect x="174" y="586" width="212" height="96" rx="5" fill="#3a2f27" stroke="#c49b5a" stroke-width="1.8"/>
  <text x="280" y="640" text-anchor="middle" fill="#ebd6b0" font-family="Georgia, serif" font-size="13" letter-spacing="3">ESTATE TRUST</text>
</svg>
  `),
};

export function createFallbackPortrait(name: string, accent = '#d4a359'): string {
  const initial = (name.trim()[0] || '角').replace(/[<>&"']/g, '');
  return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 720">
  <defs>
    <linearGradient id="fbg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1d1b24"/>
      <stop offset="100%" stop-color="#100f15"/>
    </linearGradient>
    <radialGradient id="fglow" cx="50%" cy="38%" r="45%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#100f15" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="560" height="720" rx="18" fill="url(#fbg)"/>
  <rect width="560" height="720" rx="18" fill="url(#fglow)"/>
  <rect x="20" y="20" width="520" height="680" rx="12" fill="none" stroke="${accent}" stroke-opacity="0.38" stroke-width="1.5"/>
  <circle cx="280" cy="295" r="108" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5"/>
  <circle cx="280" cy="295" r="88" fill="${accent}" fill-opacity="0.1"/>
  <text x="280" y="330" text-anchor="middle" fill="#f3ead8" font-family="Songti SC, Georgia, serif" font-size="96">${initial}</text>
  <text x="280" y="485" text-anchor="middle" fill="${accent}" font-family="Georgia, serif" font-size="14" letter-spacing="5">CARD2GAME STAGE</text>
</svg>
  `);
}
