import { zodResolver } from '@hookform/resolvers/zod';
import {
  Database,
  Download,
  Play,
  RotateCcw,
  Rocket,
  Trash2,
  Upload,
  CirclePause,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { rampDay, rampQuota } from '@/core/scheduler';
import { exportBackup, importBackup, parseBackup, type Backup } from '@/db/backup';
import { logEvent } from '@/db/repos/events';
import { HARD_CAPS, settingsSchema, type Settings, type SettingsInput } from '@/settings/schema';
import { loadSettings, resetSettings, saveSettings } from '@/settings/store';
import { ConfirmDialog } from '@/ui/components/ConfirmDialog';
import { NotificationsCard } from '@/ui/components/NotificationsCard';
import { ListField, NumberField, SwitchField, TextField } from '@/ui/components/SettingsFields';
import { useCommand } from '@/ui/components/useCommand';
import { Button } from '@/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
} from '@/ui/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/ui/components/ui/select';
import type { AppData } from '@/ui/hooks/useAppData';
import { downloadText, timestampForFile } from '@/ui/lib/download';

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">{children}</CardContent>
    </Card>
  );
}

function SettingsForm({ settings }: { settings: Settings }) {
  const { run } = useCommand();
  const [message, setMessage] = useState<string | null>(null);
  const form = useForm<SettingsInput, unknown, Settings>({
    resolver: zodResolver(settingsSchema),
    defaultValues: settings,
    mode: 'onBlur',
  });
  const c = form.control;

  // Follow external changes (pause from the popup, imports) unless the user is editing.
  useEffect(() => {
    if (!form.formState.isDirty) form.reset(settings);
  }, [settings, form]);

  const onSubmit = async (values: Settings) => {
    // The pause flag is owned by the pause/resume buttons, never by this form.
    const current = await loadSettings();
    const res = await saveSettings({
      ...values,
      schedule: { ...values.schedule, paused: current.schedule.paused },
    });
    if (res.ok) {
      form.reset(res.settings);
      await run({ type: 'settingsChanged' });
      setMessage('Configuración guardada.');
    } else {
      setMessage(`No se pudo guardar: ${res.issues.join('; ')}`);
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={(e) => void form.handleSubmit(onSubmit)(e)} className="space-y-4">
        <Section
          title="Búsqueda"
          description="Combinaciones de rubro × zona que se buscan en Instagram, rotando."
        >
          <ListField control={c} name="businessKeywords" label="Rubros (palabras clave)" />
          <ListField control={c} name="locations" label="Zonas" />
          <TextField
            control={c}
            name="queryTemplate"
            label="Plantilla de búsqueda"
            description="Usá {keyword} y {location}."
          />
          <NumberField
            control={c}
            name="queryCooldownDays"
            label="Días sin repetir una búsqueda"
            min={0}
            max={365}
          />
          <ListField
            control={c}
            name="matchTerms"
            label="Términos extra del rubro"
            description="Se usan para reconocer el rubro (no para buscar). 5+ letras coinciden como prefijo."
          />
          <ListField
            control={c}
            name="linkAggregators"
            label="Enlaces que no cuentan como web propia"
            description="Dominios, uno por línea."
          />
        </Section>

        <Section title="Filtros" description="Exclusiones duras y puntaje mínimo para calificar.">
          <NumberField control={c} name="filters.followersMin" label="Seguidores mínimos" min={0} />
          <NumberField control={c} name="filters.followersMax" label="Seguidores máximos" min={0} />
          <NumberField
            control={c}
            name="filters.maxDaysSinceActivity"
            label="Máximo de días sin actividad"
            min={1}
          />
          <NumberField
            control={c}
            name="filters.minScore"
            label="Puntaje mínimo"
            min={0}
            max={100}
          />
          <SwitchField
            control={c}
            name="filters.requireUruguaySignal"
            label="Exigir señal de Uruguay"
          />
          <SwitchField control={c} name="filters.onlyBusiness" label="Solo cuentas comerciales" />
          <SwitchField control={c} name="filters.excludeVerified" label="Excluir verificadas" />
          <SwitchField control={c} name="filters.excludePrivate" label="Excluir privadas" />
          <ListField control={c} name="filters.excludeKeywords" label="Palabras que excluyen" />
          <NumberField
            control={c}
            name="refetchAfterDays"
            label="Días antes de volver a leer un perfil"
            min={1}
          />
        </Section>

        <Section title="Triage y bola de nieve">
          <SwitchField
            control={c}
            name="triageEnabled"
            label="Triage antes de abrir perfiles"
            description="Saltea resultados sin rubro ni señal de Uruguay en el nombre."
          />
          <SwitchField
            control={c}
            name="snowballEnabled"
            label="Explorar cuentas similares"
            description="Solo desde leads fuertes. Cuenta como apertura de perfil."
          />
          <NumberField control={c} name="snowballDepth" label="Profundidad" min={0} max={3} />
          <NumberField
            control={c}
            name="snowballMinScore"
            label="Puntaje mínimo para explorar similares"
            min={0}
            max={100}
          />
        </Section>

        <Section title="Puntaje" description="Puntos por señal. El total se limita a 0–100.">
          <NumberField control={c} name="weights.uruguaySignal" label="Señal de Uruguay" />
          <NumberField control={c} name="weights.keywordMatch" label="Rubro coincide" />
          <NumberField control={c} name="weights.followersInRange" label="Seguidores en rango" />
          <NumberField
            control={c}
            name="weights.followersSweetSpot"
            label="Extra 500–5000 seguidores"
          />
          <NumberField
            control={c}
            name="weights.businessOrCategory"
            label="Cuenta comercial o categoría"
          />
          <NumberField control={c} name="weights.activeWithin30Days" label="Actividad en 30 días" />
          <NumberField control={c} name="weights.activeWithin60Days" label="Actividad en 60 días" />
          <NumberField control={c} name="weights.contactFound" label="WhatsApp o teléfono" />
          <NumberField
            control={c}
            name="weights.noRealWebsite"
            label="Sin web propia (etiqueta web)"
          />
          <NumberField
            control={c}
            name="weights.weakSocialPresence"
            label="Redes flojas (etiqueta redes)"
          />
          <NumberField
            control={c}
            name="weights.chainPenalty"
            label="Penalización cadena/franquicia"
            min={-100}
            max={0}
          />
        </Section>

        <Section title="Horario">
          <TextField control={c} name="schedule.windowStart" label="Desde" type="time" />
          <TextField control={c} name="schedule.windowEnd" label="Hasta" type="time" />
          <TextField
            control={c}
            name="schedule.timezone"
            label="Zona horaria (IANA)"
            description="Ej.: America/Montevideo"
          />
          <FormField
            control={c}
            name="tabMode"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Modo de pestaña</FormLabel>
                <Select value={field.value ?? 'tab'} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="tab">Pestaña en segundo plano</SelectItem>
                    <SelectItem value="window">Ventana dedicada (minimizada)</SelectItem>
                  </SelectContent>
                </Select>
                <FormDescription>
                  Usá la ventana dedicada si las sesiones fallan con la pestaña oculta.
                </FormDescription>
              </FormItem>
            )}
          />
        </Section>

        <Section
          title="Límites diarios"
          description={`Vacío = seguir la rampa. Topes absolutos: ${HARD_CAPS.searches} búsquedas y ${HARD_CAPS.profiles} perfiles por día.`}
        >
          <NumberField
            control={c}
            name="limits.searchesPerDay"
            label="Búsquedas por día"
            nullable
            min={1}
            max={HARD_CAPS.searches}
          />
          <NumberField
            control={c}
            name="limits.profilesPerDay"
            label="Perfiles por día"
            nullable
            min={1}
            max={HARD_CAPS.profiles}
          />
        </Section>

        <div className="bg-background/95 sticky bottom-0 flex items-center gap-3 border-t py-3 backdrop-blur">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Guardar
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!form.formState.isDirty}
            onClick={() => form.reset(settings)}
          >
            Descartar cambios
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              void resetSettings().then((s) => {
                form.reset(s);
                void run({ type: 'settingsChanged' });
                setMessage('Se restauraron los valores por defecto.');
              })
            }
          >
            Restaurar valores por defecto
          </Button>
          {message && <span className="text-muted-foreground text-sm">{message}</span>}
          {Object.keys(form.formState.errors).length > 0 && (
            <span className="text-destructive text-sm">Revisá los campos marcados.</span>
          )}
        </div>
      </form>
    </Form>
  );
}

