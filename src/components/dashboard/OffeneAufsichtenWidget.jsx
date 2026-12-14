import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { AlertTriangle, ChevronRight } from 'lucide-react';

/**
 * Dashboard-Karte "Aufsicht fehlt" (Vorgabe Pierre 14.12.2026).
 *
 * Die Eltern-Karte zeigt nur vorhandene Erziehungsaufträge und verschwindet,
 * wenn es keinen gibt. Genau dann braucht man aber den Weg zu den offenen
 * Aufsichten: Eltern sollen auf dem Dashboard sehen, dass für ihr Kind bei
 * einer Ausfahrt noch niemand die Aufsicht hat, und dort direkt hinspringen.
 */
function datumKurz(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}` : '';
}

export default function OffeneAufsichtenWidget() {
  const [daten, setDaten] = useState(null);

  useEffect(() => {
    let abbruch = false;
    base44.functions.invoke('getOffeneAufsichtenSicher', {})
      .then((res) => {
        if (abbruch) return;
        const body = res?.data || res;
        if (body && !body.error) setDaten(body);
      })
      .catch(() => {});
    return () => { abbruch = true; };
  }, []);

  if (!daten?.mein || !daten?.anzahl) return null;

  const erste = (daten.gruppen || [])[0];

  return (
    <Link
      to="/offene-aufsichten"
      className="block rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 mb-3 hover:bg-amber-500/10 transition-colors"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle size={16} className="text-amber-400 shrink-0" />
        <h3 className="font-oswald uppercase tracking-wide text-white text-sm">Aufsicht fehlt</h3>
        <span className="ml-auto text-[11px] font-semibold text-amber-400 shrink-0">
          {daten.anzahl} {daten.anzahl === 1 ? 'Fall' : 'Fälle'}
        </span>
        <ChevronRight size={14} className="text-amber-400 shrink-0" />
      </div>
      <p className="text-xs text-muted-foreground mt-1.5">
        {erste
          ? `${erste.kinder.map((k) => k.name).join(', ')} – ${erste.ausfahrt.titel} am ${datumKurz(erste.ausfahrt.datum)}`
          : 'Für dein Kind fehlt bei einer Ausfahrt die Aufsicht.'}
        {(daten.gruppen || []).length > 1 ? ` und ${daten.gruppen.length - 1} weitere Ausfahrten` : ''}
      </p>
      <p className="text-[11px] text-amber-400 font-medium mt-1">Jetzt erledigen</p>
    </Link>
  );
}
