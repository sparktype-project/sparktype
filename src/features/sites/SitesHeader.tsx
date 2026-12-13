/**
 * The sites page header: search, Import, Create site, and the account (or Sign in). Presentational;
 * the page owns the dialogs these open.
 */
import { ChevronDown, CreditCard, Download, Github, Globe, LogOut, Plus, Search, Upload, User } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/core/components/ui/dropdown-menu';
import { Input } from '@/core/components/ui/input';

export interface SitesHeaderProps {
  query: string;
  onQueryChange(query: string): void;
  showSearch: boolean;
  signedIn: boolean;
  accountEmail: string | null;
  /** e.g. "3 of 5 cloud sites"; null when not known. */
  cloudUsage: string | null;
  importDisabled: boolean;
  onUploadZip(): void;
  onImportGitHub(): void;
  onImportUrl(): void;
  onCreate(): void;
  onSignIn(): void;
  onAccount(): void;
  onBilling(): void;
  onSignOut(): void;
}

function initialsFor(email: string | null): string {
  if (!email) return '?';
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters = parts.length >= 2 ? `${parts[0][0]}${parts[1][0]}` : local.slice(0, 2);
  return letters.toUpperCase() || '?';
}

export function SitesHeader({
  query,
  onQueryChange,
  showSearch,
  signedIn,
  accountEmail,
  cloudUsage,
  importDisabled,
  onUploadZip,
  onImportGitHub,
  onImportUrl,
  onCreate,
  onSignIn,
  onAccount,
  onBilling,
  onSignOut,
}: SitesHeaderProps) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4 md:px-6">
      {showSearch ? (
        <div className="relative w-full max-w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={query}
            placeholder="Search sites"
            aria-label="Search sites"
            className="pl-9"
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.preventDefault();
                onQueryChange('');
              }
            }}
          />
        </div>
      ) : null}
      <div className="flex-1" />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" className="rounded-full" disabled={importDisabled}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Import
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onUploadZip}>
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload ZIP file
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onImportGitHub}>
            <Github className="h-4 w-4" aria-hidden="true" />
            Import from GitHub repo
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onImportUrl}>
            <Globe className="h-4 w-4" aria-hidden="true" />
            Import from URL
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button type="button" className="rounded-full" aria-label="Create site" onClick={onCreate}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        <span className="max-sm:hidden">Create site</span>
      </Button>

      {signedIn ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" className="h-9 gap-2 rounded-full pl-3 pr-1.5">
              <span className="hidden max-w-48 truncate text-sm sm:inline">{accountEmail ?? 'Account'}</span>
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-[10px] font-semibold text-background">
                {initialsFor(accountEmail)}
              </span>
              <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <div className="px-2 py-1.5">
              <p className="truncate text-sm font-semibold">{accountEmail}</p>
              {cloudUsage ? <p className="text-xs text-muted-foreground">{cloudUsage}</p> : null}
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onAccount}>
              <User className="h-4 w-4" aria-hidden="true" />
              Account
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onBilling}>
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              Billing
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onSignOut}>
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button type="button" variant="outline" className="rounded-full" onClick={onSignIn}>
          Sign in
        </Button>
      )}
    </header>
  );
}
