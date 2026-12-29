import { base44 } from '@/api/base44Client';

/**
 * Narrenfahrplan als Taschenkarte im EC-Format (Vorgabe Pierre 29.12.2026).
 *
 * Acht Karten je A4-Seite, Vorderseite und Rückseite, Schnittlinien laufen
 * komplett über das Blatt (1 senkrecht, 3 waagerecht). Kopf im Zunft-CI,
 * Oswald wird als TTF aus /fonts geladen.
 */
const ROT = [234, 37, 37];
const SCHWARZ = [8, 8, 8];
const GRAU = [115, 115, 115];
const mm = 2.8346;
const K_W = 85.6 * mm;
const K_H = 54.0 * mm;

const datumKurz = (iso) => {
  const d = String(iso || '').slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.` : '';
};

const kurz = (t, max = 26) => {
  const s = String(t || '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

async function ladeSchrift(doc, url, name) {
  const buf = await fetch(url).then((r) => r.arrayBuffer());
  let bin = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  doc.addFileToVFS(`${name}.ttf`, btoa(bin));
  doc.addFont(`${name}.ttf`, name, 'normal');
}

/** Saisonfenster: 1. Juli bis 30. Juni des Folgejahres (Fasnet läuft über den Jahreswechsel). */
export function saisonFenster(jetzt = new Date()) {
  const jahr = jetzt.getFullYear();
  const saison = jetzt.getMonth() >= 6 ? jahr + 1 : jahr;
  return { saison, von: `${saison - 1}-07-01`, bis: `${saison}-06-30` };
}

/** Termine aus der App: Ausfahrten plus Veranstaltungen, nach Datum sortiert. */
export async function ladeFahrplanZeilen() {
  const { von, bis } = saisonFenster();
  const imFenster = (datum) => {
    const d = String(datum || '').slice(0, 10);
    return d >= von && d <= bis;
  };
  const [ausfahrten, veranstaltungen] = await Promise.all([
    base44.entities.Ausfahrt.list('datum', 200).catch(() => []),
    base44.entities.Veranstaltung.list('datum', 200).catch(() => []),
  ]);

  const zeilen = [];
  for (const a of ausfahrten || []) {
    if (!a?.datum || !imFenster(a.datum)) continue;
    const hin = a.abfahrt_zeit || '';
    const rueck = a.rueckfahrt_zeit || '';
    zeilen.push({
      datum: a.datum,
      ort: a.fahrziel || a.ort || a.titel || '',
      veranstaltung: a.typ === 'Umzug' ? 'Umzug' : (a.sparte_auftritt || 'Brauchtumsabend'),
      beginn: a.veranstaltungsbeginn || '',
      // Abfahrt als Hin/Rück, z. B. 18:30/00:30
      abfahrt: hin && rueck ? `${hin}/${rueck}` : (hin || rueck),
    });
  }
  for (const v of veranstaltungen || []) {
    if (!v?.datum || !imFenster(v.datum)) continue;
    // Bei Veranstaltungen ist "ort" oft die Straße (Beethovenstraße) – auf der
    // Taschenkarte steht dann Balingen, sonst der reine Ort.
    const ortV = v.ort
      ? (/straße|str\./i.test(v.ort) ? 'Frommern' : v.ort)
      : 'Frommern';
    zeilen.push({
      datum: v.datum,
      ort: v.titel || '',
      veranstaltung: ortV,
      beginn: v.beginn_zeit || v.uhrzeit || '',
      abfahrt: '',
    });
  }

  zeilen.sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  return zeilen;
}

export async function erzeugeFahrplanKarte({ zeilen, saison }) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  await ladeSchrift(doc, '/fonts/oswald.ttf', 'Oswald');
  await ladeSchrift(doc, '/fonts/oswald-bold.ttf', 'Oswald-Bold');

  const W = 210;
  const H = 297;
  // Feste 14 Termine pro Karte – wie in der Excel-Vorlage.
  const PRO_KARTE = 14;
  const seiten = [
    { rows: zeilen.slice(0, PRO_KARTE), label: 'Vorderseite' },
    { rows: zeilen.slice(PRO_KARTE, PRO_KARTE * 2), label: 'Rückseite' },
  ];

  // Abfahrt braucht Platz für Hin/Rück (18:30/00:30).
  const cols = [8.6, 24.0, 24.0, 8.4, 16.6];

  const karte = (x, y, rows, label) => {
    doc.setDrawColor(204, 204, 204);
    doc.setLineWidth(0.07);
    doc.rect(x, y, K_W, K_H);

    // jsPDF zählt von OBEN links: alle y-Werte wachsen nach unten.
    doc.setFillColor(...ROT);
    doc.rect(x, y, K_W, 1.2 * mm, 'F');
    doc.setFont('Oswald-Bold', 'normal');
    doc.setFontSize(5.2);
    doc.setTextColor(...ROT);
    doc.text('NARRENZUNFT FROMMERN', x + 2 * mm, y + 3.0 * mm);
    doc.setFontSize(8);
    doc.setTextColor(...SCHWARZ);
    doc.text(`Narrenfahrplan ${saison}`, x + 2 * mm, y + 8.2 * mm);
    doc.setFontSize(4.6);
    doc.setTextColor(...GRAU);
    doc.text(label, x + K_W - 2 * mm, y + 3.0 * mm, { align: 'right' });

    const ytop = y + 11.0 * mm;
    doc.setFontSize(4.6);
    doc.setTextColor(...SCHWARZ);
    let xx = x + 2 * mm;
    ['Datum', 'Ort / NZ', 'Veranstaltung', 'Beg.', 'Abfahrt'].forEach((k, i) => {
      doc.text(k, xx, ytop);
      xx += cols[i] * mm;
    });
    doc.setDrawColor(...SCHWARZ);
    doc.setLineWidth(0.18);
    doc.line(x + 2 * mm, ytop + 1.1 * mm, x + K_W - 2 * mm, ytop + 1.1 * mm);

    const zh = 2.95 * mm;
    let ycur = ytop + 3.6 * mm;
    rows.forEach((e, i) => {
      if (i % 2 === 1) {
        doc.setFillColor(243, 243, 243);
        doc.rect(x + 2 * mm, ycur - 2.1 * mm, K_W - 4 * mm, zh, 'F');
      }
      doc.setFont('Oswald', 'normal');
      doc.setFontSize(4.6);
      doc.setTextColor(...SCHWARZ);
      let xc = x + 2 * mm;
      [datumKurz(e.datum), kurz(e.ort, 18), kurz(e.veranstaltung, 20), e.beginn || '', kurz(e.abfahrt, 16)]
        .forEach((w, k) => {
          doc.text(w, xc, ycur);
          xc += cols[k] * mm;
        });
      ycur += zh;
    });
  };

  seiten.forEach(({ rows, label }, si) => {
    if (si) doc.addPage();
    const startX = (W - 2 * K_W) / 2;
    // startY ist die Oberkante der obersten Karte.
    const startY = 20 * mm;
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        karte(startX + c * K_W, startY + r * K_H, rows, label);
      }
    }
    // Schnittlinien komplett über das Blatt
    doc.setDrawColor(140, 140, 140);
    doc.setLineWidth(0.09);
    if (doc.setLineDashPattern) doc.setLineDashPattern([1.2, 1.2], 0);
    const oben = startY;
    const unten = startY + 4 * K_H;
    doc.line(0, oben, W, oben);
    doc.line(0, unten, W, unten);
    doc.line(startX, 0, startX, H);
    doc.line(startX + K_W, 0, startX + K_W, H);
    doc.line(startX + 2 * K_W, 0, startX + 2 * K_W, H);
    for (let r = 1; r < 4; r += 1) {
      const yl = startY + r * K_H;
      doc.line(0, yl, W, yl);
    }
    if (doc.setLineDashPattern) doc.setLineDashPattern([], 0);

    doc.setFont('Oswald', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(...GRAU);
    doc.text('4 Schnitte: einmal senkrecht, dreimal waagerecht · narrenzunft-frommern.de', W / 2, unten + 6 * mm, { align: 'center' });
  });

  return doc;
}

export async function ladeFahrplanKarteHerunter({ zeilen, saison }) {
  const doc = await erzeugeFahrplanKarte({ zeilen, saison });
  doc.save(`Narrenfahrplan_${saison}_Taschenkarte.pdf`);
}