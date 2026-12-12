import type { Goods } from "../lib/config";
import type { Mood } from "../lib/lines";

const INK = "#1B1B2F";
const SKIN = "#8A4B2A";
const SKIN_DARK = "#6E3A1F";

function Face({ mood }: { mood: Mood }) {
  const brow = {
    calling: ["M214 150 q10 -7 20 -2", "M250 148 q10 -5 20 2"],
    waiting: ["M214 150 q10 -5 20 -2", "M250 148 q10 -3 20 2"],
    thinking: ["M214 147 q10 -8 20 -1", "M250 152 q10 -2 20 0"],
    no: ["M214 146 l20 7", "M270 146 l-20 7"],
    deal: ["M214 150 q10 -8 20 -2", "M250 148 q10 -6 20 2"],
    callback: ["M214 144 q10 -8 20 -2", "M250 142 q10 -6 20 2"],
    shrug: ["M214 151 q10 -3 20 0", "M250 151 q10 -3 20 0"],
    closed: ["M214 150 q10 -6 20 -2", "M250 148 q10 -4 20 2"],
  }[mood];
  const happyEyes = mood === "deal" || mood === "closed";
  const look = mood === "thinking" ? 3 : mood === "shrug" ? -3 : 0;
  const mouth = {
    calling: (
      <path d="M224 186 q18 20 36 0 q-18 6 -36 0z" fill="#fff" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
    ),
    waiting: <path d="M228 188 q14 9 28 0" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />,
    thinking: <path d="M232 190 q8 -4 18 1" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />,
    no: <path d="M228 194 q14 -10 28 0" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />,
    deal: (
      <path d="M220 182 q22 28 44 0 q-22 8 -44 0z" fill="#fff" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
    ),
    callback: <ellipse cx="242" cy="190" rx="10" ry="12" fill="#7A1F1F" stroke={INK} strokeWidth="3" />,
    shrug: <path d="M230 190 h24" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />,
    closed: <path d="M226 186 q16 14 32 0" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />,
  }[mood];
  return (
    <g>
      <path d={brow[0]} fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" />
      <path d={brow[1]} fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" />
      {happyEyes ? (
        <>
          <path d="M216 164 q8 -9 16 0" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" />
          <path d="M252 164 q8 -9 16 0" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" />
        </>
      ) : (
        <>
          <ellipse cx="224" cy="164" rx="8" ry="8.5" fill="#fff" stroke={INK} strokeWidth="2.5" />
          <ellipse cx="260" cy="164" rx="8" ry="8.5" fill="#fff" stroke={INK} strokeWidth="2.5" />
          <circle cx={224 + look} cy="165" r="3.6" fill={INK} />
          <circle cx={260 + look} cy="165" r="3.6" fill={INK} />
        </>
      )}
      <path d="M240 168 q-5 10 2 13" fill="none" stroke={SKIN_DARK} strokeWidth="3" strokeLinecap="round" />
      {mouth}
    </g>
  );
}

function Arms({ mood }: { mood: Mood }) {
  const sleeve = "#1E8E5A";
  // Left arm (her right) rests on the counter; the other one does the talking.
  const talking = {
    calling: "M300 262 q40 -20 46 -74",
    waiting: "M300 262 q34 20 26 58",
    thinking: "M300 262 q26 -10 -18 -66",
    no: "M300 262 q46 8 30 52",
    deal: "M300 262 q46 -8 62 -50",
    callback: "M300 262 q50 -30 50 -92",
    shrug: "M300 262 q50 0 62 -24",
    closed: "M300 262 q34 20 26 58",
  }[mood];
  const hand = {
    calling: [346, 186],
    waiting: [326, 322],
    thinking: [282, 198],
    no: [330, 316],
    deal: [362, 212],
    callback: [350, 168],
    shrug: [362, 238],
    closed: [326, 322],
  }[mood];
  return (
    <g>
      <path d="M184 262 q-34 22 -24 60" fill="none" stroke={INK} strokeWidth="30" strokeLinecap="round" />
      <path d="M184 262 q-34 22 -24 60" fill="none" stroke={sleeve} strokeWidth="24" strokeLinecap="round" />
      <circle cx="160" cy="324" r="14" fill={SKIN} stroke={INK} strokeWidth="3" />
      <g
        className={mood === "callback" || mood === "calling" ? "wave" : undefined}
        style={{ transformOrigin: "300px 262px" }}
      >
        <path d={talking} fill="none" stroke={INK} strokeWidth="30" strokeLinecap="round" />
        <path d={talking} fill="none" stroke={sleeve} strokeWidth="24" strokeLinecap="round" />
        <circle cx={hand[0]} cy={hand[1]} r="14" fill={SKIN} stroke={INK} strokeWidth="3" />
      </g>
    </g>
  );
}

