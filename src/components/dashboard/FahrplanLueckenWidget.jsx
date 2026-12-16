import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { isAdmin } from '@/lib/roles';
import { Clock, ChevronRight } from 'lucide-react';

/**
 * Dashboard-Hinweis für den Vorstand: Ausfahrten ohne Abfahrts- oder
 * Rückfahrtszeit (Vorgabe Pierre 14.12.2026).
 *
 * Diese Zeiten trägt der Vorstand ein, nicht das System. Ohne sie ist der
 * Narrenfahrplan zum Mitgeben unvollständig.
 */
function datumKurz(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}` : '';
}

export default function FahrplanLueckenWidget() {
  const { user } = useAuth();
  const [offen, setOffen] = useState([]);

  useEffect(() => {
    if (!isAdmin(user)) return;
    let abbruch = false;
    (async () => {
      try {
        const alle = await base44.entities.Ausfahrt.list('datum', 200).catch(() => []);
        const heute = new Date().toISOString().split('T')[0];
        // Ohne Bus gibt es keine Abfahrt und keine Rueckfahrt (Regel Pierre 16.12.),
        // deshalb zaehlen nur Ausfahrten, bei denen ein Bus gebraucht wird.
        const luecken = (alle || []).filter(
          (a) =>
            a?.datum &&
            a.datum >= heute &&
            a.status !== 'Abgesagt' &&
            a.bus_benoetigt !== false &&
            (!a.abfahrt_zeit || !a.rueckfahrt_zeit)
        );
        if (!abbruch) setOffen(luecken);
      } catch (e) {
        console.error('Fahrplan-Lücken:', e);
      }
    })();
    return () => { abbruch = true; };
  }, [user]);

  if (!isAdmin(user) || offen.length === 0) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-4 mb-3">
      <div className="flex items-center gap-2 mb-2">
        <Clock size={16} className="text-primary shrink-0" />
        <h3 className="font-oswald uppercase tracking-wide text-white text-sm">Fahrplan: Zeiten fehlen</h3>
        <span className="ml-auto text-[11px] font-semibold text-primary shrink-0">{offen.length}</span>
      </div>
      <div className="space-y-1">
        {offen.slice(0, 4).map((a) => (
          <Link
            key={a.id}
            to={`/ausfahrten/${a.id}`}
            className="flex items-center gap-2 text-xs text-foreground hover:text-primary"
          >
            <span className="text-muted-foreground w-16 shrink-0">{datumKurz(a.datum)}</span>
            <span className="truncate flex-1">{a.titel}</span>
            <span className="text-[10px] text-muted-foreground shrink-0">
              {!a.abfahrt_zeit && !a.rueckfahrt_zeit ? 'Abfahrt + Rückfahrt' : !a.abfahrt_zeit ? 'Abfahrt' : 'Rückfahrt'}
            </span>
            <ChevronRight size={12} className="text-muted-foreground shrink-0" />
          </Link>
        ))}
      </div>
      {offen.length > 4 && (
        <Link to="/ausfahrten" className="mt-2 inline-block text-[11px] text-primary font-medium">
          Alle {offen.length} anzeigen
        </Link>
      )}
    </div>
  );
}
