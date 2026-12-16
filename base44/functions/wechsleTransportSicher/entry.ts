import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';
import { loeseMeinMitglied, istVerwaltung } from '../../shared/mitgliedBerechtigung.ts';

/**
 * Wechselt den Transport einer bestehenden Ausfahrt-Anmeldung zwischen Bus und
 * Privat (Vorgabe Pierre 16.12.2026, Fall Dani/Emi).
 *
 * Bisher gab es nur "Abmelden": Wer sein Kind schon angemeldet hatte, konnte es
 * nicht mehr auf Bus umbuchen, weil das Häkchen in der Liste verschwindet,
 * sobald die Person angemeldet ist.
 *
 * Berechtigt: die Person selbst, ein Elternteil (Verwandtschaft in beide
 * Richtungen) und die Verwaltung. Ohne Bus bei der Ausfahrt bleibt nur Privat.
 */
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { ausfahrt_id, mitglied_id } = body;
    const transport = body?.transport === 'Bus' ? 'Bus' : 'Privat';
    if (!ausfahrt_id || !mitglied_id) {
      return Response.json({ error: 'ausfahrt_id und mitglied_id fehlen' }, { status: 400 });
    }

    const S = base44.asServiceRole.entities;
    const mein = await loeseMeinMitglied(base44, user).catch(() => null);

    let erlaubt = istVerwaltung(user);
    if (!erlaubt && mein) {
      if (mein.id === mitglied_id) {
        erlaubt = true;
      } else {
        const [hin, zurueck] = await Promise.all([
          S.Verwandtschaft.filter({ mitglied_id: mein.id }).catch(() => []),
          S.Verwandtschaft.filter({ verwandter_id: mein.id }).catch(() => []),
        ]);
        const familie = new Set([
          ...(hin || []).map((v) => v.verwandter_id),
          ...(zurueck || []).map((v) => v.mitglied_id),
        ]);
        erlaubt = familie.has(mitglied_id);
      }
    }
    if (!erlaubt) {
      return Response.json({ error: 'Keine Berechtigung für diese Anmeldung' }, { status: 403 });
    }

    const ausfahrt = await S.Ausfahrt.get(ausfahrt_id).catch(() => null);
    if (!ausfahrt) return Response.json({ error: 'Ausfahrt nicht gefunden' }, { status: 404 });
    if (transport === 'Bus' && ausfahrt.bus_benoetigt === false) {
      return Response.json({ error: 'Für diese Ausfahrt ist kein Bus geplant' }, { status: 400 });
    }

    const anmeldungen = await S.AusfahrtAnmeldung.filter({
      ausfahrt_id,
      mitglied_id,
      status: 'Angemeldet',
    }).catch(() => []);
    const anmeldung = (anmeldungen || [])[0];
    if (!anmeldung) {
      return Response.json({ error: 'Keine aktive Anmeldung gefunden' }, { status: 404 });
    }

    await S.AusfahrtAnmeldung.update(anmeldung.id, { transport });
    return Response.json({ ok: true, transport, anmeldung_id: anmeldung.id });
  } catch (e) {
    console.error('wechsleTransportSicher:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