function Wares({ kind }: { kind: Goods["key"] }) {
  if (kind === "ankara") {
    return (
      <g stroke={INK} strokeWidth="3" strokeLinejoin="round">
        <rect x="52" y="318" width="118" height="24" rx="5" fill="#23307A" />
        <rect x="60" y="296" width="104" height="24" rx="5" fill="#FFC531" />
        <rect x="68" y="274" width="90" height="24" rx="5" fill="#E8432D" />
        {[0, 1, 2, 3].map((i) => (
          <circle key={i} cx={84 + i * 20} cy="286" r="5" fill="#FFF6E3" strokeWidth="2" />
        ))}
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} d={`M${70 + i * 20} 314 l8 -12 l8 12`} fill="none" stroke="#23307A" strokeWidth="2.5" />
        ))}
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} d={`M${64 + i * 22} 330 h12`} stroke="#FFC531" strokeWidth="4" strokeLinecap="round" />
        ))}
      </g>
    );
  }
  if (kind === "tomatoes") {
    const spots = [
      [70, 300],
      [92, 292],
      [114, 298],
      [136, 292],
      [156, 302],
      [82, 280],
      [104, 274],
      [126, 278],
      [146, 282],
      [114, 262],
      [94, 262],
      [132, 264],
    ];
    return (
      <g stroke={INK} strokeWidth="3" strokeLinejoin="round">
        {spots.map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="13" fill={i % 4 === 3 ? "#F2672E" : "#E8432D"} />
            <path
              d={`M${x - 4} ${y - 11} l4 4 l4 -4`}
              fill="none"
              stroke="#1E8E5A"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </g>
        ))}
        <path d="M46 304 h134 l-14 40 h-106z" fill="#D9A45B" />
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} d={`M${62 + i * 24} 306 l-2 36`} stroke="#9B6A2C" strokeWidth="2.5" />
        ))}
        <path d="M50 318 h126 M54 331 h118" stroke="#9B6A2C" strokeWidth="2.5" />
      </g>
    );
  }
  if (kind === "sneakers") {
    const shoe = (dx: number, dy: number, color: string) => (
      <g transform={`translate(${dx} ${dy})`}>
        <path d="M0 30 q0 -22 22 -24 l14 0 q10 14 34 18 q14 3 14 14 v2 h-84z" fill={color} />
        <path d="M0 34 h84 v8 q0 4 -4 4 h-76 q-4 0 -4 -4z" fill="#FFF6E3" />
        <path d="M34 10 l10 10 M42 8 l10 12 M26 14 l8 8" stroke="#FFF6E3" strokeWidth="3" strokeLinecap="round" />
        <circle cx="16" cy="22" r="6" fill="#FFF6E3" strokeWidth="2.5" />
      </g>
    );
    return (
      <g stroke={INK} strokeWidth="3" strokeLinejoin="round">
        {shoe(92, 270, "#23307A")}
        {shoe(48, 286, "#E8432D")}
      </g>
    );
  }
  return (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round">
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${52 + i * 38} ${i === 1 ? 258 : 270}) rotate(${(i - 1) * 7} 20 40)`}>
          <path d="M8 6 q12 -10 24 0 q10 30 2 62 q-7 10 -14 10 q-8 0 -14 -10 q-8 -32 2 -62z" fill="#9B6A2C" />
          <path d="M12 26 h10 M20 44 h12 M10 58 h10" stroke="#6E4A1C" strokeWidth="2.5" strokeLinecap="round" />
          <ellipse cx="20" cy="7" rx="11" ry="4.5" fill="#F3E3C0" />
        </g>
      ))}
    </g>
  );
}

/** The stall: awning, hanging cloth, Mama Tega behind her counter, the goods and the asking-price tag. */
export function StallArt({ goods, mood, askLabel }: { goods: Goods; mood: Mood; askLabel: string }) {
  const shake = mood === "no" ? "shake" : mood === "deal" ? "bounce" : undefined;
  return (
    <svg
      viewBox="0 0 480 430"
      className="stall-art"
      role="img"
      aria-label={`Mama Tega at her stall, selling ${goods.name.toLowerCase()}`}
    >
      {/* back wall with hanging cloth */}
      <rect x="34" y="86" width="412" height="250" fill="#FFE9B8" stroke={INK} strokeWidth="4" />
      <path d="M34 122 h412" stroke={INK} strokeWidth="3" />
      {[
        ["#23307A", 52],
        ["#E8432D", 98],
        ["#1E8E5A", 336],
        ["#FFC531", 382],
      ].map(([c, x], i) => (
        <g key={i}>
          <rect
            x={x as number}
            y="122"
            width="42"
            height={i % 2 ? 96 : 118}
            fill={c as string}
            stroke={INK}
            strokeWidth="3"
          />
          {[0, 1, 2].map((k) => (
            <circle
              key={k}
              cx={(x as number) + 21}
              cy={144 + k * 28}
              r="7"
              fill="none"
              stroke="#FFF6E3"
              strokeWidth="3"
            />
          ))}
        </g>
      ))}

      {/* poles */}
      <rect x="26" y="70" width="14" height="340" fill="#9B6A2C" stroke={INK} strokeWidth="4" />
      <rect x="440" y="70" width="14" height="340" fill="#9B6A2C" stroke={INK} strokeWidth="4" />

      {/* Mama Tega */}
      <g transform="translate(12 46) scale(0.95)">
        <g className={shake} style={{ transformOrigin: "242px 300px" }}>
          <path d="M168 336 q0 -96 74 -96 q74 0 74 96z" fill="#1E8E5A" stroke={INK} strokeWidth="4" />
          {[0, 1, 2, 3].map((i) => (
            <circle
              key={i}
              cx={200 + i * 28}
              cy={300 - (i % 2) * 22}
              r="8"
              fill="#FFC531"
              stroke={INK}
              strokeWidth="2.5"
            />
          ))}
          <rect x="228" y="212" width="28" height="34" fill={SKIN} stroke={INK} strokeWidth="4" />
          <path d="M222 244 q20 16 40 0" fill="none" stroke="#FFC531" strokeWidth="6" strokeLinecap="round" />
          <ellipse cx="242" cy="172" rx="46" ry="50" fill={SKIN} stroke={INK} strokeWidth="4" />
          <circle cx="196" cy="180" r="7" fill="#FFC531" stroke={INK} strokeWidth="2.5" />
          <circle cx="288" cy="180" r="7" fill="#FFC531" stroke={INK} strokeWidth="2.5" />
          {/* gele */}
          <path
            d="M190 150 q-26 -58 34 -66 q-8 -30 30 -22 q40 -14 44 26 q40 10 2 62 q-52 -22 -110 0z"
            fill="#E8432D"
            stroke={INK}
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <path
            d="M224 84 q30 14 34 54 M254 62 q14 30 6 76 M298 88 q-24 14 -30 50"
            fill="none"
            stroke={INK}
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path d="M196 140 q46 -18 98 0" fill="none" stroke="#FFC531" strokeWidth="6" strokeLinecap="round" />
          <Face mood={mood} />
          <Arms mood={mood} />
        </g>
      </g>

      {/* counter */}
      <rect x="20" y="336" width="440" height="80" rx="6" fill="#1E8E5A" stroke={INK} strokeWidth="4" />
      <rect x="20" y="336" width="440" height="16" fill="#167048" stroke={INK} strokeWidth="4" />
      <rect x="128" y="364" width="224" height="36" rx="6" fill="#FFF6E3" stroke={INK} strokeWidth="3" />
      <text
        x="240"
        y="389"
        textAnchor="middle"
        fontFamily="'Bricolage Grotesque Variable', sans-serif"
        fontWeight="800"
        fontSize="19"
        fill={INK}
      >
        MAMA TEGA STORES
      </text>

      <Wares kind={goods.key} />

      {/* asking-price tag */}
      <g transform="rotate(-6 384 300)">
        <path d="M384 262 v18" stroke={INK} strokeWidth="3" />
        <rect x="330" y="278" width="110" height="50" rx="8" fill="#FFC531" stroke={INK} strokeWidth="4" />
        <text
          x="385"
          y="297"
          textAnchor="middle"
          fontFamily="'DM Sans Variable', sans-serif"
          fontWeight="700"
          fontSize="11"
          fill={INK}
        >
          SHE IS ASKING
        </text>
        <text
          x="385"
          y="319"
          textAnchor="middle"
          fontFamily="'Bricolage Grotesque Variable', sans-serif"
          fontWeight="800"
          fontSize="21"
          fill={INK}
        >
          {askLabel}
        </text>
      </g>

      {/* awning */}
      <defs>
        <clipPath id="canopy">
          <path d="M10 18 h460 l10 56 h-480z" />
        </clipPath>
      </defs>
      <path d="M10 18 h460 l10 56 h-480z" fill="#E8432D" />
      <g clipPath="url(#canopy)">
        {[1, 3, 5, 7].map((i) => (
          <path key={i} d={`M${10 + i * 57.5} 18 h57.5 l${(i + 1 - 4) * 2.5} 56 h-60 z`} fill="#FFF6E3" />
        ))}
      </g>
      <g stroke={INK} strokeWidth="4" strokeLinejoin="round">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <path key={i} d={`M${i * 60} 74 q30 34 60 0z`} fill={i % 2 ? "#FFF6E3" : "#E8432D"} />
        ))}
        <path d="M10 18 h460 l10 56 h-480z" fill="none" />
      </g>
    </svg>
  );
}
