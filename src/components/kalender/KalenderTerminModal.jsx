import { erstelleNachbesprechungsTops } from '@/lib/nachbereitung';
import DateSelect from '../ui/DateSelect';
import TimeSelect from '../ui/TimeSelect';
import { useState, useEffect, useRef } from 'react';
import { base44 } from '@/api/base44Client';
import { X, Save, Trash2 } from 'lucide-react';
import MobileSelect from '@/components/MobileSelect';
import toast from 'react-hot-toast';
import { confirmDialog } from '@/components/ui/ConfirmProvider';
import BottomModal from '@/components/ui/BottomModal';
import { startFlow } from '@/lib/frictionLog';

const TERMINARTEN = ['Umzug','Abendveranstaltung','Arbeitsdienst','Ausschusssitzung','Vorstandssitzung','Jugendtermin','Training','Gruppen-Termin','Intern','Sonstiges'];
const SICHTBARKEITEN = [
  { value: 'alle', label: 'Alle Mitglieder' },
  { value: 'admin', label: 'Nur Admin/Vorstand' },
  { value: 'ausschuss', label: 'Nur Ausschuss' },
  { value: 'verantwortliche', label: 'Nur Verantwortliche' },
  { value: 'haesgruppe', label: 'Nur bestimmte Häsgruppe' },
  { value: 'eingeladen', label: 'Nur Eingeladene' },
];

