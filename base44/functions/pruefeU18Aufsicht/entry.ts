import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';

/**
 * Prüft zentral, ob Minderjährige ohne Aufsicht für Ausfahrten angemeldet sind.
 *
 * Regeln (Vorgabe Pierre):
 * - Fährt ein Erwachsener aus der Familie (Elternteil, Kind, Partner) bei derselben
 *   Ausfahrt mit, braucht es KEINEN Erziehungsauftrag.
 * - Sonst muss für jedes Kind ein U18Begleitung-Eintrag zu genau dieser termin_id
 *   existieren und bestätigt sein.
 * - Fehlt das Geburtsdatum, ist die U18-Prüfung nicht möglich; solche Mitglieder
 *   werden über den Mitgliedsstatus als minderjährig erkannt und gesondert gemeldet.
 *
 * Rückgabe ist bewusst kompakt, damit das Ergebnis im Chat lesbar bleibt.
 */

const JUGEND_STATUS = ['Kinder 4-10', 'Jugendliche 11-14', 'Jungaktive 15-17'];

function istU18(geburtsdatum: string | null, eventDatum: string | null) {
  if (!geburtsdatum || !eventDatum) return false;
  const geb = new Date(geburtsdatum + 'T00:00:00');
  const ev = new Date(eventDatum + 'T00:00:00');
  if (isNaN(geb.getTime()) || isNaN(ev.getTime())) return false;
  let alter = ev.getFullYear() - geb.getFullYear();
  const m = ev.getMonth() - geb.getMonth();
  if (m < 0 || (m === 0 && ev.getDate() < geb.getDate())) alter -= 1;
  return alter < 18;
}

function alterAm(geburtsdatum: string | null, eventDatum: string | null) {
  if (!geburtsdatum || !eventDatum) return null;
  const geb = new Date(geburtsdatum + 'T00:00:00');
  const ev = new Date(eventDatum + 'T00:00:00');
  if (isNaN(geb.getTime()) || isNaN(ev.getTime())) return null;
  let alter = ev.getFullYear() - geb.getFullYear();
  const m = ev.getMonth() - geb.getMonth();
  if (m < 0 || (m === 0 && ev.getDate() < geb.getDate())) alter -= 1;
  return alter;
}

