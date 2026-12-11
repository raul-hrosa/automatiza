import { ContactDetail } from '@/components/contacts/contact-detail';

export default async function ContactPage(props: PageProps<'/painel/contacts/[id]'>) {
  const { id } = await props.params;
  return <ContactDetail id={id} />;
}
