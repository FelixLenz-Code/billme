import React from 'react';
import { Check } from 'lucide-react';

export const ToggleCard: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  description: React.ReactNode;
}> = ({ checked, onChange, title, description }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="w-full text-left bg-white border-2 border-gray-100 rounded-3xl p-6 hover:border-black focus-visible:ring-2 focus-visible:ring-accent outline-none transition-colors flex items-center gap-4"
  >
    <span
      className={`w-6 h-6 shrink-0 rounded-full border-2 flex items-center justify-center ${
        checked ? 'bg-black border-black' : 'border-gray-300'
      }`}
    >
      {checked && <Check size={14} strokeWidth={3} className="text-accent" />}
    </span>
    <span>
      <span className="block font-bold text-sm">{title}</span>
      <span className="block text-xs text-gray-500 mt-1">{description}</span>
    </span>
  </button>
);
