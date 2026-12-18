export function SpaceBackdrop({ accent = 'cyan' }: { accent?: 'cyan' | 'amber' }) {
  return (
    <div className={`space-backdrop space-backdrop--${accent}`} aria-hidden="true">
      <div className="space-nebula space-nebula--a" />
      <div className="space-nebula space-nebula--b" />
      <div className="space-stars space-stars--far" />
      <div className="space-stars space-stars--near" />
      <div className="space-dust" />
      {/* Distant drifting telemetry buoy */}
      <svg className="space-drifter" width="46" height="26" viewBox="0 0 46 26">
        <rect x="13" y="8" width="20" height="10" rx="5" fill="#202e48" stroke="#5ce1e6" strokeWidth="1.4" opacity="0.55" />
        <rect x="3" y="10" width="8" height="6" rx="2" fill="#33486b" opacity="0.45" />
        <rect x="35" y="10" width="8" height="6" rx="2" fill="#33486b" opacity="0.45" />
        <circle cx="23" cy="13" r="2.2" fill="#5ce1e6" opacity="0.8" />
      </svg>
    </div>
  );
}
