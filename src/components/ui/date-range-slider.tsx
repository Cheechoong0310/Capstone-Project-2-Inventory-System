import { useState, useEffect, useRef } from 'react';
import { format, parseISO, differenceInDays, addDays } from 'date-fns';

interface DateRangeSliderProps {
  minDate: string; // ISO date string (YYYY-MM-DD)
  maxDate: string; // ISO date string (YYYY-MM-DD)
  startDate: string; // ISO date string (YYYY-MM-DD)
  endDate: string; // ISO date string (YYYY-MM-DD)
  onRangeChange: (start: string, end: string) => void;
  className?: string;
}

export function DateRangeSlider({
  minDate,
  maxDate,
  startDate,
  endDate,
  onRangeChange,
  className = '',
}: DateRangeSliderProps) {
  const [isDraggingStart, setIsDraggingStart] = useState(false);
  const [isDraggingEnd, setIsDraggingEnd] = useState(false);
  const sliderRef = useRef<HTMLDivElement>(null);

  // Calculate total days in range
  const totalDays = differenceInDays(parseISO(maxDate), parseISO(minDate));
  
  // Calculate current positions as percentages
  const getPercentage = (date: string) => {
    if (!date) return 0;
    const days = differenceInDays(parseISO(date), parseISO(minDate));
    return (days / totalDays) * 100;
  };

  const startPercentage = startDate ? getPercentage(startDate) : 0;
  const endPercentage = endDate ? getPercentage(endDate) : 100;

  // Convert percentage to date
  const percentageToDate = (percentage: number) => {
    const days = Math.round((percentage / 100) * totalDays);
    return format(addDays(parseISO(minDate), days), 'yyyy-MM-dd');
  };

  // Handle mouse/touch move
  const handleMove = (clientX: number) => {
    if (!sliderRef.current) return;
    
    const rect = sliderRef.current.getBoundingClientRect();
    const percentage = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const newDate = percentageToDate(percentage);

    if (isDraggingStart) {
      // Don't allow start to go past end
      if (!endDate || parseISO(newDate) <= parseISO(endDate)) {
        onRangeChange(newDate, endDate);
      }
    } else if (isDraggingEnd) {
      // Don't allow end to go before start
      if (!startDate || parseISO(newDate) >= parseISO(startDate)) {
        onRangeChange(startDate, newDate);
      }
    }
  };

  // Mouse events
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingStart || isDraggingEnd) {
        handleMove(e.clientX);
      }
    };

    const handleMouseUp = () => {
      setIsDraggingStart(false);
      setIsDraggingEnd(false);
    };

    if (isDraggingStart || isDraggingEnd) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isDraggingStart, isDraggingEnd, startDate, endDate]);

  // Touch events
  useEffect(() => {
    const handleTouchMove = (e: TouchEvent) => {
      if (isDraggingStart || isDraggingEnd) {
        e.preventDefault();
        handleMove(e.touches[0].clientX);
      }
    };

    const handleTouchEnd = () => {
      setIsDraggingStart(false);
      setIsDraggingEnd(false);
    };

    if (isDraggingStart || isDraggingEnd) {
      document.addEventListener('touchmove', handleTouchMove, { passive: false });
      document.addEventListener('touchend', handleTouchEnd);
      return () => {
        document.removeEventListener('touchmove', handleTouchMove);
        document.removeEventListener('touchend', handleTouchEnd);
      };
    }
  }, [isDraggingStart, isDraggingEnd, startDate, endDate]);

  const formatDisplayDate = (date: string) => {
    if (!date) return '';
    return format(parseISO(date), 'MMM d, yyyy');
  };

  return (
    <div className={`space-y-3 ${className}`}>
      {/* Date labels */}
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-600">
          {startDate ? formatDisplayDate(startDate) : formatDisplayDate(minDate)}
        </span>
        <span className="text-slate-400">to</span>
        <span className="text-slate-600">
          {endDate ? formatDisplayDate(endDate) : formatDisplayDate(maxDate)}
        </span>
      </div>

      {/* Slider track */}
      <div
        ref={sliderRef}
        className="relative h-2 bg-slate-200 rounded-full cursor-pointer"
        onClick={(e) => {
          if (!isDraggingStart && !isDraggingEnd) {
            const rect = e.currentTarget.getBoundingClientRect();
            const percentage = ((e.clientX - rect.left) / rect.width) * 100;
            const clickedDate = percentageToDate(percentage);
            
            // Determine which handle to move based on proximity
            const startDiff = Math.abs(percentage - startPercentage);
            const endDiff = Math.abs(percentage - endPercentage);
            
            if (startDiff < endDiff) {
              onRangeChange(clickedDate, endDate);
            } else {
              onRangeChange(startDate, clickedDate);
            }
          }
        }}
      >
        {/* Selected range highlight */}
        <div
          className="absolute h-full bg-red-500 rounded-full"
          style={{
            left: `${startPercentage}%`,
            width: `${endPercentage - startPercentage}%`,
          }}
        />

        {/* Start handle */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 w-4 h-4 bg-white border-2 border-red-600 rounded-full cursor-grab shadow-md transition-transform ${
            isDraggingStart ? 'scale-125 cursor-grabbing' : 'hover:scale-110'
          }`}
          style={{ left: `${startPercentage}%`, marginLeft: '-8px' }}
          onMouseDown={() => setIsDraggingStart(true)}
          onTouchStart={() => setIsDraggingStart(true)}
        />

        {/* End handle */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 w-4 h-4 bg-white border-2 border-red-600 rounded-full cursor-grab shadow-md transition-transform ${
            isDraggingEnd ? 'scale-125 cursor-grabbing' : 'hover:scale-110'
          }`}
          style={{ left: `${endPercentage}%`, marginLeft: '-8px' }}
          onMouseDown={() => setIsDraggingEnd(true)}
          onTouchStart={() => setIsDraggingEnd(true)}
        />
      </div>

      {/* Min/Max date labels */}
      <div className="flex items-center justify-between text-[10px] text-slate-400">
        <span>{formatDisplayDate(minDate)}</span>
        <span>{formatDisplayDate(maxDate)}</span>
      </div>
    </div>
  );
}
