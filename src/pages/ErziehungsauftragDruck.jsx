import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { ArrowLeft, Printer, Loader2 } from 'lucide-react';

/**
 * Druckbarer Erziehungsauftrag (Vorgabe Pierre 13.12.2026).
 *
 * Ein Blatt zum Mitgeben: Ausfahrt, Kind, Aufsichtsperson, Eltern, beide
 * Bestätigungen und Unterschriftszeilen. Bewusst hell und schwarz auf weiß,
 * damit es am Drucker und im Bus lesbar ist — wie der Mittizettel.
 */
function datumKurz(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}` : '';
}
function zeitKurz(iso) {
  if (!iso) return '';
  const s = String(iso);
  if (s.length < 16) return datumKurz(iso);
  const d = s.slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}, ${s.slice(11, 16)} Uhr` : s;
}

export default function ErziehungsauftragDruck() {
  const { id } = useParams();
  const [daten, setDaten] = useState(null);
  const [laden, setLaden] = useState(true);

  useEffect(() => {
    let abbruch = false;
    (async () => {
      try {
        const auftrag = await base44.entities.U18Begleitung.get(id).catch(() => null);
        if (!auftrag) { if (!abbruch) setLaden(false); return; }

        const [ausfahrt, kind, begleiter, hin, zurueck] = await Promise.all([
          base44.entities.Ausfahrt.get(auftrag.termin_id).catch(() => null),
          base44.entities.Mitglied.get(auftrag.u18_mitglied_id).catch(() => null),
          auftrag.begleit_mitglied_id
            ? base44.entities.Mitglied.get(auftrag.begleit_mitglied_id).catch(() => null)
            : Promise.resolve(null),
          base44.entities.Verwandtschaft.filter({ verwandter_id: auftrag.u18_mitglied_id }).catch(() => []),
          base44.entities.Verwandtschaft.filter({ mitglied_id: auftrag.u18_mitglied_id }).catch(() => []),
        ]);

        const elternIds = [
          ...(hin || []).filter((v) => v.beziehung === 'Kind').map((v) => v.mitglied_id),
          ...(zurueck || []).filter((v) => v.beziehung === 'Elternteil').map((v) => v.verwandter_id),
        ].filter(Boolean);

        const eltern = elternIds.length
          ? (await Promise.all(elternIds.map((eid) => base44.entities.Mitglied.get(eid).catch(() => null))))
              .filter(Boolean)
          : [];

        if (!abbruch) {
          setDaten({ auftrag, ausfahrt, kind, begleiter, eltern });
          setLaden(false);
        }
      } catch (e) {
        console.error('Erziehungsauftrag:', e);
        if (!abbruch) setLaden(false);
      }
    })();
    return () => { abbruch = true; };
  }, [id]);

  if (laden) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!daten) {
    return (
      <div className="p-4">
        <p className="text-sm text-muted-foreground">Erziehungsauftrag nicht gefunden.</p>
        <Link to="/ausfahrten" className="mt-2 inline-block text-sm text-primary">Zurück</Link>
      </div>
    );
  }

  const { auftrag, ausfahrt, kind, begleiter, eltern } = daten;
  const kindName = kind ? `${kind.vorname || ''} ${kind.nachname || ''}`.trim() : '';
  const aufsichtName = begleiter
    ? `${begleiter.vorname || ''} ${begleiter.nachname || ''}`.trim()
    : (auftrag.begleit_name || 'noch offen');
  const elternNamen = eltern.length
    ? eltern.map((e) => `${e.vorname || ''} ${e.nachname || ''}`.trim()).join(' und ')
    : '—';

  return (
    <div className="p-4">
      <div className="print:hidden flex items-center justify-between mb-4">
        <Link to={`/ausfahrten/${auftrag.termin_id}/aufsicht`} className="inline-flex items-center gap-1 text-sm text-muted-foreground">
          <ArrowLeft size={16} /> Zurück zur Aufsichtsliste
        </Link>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold"
        >
          <Printer size={16} /> Drucken
        </button>
      </div>

      <div className="bg-white text-black mx-auto max-w-[210mm] p-8 rounded-lg print:rounded-none print:shadow-none print:max-w-none print:p-0">
        <div className="border-b-2 border-black pb-3 mb-5">
          <p className="text-xs uppercase tracking-widest">Narrenzunft Frommern</p>
          <h1 className="text-2xl font-bold mt-1">Erziehungsauftrag / Aufsichtsbestätigung</h1>
          <p className="text-xs mt-1">Ausfahrt mit Bus – Blatt zum Mitgeben und Unterschreiben</p>
        </div>

        <table className="w-full text-sm mb-5">
          <tbody>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600 w-40">Veranstaltung</td>
              <td className="py-1.5 font-semibold">{ausfahrt?.titel || '—'}</td>
            </tr>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600">Datum</td>
              <td className="py-1.5">{datumKurz(ausfahrt?.datum)}</td>
            </tr>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600">Abfahrt</td>
              <td className="py-1.5">
                {[ausfahrt?.abfahrt_zeit, ausfahrt?.abfahrt_ort].filter(Boolean).join(' · ') || '—'}
              </td>
            </tr>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600">Rückfahrt</td>
              <td className="py-1.5">{ausfahrt?.rueckfahrt_zeit || '—'}</td>
            </tr>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600">Ziel</td>
              <td className="py-1.5">{ausfahrt?.ort || '—'}</td>
            </tr>
          </tbody>
        </table>

        <table className="w-full text-sm mb-5">
          <tbody>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600 w-40">Kind</td>
              <td className="py-1.5 font-semibold">{kindName || '—'}</td>
            </tr>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600">Geburtsdatum</td>
              <td className="py-1.5">{kind?.geburtsdatum ? datumKurz(kind.geburtsdatum) : '—'}</td>
            </tr>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600">Aufsichtsperson</td>
              <td className="py-1.5 font-semibold">{aufsichtName}</td>
            </tr>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600">Erziehungsberechtigte</td>
              <td className="py-1.5">{elternNamen}</td>
            </tr>
            <tr className="border-b border-gray-300">
              <td className="py-1.5 pr-3 text-gray-600">Status</td>
              <td className="py-1.5">{auftrag.status || 'Ausstehend'}</td>
            </tr>
          </tbody>
        </table>

        <div className="text-sm mb-6">
          <p className="font-semibold mb-1">Bestätigungen</p>
          <p className="text-gray-700">
            Aufsichtsperson: {auftrag.begleitung_bestaetigt_am ? zeitKurz(auftrag.begleitung_bestaetigt_am) : 'offen'}
          </p>
          <p className="text-gray-700">
            Erziehungsberechtigte: {auftrag.eltern_bestaetigt_am ? zeitKurz(auftrag.eltern_bestaetigt_am) : 'offen'}
          </p>
        </div>

        <p className="text-xs text-gray-700 mb-8 leading-relaxed">
          Die Aufsichtsperson übernimmt für die Dauer der Veranstaltung die Aufsicht über das
          genannte Kind. Die Erziehungsberechtigten bestätigen, dass ihr Kind an dieser Ausfahrt
          teilnehmen darf und der genannten Aufsichtsperson anvertraut wird.
        </p>

        <div className="grid grid-cols-2 gap-10 text-xs">
          <div>
            <div className="border-t border-black pt-1">Ort, Datum</div>
          </div>
          <div>
            <div className="border-t border-black pt-1">Unterschrift Erziehungsberechtigte</div>
          </div>
          <div className="mt-8">
            <div className="border-t border-black pt-1">Unterschrift Aufsichtsperson</div>
          </div>
          <div className="mt-8">
            <div className="border-t border-black pt-1">Unterschrift Zunft (Busverantwortliche/r)</div>
          </div>
        </div>

        <p className="text-[10px] text-gray-500 mt-8">
          Narrenzunft Frommern · Aufsichtsbestätigung · erstellt am {datumKurz(new Date().toISOString())}
        </p>
      </div>
    </div>
  );
}
