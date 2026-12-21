import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { istVerwaltung } from '../../shared/mitgliedBerechtigung.ts';

/**
 * Aufsichtseinträge (Erziehungsaufträge) einer Ausfahrt, serverseitig gefiltert
 * (Vorgabe Pierre 21.12.2026).
 *
 * Bisher lud die Ausfahrtseite U18Begleitung direkt über die Entity. Die Tabelle
 * ist offen lesbar, damit sah jeder, welche Kinder eine Aufsicht brauchen und wer
 * eingeteilt ist. Diese Function gibt nur zurück, was der Aufrufer sehen darf:
 *
 *  - Verwaltung (admin/vorstand/stellv_vorstand)
 *  - Busverantwortliche dieser Ausfahrt
 *  - Eltern des Kindes (Verwandtschaft in beide Richtungen)
 *  - das Kind selbst
 *  - die eingetragene Aufsichtsperson
 */
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const terminId = String(body?.termin_id || body?.ausfahrt_id || '').trim();
    if (!terminId) return Response.json({ error: 'termin_id fehlt' }, { status: 400 });

    const S = base44.asServiceRole.entities;
    const query = { termin_id: terminId };
    if (body?.typ) query.typ = String(body.typ);

    const res = await S.U18Begleitung.filter(query, { limit: 500 }).catch(() => []);
    const eintraege = Array.isArray(res) ? res : (res?.items || []);

    if (istVerwaltung(user)) {
      return Response.json({ ok: true, gefiltert: false, eintraege });
    }

    // Eigenes Mitgliedsprofil des Aufrufers
    const eigenes = (await S.Mitglied.filter({ user_id: user.id }).catch(() => [])) || [];
    const ichId = eigenes[0]?.id || null;

    const fahrt = (await S.Ausfahrt.filter({ id: terminId }).catch(() => []))?.[0] || null;
    const busVerantwortlich = ichId && Array.isArray(fahrt?.bus_verantwortliche)
      ? fahrt.bus_verantwortliche.map(String).includes(String(ichId))
      : false;
    if (busVerantwortlich) {
      return Response.json({ ok: true, gefiltert: false, eintraege });
    }

    if (!ichId) return Response.json({ ok: true, gefiltert: true, eintraege: [] });

    // Kinder des Aufrufers (Verwandtschaft beidseitig geprüft)
    const [direkt, umgekehrt] = await Promise.all([
      S.Verwandtschaft.filter({ mitglied_id: ichId }).catch(() => []),
      S.Verwandtschaft.filter({ verwandter_id: ichId }).catch(() => []),
    ]);
    const meineKinder = new Set();
    for (const v of [...(direkt || []), ...(umgekehrt || [])]) {
      if (!v?.beziehung) continue;
      const ichBinElternteil = v.mitglied_id === ichId && v.beziehung === 'Kind' && v.verwandter_id;
      const kindIstElternteil = v.verwandter_id === ichId && v.beziehung === 'Elternteil' && v.mitglied_id;
      if (ichBinElternteil) meineKinder.add(String(v.verwandter_id));
      if (kindIstElternteil) meineKinder.add(String(v.mitglied_id));
    }

    const sichtbar = (eintraege || []).filter((e) => {
      const kind = String(e.u18_mitglied_id || '');
      const aufsicht = String(e.begleit_mitglied_id || '');
      return kind === String(ichId) || aufsicht === String(ichId) || meineKinder.has(kind);
    });

    return Response.json({ ok: true, gefiltert: true, eintraege: sichtbar });
  } catch (e) {
    console.error('getU18BegleitungenSicher:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}