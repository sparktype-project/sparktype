import { ariaDescribedByIds, type WidgetProps } from '@rjsf/utils';
import { Switch } from '@/core/components/ui/switch';
import { Label } from '@/core/components/ui/label';

export default function SwitchWidget(props: WidgetProps) {
  const { id, value, onChange, label, schema } = props;
  
  return (
    <div className="flex justify-between items-center space-x-2">
      
      <Label htmlFor={id} className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
        {label || schema.title}
      </Label>
      <Switch
        id={id}
        checked={Boolean(value)}
        aria-describedby={ariaDescribedByIds(id)}
        onCheckedChange={(checked) => onChange(checked)}
      />
    </div>
  );
}