import type { ReactNode } from 'react';
import { Button } from '@/core/components/ui/button';

export interface CardToolbarProps {
  children: ReactNode;
}

/**
 * A row of card actions. `CardView` gives the slot its `toolbar` role and
 * accessible name, so the container here stays presentational.
 */
export function CardToolbar({ children }: CardToolbarProps) {
  return <div className="card-toolbar">{children}</div>;
}

export interface CardToolbarButtonProps {
  icon: ReactNode;
  /** Accessible name and tooltip text. */
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/** A single icon button in a `CardToolbar`. */
export function CardToolbarButton({
  icon,
  label,
  active = false,
  disabled = false,
  onClick,
}: CardToolbarButtonProps) {
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="sm"
      className="card-toolbar__button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </Button>
  );
}

/** Vertical divider between groups of `CardToolbarButton`s. */
export function CardToolbarSeparator() {
  return <span role="separator" aria-orientation="vertical" className="card-toolbar__separator" />;
}
