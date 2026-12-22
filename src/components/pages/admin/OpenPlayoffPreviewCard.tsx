import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { SectionCollapsibleCard } from '@/components/layout';
import type { OpenPlayoffPreview } from '@/lib/playoffs/fillOpenPlayoffSlots';

export default function OpenPlayoffPreviewCard({preview, busy, onGenerate, onConfirm}: {
  preview: OpenPlayoffPreview | null; busy: boolean; onGenerate: () => void; onConfirm: () => void;
}) {
  return <Card>
    <CardHeader><CardTitle>Play-offs invullen</CardTitle>
      <CardDescription>Bekijk eerst de verdeling volgens de stand en de voorkeuren van de ploegen. Datum, uur en locatie blijven behouden.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <Button className="btn btn--primary" disabled={busy} onClick={onGenerate}>
        {busy ? 'Even geduld…' : preview ? 'Opnieuw genereren' : 'Voorbeeld genereren'}
      </Button>
      {preview && <>
        <p className="text-sm text-muted-foreground">Voorbeeld — er is nog niets opgeslagen.</p>
        {preview.warnings.map(w => <Alert key={w}><AlertDescription>{w}</AlertDescription></Alert>)}
        <div className="grid gap-4 sm:grid-cols-2">
          {preview.groups.map(g => <div key={g.type} className="rounded-lg border p-3 space-y-2">
            <h3 className="font-semibold">PO{g.type === 'top' ? 1 : 2} · {g.teams.length} ploegen</h3>
            {g.teams.map(t => <p key={t.team_id} className="text-sm">{t.position}. {t.team_name}</p>)}
          </div>)}
        </div>
        <SectionCollapsibleCard title="Voorkeuren per ploeg" defaultOpen>
          <div className="space-y-3">{preview.preferences.map(p => <div key={p.team_id} className="text-sm">
            <p className="font-medium break-words">{p.team_name}</p>
            <p className="text-muted-foreground">{!p.hasPreferences ? 'Geen voorkeur opgegeven.' : <>
              {p.preferredDays > 0 && `${p.matchedDays} van ${p.matches} wedstrijden op voorkeursdag. `}
              {p.matchedAll} van {p.matches} wedstrijden voldoen aan alle opgegeven voorkeuren.
            </>}</p>
          </div>)}</div>
        </SectionCollapsibleCard>
        {preview.groups.map(g => {
          const days = [...new Set(preview.matches.filter(m => m.playoff_type === g.type).map(m => m.speeldag))];
          return <SectionCollapsibleCard key={g.type} title={`Planning PO${g.type === 'top' ? 1 : 2}`} defaultOpen>
            <div className="space-y-5">{days.map(day => <div key={day} className="space-y-2">
              <h4 className="font-medium text-sm">{day}</h4>
              {preview.matches.filter(m => m.playoff_type === g.type && m.speeldag === day).map(m =>
                <div key={m.match_id} className="border-b pb-2 text-sm">
                  <p className="font-medium break-words">{m.home_team_name} – {m.away_team_name}</p>
                  <p className="text-muted-foreground">{new Date(m.match_date).toLocaleDateString('nl-BE', {timeZone:'UTC', weekday:'short', day:'numeric', month:'short'})} · {new Date(m.match_date).toLocaleTimeString('nl-BE', {timeZone:'UTC', hour:'2-digit', minute:'2-digit'})} · {m.location}</p>
                </div>)}
              {preview.byes.filter(b => b.type === g.type && b.speeldag === day).map(b =>
                <p key={b.team_name} className="text-sm text-muted-foreground">Vrij: {b.team_name}</p>)}
            </div>)}</div>
          </SectionCollapsibleCard>;
        })}
        <Button className="btn btn--primary btn--block" disabled={busy} onClick={onConfirm}>Bevestigen en invullen</Button>
      </>}
    </CardContent>
  </Card>;
}
