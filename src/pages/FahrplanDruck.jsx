import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { kannAusfahrtCheckin } from '@/lib/roles';
import { ladeFahrplanZeilen, ladeFahrplanKarteHerunter, saisonBereich } from '@/lib/fahrplanKartePdf';

/**
 * Narrenfahrplan zum Ausdrucken (Vorgabe Pierre 29.12.2026).
 *
 * Der Vorstand zieht hier jedes Jahr den aktuellen Fahrplan als Taschenkarte
 * im EC-Format: acht Karten je A4-Seite, Vorderseite und Rückseite, mit
 * durchgezogenen Schnittlinien. Inhalt kommen aus Ausfahrten und Veranstaltungen.
 */
export default function FahrplanDruck() {
  const { user } = useAuth();
  const [zeilen, setZeilen] = useState([]);
  const [laden, setLaden] = useState(true);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const { von, bis } = saisonBereich();
  const saison = bis.slice(0, 4);
  const saisonText = `${von.slice(8, 10)}.${von.slice(5, 7)}.${von.slice(0, 4)} – ${bis.slice(8, 10)}.${bis.slice(5, 7)}.${bis.slice(0, 4)}`;

  useEffect(() => {
    let abbruch = false;
    ladeFahrplanZeilen()
      .then((rows) => { if (!abbruch) { setZeilen(rows); setLaden(false); } })
      .catch(() => { if (!abbruch) setLaden(false); });
    return () => { abbruch = true; };
  }, []);

  const darfSehen = kannAusfahrtCheckin(user);
  if (!darfSehen) {
    return <div className="p-6 text-sm text-muted-foreground">Kein Zugriff auf den Fahrplan-Druck.</div>;
  }

  const download = async () => {
    setLaeuft(true);
    setFehler('');
    try {
      await ladeFahrplanKarteHerunter({ zeilen, saison });
    } catch (e) {
      console.error('Fahrplan-PDF:', e);
      setFehler('PDF konnte nicht erzeugt werden.');
    }
    setLaeuft(false);
  };

  return (
    <div className="max-w-3xl mx-auto p-4 space-y-4">
      <Link to="/ausfahrten" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={16} /> Zurück zu den Ausfahrten
      </Link>

      <div className="bg-card border border-border rounded-xl p-5 space-y-3">
        <div>
          <p className="text-[10px] tracking-[0.2em] uppercase text-primary font-semibold">Narrenzunft Frommern</p>
          <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-foreground">Narrenfahrplan drucken</h1>
          <p className="text-sm text-muted-foreground">
            Taschenkarte im EC-Format, acht Stück pro A4-Seite, Vorderseite und Rückseite.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-secondary/40 p-3 text-sm space-y-1">
          <p className="font-medium text-foreground">{laden ? 'Termine werden geladen…' : `${zeilen.length} Termine im Fahrplan ${saison}`}</p>
          <p className="text-xs text-muted-foreground">
            Nur die laufende Saison ({saisonText}), damit keine vergangenen Termine auf der Karte landen.
            Ausfahrten und Veranstaltungen, sortiert nach Datum. Zwei Seiten PDF, je 14 Termine pro Karte.
          </p>
        </div>

        <button
          onClick={download}
          disabled={laden || laeuft || zeilen.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-60"
        >
          <Download size={16} /> {laeuft ? 'Erstelle PDF…' : 'PDF herunterladen'}
        </button>

        {fehler && <p className="text-xs text-destructive">{fehler}</p>}

        <p className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
          <Printer size={13} /> Zum Drucken: A4, 100 %, beidseitig, Schnittlinien sind durchgezogen.
        </p>
      </div>
    </div>
  );
}