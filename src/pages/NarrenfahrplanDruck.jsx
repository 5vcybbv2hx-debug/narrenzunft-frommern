import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { ArrowLeft, Printer, Loader2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';

/**
 * Narrenfahrplan zum Mitgeben (Vorgabe Pierre 14.12.2026).
 *
 * Acht gleiche Kärtchen auf einer DIN-A4-Seite, 2 Spalten x 4 Reihen.
 * Vorderseite zeigt die erste Hälfte der Termine, Rückseite den Rest, damit
 * jede Karte beidseitig bedruckt werden kann (Duplex, an der kurzen Kante).
 */
const PRO_SEITE = 8;

function tagKurz(iso) {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'EEE dd.MM.', { locale: de });
  } catch {
    return iso;
  }
}

export default function NarrenfahrplanDruck() {
  const [termine, setTermine] = useState([]);
  const [laden, setLaden] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const alle = await base44.entities.Ausfahrt.list('datum', 200).catch(() => []);
        const heute = new Date().toISOString().split('T')[0];
        const saison = (alle || [])
          .filter((a) => a?.datum && a.datum >= heute && a.status !== 'Abgesagt')
          .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
        setTermine(saison);
      } catch (e) {
        console.error('Fahrplan:', e);
      }
      setLaden(false);
    })();
  }, []);

  if (laden) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  // Saison automatisch aus den Terminen: z. B. 2026/27, damit der Plan jedes Jahr passt.
  const jahre = termine.map((t) => String(t.datum).slice(0, 4)).filter(Boolean).sort();
  const saison = jahre.length
    ? (jahre[0] === jahre[jahre.length - 1] ? jahre[0] : `${jahre[0]}/${String(jahre[jahre.length - 1]).slice(2)}`)
    : '';

  const haelfte = Math.ceil(termine.length / 2);
  const vorderseite = termine.slice(0, haelfte);
  const rueckseite = termine.slice(haelfte);

  const Karte = ({ liste, seite }) => (
    <div className="fahrplan-karte">
      <div className="fahrplan-kopf">
        <span className="fahrplan-titel">Narrenfahrplan {saison}</span>
        <span className="fahrplan-seite">{seite === 'vorn' ? 'Vorderseite' : 'Rückseite'}</span>
      </div>
      <table className="fahrplan-tabelle">
        <tbody>
          {liste.map((t) => (
            <tr key={t.id}>
              <td className="fp-datum">{tagKurz(t.datum)}</td>
              <td className="fp-titel">{t.titel}</td>
              <td className="fp-zeit">
                {[t.abfahrt_zeit, t.rueckfahrt_zeit].filter(Boolean).join('/') || '—'}
              </td>
              <td className="fp-hinweis">
                {!t.bus_benoetigt ? 'o. Bus' : (t.pendelbus ? 'Pendel' : '')}
              </td>
            </tr>
          ))}
          {liste.length === 0 && (
            <tr>
              <td colSpan={4} className="fp-leer">Keine Termine</td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="fahrplan-fuss">Abfahrt/Rückfahrt · o. Bus = ohne Bus</p>
    </div>
  );

  return (
    <div className="p-4">
      <div className="print:hidden flex items-center justify-between mb-4">
        <Link to="/ausfahrten" className="inline-flex items-center gap-1 text-sm text-muted-foreground">
          <ArrowLeft size={16} /> Zurück
        </Link>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold"
        >
          <Printer size={16} /> Drucken
        </button>
      </div>

      <p className="print:hidden text-xs text-muted-foreground mb-4">
        Acht Kärtchen pro Seite, beidseitig bedrucken (Duplex, an der kurzen Kante).
        {termine.length > 0 && ` ${termine.length} Termine, ${vorderseite.length} vorn, ${rueckseite.length} hinten.`}
      </p>

      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 8mm; }
          .fahrplan-seite-wrap { page-break-after: always; }
          .fahrplan-seite-wrap:last-child { page-break-after: auto; }
        }
        .fahrplan-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          grid-template-rows: repeat(4, 1fr);
          gap: 3mm;
          width: 194mm;
          height: 281mm;
          margin: 0 auto 8mm auto;
        }
        .fahrplan-karte {
          border: 0.4mm solid #000;
          border-radius: 1.5mm;
          padding: 2mm 2.5mm;
          font-family: Arial, Helvetica, sans-serif;
          color: #000;
          background: #fff;
          overflow: hidden;
          display: flex;
          flex-direction: column;
        }
        .fahrplan-kopf { display: flex; align-items: baseline; justify-content: space-between; border-bottom: 0.3mm solid #000; padding-bottom: 0.8mm; margin-bottom: 1mm; }
        .fahrplan-titel { font-size: 8.5pt; font-weight: 700; }
        .fahrplan-seite { font-size: 5.5pt; color: #555; }
        .fahrplan-tabelle { width: 100%; border-collapse: collapse; font-size: 6.4pt; line-height: 1.25; }
        .fahrplan-tabelle td { padding: 0.3mm 0; vertical-align: top; }
        .fp-datum { width: 17mm; white-space: nowrap; }
        .fp-titel { }
        .fp-zeit { width: 15mm; text-align: right; white-space: nowrap; }
        .fp-hinweis { width: 9mm; text-align: right; font-size: 5.6pt; color: #444; white-space: nowrap; }
        .fp-leer { text-align: center; color: #666; }
        .fahrplan-fuss { margin-top: auto; font-size: 5.2pt; color: #555; padding-top: 0.8mm; }
      `}</style>

      <div className="bg-white p-0 mx-auto" style={{ width: '194mm' }}>
        <div className="fahrplan-seite-wrap">
          <div className="fahrplan-grid">
            {Array.from({ length: PRO_SEITE }).map((_, i) => (
              <Karte key={`v${i}`} liste={vorderseite} seite="vorn" />
            ))}
          </div>
        </div>
        <div className="fahrplan-seite-wrap">
          <div className="fahrplan-grid">
            {Array.from({ length: PRO_SEITE }).map((_, i) => (
              <Karte key={`r${i}`} liste={rueckseite} seite="hinten" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
