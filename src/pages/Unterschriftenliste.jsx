import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { ArrowLeft, Printer } from 'lucide-react';
import { istU18 } from '@/lib/u18Begleitung';
import { kannAusfahrtCheckin } from '@/lib/roles';

/**
 * Unterschriftenliste für den Bus (Vorgabe Pierre 21.12.2026).
 *
 * Fallback für den QR-Check-in: eine gedruckte Liste, auf der sich alle
 * eintragen. Enthalten sind ALLE aktiven Mitglieder und ALLE U18, nicht nur
 * die Angemeldeten, sortiert nach Häsnummer. Wer angemeldet ist, bekommt
 * Bus oder Privat in der Spalte Transport, alle anderen bleiben leer.
 *
 * Druck bewusst hell und schwarz auf weiß, damit die Liste am Bus lesbar ist.
 */
const AKTIV_STATUS = ['Aktiv', 'Leihäs', 'Passiv mit Häs'];

function datumKurz(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}` : '';
}

function haesNummerWert(n) {
  const ziffern = String(n ?? '').replace(/\D/g, '');
  return ziffern ? Number(ziffern) : Number.MAX_SAFE_INTEGER;
}

export default function Unterschriftenliste() {
  const { id } = useParams();
  const { user } = useAuth();
  const [ausfahrt, setAusfahrt] = useState(null);
  const [zeilen, setZeilen] = useState([]);
  const [laden, setLaden] = useState(true);
  const [meinId, setMeinId] = useState(user?._mitglied?.id || null);

  useEffect(() => {
    if (meinId || !user) return;
    let abbruch = false;
    (async () => {
      try {
        const t = await base44.entities.Mitglied.filter({ user_id: user.id });
        if (!abbruch && t?.[0]) setMeinId(t[0].id);
      } catch (e) { /* Zugriff wird unten geprüft */ }
    })();
    return () => { abbruch = true; };
  }, [user, meinId]);

  useEffect(() => {
    let abbruch = false;
    (async () => {
      try {
        const a = await base44.entities.Ausfahrt.get(id).catch(() => null);
        if (!a) { if (!abbruch) setLaden(false); return; }
        if (!abbruch) setAusfahrt(a);

        const [mitglieder, anmeldungen, haes] = await Promise.all([
          base44.entities.Mitglied.list('nachname', 1000).catch(() => []),
          base44.entities.AusfahrtAnmeldung.filter({ ausfahrt_id: id }).catch(() => []),
          base44.entities.Haes.list('haesnummer', 1000).catch(() => []),
        ]);

        // Häsnummer je Mitglied: das Häs, das die Person aktuell hat.
        const nummerVon = new Map();
        for (const h of haes || []) {
          const besitzer = h?.aktueller_besitzer_id;
          if (!besitzer || !h?.haesnummer) continue;
          const alt = nummerVon.get(besitzer);
          if (!alt || haesNummerWert(h.haesnummer) < haesNummerWert(alt)) {
            nummerVon.set(besitzer, h.haesnummer);
          }
        }

        const transportVon = new Map();
        for (const anm of anmeldungen || []) {
          if (anm.status === 'Abgemeldet' || !anm.mitglied_id) continue;
          transportVon.set(anm.mitglied_id, anm.transport === 'Bus' ? 'Bus' : 'Privat');
        }

        const rows = [];
        for (const m of mitglieder || []) {
          if (!m || m.archiviert || m.todesdatum) continue;
          if ((m.mitgliedsstatus || '') === 'Verstorben') continue;
          const istAktiv = AKTIV_STATUS.includes((m.mitgliedsstatus || '').trim());
          const istKind = m.geburtsdatum ? istU18(m.geburtsdatum, a.datum) : false;
          if (!istAktiv && !istKind) continue;
          rows.push({
            id: m.id,
            haesnummer: nummerVon.get(m.id) || '',
            name: `${m.vorname || ''} ${m.nachname || ''}`.trim(),
            nachname: m.nachname || '',
            transport: transportVon.get(m.id) || '',
            angemeldet: transportVon.has(m.id),
          });
        }

        rows.sort((x, y) => {
          const nx = haesNummerWert(x.haesnummer);
          const ny = haesNummerWert(y.haesnummer);
          if (nx !== ny) return nx - ny;
          return x.nachname.localeCompare(y.nachname, 'de');
        });

        if (!abbruch) { setZeilen(rows); setLaden(false); }
      } catch (e) {
        console.error('Unterschriftenliste:', e);
        if (!abbruch) setLaden(false);
      }
    })();
    return () => { abbruch = true; };
  }, [id]);

  const darfSehen = kannAusfahrtCheckin(user)
    || (meinId && Array.isArray(ausfahrt?.bus_verantwortliche)
      && ausfahrt.bus_verantwortliche.map(String).includes(String(meinId)));

  if (laden) {
    return <div className="p-6 text-sm text-muted-foreground">Lade Unterschriftenliste…</div>;
  }
  if (!ausfahrt) {
    return <div className="p-6 text-sm text-muted-foreground">Ausfahrt nicht gefunden.</div>;
  }
  if (!darfSehen) {
    return <div className="p-6 text-sm text-muted-foreground">Kein Zugriff auf diese Liste.</div>;
  }

  const angemeldet = zeilen.filter(z => z.angemeldet).length;

  return (
    <div className="max-w-4xl mx-auto p-4 space-y-4">
      <style>{`
        @media print {
          @page { size: A4; margin: 12mm; }
          body { background: #fff !important; }
          .unterschrift-print { position: static !important; color: #000 !important; background: #fff !important; }
          .unterschrift-print * { color: #000 !important; background: #fff !important; border-color: #999 !important; box-shadow: none !important; }
          .unterschrift-print table { border-collapse: collapse; width: 100%; font-size: 10.5pt; }
          .unterschrift-print th, .unterschrift-print td { border: 1px solid #999; padding: 3mm 2mm; text-align: left; }
          .unterschrift-print thead { display: table-header-group; }
          .unterschrift-print tr { page-break-inside: avoid; }
          .unterschrift-print .kein-druck { display: none !important; }
        }
      `}</style>

      <div className="flex items-center justify-between kein-druck">
        <Link to={`/ausfahrten/${id}`} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft size={16} /> Zurück zur Ausfahrt
        </Link>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors"
        >
          <Printer size={16} /> Drucken
        </button>
      </div>

      <div className="unterschrift-print bg-card border border-border rounded-xl p-5">
        <div className="flex items-start justify-between border-b-2 border-primary pb-3 mb-4">
          <div>
            <p className="text-[10px] tracking-[0.2em] uppercase text-primary font-semibold">Narrenzunft Frommern</p>
            <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-foreground">Unterschriftenliste</h1>
            <p className="text-sm text-muted-foreground">
              {ausfahrt.titel || 'Ausfahrt'} · {datumKurz(ausfahrt.datum)}
              {ausfahrt.abfahrt_zeit ? ` · Abfahrt ${ausfahrt.abfahrt_zeit}` : ''}
            </p>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            <p>{zeilen.length} Personen</p>
            <p>{angemeldet} angemeldet</p>
            <p>Stand {datumKurz(new Date().toISOString())}</p>
          </div>
        </div>

        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="w-10">Nr</th>
              <th className="w-20">Häs-Nr.</th>
              <th>Name</th>
              <th className="w-24">Transport</th>
              <th className="w-48">Unterschrift</th>
            </tr>
          </thead>
          <tbody>
            {zeilen.map((z, i) => (
              <tr key={z.id}>
                <td>{i + 1}</td>
                <td>{z.haesnummer || '–'}</td>
                <td>{z.name}</td>
                <td>{z.transport || ''}</td>
                <td style={{ height: '9mm' }} />
              </tr>
            ))}
          </tbody>
        </table>

        <p className="mt-4 text-[10px] text-muted-foreground">
          Ersatz für den QR-Check-in. Bitte bei der Abfahrt abhaken oder unterschreiben lassen.
        </p>
      </div>
    </div>
  );
}
