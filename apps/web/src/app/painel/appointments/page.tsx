import { AppointmentsView } from '@/components/appointments/appointments-view';
import { ModuleGate } from '@/components/panel/module-gate';

export default function AppointmentsPage() {
  return (
    <ModuleGate module="scheduling">
      <AppointmentsView />
    </ModuleGate>
  );
}
