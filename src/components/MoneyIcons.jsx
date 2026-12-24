function Icon({ children }) {
  return <svg viewBox="0 0 50 50" fill="none" stroke="currentColor" strokeWidth="2.5"
    strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{children}</svg>;
}

function Rupee({ x, y }) {
  return <path transform={`translate(${x} ${y})`} strokeWidth="1.8"
    d="M-4-5H4M-4-2H4M-2-5C3-5 3 1-3 1H-4L2 6"/>;
}

export function Bank() {
  return <Icon>
    <path fill="currentColor" stroke="none" d="M10 22h5v16h-5zM19 22h5v16h-5zM28 22h5v16h-5zM37 22h4v16h-4z"/>
    <path fill="#939bd8" strokeWidth="2" d="M6 19 25 8l19 11v1H6zM8 38h34v2h3v2H5v-2h3z"/>
    <path strokeWidth="1.6" d="M12 17h26"/>
  </Icon>;
}

export function Cards() {
  return <Icon>
    <path strokeWidth="3" fill="#ffe7d6" d="M6 22 5 17q-1-4 3-5l28-8q4-1 5 3l4 15"/>
    <rect x="5" y="15" width="41" height="26" rx="5" fill="currentColor" stroke="white" strokeWidth="1"/>
    <path stroke="white" d="M7 22h37M13 32h6M32 32h6"/>
  </Icon>;
}

export function Investments() {
  return <Icon>
    <path strokeWidth="3" d="M6 29l10-7h6L43 5M36 5h7v7M5 43h40"/>
    <path fill="currentColor" stroke="none" d="M8 35h6v8H8zM17 29h6v14h-6zM27 22h6v21h-6zM36 14h6v29h-6z"/>
  </Icon>;
}

export function Savings() {
  return <Icon>
    <path d="M16 18q-3-4-6-5v10l-3 5H3v9h5q2 3 6 4l1 5h6l1-4q6 1 11-1l1 5h6l1-8q6-5 5-12-1-7-7-10M11 23q3-6 9-7M46 29q5-2 2-6"/>
    <circle cx="12" cy="29" r="1.6" fill="currentColor" stroke="none"/>
    <circle cx="28" cy="11" r="9.5" fill="#fff5fb"/>
    <Rupee x={28} y={11}/>
  </Icon>;
}

export function Loans() {
  return <Icon>
    <path d="M20 3h14l-4 7h-7zM23 10C12 18 12 28 27 28S42 18 30 10Z"/>
    <Rupee x={27} y={19}/>
    <path d="M3 33h7v14H3zM10 36l7-4q3-2 10 0 5 1 3 5H20M30 37l11-5q5-2 5 3L32 45q-4 2-10 1l-12-2"/>
  </Icon>;
}

export function Tax() {
  return <Icon>
    <path strokeWidth="2" d="M34 28V11l-5-5H7v36l4-2 4 2 4-2 4 2 4-2M28 6v6h6M12 24h15M12 29h10M12 34h7"/>
    <path strokeWidth="1.8" d="M12 14h5m-2.5 0v6M18 20l2.5-6 2.5 6m-4-2h3M25 14l4 6m0-6-4 6"/>
    <circle cx="34" cy="36" r="8"/>
    <path strokeWidth="1.6" d="M31 40l6-8M31 33h.6M36 39h.6"/>
  </Icon>;
}

export function Other() {
  return <Icon>
    <path d="M35 23V12l-8-8H6q-3 0-3 3v34q0 3 3 3h19M27 4v9h8M10 16h15M10 24h11M10 32h6"/>
    <circle cx="33" cy="36" r="11.5" fill="#f9efff"/>
    <Rupee x={33} y={36}/>
  </Icon>;
}
