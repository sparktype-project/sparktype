import { Fragment, useEffect, useMemo, useRef } from 'react';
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
  Settings,
  Shield,
  Tags,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/core/libraries/utils';
import { useAppStore } from '@/core/state/useAppStore';
import { getCollections } from '@/core/services/collections.service';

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
  // The settings bar on a phone scrolls sideways: keep the current entry in view.
  const settingsNav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!inSettings) return;
    settingsNav.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
  }, [inSettings, pathname]);
  // Hooks come before the settings branch below, so the order never changes.
  const manifest = useAppStore((state) => state.getSiteById(siteId)?.manifest);
  const collections = useMemo(() => (manifest ? getCollections(manifest) : []), [manifest]);
  const startsInSettings = (segment: string) => pathname === `${settingsBase}/${segment}` || pathname.startsWith(`${settingsBase}/${segment}/`);

  const renderEntry = ({ to, label, icon: Icon, isActive }: Entry) => (
    <Link
      key={to}
      to={to}
      aria-current={isActive ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors',
        'max-md:shrink-0 max-md:flex-col max-md:gap-1 max-md:px-2 max-md:py-1 max-md:text-xs',
        isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {label}
    </Link>
  );

  // `onPhone`: the bottom bar needs the way back too (settings has no other), as its first item.
  const backRow = (to: string, label: string, onPhone = false) => (
    <>
      <Link
        to={to}
        className={cn(
          'h-14 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 text-sm font-medium text-foreground hover:bg-muted/50 md:flex',
          onPhone ? 'flex max-md:h-auto max-md:flex-col max-md:gap-1 max-md:px-2 max-md:py-1 max-md:text-xs' : 'hidden',
        )}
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
          { to: `${settingsBase}/people`, label: 'People', icon: Users, isActive: startsInSettings('people') },
          { to: `${settingsBase}/security`, label: 'Security', icon: Shield, isActive: startsInSettings('security') },
        ],
      },
    ];

    return (
      <aside className={asideClass}>
        {backRow(`${base}/pages`, 'Back to site', true)}
        <nav ref={settingsNav} aria-label="Settings" className="flex w-full items-center gap-1 overflow-x-auto px-2 md:flex-col md:items-stretch md:overflow-visible md:px-0 md:py-1">
          {groups.map((group) => (
            <div key={group.title} className="flex shrink-0 gap-1 md:flex-col md:pt-3">
              <h2 className="hidden px-2.5 pb-1 text-xs font-semibold text-muted-foreground md:block">{group.title}</h2>
              {group.entries.map(renderEntry)}
            </div>
          ))}
        </nav>
      </aside>
    );
  }

  const openCollection = collections.find((c) => pathname === `${base}/collections/${c.id}` || pathname.startsWith(`${base}/collections/${c.id}/`));
  const main: Entry[] = [
    { to: `${base}/pages`, label: 'Pages', icon: FileText, isActive: starts('pages') || starts('edit') },
    { to: `${base}/menus`, label: 'Menus', icon: ListTree, isActive: starts('menus') },
    { to: `${base}/collections`, label: 'Collections', icon: Layers, isActive: starts('collections') && !openCollection },
    { to: `${base}/taggroups`, label: 'Tags', icon: Tags, isActive: starts('taggroups') },
  ];
  const collectionsIndex = 2;
  const settings: Entry = { to: settingsBase, label: 'Settings', icon: Settings, isActive: false };

  return (
    <aside className={asideClass}>
      {backRow('/', 'Sites')}
      <nav aria-label="Site" className="flex w-full items-center justify-around gap-1 px-2 md:flex-1 md:flex-col md:items-stretch md:justify-start md:px-0 md:py-3">
        {main.map((entry, index) => (
          <Fragment key={entry.to}>
            {renderEntry(entry)}
            {index === collectionsIndex && collections.length > 0 && (
              <ul aria-label="Collections" className="ml-4 hidden max-h-64 flex-col gap-0.5 overflow-y-auto border-l pl-2 md:flex">
                {collections.map((c) => (
                  <li key={c.id}>
                    <Link
                      to={`${base}/collections/${c.id}`}
                      aria-current={openCollection?.id === c.id ? 'page' : undefined}
                      className={cn(
                        'block truncate rounded-md px-2.5 py-1 text-sm transition-colors',
                        openCollection?.id === c.id ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                      )}
                    >
                      {c.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Fragment>
        ))}
        <div className="md:mt-auto">{renderEntry(settings)}</div>
      </nav>
    </aside>
  );
}
