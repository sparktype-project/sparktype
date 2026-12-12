import type { ReactNode } from 'react';
import { cn } from '@/core/libraries/utils';

interface SettingsPageProps {
  title: string;
  children: ReactNode;
  /** Uses the whole column instead of a form-width one (the theme picker). */
  wide?: boolean;
}

/**
 * The frame of a settings screen. It matches Pages, Menus and Collections: the same centred
 * column, padding and heading. Forms sit in a narrower, readable width inside it.
 */
export default function SettingsPage({ title, children, wide = false }: SettingsPageProps) {
  return (
    <div className="mx-auto w-full max-w-[1000px] p-6 md:p-10">
      <h1 className="mb-6 text-3xl font-bold">{title}</h1>
      <div className={cn('space-y-6', !wide && 'max-w-2xl')}>{children}</div>
    </div>
  );
}
