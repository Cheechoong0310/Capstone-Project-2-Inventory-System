import { ReactNode } from 'react';

interface HeaderProps {
  title: string;
  action?: ReactNode;
}

export function Header({ title, action }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/80 px-4 backdrop-blur-md sm:px-6">
      <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
      
      {action && (
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">{action}</div>
        </div>
      )}
    </header>
  );
}
