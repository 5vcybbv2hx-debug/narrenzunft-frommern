import { useState, useEffect, useRef } from 'react';
import { base44 } from '@/api/base44Client';
import { Link } from 'react-router-dom';
import { Search, Loader2, Users, Shirt, Briefcase, AlertCircle } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { isAdmin } from '@/lib/roles';
import { fmtDatum } from '@/lib/datum';
import { startFlow } from '@/lib/frictionLog';

export default function SecureSearch({ initialQuery = '' }) {
  const { user } = useAuth();
  const admin = isAdmin(user);
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState({ mitglieder: [], haes: [], dienste: [] });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(null);

  // Reibungs-Log: Suche ab 2 Zeichen, Abschluss beim Öffnen eines Treffers
  const flowRef = useRef(null);
  useEffect(() => () => { flowRef.current?.abandon(); flowRef.current = null; }, []);
  const flowBeenden = () => {
    if (!flowRef.current) return;
    flowRef.current.click();
    flowRef.current.finish('done');
    flowRef.current = null;
  };

  useEffect(() => {
    if (query.length < 2) {
      setResults({ mitglieder: [], haes: [], dienste: [] });
      setOpen(false);
      return;
    }

    const timer = setTimeout(() => search(), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const search = async () => {
    setLoading(true);
    setError(null);
    try {
      const [m, h, d] = await Promise.all([
        base44.functions.invoke('searchMitgliedSicher', { query }),
        base44.functions.invoke('searchHaesSicher', { query }),
        base44.functions.invoke('searchArbeitsdiensteSicher', { query }),
      ]);
      setResults({
        mitglieder: m.data?.results || [],
        haes: h.data?.results || [],
        dienste: d.data?.results || [],
      });
      setOpen(true);
    } catch (err) {
      setError('Suche fehlgeschlagen');
      flowRef.current?.error('search');
      flowRef.current = null;
      console.error(err);
    }
    setLoading(false);
  };

  const total = results.mitglieder.length + results.haes.length + results.dienste.length;

  return (
    <div className="relative">
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        {loading && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground animate-spin" />}
        <input
          type="text"
          placeholder="Suche (min. 2 Zeichen)..."
          value={query}
          onChange={e => {
            const wert = e.target.value;
            if (wert.trim().length >= 2 && !flowRef.current) flowRef.current = startFlow('mitgliedssuche');
            setQuery(wert);
          }}
          onFocus={() => total > 0 && setOpen(true)}
          className="w-full pl-8 pr-8 py-2.5 min-h-[44px] rounded-lg bg-secondary border border-border text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
        />
      </div>

      {open && (
        <div className="absolute z-50 left-0 right-0 top-full mt-1 bg-card border border-border rounded-xl shadow-xl max-h-96 overflow-y-auto">
          {error && (
            <div className="flex items-center gap-2 p-3 text-sm text-red-400">
              <AlertCircle size={14} />
              {error}
            </div>
          )}

          {total === 0 && !loading && query.length >= 2 && (
            <p className="text-sm text-muted-foreground text-center py-8">Keine Ergebnisse gefunden</p>
          )}

          {/* Mitglieder */}
          {results.mitglieder.length > 0 && (
            <>
              <div className="px-3 py-2 text-xs font-semibold text-muted-foreground uppercase bg-secondary/30 border-b border-border flex items-center gap-2">
                <Users size={12} /> Mitglieder ({results.mitglieder.length})
              </div>
              {results.mitglieder.map(m => (
                <Link
                  key={m.id}
                  to={`/mitglieder/${m.id}`}
                  onClick={() => { flowBeenden(); setOpen(false); }}
                  className="flex items-center gap-3 px-3 py-3 min-h-[44px] hover:bg-secondary active:bg-secondary transition-colors text-left border-b border-border last:border-0"
                >
                  <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold text-xs shrink-0">
                    {m.vorname?.[0]}{m.nachname?.[0]}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">{m.vorname} {m.nachname}</p>
                    <p className="text-xs text-muted-foreground">{m.mitgliedsstatus}</p>
                  </div>
                </Link>
              ))}
            </>
          )}

          {/* Häs — nur für Vorstand & Admin sichtbar */}
          {admin && results.haes.length > 0 && (
            <>
              <div className="px-3 py-2 text-xs font-semibold text-muted-foreground uppercase bg-secondary/30 border-b border-border flex items-center gap-2">
                <Shirt size={12} /> Häs ({results.haes.length})
              </div>
              {results.haes.map(h => (
                <Link
                  key={h.id}
                  to={`/haes/${h.id}`}
                  onClick={() => { flowBeenden(); setOpen(false); }}
                  className="flex items-center gap-3 px-3 py-3 min-h-[44px] hover:bg-secondary active:bg-secondary transition-colors text-left border-b border-border last:border-0"
                >
                  <div className="w-8 h-8 rounded-full bg-accent/20 flex items-center justify-center text-accent font-bold text-xs shrink-0">
                    #{h.haesnummer[0]}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">#{h.haesnummer}</p>
                    {h.bezeichnung && <p className="text-xs text-muted-foreground truncate">{h.bezeichnung}</p>}
                  </div>
                </Link>
              ))}
            </>
          )}

          {/* Arbeitsdienste */}
          {results.dienste.length > 0 && (
            <>
              <div className="px-3 py-2 text-xs font-semibold text-muted-foreground uppercase bg-secondary/30 border-b border-border flex items-center gap-2">
                <Briefcase size={12} /> Arbeitsdienste ({results.dienste.length})
              </div>
              {results.dienste.map(d => (
                <Link
                  key={d.id}
                  to="/arbeitsdienste"
                  onClick={() => { flowBeenden(); setOpen(false); }}
                  className="flex items-center gap-3 px-3 py-3 min-h-[44px] hover:bg-secondary active:bg-secondary transition-colors text-left border-b border-border last:border-0"
                >
                  <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400 font-bold text-xs shrink-0">
                    📋
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">{d.titel}</p>
                    <p className="text-xs text-muted-foreground">{fmtDatum(d.datum)}</p>
                  </div>
                </Link>
              ))}
            </>
          )}
        </div>
      )}

      {open && <div onClick={() => setOpen(false)} className="fixed inset-0 z-40" />}
    </div>
  );
}