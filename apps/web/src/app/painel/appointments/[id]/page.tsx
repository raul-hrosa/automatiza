import { AppointmentDetail } from '@/components/appointments/appointment-detail';
import { ModuleGate } from '@/components/panel/module-gate';

export default async function AppointmentPage(props: PageProps<'/painel/appointments/[id]'>) {
  const { id } = await props.params;
  return (
    <ModuleGate module="scheduling">
      <AppointmentDetail id={id} />
    </ModuleGate>
  );
}
