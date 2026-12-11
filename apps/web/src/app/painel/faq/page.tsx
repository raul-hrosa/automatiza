import { FaqView } from '@/components/catalog/faq-view';
import { ModuleGate } from '@/components/panel/module-gate';

export default function FaqPage() {
  return (
    <ModuleGate module="faq">
      <FaqView />
    </ModuleGate>
  );
}
