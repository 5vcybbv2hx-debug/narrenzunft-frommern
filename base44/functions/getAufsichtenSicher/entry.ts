import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';

/**
 * Erziehungsaufträge einer Ausfahrt – nur für Berechtigte (Vorgabe Pierre 14.12.2026).
 *
 * Bisher las die Ausfahrtseite die Tabelle U18Begleitung direkt, deren Leserecht
 * offen ist. Dadurch sah jeder fremde Eltern, welches Kind mit welcher Aufsicht
 * fährt, inklusive Bestätigungszeitpunkten.
 *
 * Erlaubt sind jetzt:
 *  - Verwaltung (admin, vorstand, stellv_vorstand)
 *  - die eingetragene Aufsichtsperson
 *  - die Eltern des Kindes (Verwandtschaft, beide Richtungen)
 *  - das Kind selbst
 *  - die Busverantwortlichen der Ausfahrt
 */
const VERWALTUNG = ['admin', 'vorstand', 'stellv_vorstand'];

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const terminId = body?.termin_id;
    const typ = body?.typ || 'ausfahrt';
    if (!terminId) return Response.json({ error: 'termin_id fehlt' }, { status: 400 });

    const S = base44.asServiceRole.entities;
    const alle = await S.U18Begleitung.filter({ termin_id: terminId });
    const eintraege = (alle || []).filter((e) => (e.typ || 'ausfahrt') === typ);

    if (!eintraege.length) return Response.json({ eintraege: [], sicht: 'leer' });
    if (VERWALTUNG.includes(user.role)) {
      return Response.json({ eintraege, sicht: 'verwaltung' });
    }

    let mein = (await S.Mitglied.filter({ user_id: user.id }))?.[0] || null;
    if (!mein && user.email) {
      const perMail = await S.Mitglied.filter({ email: user.email });
      if (perMail?.length === 1) mein = perMail[0];
    }
    if (!mein) return Response.json({ eintraege: [], sicht: 'kein_profil' });

    const [hin, zurueck, ausfahrt] = await Promise.all([
      S.Verwandtschaft.filter({ mitglied_id: mein.id }).catch(() => []),
      S.Verwandtschaft.filter({ verwandter_id: mein.id }).catch(() => []),
      S.Ausfahrt.get(terminId).catch(() => null),
    ]);

    const kinder = new Set([
      ...(hin || []).filter((v) => v.beziehung === 'Kind').map((v) => v.verwandter_id),
      ...(zurueck || []).filter((v) => v.beziehung === 'Elternteil').map((v) => v.mitglied_id),
    ]);

    const busVerantwortlich = (ausfahrt?.bus_verantwortliche || []).some((x) =>
      typeof x === 'string' ? (x === mein.id || x === `${mein.vorname || ''} ${mein.nachname || ''}`.trim()) : false
    );

    const sichtbar = eintraege.filter(
      (e) =>
        busVerantwortlich ||
        e.u18_mitglied_id === mein.id ||
        e.begleit_mitglied_id === mein.id ||
        kinder.has(e.u18_mitglied_id)
    );

    return Response.json({
      eintraege: sichtbar,
      sicht: sichtbar.length ? 'familie' : 'keine',
    });
  } catch (e) {
    console.error('getAufsichtenSicher:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
