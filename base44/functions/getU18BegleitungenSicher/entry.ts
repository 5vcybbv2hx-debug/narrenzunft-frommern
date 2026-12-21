import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * Aufsichtseinträge (Erziehungsaufträge) eines Termins lesen.
 *
 * Die Ausfahrt-Detailseite hat die Einträge bisher direkt aus der Entity
 * gelesen. Über diese Function läuft die Abfrage serverseitig: nur für
 * angemeldete Nutzer, genau ein Termin pro Aufruf.
 */
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const terminId = String(body?.termin_id || '').trim();
    if (!terminId) return Response.json({ error: 'termin_id fehlt' }, { status: 400 });

    const query = { termin_id: terminId };
    if (body?.typ) query.typ = String(body.typ);

    const res = await base44.asServiceRole.entities.U18Begleitung.filter(query, { limit: 500 });
    const eintraege = Array.isArray(res) ? res : (res?.items || []);

    return Response.json({ ok: true, eintraege });
  } catch (e) {
    console.error('getU18BegleitungenSicher:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}