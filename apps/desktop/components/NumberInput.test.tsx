import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NumberInput } from './NumberInput';

const Harness: React.FC<{ initial: number; min?: number }> = ({ initial, min }) => {
  const [value, setValue] = useState(initial);
  return (
    <>
      <NumberInput aria-label="Menge" value={value} min={min} onValueChange={setValue} />
      <output>{value}</output>
    </>
  );
};

describe('NumberInput', () => {
  it('lets a lone 0 be deleted and replaced', () => {
    render(<Harness initial={0} />);
    const input = screen.getByLabelText('Menge') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: '7' } });
    expect(input.value).toBe('7');
    expect(screen.getByRole('status')).toHaveTextContent('7');
  });

  it('shows the last valid value again when left empty', () => {
    render(<Harness initial={3} />);
    const input = screen.getByLabelText('Menge') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(input.value).toBe('3');
  });

  it('allows negative values when asked to (discount lines)', () => {
    render(<Harness initial={0} min={-Number.MAX_SAFE_INTEGER} />);
    const input = screen.getByLabelText('Menge') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '-20' } });
    expect(screen.getByRole('status')).toHaveTextContent('-20');
  });
});
