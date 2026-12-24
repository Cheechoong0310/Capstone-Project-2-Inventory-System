import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/src/lib/utils';

interface PhoneInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

const countryCodes = [
  { code: '+60', label: '+60 (MY)' },
  { code: '+65', label: '+65 (SG)' },
];

export function PhoneInput({ value, onChange, placeholder, className }: PhoneInputProps) {
  const [isOpen, setIsOpen] = React.useState(false);
  const [countryCode, setCountryCode] = React.useState('+60');
  const [phoneNumber, setPhoneNumber] = React.useState('');
  const selectRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    // Parse existing value
    if (value) {
      const match = value.match(/^(\+\d+)\s*(.*)$/);
      if (match) {
        setCountryCode(match[1]);
        setPhoneNumber(match[2]);
      } else {
        setPhoneNumber(value);
      }
    }
  }, [value]);

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (selectRef.current && !selectRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleCountryCodeChange = (code: string) => {
    setCountryCode(code);
    setIsOpen(false);
    onChange(`${code} ${phoneNumber}`);
  };

  const handlePhoneNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newNumber = e.target.value;
    setPhoneNumber(newNumber);
    onChange(`${countryCode} ${newNumber}`);
  };

  return (
    <div className={cn("flex gap-2", className)}>
      <div ref={selectRef} className="relative w-28">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="flex h-10 w-full items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
        >
          <span>{countryCode}</span>
          <ChevronDown className={cn("h-4 w-4 text-slate-500 transition-transform", isOpen && "rotate-180")} />
        </button>
        
        {isOpen && (
          <div className="absolute z-50 mt-1 w-full rounded-md border border-slate-200 bg-white shadow-lg">
            <div className="p-1">
              {countryCodes.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => handleCountryCodeChange(item.code)}
                  className={cn(
                    "w-full rounded px-3 py-2 text-left text-sm hover:bg-slate-100 transition-colors",
                    countryCode === item.code && "bg-slate-100 font-medium"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      
      <input
        type="text"
        inputMode="numeric"
        value={phoneNumber}
        onChange={handlePhoneNumberChange}
        placeholder={placeholder || "12-345-6789"}
        className="flex-1 h-10 rounded-md border border-slate-200 bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-slate-900"
      />
    </div>
  );
}
