/**
 * Gemeinsame Logik für "offene Aufsichten" (Vorgabe Pierre 13.12.2026).
 *
 * Eine Aufsicht FEHLT, wenn
 *  - eine minderjährige Person für eine kommende Ausfahrt angemeldet ist,
 *  - kein Erwachsener aus ihrer Familie bei derselben Ausfahrt mitfährt,
 *  - und kein Erziehungsauftrag (U18Begleitung) für genau diese termin_id
 *    existiert bzw. er noch nicht bestätigt ist.
 *
 * Verwandtschaftsrichtung (WICHTIG): {mitglied_id: A, verwandter_id: B,
 * beziehung: "Kind"} heißt "B ist das Kind von A". Beide Richtungen werden
 * berücksichtigt, damit die Familienbande immer symmetrisch wirken.
 */

export const JUGEND_STATUS = ['Kinder 4-10', 'Jugendliche 11-14', 'Jungaktive 15-17'];

export function istU18(geburtsdatum, eventDatum) {
  if (!geburtsdatum || !eventDatum) return false;
  const geb = new Date(geburtsdatum + 'T00:00:00');
  const ev = new Date(eventDatum + 'T00:00:00');
  if (isNaN(geb.getTime()) || isNaN(ev.getTime())) return false;
  let alter = ev.getFullYear() - geb.getFullYear();
  const m = ev.getMonth() - geb.getMonth();
  if (m < 0 || (m === 0 && ev.getDate() < geb.getDate())) alter -= 1;
  return alter < 18;
}

export function alterAm(geburtsdatum, eventDatum) {
  if (!geburtsdatum || !eventDatum) return null;
  const geb = new Date(geburtsdatum + 'T00:00:00');
  const ev = new Date(eventDatum + 'T00:00:00');
  if (isNaN(geb.getTime()) || isNaN(ev.getTime())) return null;
  let alter = ev.getFullYear() - geb.getFullYear();
  const m = ev.getMonth() - geb.getMonth();
  if (m < 0 || (m === 0 && ev.getDate() < geb.getDate())) alter -= 1;
  return alter;
}

const nameVon = (m) => (m ? `${m.vorname || ''} ${m.nachname || ''}`.trim() : '');

/** Lädt alles, was für die Aufsichts-Auswertung gebraucht wird. */
export async function ladeAufsichtsDaten(base44, { nurZukunft = true } = {}) {
  const S = base44.asServiceRole.entities;
  const heute = new Date().toISOString().split('T')[0];

  const [mitglieder, ausfahrten, anmeldungen, auftraege, verwandtschaften] = await Promise.all([
    S.Mitglied.list('nachname', 1000),
    S.Ausfahrt.list('datum', 500),
    S.AusfahrtAnmeldung.list('-created_date', 3000),
    S.U18Begleitung.list('-created_date', 3000).catch(() => []),
    S.Verwandtschaft.list('-created_date', 5000).catch(() => []),
  ]);

  const mById = new Map((mitglieder || []).map((m) => [m.id, m]));

  const familieVon = new Map();
  const addBand = (a, b) => {
    if (!a || !b || a === b) return;
    if (!familieVon.has(a)) familieVon.set(a, new Set());
    if (!familieVon.has(b)) familieVon.set(b, new Set());
    familieVon.get(a).add(b);
    familieVon.get(b).add(a);
  };
  for (const v of verwandtschaften || []) {
    if (!v?.mitglied_id || !v?.verwandter_id) continue;
    if (['Kind', 'Elternteil', 'Ehepartner/in'].includes(v.beziehung)) {
      addBand(v.mitglied_id, v.verwandter_id);
    }
  }

  const auftragByKey = new Map();
  for (const a of auftraege || []) {
    if (!a?.termin_id || !a?.u18_mitglied_id) continue;
    auftragByKey.set(`${a.termin_id}|${a.u18_mitglied_id}`, a);
  }

  const anmByAusfahrt = new Map();
  for (const a of anmeldungen || []) {
    if (a.status === 'Abgemeldet' || !a.ausfahrt_id) continue;
    if (!anmByAusfahrt.has(a.ausfahrt_id)) anmByAusfahrt.set(a.ausfahrt_id, []);
    anmByAusfahrt.get(a.ausfahrt_id).push(a);
  }

  const offeneAusfahrten = (ausfahrten || [])
    .filter((f) => f?.datum && (!nurZukunft || f.datum >= heute))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));

  return { heute, mById, familieVon, auftragByKey, anmByAusfahrt, offeneAusfahrten };
}

