import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LayoutDashboard, Package, ShoppingCart, Calendar, Settings, MoreHorizontal, Users, BarChart3, UserCog, FileText, History } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { useAuth } from '../../contexts/AuthContext';

const navItems = [
  { name: 'Dash', path: '/dashboard', icon: LayoutDashboard },
  { name: 'Stock', path: '/inventory', icon: Package },
  { name: 'Orders', path: '/orders', icon: ShoppingCart },
  { name: 'Appts', path: '/appointments', icon: Calendar },
];

const moreItems = [
  { name: 'Invoices', path: '/invoices', icon: FileText, managerOnly: false },
  { name: 'Customers', path: '/customers', icon: Users, managerOnly: false },
  { name: 'Reports', path: '/reports', icon: BarChart3, managerOnly: true },
  { name: 'Staff', path: '/team', icon: UserCog, managerOnly: true },
  { name: 'Activity', path: '/activity', icon: History, managerOnly: true },
  { name: 'Settings', path: '/settings', icon: Settings, managerOnly: false },
];

export function BottomNav() {
  const location = useLocation();
  const { isManager } = useAuth();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const visibleMore = moreItems.filter((i) => !i.managerOnly || isManager);
  const isMoreActive = visibleMore.some((i) => location.pathname.startsWith(i.path));

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) setIsMoreOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  useEffect(() => setIsMoreOpen(false), [location.pathname]);

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 border-t border-slate-200 bg-white pb-safe z-50">
      <div className="flex justify-around items-center h-16">
        {navItems.map((item) => {
          const isActive = location.pathname.startsWith(item.path);
          return (
            <Link
              key={item.name}
              to={item.path}
              className={cn(
                "flex flex-col items-center justify-center w-full h-full space-y-1",
                isActive ? "text-red-600" : "text-slate-500 hover:text-slate-900"
              )}
            >
              <item.icon className="h-5 w-5" />
              <span className="text-[10px] font-medium">{item.name}</span>
            </Link>
          );
        })}
        <div className="relative w-full h-full" ref={moreRef}>
          <button
            type="button"
            onClick={() => setIsMoreOpen(!isMoreOpen)}
            aria-haspopup="menu"
            aria-expanded={isMoreOpen}
            className={cn(
              "flex flex-col items-center justify-center w-full h-full space-y-1",
              isMoreActive || isMoreOpen ? "text-red-600" : "text-slate-500 hover:text-slate-900"
            )}
          >
            <MoreHorizontal className="h-5 w-5" />
            <span className="text-[10px] font-medium">More</span>
          </button>
          {isMoreOpen && (
            <div role="menu" className="absolute bottom-full right-2 mb-2 w-44 bg-white border border-slate-200 rounded-lg shadow-lg py-2 z-50">
              {visibleMore.map((item) => (
                <Link
                  key={item.name}
                  to={item.path}
                  role="menuitem"
                  className={cn(
                    "flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition-colors",
                    location.pathname.startsWith(item.path) ? "bg-red-50 text-red-700" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  )}
                >
                  <item.icon className="h-4 w-4" />
                  <span>{item.name}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
