import { ServicesView } from '@/components/catalog/services-view';
import { ModuleGate } from '@/components/panel/module-gate';

export default function ServicesPage() {
  return (
    <ModuleGate module="scheduling">
      <ServicesView />
    </ModuleGate>
  );
}
