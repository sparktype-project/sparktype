import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CloudUpload,
  FileText,
  Image,
  Info,
  Layers,
  ListTree,
  Paintbrush,
  Palette,
  PanelTop,
  RefreshCw,
  Settings,
  Shield,
  type LucideIcon,
} from 'lucide-react';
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

interface Group {
  title: string;
  entries: Entry[];
}

/**
 * The site navigation: a full-height labelled sidebar on desktop, a bottom bar on small screens.
 * Its top row, as tall as the header, leads out of the current area: back to the sites list, or,
 * in settings (where the same sidebar shows the settings list instead), back to the site.
 */
export function SiteSidebar({ siteId, pathname }: SiteSidebarProps) {
  const base = `/sites/${siteId}`;
  const settingsBase = `${base}/settings`;
  const inSettings = pathname === settingsBase || pathname.startsWith(`${settingsBase}/`);
  const starts = (segment: string) => pathname.startsWith(`${base}/${segment}`);
  const startsInSettings = (segment: string) => pathname === `${settingsBase}/${segment}` || pathname.startsWith(`${settingsBase}/${segment}/`);

  const renderEntry = ({ to, label, icon: Icon, isActive }: Entry) => (
    <Link
      key={to}
      to={to}
      aria-current={isActive ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors',
        'max-md:shrink-0 max-md:flex-col max-md:gap-1 max-md:px-2 max-md:py-1 max-md:text-xs',
        isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {label}
    </Link>
  );

  const backRow = (to: string, label: string) => (
    <>
      <Link
        to={to}
        className="hidden h-14 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium text-foreground hover:bg-muted/50 md:flex"
      >
        <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
        {label}
      </Link>
      <div className="hidden border-b md:block" />
    </>
  );

  const asideClass =
    'fixed inset-x-0 bottom-0 z-30 flex h-16 shrink-0 border-t bg-muted/30 md:inset-y-0 md:left-0 md:top-0 md:h-auto md:w-[220px] md:flex-col md:border-r md:border-t-0 md:px-3';

  if (inSettings) {
    const groups: Group[] = [
      {
        title: 'General',
        entries: [
          { to: settingsBase, label: 'Site details', icon: Info, isActive: pathname === settingsBase || pathname === `${settingsBase}/` },
          { to: `${settingsBase}/images`, label: 'Media', icon: Image, isActive: startsInSettings('images') },
        ],
      },
      {
        title: 'Appearance',
        entries: [
          { to: `${settingsBase}/theme`, label: 'Theme', icon: Palette, isActive: startsInSettings('theme') },
          { to: `${settingsBase}/colours`, label: 'Colours and fonts', icon: Paintbrush, isActive: startsInSettings('colours') },
          { to: `${settingsBase}/header-footer`, label: 'Header and footer', icon: PanelTop, isActive: startsInSettings('header-footer') },
        ],
      },
      {
        title: 'Publishing and access',
        entries: [
          { to: `${settingsBase}/publishing`, label: 'Publishing', icon: CloudUpload, isActive: startsInSettings('publishing') },
          { to: `${settingsBase}/sync`, label: 'Sync', icon: RefreshCw, isActive: startsInSettings('sync') },
          { to: `${settingsBase}/security`, label: 'Security', icon: Shield, isActive: startsInSettings('security') },
        ],
      },
    ];

    return (
      <aside className={asideClass}>
        {backRow(`${base}/pages`, 'Back to site')}
        <nav aria-label="Settings" className="flex w-full items-center gap-1 overflow-x-auto px-2 md:flex-col md:items-stretch md:overflow-visible md:px-0 md:py-1">
          {groups.map((group) => (
            <div key={group.title} className="flex gap-1 md:flex-col md:pt-3">
              <h2 className="hidden px-2.5 pb-1 text-xs font-semibold text-muted-foreground md:block">{group.title}</h2>
              {group.entries.map(renderEntry)}
            </div>
          ))}
        </nav>
      </aside>
    );
  }

  const main: Entry[] = [
    { to: `${base}/pages`, label: 'Pages', icon: FileText, isActive: starts('pages') || starts('edit') },
    { to: `${base}/menus`, label: 'Menus', icon: ListTree, isActive: starts('menus') },
    { to: `${base}/collections`, label: 'Collections', icon: Layers, isActive: starts('collections') },
  ];
  const settings: Entry = { to: settingsBase, label: 'Settings', icon: Settings, isActive: false };

  return (
    <aside className={asideClass}>
      {backRow('/', 'Sites')}
      <nav aria-label="Site" className="flex w-full items-center justify-around gap-1 px-2 md:flex-1 md:flex-col md:items-stretch md:justify-start md:px-0 md:py-3">
        {main.map(renderEntry)}
        <div className="md:mt-auto">{renderEntry(settings)}</div>
      </nav>
    </aside>
  );
}
