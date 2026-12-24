import { Navigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { Button } from './ui/button';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

function FullScreenMessage({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
      <div className="max-w-sm text-center">
        <ShieldAlert className="mx-auto mb-4 h-10 w-10 text-red-600" aria-hidden />
        <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
        <p className="mt-2 text-sm text-slate-600">{body}</p>
        {action && <div className="mt-6">{action}</div>}
      </div>
    </div>
  );
}

/** Requires a signed-in user with an active staff profile. */
export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { user, isStaff, loading, signOut } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-red-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-slate-600">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!isStaff) {
    return (
      <FullScreenMessage
        title="Account not activated"
        body="Your sign-in worked, but this account has no active staff access. Ask the owner or an administrator to activate it."
        action={<Button variant="outline" onClick={() => signOut()}>Sign out</Button>}
      />
    );
  }

  return <>{children}</>;
}

/** Owner/administrator-only content. Sales staff see an explanation instead. */
export function RequireManager({ children }: ProtectedRouteProps) {
  const { isManager } = useAuth();
  if (!isManager) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-slate-400" aria-hidden />
          <h2 className="font-semibold text-slate-900">Owner or administrator only</h2>
          <p className="mt-1 text-sm text-slate-600">This page shows confidential business information.</p>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
