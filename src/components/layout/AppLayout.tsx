import { useState, createContext, useContext, ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { BottomNav } from './BottomNav';
import { Header } from './Header';

const routeTitles: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/inventory': 'Inventory',
  '/orders': 'Orders',
  '/appointments': 'Appointments',
  '/invoices': 'Past Invoices',
  '/customers': 'Customers',
  '/reports': 'Reports',
  '/team': 'Staff & Technicians',
  '/activity': 'Activity',
  '/settings': 'Settings',
};

interface HeaderActionContextType {
  setHeaderAction: (action: ReactNode) => void;
}

const HeaderActionContext = createContext<HeaderActionContextType | null>(null);

export function useHeaderAction() {
  const context = useContext(HeaderActionContext);
  if (!context) {
    throw new Error('useHeaderAction must be used within AppLayout');
  }
  return context;
}

export function AppLayout() {
  const location = useLocation();
  const title = routeTitles[location.pathname] || 'Dashboard';
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [headerAction, setHeaderAction] = useState<ReactNode>(null);

  // Dashboard and Settings need normal scrolling, while Inventory and Orders have internal scroll containers
  const needsInternalScroll = location.pathname === '/inventory' || location.pathname === '/orders';

  return (
    <HeaderActionContext.Provider value={{ setHeaderAction }}>
      <div className="flex h-screen bg-slate-50 overflow-hidden">
        <Sidebar isCollapsed={isSidebarCollapsed} toggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)} />
        <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0 overflow-hidden">
          <Header title={title} action={headerAction} />
          <main className={`flex-1 p-4 sm:p-6 ${needsInternalScroll ? 'overflow-hidden' : 'overflow-y-auto'}`}>
            <Outlet />
          </main>
        </div>
        <BottomNav />
      </div>
    </HeaderActionContext.Provider>
  );
}