export default async function (req: Request) {
  const base44 = createClientFromRequest(req);
  const user = await base44.auth.me();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  // Der Bericht enthält Namen und Alter aller minderjährigen Mitglieder.
  // Nur die Verwaltung darf ihn abrufen.
  if (!['admin', 'vorstand', 'stellv_vorstand'].includes(user.role)) {
    return Response.json({ error: 'Keine Berechtigung — nur Vorstand und Verwaltung.' }, { status: 403 });
  }

  const heute = new Date().toISOString().split('T')[0];

  const [mitglieder, ausfahrten, anmeldungen, auftraege, verwandtschaften] = await Promise.all([
    base44.asServiceRole.entities.Mitglied.list('nachname', 1000),
    base44.asServiceRole.entities.Ausfahrt.list('datum', 500),
    base44.asServiceRole.entities.AusfahrtAnmeldung.list('-created_date', 2000),
    base44.asServiceRole.entities.U18Begleitung.list('-created_date', 2000).catch(() => []),
    base44.asServiceRole.entities.Verwandtschaft.list('-created_date', 3000).catch(() => []),
  ]);

  const mById = new Map((mitglieder || []).map((m: any) => [m.id, m]));

  // Familienbande beidseitig: Kind <-> Elternteil <-> Partner
  const familieVon = new Map<string, Set<string>>();
  const addBand = (a: string, b: string) => {
    if (!a || !b || a === b) return;
    if (!familieVon.has(a)) familieVon.set(a, new Set());
    if (!familieVon.has(b)) familieVon.set(b, new Set());
    familieVon.get(a)!.add(b);
    familieVon.get(b)!.add(a);
  };
  for (const v of verwandtschaften || []) {
    if (!v?.mitglied_id || !v?.verwandter_id) continue;
    if (['Kind', 'Elternteil', 'Ehepartner/in'].includes(v.beziehung)) {
      addBand(v.mitglied_id, v.verwandter_id);
    }
  }

  const auftragByKey = new Map<string, any>();
  for (const a of auftraege || []) {
    if (!a?.termin_id || !a?.u18_mitglied_id) continue;
    auftragByKey.set(`${a.termin_id}|${a.u18_mitglied_id}`, a);
  }

  const anmByAusfahrt = new Map<string, any[]>();
  for (const a of anmeldungen || []) {
    if (a.status === 'Abgemeldet' || !a.ausfahrt_id) continue;
    if (!anmByAusfahrt.has(a.ausfahrt_id)) anmByAusfahrt.set(a.ausfahrt_id, []);
    anmByAusfahrt.get(a.ausfahrt_id)!.push(a);
  }

  const luecken: any[] = [];
  const offeneAuftraege: any[] = [];
  const ohneGeburtsdatum: any[] = [];

  for (const fahrt of ausfahrten || []) {
    if (!fahrt?.datum || fahrt.datum < heute) continue;
    const anm = anmByAusfahrt.get(fahrt.id) || [];
    if (!anm.length) continue;

    const angemeldeteIds = anm.map((a: any) => a.mitglied_id).filter(Boolean);

    for (const a of anm) {
      const kind = mById.get(a.mitglied_id);
      if (!kind) continue;
      const geb = kind.geburtsdatum || null;
      const istKind = geb ? istU18(geb, fahrt.datum) : JUGEND_STATUS.includes(kind.mitgliedsstatus);

      if (!geb && JUGEND_STATUS.includes(kind.mitgliedsstatus)) {
        ohneGeburtsdatum.push({
          ausfahrt: fahrt.titel,
          datum: fahrt.datum,
          kind: `${kind.vorname || ''} ${kind.nachname || ''}`.trim(),
          status: kind.mitgliedsstatus,
        });
        continue;
      }
      if (!istKind) continue;

      // Fährt ein Erwachsener aus der Familie mit?
      const verwandte = familieVon.get(kind.id) || new Set();
      const erwachsenerDabei = angemeldeteIds
        .filter((id: string) => id !== kind.id && verwandte.has(id))
        .map((id: string) => mById.get(id))
        .filter((m: any) => m && !istU18(m.geburtsdatum, fahrt.datum));

      if (erwachsenerDabei.length) continue;

      const auftrag = auftragByKey.get(`${fahrt.id}|${kind.id}`);
      const eintrag = {
        ausfahrt: fahrt.titel,
        datum: fahrt.datum,
        kind: `${kind.vorname || ''} ${kind.nachname || ''}`.trim(),
        alter: alterAm(geb, fahrt.datum),
        auftrag: auftrag ? (auftrag.status || 'Ausstehend') : null,
        aufsicht: auftrag
          ? (auftrag.begleitung_name || mById.get(auftrag.begleitung_mitglied_id)?.nachname || '')
          : null,
      };

      if (!auftrag) luecken.push(eintrag);
      else if (auftrag.status !== 'Bestätigt') offeneAuftraege.push(eintrag);
    }
  }

  const sortiert = (liste: any[]) =>
    liste.sort((a, b) => (a.datum || '').localeCompare(b.datum || '') || a.kind.localeCompare(b.kind, 'de'));

  // Kompakte Zusammenfassung je Ausfahrt (lesbar im Chat, ohne 73 Einzelobjekte)
  const gruppen = new Map<string, any[]>();
  for (const l of sortiert(luecken)) {
    const key = `${l.datum}|${l.ausfahrt}`;
    if (!gruppen.has(key)) gruppen.set(key, []);
    gruppen.get(key)!.push(l);
  }
  const zusammenfassung = [...gruppen.entries()].map(([key, liste]) => {
    const [datum, ausfahrt] = key.split('|');
    const namen = liste.map((l: any) => `${l.kind} (${l.alter ?? '?'})`).join(', ');
    return `${datum.split('-').reverse().join('.')} ${ausfahrt} (${liste.length}): ${namen}`;
  });

  return Response.json({
    erfolg: true,
    stand: heute,
    anzahl_ohne_aufsicht: luecken.length,
    anzahl_offen: offeneAuftraege.length,
    anzahl_ohne_geburtsdatum: ohneGeburtsdatum.length,
    betroffene_ausfahrten: gruppen.size,
    zusammenfassung,
    ohne_geburtsdatum: sortiert(ohneGeburtsdatum).map((o: any) => `${o.ausfahrt} ${o.datum}: ${o.kind} (${o.status})`),
  });
}