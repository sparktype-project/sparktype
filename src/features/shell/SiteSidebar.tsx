import { Link } from 'react-router-dom';
import { Layers, ListTree, Settings, FileText, type LucideIcon } from 'lucide-react';
import { cn } from '@/core/libraries/utils';

interface SiteSidebarProps {
  siteId: string;
  pathname: string;
}

interface Entry {
  to: string;
  label: string;
  icon: LucideIcon;
  isActive: boolean;
}

/**
 * The site navigation: a wide labelled sidebar on desktop, a bottom bar on small screens.
 * Settings sits apart at the bottom of the sidebar. Tags joins when it has a screen.
 */
export function SiteSidebar({ siteId, pathname }: SiteSidebarProps) {
  const base = `/sites/${siteId}`;
  const starts = (segment: string) => pathname.startsWith(`${base}/${segment}`);

  const main: Entry[] = [
    { to: `${base}/pages`, label: 'Pages', icon: FileText, isActive: starts('pages') || starts('edit') },
    { to: `${base}/menus`, label: 'Menus', icon: ListTree, isActive: starts('menus') },
    { to: `${base}/collections`, label: 'Collections', icon: Layers, isActive: starts('collections') },
  ];
  const settings: Entry = { to: `${base}/settings`, label: 'Settings', icon: Settings, isActive: starts('settings') };

  const renderEntry = ({ to, label, icon: Icon, isActive }: Entry) => (
    <Link
      key={to}
      to={to}
      aria-current={isActive ? 'page' : undefined}
      className={cn(
        'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
        'max-md:flex-col max-md:gap-1 max-md:px-2 max-md:py-1 max-md:text-xs',
        isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {label}
    </Link>
  );

  return (
    <aside className="fixed inset-x-0 bottom-0 z-30 flex h-16 shrink-0 border-t bg-muted/30 md:inset-y-0 md:left-0 md:top-[45px] md:h-auto md:w-56 md:border-r md:border-t-0">
      <nav aria-label="Site" className="flex w-full items-center justify-around gap-1 px-2 md:flex-col md:items-stretch md:justify-start md:px-3 md:py-3">
        {main.map(renderEntry)}
        <div className="md:mt-auto">{renderEntry(settings)}</div>
      </nav>
    </aside>
  );
}
