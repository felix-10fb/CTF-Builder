export function ShipArrivalOverlay({ variant = 'crew' }: { variant?: 'crew' | 'command' }) {
  const hullAccent = variant === 'command' ? '#ffb020' : '#5ce1e6';
  const thrusterColor = variant === 'command' ? '#ffd166' : '#7be7ee';

  return (
    <div className="ship-arrival-stage" aria-hidden="true">
      <div className="ship-arrival-track">
        <svg
          className="ship-arrival-craft"
          width="240"
          height="104"
          viewBox="0 0 240 104"
        >
          {/* Thruster exhaust plume */}
          <path
            className="ship-thruster-plume"
            d="M46 46 L4 52 L46 58 Z"
            fill={thrusterColor}
            opacity="0.72"
          />
          <path
            className="ship-thruster-plume"
            d="M48 49 L18 52 L48 55 Z"
            fill="#ffffff"
            opacity="0.85"
          />
          {/* Rear thruster bell */}
          <path
            d="M44 41 L58 43 L58 61 L44 63 Z"
            fill="#283956"
            stroke="#060a12"
            strokeWidth="3"
          />
          {/* Upper & lower stabilizer wings */}
          <path
            d="M84 30 L114 14 L144 30 Z"
            fill="#202e48"
            stroke="#060a12"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path
            d="M84 74 L114 90 L144 74 Z"
            fill="#202e48"
            stroke="#060a12"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          {/* Rounded capsule hull */}
          <path
            d="M58 36 C58 26, 78 24, 134 24 C178 24, 212 36, 218 52 C212 68, 178 80, 134 80 C78 80, 58 78, 58 68 Z"
            fill="#192439"
            stroke="#060a12"
            strokeWidth="3.5"
          />
          {/* Hull accent stripe */}
          <path
            d="M66 56 L196 56 C191 64, 168 72, 134 72 C92 72, 70 70, 66 56 Z"
            fill={hullAccent}
            opacity="0.22"
          />
          <line x1="70" y1="53" x2="188" y2="53" stroke={hullAccent} strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
          {/* Cockpit visor dome */}
          <rect
            x="146"
            y="32"
            width="44"
            height="18"
            rx="9"
            fill="#7be7ee"
            stroke="#060a12"
            strokeWidth="3"
          />
          <rect x="154" y="35.5" width="22" height="4.5" rx="2.2" fill="#ffffff" opacity="0.85" />
          {/* Port windows */}
          <circle cx="96" cy="42" r="5" fill="#7be7ee" stroke="#060a12" strokeWidth="2.2" />
          <circle cx="116" cy="42" r="5" fill="#7be7ee" stroke="#060a12" strokeWidth="2.2" />
        </svg>

        {/* Soft trailing stardust particles */}
        <span className="ship-spark ship-spark--1" />
        <span className="ship-spark ship-spark--2" />
        <span className="ship-spark ship-spark--3" />
      </div>
    </div>
  );
}