/**
 * Alle offenen Aufsichts-Fälle.
 * Rückgabe je Fall: { ausfahrt, kind, auftragStatus, aufsichtName, elternIds, alter }
 */
export function berechneOffeneFaelle(daten) {
  const { mById, familieVon, auftragByKey, anmByAusfahrt, offeneAusfahrten } = daten;
  const faelle = [];

  for (const fahrt of offeneAusfahrten) {
    const anm = anmByAusfahrt.get(fahrt.id) || [];
    if (!anm.length) continue;
    const angemeldeteIds = anm.map((a) => a.mitglied_id).filter(Boolean);

    for (const a of anm) {
      const kind = mById.get(a.mitglied_id);
      if (!kind || kind.archiviert) continue;
      const geb = kind.geburtsdatum || null;
      const istKind = geb ? istU18(geb, fahrt.datum) : JUGEND_STATUS.includes(kind.mitgliedsstatus);
      if (!istKind) continue;

      // Erwachsener aus der Familie fährt mit -> keine Aufsicht nötig.
      const verwandte = familieVon.get(kind.id) || new Set();
      const erwachsenerDabei = angemeldeteIds.some((id) => {
        if (id === kind.id || !verwandte.has(id)) return false;
        const m = mById.get(id);
        return m && !istU18(m.geburtsdatum, fahrt.datum);
      });
      if (erwachsenerDabei) continue;

      const auftrag = auftragByKey.get(`${fahrt.id}|${kind.id}`);
      if (auftrag && auftrag.status === 'Bestätigt') continue;

      const elternIds = [...verwandte].filter((id) => {
        const m = mById.get(id);
        return m && !istU18(m.geburtsdatum, fahrt.datum);
      });

      faelle.push({
        ausfahrtId: fahrt.id,
        ausfahrt: {
          id: fahrt.id,
          titel: fahrt.titel || '',
          datum: fahrt.datum,
          abfahrt_zeit: fahrt.abfahrt_zeit || '',
          abfahrt_ort: fahrt.abfahrt_ort || '',
          ort: fahrt.ort || '',
        },
        kind: {
          id: kind.id,
          name: nameVon(kind),
          geburtsdatum: kind.geburtsdatum || '',
          alter: alterAm(geb, fahrt.datum),
        },
        auftragId: auftrag?.id || null,
        auftragStatus: auftrag?.status || null,
        aufsichtName: auftrag
          ? (auftrag.begleitung_name || nameVon(mById.get(auftrag.begleitung_mitglied_id)))
          : '',
        elternIds,
      });
    }
  }

  return faelle;
}

/** Offene Fälle gruppiert nach Ausfahrt (für die Eltern-Ansicht). */
export function gruppiereNachAusfahrt(faelle) {
  const map = new Map();
  for (const f of faelle) {
    if (!map.has(f.ausfahrtId)) {
      map.set(f.ausfahrtId, { ausfahrt: f.ausfahrt, kinder: [], auftraege: [] });
    }
    const g = map.get(f.ausfahrtId);
    g.kinder.push(f.kind);
    g.auftraege.push({ kindId: f.kind.id, status: f.auftragStatus, aufsicht: f.aufsichtName });
  }
  return [...map.values()].sort((a, b) =>
    String(a.ausfahrt.datum).localeCompare(String(b.ausfahrt.datum))
  );
}
