import React, { useState } from 'react';

type NumberInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> & {
  value: number;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
};

// Number field that can be emptied while typing. Only valid numbers reach the
// caller; an empty field shows the last valid value again when left.
export const NumberInput: React.FC<NumberInputProps> = ({
  value,
  onValueChange,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  integer = false,
  onBlur,
  ...rest
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max === Number.MAX_SAFE_INTEGER ? undefined : max}
      value={draft ?? (Number.isFinite(value) ? String(value) : '')}
      onChange={(e) => {
        setDraft(e.target.value);
        const parsed = e.target.valueAsNumber;
        if (!Number.isFinite(parsed)) return;
        onValueChange(Math.min(max, Math.max(min, integer ? Math.trunc(parsed) : parsed)));
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
};
