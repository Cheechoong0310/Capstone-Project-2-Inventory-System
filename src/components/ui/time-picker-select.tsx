import { Select } from './select';

interface TimePickerSelectProps {
  value: string; // Format: "HH:MM" (24-hour)
  onChange: (value: string) => void;
  placeholder?: string;
}

export function TimePickerSelect({ value, onChange, placeholder = "Select time" }: TimePickerSelectProps) {
  // Parse current value
  const [currentHour, currentMinute] = value ? value.split(':').map(Number) : [null, null];

  // Generate hours (00-23)
  const hours = Array.from({ length: 24 }, (_, i) => ({
    value: i.toString().padStart(2, '0'),
    label: i.toString().padStart(2, '0'),
  }));

  // Generate minutes (00, 15, 30, 45)
  const minutes = [
    { value: '00', label: '00' },
    { value: '15', label: '15' },
    { value: '30', label: '30' },
    { value: '45', label: '45' },
  ];

  const handleHourChange = (hour: string) => {
    const minute = currentMinute !== null ? currentMinute.toString().padStart(2, '0') : '00';
    onChange(`${hour}:${minute}`);
  };

  const handleMinuteChange = (minute: string) => {
    const hour = currentHour !== null ? currentHour.toString().padStart(2, '0') : '00';
    onChange(`${hour}:${minute}`);
  };

  return (
    <div className="flex gap-2">
      <div className="flex-1">
        <Select
          value={currentHour !== null ? currentHour.toString().padStart(2, '0') : ''}
          onValueChange={handleHourChange}
          options={hours}
          placeholder="Hour"
        />
      </div>
      <div className="flex items-center justify-center text-slate-500 font-medium">:</div>
      <div className="flex-1">
        <Select
          value={currentMinute !== null ? currentMinute.toString().padStart(2, '0') : ''}
          onValueChange={handleMinuteChange}
          options={minutes}
          placeholder="Min"
        />
      </div>
    </div>
  );
}
