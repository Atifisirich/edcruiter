import SchoolIdGate from '@/components/auth/SchoolIdGate';
import ViewAsBar from '@/components/shared/ViewAsBar';
import HelpAssistant from '@/components/shared/HelpAssistant';

export default function ReviewerLayout({ children }: { children: React.ReactNode }) {
  return (
    <SchoolIdGate>
      <div className="max-w-6xl mx-auto px-4 pt-4 empty:hidden"><ViewAsBar /></div>
      {children}
      <HelpAssistant audience="staff" />
    </SchoolIdGate>
  );
}
