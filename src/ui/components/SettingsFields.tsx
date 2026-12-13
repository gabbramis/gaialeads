import type { Control, FieldPath } from 'react-hook-form';
import type { Settings, SettingsInput } from '@/settings/schema';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/ui/components/ui/form';
import { Input } from '@/ui/components/ui/input';
import { Switch } from '@/ui/components/ui/switch';
import { Textarea } from '@/ui/components/ui/textarea';

export type SettingsControl = Control<SettingsInput, unknown, Settings>;
type Name = FieldPath<SettingsInput>;

interface BaseProps {
  control: SettingsControl;
  name: Name;
  label: string;
  description?: string;
}

/** One entry per line. */
export function ListField({ control, name, label, description }: BaseProps) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Textarea
              rows={5}
              value={Array.isArray(field.value) ? field.value.join('\n') : ''}
              onChange={(e) =>
                field.onChange(
                  e.target.value
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                )
              }
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
            />
          </FormControl>
          <FormDescription>{description ?? 'Una por línea.'}</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function NumberField({
  control,
  name,
  label,
  description,
  nullable,
  min,
  max,
}: BaseProps & { nullable?: boolean; min?: number; max?: number }) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input
              type="number"
              min={min}
              max={max}
              value={typeof field.value === 'number' ? field.value : ''}
              placeholder={nullable ? 'Automático' : undefined}
              onChange={(e) => {
                const raw = e.target.value;
                field.onChange(raw === '' ? (nullable ? null : undefined) : Number(raw));
              }}
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
            />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function TextField({
  control,
  name,
  label,
  description,
  type = 'text',
}: BaseProps & { type?: string }) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input
              type={type}
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={(e) => field.onChange(e.target.value)}
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
            />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function SwitchField({ control, name, label, description }: BaseProps) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="flex items-start justify-between gap-4 rounded-lg border p-3">
          <div className="space-y-0.5">
            <FormLabel>{label}</FormLabel>
            {description && <FormDescription>{description}</FormDescription>}
          </div>
          <FormControl>
            <Switch checked={field.value === true} onCheckedChange={field.onChange} />
          </FormControl>
        </FormItem>
      )}
    />
  );
}
