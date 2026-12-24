import { ChevronLeft, ChevronRight } from 'lucide-react';

interface CalendarEvent {
  id: string;
  date: string; // DD/MM/YYYY format
  color: string;
  data: any;
}

interface SimpleCalendarProps {
  events: CalendarEvent[];
  onDateClick: (date: Date, events: CalendarEvent[]) => void;
  currentDate: Date;
  onNavigate: (date: Date) => void;
}

export function SimpleCalendar({ events, onDateClick, currentDate, onNavigate }: SimpleCalendarProps) {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  
  // Get first day of month and number of days
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startingDayOfWeek = firstDay.getDay(); // 0 = Sunday
  
  // Create calendar grid
  const weeks: (number | null)[][] = [];
  let currentWeek: (number | null)[] = [];
  
  // Fill in empty cells before first day
  for (let i = 0; i < startingDayOfWeek; i++) {
    currentWeek.push(null);
  }
  
  // Fill in days of month
  for (let day = 1; day <= daysInMonth; day++) {
    currentWeek.push(day);
    
    if (currentWeek.length === 7) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
  }
  
  // Fill in remaining cells
  if (currentWeek.length > 0) {
    while (currentWeek.length < 7) {
      currentWeek.push(null);
    }
    weeks.push(currentWeek);
  }
  
  // Get events for a specific day
  const getEventsForDay = (day: number): CalendarEvent[] => {
    const dateStr = `${day.toString().padStart(2, '0')}/${(month + 1).toString().padStart(2, '0')}/${year}`;
    return events.filter(e => e.date === dateStr);
  };
  
  const handlePrevMonth = () => {
    onNavigate(new Date(year, month - 1, 1));
  };
  
  const handleNextMonth = () => {
    onNavigate(new Date(year, month + 1, 1));
  };
  
  const handleDayClick = (day: number) => {
    const dayEvents = getEventsForDay(day);
    if (dayEvents.length > 0) {
      const clickedDate = new Date(year, month, day);
      onDateClick(clickedDate, dayEvents);
    }
  };
  
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  
  const isToday = (day: number) => {
    const today = new Date();
    return today.getDate() === day && 
           today.getMonth() === month && 
           today.getFullYear() === year;
  };
  
  return (
    <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 bg-slate-50 border-b border-slate-200">
        <button
          onClick={handlePrevMonth}
          className="p-2 hover:bg-white rounded-lg transition-colors shadow-sm"
          title="Previous month"
        >
          <ChevronLeft className="h-5 w-5 text-slate-700" />
        </button>
        <span className="text-lg font-bold text-slate-900">
          {monthNames[month]} {year}
        </span>
        <button
          onClick={handleNextMonth}
          className="p-2 hover:bg-white rounded-lg transition-colors shadow-sm"
          title="Next month"
        >
          <ChevronRight className="h-5 w-5 text-slate-700" />
        </button>
      </div>
      
      {/* Calendar Grid */}
      <div className="p-4">
        {/* Day headers */}
        <div className="grid grid-cols-7 mb-2">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, i) => (
            <div key={i} className="text-center text-sm font-semibold text-slate-600 py-3 border-b border-slate-100">
              <span className="hidden sm:inline">{day}</span>
              <span className="sm:hidden">{day.charAt(0)}</span>
            </div>
          ))}
        </div>
        
        {/* Weeks */}
        {weeks.map((week, weekIndex) => (
          <div key={weekIndex} className="grid grid-cols-7 border-b border-slate-100 last:border-b-0">
            {week.map((day, dayIndex) => {
              const dayEvents = day ? getEventsForDay(day) : [];
              const hasEvents = dayEvents.length > 0;
              
              return (
                <div
                  key={dayIndex}
                  className={`
                    min-h-[80px] sm:min-h-[100px] p-2 border-r border-slate-100 last:border-r-0
                    ${day ? 'cursor-pointer hover:bg-slate-50 transition-colors' : 'bg-slate-50/30'}
                    ${isToday(day || 0) ? 'bg-blue-50' : ''}
                  `}
                  onClick={() => day && handleDayClick(day)}
                >
                  {day && (
                    <div className="h-full flex flex-col">
                      <span className={`
                        text-sm font-medium mb-1
                        ${isToday(day) ? 'text-blue-600 font-bold' : 'text-slate-700'}
                      `}>
                        {day}
                      </span>
                      {hasEvents && (
                        <div className="flex flex-wrap gap-1 mt-auto">
                          {dayEvents.map((event, i) => (
                            <div
                              key={i}
                              className="w-2 h-2 rounded-full shadow-sm"
                              style={{ backgroundColor: event.color }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
