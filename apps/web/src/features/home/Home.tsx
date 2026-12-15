import { useMe } from '../../api/hooks';
import { PageHeader } from '../../components/ui/misc';

/** Placeholder until the back-office dashboard (plan step 5) */
export function Home() {
  const me = useMe().data;
  return <PageHeader title={me ? `Welcome, ${me.name}` : 'Welcome'} description="The back office is being rebuilt." />;
}