function ActionsCard({ data }: { data: AppData }) {
  const { run, pending, error } = useCommand();
  const [confirm, setConfirm] = useState<'clear' | 'ramp' | 'import' | null>(null);
  const [pendingImport, setPendingImport] = useState<Backup | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const day = data.state ? rampDay(data.state.rampStart, data.today) : 1;
  const ramp = rampQuota(day);
  const paused = data.status.status === 'paused' || data.status.status === 'blocked';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Acciones</CardTitle>
        <CardDescription>
          Día {day} de la rampa: {ramp.searches} búsquedas / {ramp.profiles} perfiles por día
          (±25%).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {paused ? (
          <Button size="sm" disabled={pending} onClick={() => void run({ type: 'resume' })}>
            <Play /> Reanudar
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => void run({ type: 'pause' })}
          >
            <CirclePause /> Pausar
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || data.status.status !== 'idle'}
          onClick={() => void run({ type: 'runNow' })}
        >
          <Rocket /> Ejecutar una sesión ahora
        </Button>
        <Button size="sm" variant="outline" onClick={() => setConfirm('ramp')}>
          <RotateCcw /> Reiniciar rampa
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            void exportBackup().then((json) =>
              downloadText(`gaia-respaldo-${timestampForFile()}.json`, json, 'application/json'),
            )
          }
        >
          <Download /> Exportar respaldo
        </Button>
        <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
          <Upload /> Importar respaldo
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            void file.text().then((text) => {
              const parsed = parseBackup(text);
              if (!parsed.ok) {
                setInfo(parsed.error);
                return;
              }
              setPendingImport(parsed.backup);
              setConfirm('import');
            });
          }}
        />
        <Button size="sm" variant="destructive" onClick={() => setConfirm('clear')}>
          <Trash2 /> Borrar todos los datos
        </Button>
        {(error ?? info) && <p className="text-muted-foreground w-full text-sm">{error ?? info}</p>}
      </CardContent>

      <ConfirmDialog
        open={confirm === 'clear'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="¿Borrar todos los datos?"
        description="Se borran leads, candidatas, búsquedas, sesiones y registros. Se mantienen la configuración, el freno de seguridad y el cupo de hoy. No se puede deshacer (exportá un respaldo antes)."
        confirmLabel="Borrar"
        destructive
        onConfirm={() => void run({ type: 'clearData' }).then(() => setInfo('Datos borrados.'))}
      />
      <ConfirmDialog
        open={confirm === 'ramp'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="¿Reiniciar la rampa?"
        description="Hoy pasa a ser el día 1: los cupos vuelven a 20 búsquedas / 30 perfiles y suben de a poco."
        confirmLabel="Reiniciar"
        onConfirm={() => void run({ type: 'resetRamp' }).then(() => setInfo('Rampa reiniciada.'))}
      />
      <ConfirmDialog
        open={confirm === 'import'}
        onOpenChange={(o) => {
          if (!o) {
            setConfirm(null);
            setPendingImport(null);
          }
        }}
        title="¿Importar respaldo?"
        description={
          <span className="flex items-center gap-2">
            <Database className="size-4" />
            Reemplaza los datos actuales por los del archivo (
            {pendingImport?.tables.leads.length ?? 0} leads). El freno de seguridad y la rampa de
            este navegador no cambian.
          </span>
        }
        confirmLabel="Importar"
        destructive
        onConfirm={() => {
          if (!pendingImport) return;
          void importBackup(pendingImport).then(async (r) => {
            await logEvent('info', 'backup_imported', `Respaldo importado (${r.leads} leads).`);
            await run({ type: 'settingsChanged' });
            setInfo(`Respaldo importado: ${r.leads} leads.`);
            setPendingImport(null);
          });
        }}
      />
    </Card>
  );
}

export function SettingsPage({ data }: { data: AppData }) {
  return (
    <div className="space-y-4">
      <ActionsCard data={data} />
      <NotificationsCard />
      <SettingsForm settings={data.settings} />
    </div>
  );
}
