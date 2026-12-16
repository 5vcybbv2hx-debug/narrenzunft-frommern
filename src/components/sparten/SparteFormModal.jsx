import { useState, useEffect, useRef } from 'react';
import { base44 } from '@/api/base44Client';
import { X, Save, Shield, ExternalLink, Search } from 'lucide-react';
import { syncVerantwortliche } from '@/lib/spartenSync';
import { Link } from 'react-router-dom';
import BottomModal from '@/components/ui/BottomModal';

const TYPEN = ['Häsgruppe', 'Tanzgruppe', 'Musikgruppe', 'Sonstige'];
const FARBEN = ['#f97316', '#3b82f6', '#10b981', '#8b5cf6', '#ec4899', '#f59e0b', '#ef4444', '#6b7280'];

function VerantwortlicherSuche({ mitglieder, selectedId, onChange, onClose }) {
  const [suche, setSuche] = useState('');
  const [offen, setOffen] = useState(false);
  const containerRef = useRef(null);

  const ausgewaehlt = mitglieder.find(m => m.id === selectedId);

  useEffect(() => {
    const handler = (e) => { if (containerRef.current && !containerRef.current.contains(e.target)) setOffen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const gefiltert = mitglieder.filter(m =>
    `${m.vorname} ${m.nachname}`.toLowerCase().includes(suche.toLowerCase())
  ).slice(0, 8);

  const handleSelect = (m) => {
    onChange(m ? m.id : '');
    setSuche('');
    setOffen(false);
  };

  return (
    <div>
      <label className="text-xs text-muted-foreground font-medium block mb-1">Verantwortlicher (Spartenleiter)</label>
      <div ref={containerRef} className="relative">
        {ausgewaehlt && !offen ? (
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-secondary border border-border">
            <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold text-[10px] shrink-0">
              {ausgewaehlt.vorname?.[0]}{ausgewaehlt.nachname?.[0]}
            </div>
            <span className="flex-1 text-sm text-foreground">{ausgewaehlt.vorname} {ausgewaehlt.nachname}</span>
            <button
              type="button"
              onClick={() => { onChange(''); setSuche(''); }}
              className="p-0.5 text-muted-foreground hover:text-destructive transition-colors"
            >
              <X size={13} />
            </button>
            <button
              type="button"
              onClick={() => { setOffen(true); setSuche(''); }}
              className="text-xs text-primary hover:underline"
            >
              Ändern
            </button>
          </div>
        ) : (
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder="Mitglied suchen..."
              value={suche}
              autoFocus={offen}
              onChange={e => { setSuche(e.target.value); setOffen(true); }}
              onFocus={(e) => {
                setOffen(true);
                // Mobil schiebt die Tastatur die Trefferliste aus dem Bild: Feld nach oben holen
                const el = e.target;
                setTimeout(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }), 250);
              }}
              className="w-full pl-8 pr-3 py-2.5 min-h-[44px] rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
            />
          </div>
        )}

        {offen && (
          <div className="absolute z-30 left-0 right-0 top-full mt-1 bg-card border border-border rounded-xl shadow-xl overflow-y-auto max-h-[38vh]">
            {gefiltert.map(m => (
              <button
                key={m.id}
                type="button"
                onClick={() => handleSelect(m)}
                className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-secondary transition-colors text-left border-b border-border last:border-0"
              >
                <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold text-xs shrink-0">
                  {m.vorname?.[0]}{m.nachname?.[0]}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-foreground font-medium">{m.vorname} {m.nachname}</p>
                  <p className="text-xs text-muted-foreground">{m.mitgliedsstatus}</p>
                </div>
              </button>
            ))}
            {gefiltert.length === 0 && (
              <p className="px-3 py-3 text-xs text-muted-foreground">Keine Ergebnisse</p>
            )}
            <button
              type="button"
              onClick={() => handleSelect(null)}
              className="w-full px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-secondary transition-colors border-t border-border"
            >
              – kein Verantwortlicher –
            </button>
          </div>
        )}
      </div>

      {selectedId && (
        <div className="mt-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/10 border border-primary/20 text-xs text-primary">
          <Shield size={12} />
          <span>Berechtigungen für diese Person über</span>
          <Link to="/berechtigungen" onClick={onClose} className="underline font-semibold flex items-center gap-1 hover:text-primary/80">
            Berechtigungen <ExternalLink size={10} />
          </Link>
          <span>verwalten</span>
        </div>
      )}
    </div>
  );
}

export default function SparteFormModal({ gruppe, onClose, onSaved }) {
  const isNew = !gruppe;
  const [form, setForm] = useState({
    name: gruppe?.name || '',
    beschreibung: gruppe?.beschreibung || '',
    typ: gruppe?.typ || 'Häsgruppe',
    farbe: gruppe?.farbe || '#f97316',
    aktiv: gruppe?.aktiv !== false,
    verantwortlicher_id: gruppe?.verantwortlicher_id || '',
    verantwortliche_ids: gruppe?.verantwortliche_ids || (gruppe?.verantwortlicher_id ? [gruppe.verantwortlicher_id] : []),
    verantwortliche_trainer_ids: gruppe?.verantwortliche_trainer_ids || [],
  });
  const [saving, setSaving] = useState(false);
  const [mitglieder, setMitglieder] = useState([]);

  useEffect(() => {
    base44.entities.Mitglied.list('nachname', 500).then(m => setMitglieder(m.filter(x => !x.archiviert)));
  }, []);

  const handleSave = async () => {
    if (!form.name) return;
    setSaving(true);
    const saveData = {
      ...form,
      verantwortlicher_id: form.verantwortliche_ids[0] || '',
      // Trainer ist nur eine Rolle innerhalb der Verantwortlichen – keine Karteileichen
      verantwortliche_trainer_ids: (form.verantwortliche_trainer_ids || []).filter(id => form.verantwortliche_ids.includes(id)),
    };
    const alteIds = gruppe?.verantwortliche_ids?.length
      ? gruppe.verantwortliche_ids
      : (gruppe?.verantwortlicher_id ? [gruppe.verantwortlicher_id] : []);
    if (isNew) {
      const created = await base44.entities.Haesgruppe.create(saveData);
      // Auch bei neuen Gruppen: Verantwortliche sofort überall synchronisieren
      if (created?.id) {
        try {
          await syncVerantwortliche({
            gruppeId: created.id,
            alteIds: [],
            neueIds: form.verantwortliche_ids,
            mitglieder,
          });
        } catch (e) {
          console.error('Verantwortliche-Sync (neue Gruppe):', e);
        }
      }
    } else {
      await base44.entities.Haesgruppe.update(gruppe.id, saveData);
      // Verantwortliche ↔ Spartenleiter-Rechte überall synchronisieren
      try {
        await syncVerantwortliche({
          gruppeId: gruppe.id,
          alteIds,
          neueIds: form.verantwortliche_ids,
          mitglieder,
        });
      } catch (e) {
        console.error('Verantwortliche-Sync:', e);
      }
    }
    setSaving(false);
    onSaved();
  };

  return (
    <BottomModal onClose={onClose} cardClass="bg-card border border-border rounded-2xl p-6 w-full max-w-md">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-foreground">{isNew ? 'Neue Gruppe' : 'Gruppe bearbeiten'}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">Typ</label>
            <div className="grid grid-cols-2 gap-2">
              {TYPEN.map(t => (
                <button key={t} type="button" onClick={() => setForm(p => ({ ...p, typ: t }))}
                  className={`py-2 rounded-lg text-sm font-medium border transition-all ${form.typ === t ? 'bg-primary/20 text-primary border-primary/40' : 'bg-secondary text-muted-foreground border-border hover:border-primary/40'}`}>
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">Name *</label>
            <input
              type="text"
              placeholder="z.B. Garde, Showtanzgruppe..."
              value={form.name}
              onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
              className="w-full px-3 py-2.5 min-h-[44px] rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">Beschreibung</label>
            <textarea
              placeholder="Kurze Beschreibung der Gruppe..."
              value={form.beschreibung}
              onChange={e => setForm(p => ({ ...p, beschreibung: e.target.value }))}
              rows={2}
              className="w-full px-3 py-2.5 min-h-[44px] rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary resize-none"
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">Farbe</label>
            <div className="flex gap-2 flex-wrap">
              {FARBEN.map(f => (
                <button key={f} type="button" onClick={() => setForm(p => ({ ...p, farbe: f }))}
                  className={`w-8 h-8 rounded-full transition-all ${form.farbe === f ? 'ring-2 ring-white ring-offset-2 ring-offset-card scale-110' : 'hover:scale-105'}`}
                  style={{ backgroundColor: f }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">Verantwortliche (Spartenleiter / Trainer)</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {form.verantwortliche_ids.map(id => {
                const m = mitglieder.find(m => m.id === id);
                if (!m) return null;
                const istTrainer = (form.verantwortliche_trainer_ids || []).includes(id);
                return (
                  <span key={id} className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/20 text-primary text-xs font-medium">
                    {m.vorname} {m.nachname}
                    <button type="button"
                      title={`${istTrainer ? 'Als Spartenleiter führen' : 'Als Trainer:in führen'} (Rechte bleiben gleich)`}
                      onClick={() => setForm(p => {
                        const trainer = p.verantwortliche_trainer_ids || [];
                        return {
                          ...p,
                          verantwortliche_trainer_ids: trainer.includes(id)
                            ? trainer.filter(x => x !== id)
                            : [...trainer, id],
                        };
                      })}
                      className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                        istTrainer
                          ? 'bg-green-500/20 border-green-500/40 text-green-300'
                          : 'bg-primary/20 border-primary/40 text-primary'
                      }`}>
                      {istTrainer ? 'Trainer' : 'Spartenleiter'}
                    </button>
                    <button type="button" onClick={() => {
                      const neu = form.verantwortliche_ids.filter(x => x !== id);
                      setForm(p => ({
                        ...p,
                        verantwortliche_ids: neu,
                        verantwortlicher_id: neu[0] || '',
                        verantwortliche_trainer_ids: (p.verantwortliche_trainer_ids || []).filter(x => x !== id),
                      }));
                    }} className="hover:text-destructive transition-colors ml-0.5"><X size={11} /></button>
                  </span>
                );
              })}
            </div>
            <VerantwortlicherSuche
              mitglieder={mitglieder.filter(m => !form.verantwortliche_ids.includes(m.id))}
              selectedId=""
              onChange={id => {
                if (!id || form.verantwortliche_ids.includes(id)) return;
                const neu = [...form.verantwortliche_ids, id];
                setForm(p => ({ ...p, verantwortliche_ids: neu, verantwortlicher_id: neu[0] || '' }));
              }}
              onClose={onClose}
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-sm text-foreground">
            <input type="checkbox" checked={form.aktiv} onChange={e => setForm(p => ({ ...p, aktiv: e.target.checked }))} className="rounded" />
            Gruppe aktiv
          </label>
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-lg bg-secondary text-muted-foreground text-sm font-medium">Abbrechen</button>
          <button onClick={handleSave} disabled={saving || !form.name}
            className="flex-1 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
            <Save size={14} /> {saving ? 'Speichern...' : 'Speichern'}
          </button>
        </div>
      </BottomModal>
  );
}