export default function KalenderTerminModal({ termin, onClose, onSaved }) {
  const isNew = !termin;
  const [form, setForm] = useState({
    titel: '', beschreibung: '', datum: '', startzeit: '', endzeit: '',
    ort: '', terminart: 'Intern', sichtbarkeit: 'alle',
    abonnierbar: true, anmeldbar: false, anmeldeschluss: '', max_teilnehmer: '',
    status: 'Geplant',
    u18_begleitung_erforderlich: false,
    ...termin,
  });
  const [saving, setSaving] = useState(false);
  const [haesgruppen, setHaesgruppen] = useState([]);

  useEffect(() => {
    base44.entities.Haesgruppe.list('name', 100).then(setHaesgruppen).catch((e) => { console.error('Load error:', e); });
  }, []);

  // Reibungs-Log: Ablauf Termin anlegen/bearbeiten, Abbruch beim Schließen ohne Speichern
  const flowRef = useRef(null);
  useEffect(() => {
    flowRef.current = startFlow(isNew ? 'termin-anlegen' : 'termin-bearbeiten');
    return () => { flowRef.current?.abandon(); flowRef.current = null; };
  }, [isNew]);

  const set = (field, value) => setForm(p => ({ ...p, [field]: value }));

  const handleSave = async () => {
    if (!form.titel || !form.datum) return;
    flowRef.current?.click();
    setSaving(true);
    try {
      // Zahlenfelder vor dem Speichern säubern: Ein leerer String im Zahlenfeld
      // (z. B. "max. Teilnehmer") wird vom Schema abgelehnt und ließ das Speichern
      // bisher still scheitern. Leer = Feld weglassen.
      const payload = { ...form };
      ['max_teilnehmer'].forEach((feld) => {
        const v = payload[feld];
        if (v === '' || v === null || v === undefined) delete payload[feld];
        else if (typeof v === 'string') payload[feld] = Number(v.replace(',', '.'));
      });
      if (isNew) {
        const neuTermin = await base44.entities.KalenderTermin.create(payload);
        // Push: Ausschuss-Termin (Hintergrund, nie blockierend)
        if (['Ausschusssitzung', 'Vorstandssitzung'].includes(form.terminart)) {
          base44.functions.invoke('sendNotification', {
            aktion: 'senden', empfaenger: 'ausschuss',
            titel: 'Ausschuss-Termin',
            nachricht: `${form.titel} am ${form.datum}${form.startzeit ? ', ' + form.startzeit + ' Uhr' : ''}${form.ort ? ', ' + form.ort : ''}`,
            route: '/kalender',
          }).catch(e => console.warn('Termin-Push übersprungen:', e));
        }
        // Auto-TOP: Nachbesprechungen fälliger Veranstaltungen bei Ausschusssitzungen
        if (form.terminart === 'Ausschusssitzung') {
          const n = await erstelleNachbesprechungsTops(neuTermin.id, form.datum);
          if (n) toast.success(`${n} Nachbesprechungs-TOP${n > 1 ? 's' : ''} automatisch hinzugefügt`);
        }
      } else {
        await base44.entities.KalenderTermin.update(termin.id, payload);
        // Push: Termin geändert (nur Ausschusssitzungen, Hintergrund)
        if (['Ausschusssitzung', 'Vorstandssitzung'].includes(form.terminart)) {
          base44.functions.invoke('sendNotification', {
            aktion: 'senden', empfaenger: 'ausschuss',
            titel: 'Ausschuss-Termin geändert',
            nachricht: `${form.titel} am ${form.datum}${form.startzeit ? ', ' + form.startzeit + ' Uhr' : ''}${form.ort ? ', ' + form.ort : ''}`,
            route: '/kalender',
          }).catch(e => console.warn('Termin-Push übersprungen:', e));
        }
      }
      flowRef.current?.finish('done');
      flowRef.current = null;
      onSaved();
    } catch (e) {
      flowRef.current?.error('save');
      flowRef.current = null;
      console.error('Termin speichern:', e);
      const grund = e?.response?.data?.message || e?.response?.data?.detail || e?.message || 'Unbekannter Fehler';
      toast.error('Termin konnte nicht gespeichert werden: ' + String(grund).slice(0, 160));
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!(await confirmDialog('Termin wirklich löschen?'))) return;
    await base44.entities.KalenderTermin.delete(termin.id);
    onSaved();
  };

  return (
    <BottomModal onClose={onClose} cardClass="bg-card border border-border rounded-2xl p-4 sm:p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-5">
          <h3 className="font-bold text-foreground text-lg">{isNew ? 'Neuer Termin' : 'Termin bearbeiten'}</h3>
          <button onClick={onClose} className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3">
          <input
            type="text" placeholder="Titel *" value={form.titel}
            onChange={e => set('titel', e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary"
          />

          {/* Terminart */}
          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1.5">Terminart</label>
            <div className="flex flex-wrap gap-1.5">
              {TERMINARTEN.map(art => (
                <button key={art} type="button" onClick={() => {
                  set('terminart', art);
                  // Trainings sind Gruppen-Termine mit Anmeldung: sinnvolle Defaults
                  if (art === 'Training' && !form.haesgruppe_id) { set('sichtbarkeit', 'haesgruppe'); set('anmeldbar', true); }
                }}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${form.terminart === art ? 'bg-primary text-white border-primary' : 'bg-secondary text-muted-foreground border-border hover:border-primary/40'}`}>
                  {art}
                </button>
              ))}
            </div>
          </div>

          {/* Datum & Zeiten */}
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-3 sm:col-span-1">
              <label className="text-xs text-muted-foreground block mb-1">Datum *</label>
              <DateSelect name="datum" value={form.datum} onChange={e => set('datum', e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Startzeit</label>
              <TimeSelect name="startzeit" value={form.startzeit} onChange={e => set('startzeit', e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Endzeit</label>
              <TimeSelect name="endzeit" value={form.endzeit} onChange={e => set('endzeit', e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary" />
            </div>
          </div>

          <input type="text" placeholder="Ort" value={form.ort} onChange={e => set('ort', e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary" />

          <textarea placeholder="Beschreibung" value={form.beschreibung} onChange={e => set('beschreibung', e.target.value)}
            rows={2} className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary resize-none" />

          {/* Sichtbarkeit */}
          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">Sichtbarkeit</label>
            <MobileSelect
              value={form.sichtbarkeit}
              onChange={v => set('sichtbarkeit', v)}
              options={SICHTBARKEITEN}
            />
          </div>

          {form.sichtbarkeit === 'haesgruppe' && (
            <div>
              <label className="text-xs text-muted-foreground font-medium block mb-1">Häsgruppe</label>
              <MobileSelect
                value={form.haesgruppe_id || ''}
                onChange={v => set('haesgruppe_id', v)}
                options={[{ label: 'Bitte wählen...', value: '' }, ...haesgruppen.map(g => ({ label: g.name, value: g.id }))]}
              />
            </div>
          )}

          {/* Status */}
          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">Status</label>
            <div className="flex gap-2">
              {['Geplant','Aktiv','Abgeschlossen','Abgesagt'].map(s => (
                <button key={s} type="button" onClick={() => set('status', s)}
                  className={`flex-1 py-2 rounded-lg text-xs font-medium border transition-all ${form.status === s ? 'bg-primary/20 text-primary border-primary/40' : 'bg-secondary text-muted-foreground border-border'}`}>
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Optionen */}
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 cursor-pointer text-sm text-foreground">
              <input type="checkbox" checked={form.abonnierbar} onChange={e => set('abonnierbar', e.target.checked)} className="rounded" />
              Abonnierbar (ICS)
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-sm text-foreground">
              <input type="checkbox" checked={form.anmeldbar} onChange={e => set('anmeldbar', e.target.checked)} className="rounded" />
              Anmeldung möglich
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-sm text-foreground">
              <input type="checkbox" checked={!!form.u18_begleitung_erforderlich} onChange={e => set('u18_begleitung_erforderlich', e.target.checked)} className="rounded" />
              U18-Begleitung erforderlich
            </label>
          </div>

          {form.anmeldbar && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Anmeldeschluss</label>
                <DateSelect name="anmeldeschluss" value={form.anmeldeschluss || ''} onChange={e => set('anmeldeschluss', e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Max. Teilnehmer</label>
                <input type="number" min="0" value={form.max_teilnehmer || ''} onChange={e => set('max_teilnehmer', e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary" />
              </div>
            </div>
          )}
        </div>

        <div className="flex gap-2 mt-5">
          {!isNew && (
            <button onClick={handleDelete} className="p-2.5 rounded-lg bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors">
              <Trash2 size={16} />
            </button>
          )}
          <button onClick={onClose} className="flex-1 py-2.5 rounded-lg bg-secondary text-muted-foreground text-sm font-medium">Abbrechen</button>
          <button onClick={handleSave} disabled={saving || !form.titel || !form.datum}
            className="flex-1 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
            <Save size={14} /> {saving ? '...' : isNew ? 'Erstellen' : 'Speichern'}
          </button>
        </div>
      </BottomModal>
  );
}