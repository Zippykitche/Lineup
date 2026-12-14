import { Check } from 'lucide-react';
import { OUTPUT_TYPES, OutputType } from '../types';

interface OutputTypeSelectorProps {
  value: OutputType[];
  onChange: (value: OutputType[]) => void;
  disabled?: boolean;
}

/** Toggle buttons for picking one or more output types. */
export function OutputTypeSelector({ value, onChange, disabled }: OutputTypeSelectorProps) {
  const toggle = (type: OutputType) => {
    onChange(
      value.includes(type)
        ? value.filter((t) => t !== type)
        : OUTPUT_TYPES.filter((t) => t === type || value.includes(t))
    );
  };

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Output types">
      {OUTPUT_TYPES.map((type) => {
        const selected = value.includes(type);
        return (
          <button
            key={type}
            type="button"
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => toggle(type)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
              selected
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-input bg-background hover:bg-muted'
            }`}
          >
            {selected && <Check className="w-3.5 h-3.5" />}
            {type}
          </button>
        );
      })}
    </div>
  );
}
