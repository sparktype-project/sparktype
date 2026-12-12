import type { ReactNode } from 'react';
import { useId } from 'react';
import { Button } from '@/core/components/ui/button';
import { Switch } from '@/core/components/ui/switch';

export interface SettingsPanelProps {
  children: ReactNode;
}

/**
 * The stack of settings controls shown below a selected card. `CardView`
 * labels the surrounding region, so this stays a plain container.
 */
export function SettingsPanel({ children }: SettingsPanelProps) {
  return <div className="card-settings">{children}</div>;
}

export interface ToggleSettingProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** A labelled on/off row. */
export function ToggleSetting({ label, checked, onChange, disabled = false }: ToggleSettingProps) {
  const id = useId();

  return (
    <div className="card-settings__row card-settings__row--inline">
      <label htmlFor={id} className="card-settings__label">
        {label}
      </label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

export interface ColorSettingOption {
  /** Value stored on the node, for example `blue`. */
  name: string;
  /** Visible and accessible swatch name. */
  label: string;
  /** Optional theme class that paints the swatch, for example `bg-blue-100`. */
  className?: string;
  /**
   * Real palette values, painted inline. Editor-only: content stores the name,
   * and the build emits the CSS rule.
   */
  swatch?: { bg: string; border: string };
}

export interface ColorSettingProps {
  label: string;
  options: ColorSettingOption[];
  value: string;
  onChange: (name: string) => void;
}

/** Named colour swatches. The stored value is the option name, never a hex code. */
export function ColorSetting({ label, options, value, onChange }: ColorSettingProps) {
  const labelId = useId();

  return (
    <div className="card-settings__row">
      <span id={labelId} className="card-settings__label">
        {label}
      </span>
      <div className="card-settings__swatches" role="group" aria-labelledby={labelId}>
        {options.map((option) => {
          const selected = option.name === value;
          const className = [
            'card-settings__swatch',
            option.className,
            selected ? 'card-settings__swatch--selected' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <Button
              key={option.name}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`${label}: ${option.label}`}
              aria-pressed={selected}
              title={option.label}
              className={className}
              style={
                option.swatch
                  ? { backgroundColor: option.swatch.bg, borderColor: option.swatch.border }
                  : undefined
              }
              onClick={() => onChange(option.name)}
            />
          );
        })}
      </div>
    </div>
  );
}

export interface SegmentedSettingOption {
  value: string;
  label: string;
}

export interface SegmentedSettingProps {
  label: string;
  options: SegmentedSettingOption[];
  value: string;
  onChange: (value: string) => void;
}

/** A small set of mutually exclusive layout choices, for example image width. */
export function SegmentedSetting({ label, options, value, onChange }: SegmentedSettingProps) {
  const labelId = useId();

  return (
    <div className="card-settings__row">
      <span id={labelId} className="card-settings__label">
        {label}
      </span>
      <div className="card-settings__segments" role="group" aria-labelledby={labelId}>
        {options.map((option) => {
          const selected = option.value === value;

          return (
            <Button
              key={option.value}
              type="button"
              variant={selected ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={selected}
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
