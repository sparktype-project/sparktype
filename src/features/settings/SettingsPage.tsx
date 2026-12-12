import type { ReactNode } from 'react';
import { cn } from '@/core/libraries/utils';

interface SettingsPageProps {
  title: string;
  /** One line under the heading saying what the screen is for. */
  description?: string;
  children: ReactNode;
  /** Uses the whole column instead of a form-width one (the theme picker). */
  wide?: boolean;
}

/**
 * The frame of a settings screen. It matches Pages, Menus and Collections: the same centred
 * column, padding and heading, with an optional description under it. Forms sit in a narrower, readable width inside it.
 */
export default function SettingsPage({ title, description, children, wide = false }: SettingsPageProps) {
  return (
    <div className="mx-auto w-full max-w-[1000px] p-6 md:p-10">
      <div className="mb-6">
        <h1 className="text-3xl font-bold">{title}</h1>
        {description && <p className="mt-1 text-muted-foreground">{description}</p>}
      </div>
      <div className={cn('space-y-6', !wide && 'max-w-2xl')}>{children}</div>
    </div>
  );
}
