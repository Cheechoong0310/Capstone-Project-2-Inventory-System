import { Link, useLocation } from 'react-router-dom';
import { LayoutDashboard, ShoppingCart, Package, Calendar, Settings, Users, BarChart3, UserCog, FileText, History, ChevronLeft, ChevronRight, LogOut, ChevronDown } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { Button } from '../ui/button';
import { useAuth } from '../../contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { useState, useRef, useEffect } from 'react';

const navItems: { name: string; path: string; icon: typeof Settings; managerOnly?: boolean }[] = [
  { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { name: 'Inventory', path: '/inventory', icon: Package },
  { name: 'Orders', path: '/orders', icon: ShoppingCart },
  { name: 'Appointments', path: '/appointments', icon: Calendar },
  { name: 'Past Invoices', path: '/invoices', icon: FileText },
  { name: 'Customers', path: '/customers', icon: Users },
  { name: 'Reports', path: '/reports', icon: BarChart3, managerOnly: true },
  { name: 'Staff & Technicians', path: '/team', icon: UserCog, managerOnly: true },
  { name: 'Activity', path: '/activity', icon: History, managerOnly: true },
  { name: 'Settings', path: '/settings', icon: Settings },
];

interface SidebarProps {
  isCollapsed: boolean;
  toggleCollapse: () => void;
}

export function Sidebar({ isCollapsed, toggleCollapse }: SidebarProps) {
  const location = useLocation();
  const { user, profile, role, signOut, isManager } = useAuth();
  const displayName = profile?.full_name?.trim() || user?.email?.split('@')[0] || 'User';
  const roleLabel = role === 'owner' ? 'Owner' : role === 'admin' ? 'Administrator' : role === 'sales' ? 'Sales staff' : '';
  const navigate = useNavigate();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const getUserInitials = () => {
    if (!user?.email) return 'U';
    const email = user.email;
    const name = email.split('@')[0];
    return name.substring(0, 2).toUpperCase();
  };

  return (
    <aside className={cn(
      "hidden md:flex flex-col border-r border-slate-200 bg-white h-screen sticky top-0 transition-all duration-300 relative",
      isCollapsed ? "w-20" : "w-64"
    )}>
      <Button 
        onClick={toggleCollapse} 
        variant="outline" 
        size="icon" 
        className="absolute -right-3 top-6 h-6 w-6 rounded-full border shadow-sm bg-white z-20"
      >
        {isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronLeft className="h-3 w-3" />}
      </Button>
      <div className={cn("p-6 flex items-center", isCollapsed ? "justify-center px-0" : "gap-3")}>
        <img src="/logo.svg" alt="Steermaster" className={cn("transition-all", isCollapsed ? "h-8 w-8" : "h-10 w-10")} />
        {!isCollapsed && (
          <h1 className="font-bold text-slate-900 text-xl">
            Steermaster
          </h1>
        )}
      </div>
      <nav className="flex-1 px-3 space-y-1 overflow-hidden">
        {navItems.filter((item) => !item.managerOnly || isManager).map((item) => {
          const isActive = location.pathname.startsWith(item.path);
          return (
            <Link
              key={item.name}
              to={item.path}
              title={isCollapsed ? item.name : undefined}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap",
                isActive 
                  ? "bg-red-50 text-red-700" 
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                isCollapsed ? "justify-center" : ""
              )}
            >
              <item.icon className="h-5 w-5 shrink-0" />
              {!isCollapsed && <span>{item.name}</span>}
            </Link>
          );
        })}
      </nav>
      
      {/* User Menu at Bottom */}
      {user && (
        <div className="p-4 border-t border-slate-200" ref={dropdownRef}>
          <div className="relative z-50">
            <button
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className={cn(
                "flex items-center gap-3 w-full rounded-lg hover:bg-slate-50 transition-colors",
                isCollapsed ? "justify-center p-2" : "px-3 py-2"
              )}
            >
              <div className="h-8 w-8 shrink-0 rounded-full bg-red-600 flex items-center justify-center text-white font-medium text-xs">
                {getUserInitials()}
              </div>
              {!isCollapsed && (
                <>
                  <div className="text-sm whitespace-nowrap flex-1 text-left min-w-0">
                    <p className="font-medium text-slate-900 truncate">
                      {displayName}
                    </p>
                    <p className="text-xs text-slate-500 truncate">{roleLabel || user.email}</p>
                  </div>
                  <ChevronDown className={cn(
                    "h-4 w-4 text-slate-500 transition-transform shrink-0",
                    isDropdownOpen && "rotate-180"
                  )} />
                </>
              )}
            </button>

            {/* Dropdown Menu - Positioned above user section */}
            {isDropdownOpen && (
              <div 
                className="absolute bottom-full left-0 right-0 mb-2 bg-white border border-slate-200 rounded-lg shadow-lg py-2 z-50"
              >
                <div className="px-4 py-2 border-b border-slate-100">
                  <p className="text-sm font-medium text-slate-900 truncate">{user.email}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{roleLabel ? `Signed in as ${roleLabel}` : 'Signed in'}</p>
                </div>
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
