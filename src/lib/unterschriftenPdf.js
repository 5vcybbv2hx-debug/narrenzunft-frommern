/**
 * PDF der Unterschriftenliste (Vorgabe Pierre 21.12.2026).
 *
 * jsPDF wird erst beim Klick geladen (dynamischer Import), damit die
 * Ausfahrtseite nicht schwerer wird. Das PDF ist bewusst schwarz auf weiß
 * und ohne Hintergründe, damit die Liste am Bus lesbar und kopierbar ist.
 */
const RAND = 12;
const SEITEN_BREITE = 210;
const SEITEN_HOEHE = 297;
const ZEILE_H = 8;
const SPALTEN = [
  { titel: 'Nr', breite: 12 },
  { titel: 'Häs-Nr.', breite: 22 },
  { titel: 'Name', breite: 76 },
  { titel: 'Transport', breite: 24 },
  { titel: 'Unterschrift', breite: 52 },
];
const TABELLEN_BREITE = SPALTEN.reduce((s, sp) => s + sp.breite, 0);

function datumKurz(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}` : '';
}

function dateiname(ausfahrt) {
  const titel = String(ausfahrt?.titel || 'Ausfahrt')
    .replace(/[^a-zA-Z0-9äöüÄÖÜß -]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  return `Unterschriftenliste_${titel}_${ausfahrt?.datum || ''}.pdf`;
}

export async function erstelleUnterschriftenPdf({ ausfahrt, zeilen }) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const angemeldet = zeilen.filter((z) => z.angemeldet).length;
  const untertitel = [
    ausfahrt?.titel || 'Ausfahrt',
    datumKurz(ausfahrt?.datum),
  ].filter(Boolean).join(' · ')
    + (ausfahrt?.abfahrt_zeit ? ` · Abfahrt ${ausfahrt.abfahrt_zeit}` : '');

  let y = RAND;
  let seite = 1;

  const tabellenKopf = () => {
    doc.setFillColor(235, 235, 235);
    doc.setDrawColor(150, 150, 150);
    doc.setLineWidth(0.2);
    doc.rect(RAND, y, TABELLEN_BREITE, ZEILE_H, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    let x = RAND;
    for (const sp of SPALTEN) {
      doc.text(sp.titel, x + 2, y + 5.5);
      x += sp.breite;
    }
    y += ZEILE_H;
  };

  const kopf = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(200, 30, 30);
    doc.text('NARRENZUNFT FROMMERN', RAND, y + 3);

    doc.setFontSize(16);
    doc.setTextColor(0, 0, 0);
    doc.text('Unterschriftenliste', RAND, y + 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(80, 80, 80);
    doc.text(untertitel, RAND, y + 17);
    doc.text(`${zeilen.length} Personen · ${angemeldet} angemeldet`, SEITEN_BREITE - RAND, y + 11, { align: 'right' });
    doc.text(`Stand ${datumKurz(new Date().toISOString())}`, SEITEN_BREITE - RAND, y + 17, { align: 'right' });

    doc.setDrawColor(200, 30, 30);
    doc.setLineWidth(0.8);
    doc.line(RAND, y + 21, SEITEN_BREITE - RAND, y + 21);

    y += 27;
    tabellenKopf();
  };

  const fuss = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text('Ersatz für den QR-Check-in. Bitte bei der Abfahrt abhaken oder unterschreiben lassen.', RAND, SEITEN_HOEHE - RAND);
    doc.text(`Seite ${seite}`, SEITEN_BREITE - RAND, SEITEN_HOEHE - RAND, { align: 'right' });
  };

  kopf();

  zeilen.forEach((z, i) => {
    if (y + ZEILE_H > SEITEN_HOEHE - RAND - 6) {
      fuss();
      doc.addPage();
      seite += 1;
      y = RAND;
      kopf();
    }

    doc.setDrawColor(170, 170, 170);
    doc.setLineWidth(0.2);
    doc.rect(RAND, y, TABELLEN_BREITE, ZEILE_H);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);

    const werte = [
      String(i + 1),
      z.haesnummer || '–',
      z.name || '',
      z.transport || '',
      '',
    ];
    let x = RAND;
    werte.forEach((wert, idx) => {
      if (wert) {
        const maxBreite = SPALTEN[idx].breite - 4;
        doc.text(doc.splitTextToSize(String(wert), maxBreite)[0], x + 2, y + 5.5);
      }
      x += SPALTEN[idx].breite;
    });
    y += ZEILE_H;
  });

  fuss();
  doc.save(dateiname(ausfahrt));
}