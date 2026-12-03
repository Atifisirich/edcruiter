import SchoolIdGate from '@/components/auth/SchoolIdGate';
import AdminShell from '@/components/admin/AdminShell';

// The same frame as the rest of the hiring dashboard: side panel, top bar, help.
export default function ReviewerLayout({ children }: { children: React.ReactNode }) {
  return (
    <SchoolIdGate>
      <AdminShell>{children}</AdminShell>
    </SchoolIdGate>
  );
}
