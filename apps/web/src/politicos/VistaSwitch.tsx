export type Vista = 'clasica' | 'territorial';

export type ChamberFilter = {
  diputados: boolean;
  senadores: boolean;
};

const options: { id: Vista; label: string; icon: 'hemicycle' | 'chile' }[] = [
  { id: 'clasica', label: 'Clásica', icon: 'hemicycle' },
  { id: 'territorial', label: 'Territorial', icon: 'chile' },
];

export function VistaSwitch({
  value,
  onChange,
  chambers,
  onChambersChange,
}: {
  value: Vista;
  onChange: (next: Vista) => void;
  chambers?: ChamberFilter;
  onChambersChange?: (next: ChamberFilter) => void;
}) {
  return (
    <div className="vista-fab-stack">
      <div className="vista-fab">
        <span className="vista-fab-kicker" id="vista-label">
          Vista
        </span>
        <div className="vista-switch" role="radiogroup" aria-labelledby="vista-label" data-vista={value}>
          <span className="vista-thumb" aria-hidden="true" />
          {options.map((option) => {
            const selected = value === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={selected ? 'vista-option on' : 'vista-option'}
                onClick={() => onChange(option.id)}
              >
                {option.icon === 'hemicycle' ? <HemicycleIcon /> : <ChileIcon />}
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
      {value === 'territorial' && chambers && onChambersChange ? (
        <div className="vista-fab chamber-fab" role="group" aria-label="Filtro legislativo">
          <span className="vista-fab-kicker">Cámara</span>
          <div className="chamber-toggles">
            <button
              type="button"
              className={chambers.diputados ? 'vista-option on' : 'vista-option'}
              aria-pressed={chambers.diputados}
              onClick={() => onChambersChange({ ...chambers, diputados: !chambers.diputados })}
            >
              Diputados
            </button>
            <button
              type="button"
              className={chambers.senadores ? 'vista-option on' : 'vista-option'}
              aria-pressed={chambers.senadores}
              onClick={() => onChambersChange({ ...chambers, senadores: !chambers.senadores })}
            >
              Senadores
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function HemicycleIcon() {
  return (
    <svg className="vista-icon vista-icon-hemicycle" viewBox="0 0 32 18" aria-hidden="true">
      <path
        d="M3.2 16.4A12.8 12.8 0 0 1 28.8 16.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <path
        d="M10.4 16.4A5.6 5.6 0 0 1 21.6 16.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function ChileIcon() {
  return (
    <svg className="vista-icon vista-icon-chile" viewBox="0 0 100 400" aria-hidden="true">
      <path
        fill="currentColor"
        d="M42 8l16 14 24 48-12 40-6 50-4 50-2 50 8 50 12 50-14 28-14-10-8-28 8-40-4-50-2-50-2-50-4-48 4-40z"
      />
    </svg>
  );
}
