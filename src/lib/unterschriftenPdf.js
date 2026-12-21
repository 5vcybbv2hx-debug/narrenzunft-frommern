import { istU18 } from '@/lib/u18Begleitung';

/**
 * Unterschriftenliste als PDF (Vorgabe Pierre 21.12.2026: Download statt Direktdruck).
 *
 * A4, Kopf im Zunft-CI (Rot #EA2525, Schwarz #080808), Tabelle mit
 * Nr, Häs-Nr., Name, Transport und einer Spalte zum Unterschreiben.
 * Seitenumbruch mit wiederholter Kopfzeile, Fußzeile mit Seitenzahl.
 */
const ROT = [234, 37, 37];
const SCHWARZ = [8, 8, 8];
const GRAU = [120, 120, 120];

const M = 12;                 // Rand in mm
const BREITE = 210 - 2 * M;   // nutzbare Breite
const ZEILE = 7.5;            // Zeilenhöhe in mm

function datumKurz(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}` : '';
}

export async function erzeugeUnterschriftenPdf({ ausfahrt, zeilen }) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const angemeldet = zeilen.filter((z) => z.angemeldet).length;

  // Spaltenbreiten
  const cNr = 10;
  const cHaes = 18;
  const cTrans = 20;
  const cUnterschrift = 45;
  const cName = BREITE - cNr - cHaes - cTrans - cUnterschrift;
  const spalten = [cNr, cHaes, cName, cTrans, cUnterschrift];

  const kopf = (fortsetzung = false) => {
    let y = M;
    doc.setFillColor(...ROT);
    doc.rect(M, y, BREITE, 1.6, 'F');
    y += 7;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...ROT);
    doc.text('NARRENZUNFT FROMMERN', M, y);
    y += 7;
    doc.setFontSize(17);
    doc.setTextColor(...SCHWARZ);
    doc.text(fortsetzung ? 'UNTERSCHRIFTENLISTE (FORTSETZUNG)' : 'UNTERSCHRIFTENLISTE', M, y);
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const titel = ausfahrt?.titel || 'Ausfahrt';
    const zusatz = [datumKurz(ausfahrt?.datum), ausfahrt?.abfahrt_zeit ? `Abfahrt ${ausfahrt.abfahrt_zeit}` : '']
      .filter(Boolean).join(' · ');
    doc.text(`${titel}${zusatz ? ' · ' + zusatz : ''}`, M, y);
    y += 5;
    doc.setFontSize(8);
    doc.setTextColor(...GRAU);
    doc.text(`${zeilen.length} Personen · ${angemeldet} angemeldet · Stand ${datumKurz(new Date().toISOString())}`, M, y);
    y += 5;

    // Tabellenkopf
    doc.setFillColor(...SCHWARZ);
    doc.rect(M, y, BREITE, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    const koepfe = ['Nr', 'Häs-Nr.', 'Name', 'Transport', 'Unterschrift'];
    let x = M;
    koepfe.forEach((k, i) => {
      doc.text(String(k), x + 2, y + 4.8);
      x += spalten[i];
    });
    return y + 7;
  };

  let y = kopf(false);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);

  zeilen.forEach((z, i) => {
    if (y + ZEILE > 280) {
      doc.addPage();
      y = kopf(true);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
    }
    doc.setTextColor(...SCHWARZ);
    let x = M;
    const werte = [String(i + 1), String(z.haesnummer || '–'), z.name || '', z.transport || ''];
    werte.forEach((w, k) => {
      // Lange Namen kürzen, damit die Spalte nicht überläuft
      const max = spalten[k] - 4;
      doc.text(doc.splitTextToSize(String(w), max)[0] || '', x + 2, y + 5);
      x += spalten[k];
    });
    // Linie unten, Unterschriftenspalte bleibt frei
    doc.setDrawColor(190, 190, 190);
    doc.setLineWidth(0.2);
    doc.line(M, y + ZEILE, M + BREITE, y + ZEILE);
    y += ZEILE;
  });

  // Fußzeile
  const seiten = doc.getNumberOfPages();
  for (let p = 1; p <= seiten; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...GRAU);
    doc.text('Ersatz für den QR-Check-in · bei der Abfahrt abhaken oder unterschreiben lassen', M, 290);
    doc.text(`Seite ${p} von ${seiten}`, 210 - M, 290, { align: 'right' });
  }

  return doc;
}

export async function ladeUnterschriftenPdfHerunter({ ausfahrt, zeilen }) {
  const doc = await erzeugeUnterschriftenPdf({ ausfahrt, zeilen });
  const name = `Unterschriftenliste_${(ausfahrt?.titel || 'Ausfahrt').replace(/[^\wäöüÄÖÜß-]+/g, '_')}_${datumKurz(ausfahrt?.datum).replace(/\./g, '-')}.pdf`;
  doc.save(name);
}

/** Alle aktiven Mitglieder und alle U18, sortiert nach Häsnummer. */
export function baueUnterschriftZeilen({ mitglieder, anmeldungen, haes, ausfahrt }) {
  const AKTIV_STATUS = ['Aktiv', 'Leihäs', 'Passiv mit Häs'];
  const nummerWert = (n) => {
    const ziffern = String(n ?? '').replace(/\D/g, '');
    return ziffern ? Number(ziffern) : Number.MAX_SAFE_INTEGER;
  };

  const nummerVon = new Map();
  for (const h of haes || []) {
    const besitzer = h?.aktueller_besitzer_id;
    if (!besitzer || !h?.haesnummer) continue;
    const alt = nummerVon.get(besitzer);
    if (!alt || nummerWert(h.haesnummer) < nummerWert(alt)) nummerVon.set(besitzer, h.haesnummer);
  }

  const transportVon = new Map();
  for (const anm of anmeldungen || []) {
    if (anm.status === 'Abgemeldet' || !anm.mitglied_id) continue;
    transportVon.set(anm.mitglied_id, anm.transport === 'Bus' ? 'Bus' : 'Privat');
  }

  const zeilen = [];
  for (const m of mitglieder || []) {
    if (!m || m.archiviert || m.todesdatum) continue;
    if ((m.mitgliedsstatus || '') === 'Verstorben') continue;
    const istAktiv = AKTIV_STATUS.includes((m.mitgliedsstatus || '').trim());
    const istKind = m.geburtsdatum ? istU18(m.geburtsdatum, ausfahrt?.datum) : false;
    if (!istAktiv && !istKind) continue;
    zeilen.push({
      id: m.id,
      haesnummer: nummerVon.get(m.id) || '',
      name: `${m.vorname || ''} ${m.nachname || ''}`.trim(),
      nachname: m.nachname || '',
      transport: transportVon.get(m.id) || '',
      angemeldet: transportVon.has(m.id),
    });
  }

  zeilen.sort((x, y) => {
    const nx = nummerWert(x.haesnummer);
    const ny = nummerWert(y.haesnummer);
    if (nx !== ny) return nx - ny;
    return x.nachname.localeCompare(y.nachname, 'de');
  });

  return zeilen;
}
