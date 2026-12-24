import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/src/lib/utils';

interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  className?: string;
  /** Optional map of option value → Tailwind color classes applied to the dot indicator */
  colorMap?: Record<string, string>;
}

export function Select({ value, onValueChange, options, placeholder, className, colorMap }: SelectProps) {
  const [isOpen, setIsOpen] = React.useState(false);
  const selectRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (selectRef.current && !selectRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedOption = options.find(opt => opt.value === value);

  return (
    <div ref={selectRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex h-10 w-full items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
      >
        <span className={cn("flex items-center gap-2", !selectedOption && "text-slate-500")}>
          {colorMap && selectedOption && (
            <span className={cn("inline-block w-2.5 h-2.5 rounded-full shrink-0", colorMap[selectedOption.value])} />
          )}
          {selectedOption ? selectedOption.label : placeholder || "Select..."}
        </span>
        <ChevronDown className={cn("h-4 w-4 text-slate-500 transition-transform", isOpen && "rotate-180")} />
      </button>
      
      {isOpen && (
        <div className="absolute z-50 mt-1 w-full rounded-md border border-slate-200 bg-white shadow-lg">
          <div className="max-h-60 overflow-auto p-1">
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onValueChange(option.value);
                  setIsOpen(false);
                }}
                className={cn(
                  "w-full rounded px-3 py-2 text-left text-sm hover:bg-slate-100 transition-colors flex items-center gap-2",
                  value === option.value && "bg-slate-100 font-medium"
                )}
              >
                {colorMap && (
                  <span className={cn("inline-block w-2.5 h-2.5 rounded-full shrink-0", colorMap[option.value] ?? "bg-slate-300")} />
                )}
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
