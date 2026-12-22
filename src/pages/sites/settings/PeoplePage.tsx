import { useParams } from 'react-router-dom';
import SettingsPage from '@/features/settings/SettingsPage';
import { PeopleSettings } from '@/features/sharing/PeopleSettings';
import { useAppStore } from '@/core/state/useAppStore';

export default function PeopleSettingsPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const title = useAppStore((state) => state.getSiteById(siteId)?.manifest.title);
  const siteName = title || 'this site';

  return (
    <>
      <title>{`People - ${title || 'Loading...'}`}</title>
      <SettingsPage title="People" description="Manage who can edit this site.">
        <PeopleSettings siteId={siteId} siteName={siteName} />
      </SettingsPage>
    </>
  );
}
