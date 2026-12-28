import { ROOF_FACINGS, ROOF_TYPES } from '../lib/plan';
import type { Exterior } from '../types/model';

interface ChoiceProps<T> {
  label: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
}

export function Choice<T extends string | number | boolean>({ label, options, value, onChange }: ChoiceProps<T>) {
  return (
    <div className="choice" role="group" aria-label={label}>
      <span className="choice-label">{label}</span>
      <div className="segmented">
        {options.map(([id, text]) => (
          <button
            key={String(id)}
            type="button"
            className={value === id ? 'active' : ''}
            aria-pressed={value === id}
            onClick={() => onChange(id)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export const SOLAR_OPTIONS: [boolean, string][] = [[false, 'なし'], [true, 'あり']];

/** 太陽光の案件で使う入力。間取りは聞かず、選ぶとすぐ全体図に反映する。 */
export function ExteriorForm({ value, onChange }: { value: Exterior; onChange: (value: Exterior) => void }) {
  const set = (patch: Partial<Exterior>) => onChange({ ...value, ...patch });
  return (
    <>
      <Choice label="今の太陽光設備" options={SOLAR_OPTIONS} value={value.solar} onChange={(solar) => set({ solar })} />
      <Choice
        label="階数"
        options={[[1, '平屋'], [2, '2階建て'], [3, '3階建て']]}
        value={value.stories}
        onChange={(stories) => set({ stories })}
      />
      <Choice label="屋根の形" options={ROOF_TYPES} value={value.roofType} onChange={(roofType) => set({ roofType })} />
      {value.roofType !== 'flat' && (
        <Choice
          label="パネルを載せる面の向き"
          options={ROOF_FACINGS}
          value={value.roofFacing}
          onChange={(roofFacing) => set({ roofFacing })}
        />
      )}
    </>
  );
}
