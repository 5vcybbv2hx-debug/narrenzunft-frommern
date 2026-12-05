import { useEffect, useMemo, useState } from 'react';
import { base44 } from '@/api/base44Client';
import {
  Activity, AlertTriangle, CheckCircle2, Clock, MousePointerClick, RefreshCw, XCircle,
} from 'lucide-react';

const ZEITRAEUME = [
  { tage: 7, label: '7 Tage' },
  { tage: 30, label: '30 Tage' },
];

const FLOW_LABEL = {
  mitgliedssuche: 'Mitglieder- und Häs-Suche',
  'mitglied-bearbeiten': 'Mitglied bearbeiten',
  'termin-anlegen': 'Termin anlegen',
  'termin-bearbeiten': 'Termin bearbeiten',
  'nachricht-senden': 'Nachricht senden',
  'arbeitsdienst-antwort': 'Arbeitsdienst-Antwort',
};

const FEHLER_LABEL = {
  validation: 'Eingabe ungültig',
  auth: 'Anmeldung',
  timeout: 'Zeitüberschreitung',
  search: 'Suche',
  save: 'Speichern',
  unknown: 'Unbekannt',
};

const name = (map, key) => map[key] || key;

function median(werte) {
  if (!werte.length) return 0;
  const s = [...werte].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

const dauerText = (ms) => (ms >= 1000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms)} ms`);

function Kennzahl({ icon: Icon, titel, wert, warnung }) {
  return (
    <div className="rounded-lg bg-secondary/50 border border-border px-2.5 py-2">
      <div className="flex items-center gap-1 text-[10px] text-muted-foreground mb-0.5">
        <Icon size={11} /> {titel}
      </div>
      <p className={`text-sm font-semibold tabular-nums ${warnung ? 'text-yellow-400' : 'text-foreground'}`}>{wert}</p>
    </div>
  );
}

export default function Reibung() {
  const [tage, setTage] = useState(7);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fehler, setFehler] = useState(null);
  const [neuLaden, setNeuLaden] = useState(0);

  useEffect(() => {
    let aktiv = true;
    setLoading(true);
    setFehler(null);
    const ab = new Date(Date.now() - tage * 24 * 60 * 60 * 1000).toISOString();
    base44.entities.FrictionEvent
      .filter({ created_date: { $gte: ab } }, { sort: '-created_date', limit: 5000 })
      .then((res) => {
        if (!aktiv) return;
        setEvents(res?.items || []);
      })
      .catch((e) => {
        console.error('Reibungs-Log laden:', e);
        if (aktiv) setFehler('Die Daten konnten nicht geladen werden.');
      })
      .finally(() => { if (aktiv) setLoading(false); });
    return () => { aktiv = false; };
  }, [tage, neuLaden]);

  const flows = useMemo(() => {
    const map = new Map();
    for (const e of events) {
      if (!e.flow) continue;
      if (!map.has(e.flow)) {
        map.set(e.flow, { flow: e.flow, total: 0, done: 0, abandoned: 0, error: 0, clicks: 0, dauern: [], fehler: {} });
      }
      const f = map.get(e.flow);
      f.total += 1;
      f.clicks += Number(e.clicks) || 0;
      if (Number.isFinite(Number(e.duration_ms))) f.dauern.push(Number(e.duration_ms));
      if (e.outcome === 'done') f.done += 1;
      else if (e.outcome === 'abandoned') f.abandoned += 1;
      else if (e.outcome === 'error') {
        f.error += 1;
        const k = e.error_kind || 'unknown';
        f.fehler[k] = (f.fehler[k] || 0) + 1;
      }
    }

    return [...map.values()]
      .map((f) => {
        const quote = f.total ? Math.round((f.done / f.total) * 100) : 0;
        const abbruch = f.total ? Math.round((f.abandoned / f.total) * 100) : 0;
        const fehlerQuote = f.total ? Math.round((f.error / f.total) * 100) : 0;
        const klicks = f.total ? f.clicks / f.total : 0;
        const med = median(f.dauern);
        // Handlungsbedarf: Abbrüche und Fehler wiegen am schwersten,
        // danach überdurchschnittlich viele Klicks und lange Dauer.
        const score = abbruch + fehlerQuote * 1.5 + Math.max(0, klicks - 3) * 6 + Math.min(60, med / 1000 / 2);
        return { ...f, quote, abbruch, fehlerQuote, klicks, med, score };
      })
      .sort((a, b) => b.score - a.score);
  }, [events]);

  const reibungspunkte = useMemo(() => {
    const texte = [];
    for (const f of flows) {
      if (texte.length >= 10) break;
      if (f.total < 3) continue;
      const teile = [];
      if (f.abbruch >= 20) teile.push(`${f.abbruch} % der Versuche werden abgebrochen`);
      if (f.error > 0) {
        const top = Object.entries(f.fehler).sort((a, b) => b[1] - a[1])[0];
        teile.push(`${f.error} Fehler (meist ${name(FEHLER_LABEL, top[0])})`);
      }
      if (f.klicks > 4) teile.push(`Ø ${f.klicks.toFixed(1)} Klicks`);
      if (f.med > 45000) teile.push(`Median ${dauerText(f.med)}`);
      if (teile.length) texte.push(`${name(FLOW_LABEL, f.flow)}: ${teile.join(', ')}.`);
    }
    return texte;
  }, [flows]);

  return (
    <div className="px-4 lg:px-6 py-6 max-w-3xl mx-auto">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-oswald font-semibold uppercase tracking-wide text-foreground">Reibung</h1>
          <p className="text-sm text-muted-foreground">Wo Abläufe klemmen – ohne Personenbezug.</p>
        </div>
        <button onClick={() => setNeuLaden((n) => n + 1)} title="Aktualisieren"
          className="p-2.5 rounded-lg bg-secondary text-muted-foreground hover:text-foreground transition-colors">
          <RefreshCw size={16} />
        </button>
      </div>

      <div className="flex gap-2 mb-5">
        {ZEITRAEUME.map((z) => (
          <button key={z.tage} onClick={() => setTage(z.tage)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              tage === z.tage ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground hover:text-foreground'
            }`}>
            {z.label}
          </button>
        ))}
      </div>

      {loading && (
        <div className="flex flex-col items-center justify-center py-16">
          <div className="w-9 h-9 border-[3px] border-border border-t-primary rounded-full animate-spin mb-3" />
          <p className="text-sm text-muted-foreground">Wird ausgewertet…</p>
        </div>
      )}

      {!loading && fehler && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-red-900/20 border border-red-700/40 text-sm text-red-400">
          <AlertTriangle size={15} /> {fehler}
        </div>
      )}

      {!loading && !fehler && flows.length === 0 && (
        <div className="bg-card border border-border rounded-xl p-8 text-center">
          <Activity size={28} className="text-muted-foreground mx-auto mb-3" />
          <p className="text-sm text-foreground font-medium mb-1">Noch keine Daten</p>
          <p className="text-sm text-muted-foreground">
            Sobald Abläufe benutzt werden, erscheint hier die Auswertung.
          </p>
        </div>
      )}

      {!loading && !fehler && flows.length > 0 && (
        <>
          <div className="space-y-3 mb-6">
            {flows.map((f) => (
              <div key={f.flow} className="bg-card border border-border rounded-xl p-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <p className="font-semibold text-foreground text-sm">{name(FLOW_LABEL, f.flow)}</p>
                  <span className="text-[11px] text-muted-foreground tabular-nums">{f.total} Vorgänge</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Kennzahl icon={CheckCircle2} titel="Abschluss" wert={`${f.quote} %`} warnung={f.quote < 60} />
                  <Kennzahl icon={Clock} titel="Median-Dauer" wert={dauerText(f.med)} warnung={f.med > 45000} />
                  <Kennzahl icon={MousePointerClick} titel="Ø Klicks" wert={f.klicks.toFixed(1)} warnung={f.klicks > 4} />
                  <Kennzahl icon={XCircle} titel="Abbrüche" wert={String(f.abandoned)} warnung={f.abbruch >= 20} />
                </div>
                {f.error > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {Object.entries(f.fehler)
                      .sort((a, b) => b[1] - a[1])
                      .map(([kind, anzahl]) => (
                        <span key={kind} className="text-[11px] px-2 py-0.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/25">
                          {name(FEHLER_LABEL, kind)}: {anzahl}
                        </span>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="bg-card border border-border rounded-xl p-4">
            <h2 className="font-oswald uppercase tracking-wide text-foreground text-sm mb-3">Top 10 Reibungspunkte</h2>
            {reibungspunkte.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Keine Auffälligkeiten – Abschlussquoten, Klickzahlen und Dauer sind im grünen Bereich.
              </p>
            ) : (
              <ol className="space-y-2 list-decimal list-inside">
                {reibungspunkte.map((text, i) => (
                  <li key={i} className="text-sm text-foreground leading-snug">{text}</li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}

      <p className="text-[11px] text-muted-foreground mt-5">
        Es werden nur Ablauf, Rolle, Dauer, Klicks und Ergebnis gespeichert. Einträge werden nach 30 Tagen automatisch gelöscht.
      </p>
    </div>
  );
}