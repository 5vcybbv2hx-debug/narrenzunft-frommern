import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';
import { istVerwaltung } from '../../shared/mitgliedBerechtigung.ts';

/**
 * Veranstaltungsvorlagen bearbeiten (Vorgabe Pierre 18.12.2026).
 *
 * Die Vorlagen hängen an der Entity Veranstaltungsvorlage, deren RLS nur
 * admin/vorstand/stellv_vorstand schreiben lässt. Kim Eppler pflegt die
 * Vorlagen, hat aber eine andere Rolle. Statt die RLS für alle zu öffnen,
 * läuft das Schreiben über diese Function mit einer engen Freigabeliste.
 *
 * Erlaubt: Verwaltung (admin/vorstand/stellv.) und die hier eingetragenen
 * Personen. Alles andere wird abgewiesen.
 */
const ZUSATZ_ERLAUBT = [
  '6a8596caf1fb995d0104dd3b', // Kim Eppler
];
const ZUSATZ_EMAILS = ['nzfrommern@gmx.de'];

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const erlaubt =
      istVerwaltung(user) ||
      ZUSATZ_ERLAUBT.includes(String(user.id)) ||
      ZUSATZ_EMAILS.includes(String(user.email || '').toLowerCase());
    if (!erlaubt) {
      return Response.json({ error: 'Keine Berechtigung für Vorlagen' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const aktion = body?.aktion;
    const S = base44.asServiceRole.entities;

    if (aktion === 'speichern') {
      const daten = body?.vorlage || {};
      if (!daten.name) return Response.json({ error: 'Name fehlt' }, { status: 400 });
      const gespeichert = body?.id
        ? await S.Veranstaltungsvorlage.update(body.id, daten)
        : await S.Veranstaltungsvorlage.create(daten);
      return Response.json({ ok: true, vorlage: gespeichert });
    }

    if (aktion === 'loeschen') {
      if (!body?.id) return Response.json({ error: 'id fehlt' }, { status: 400 });
      await S.Veranstaltungsvorlage.delete(body.id);
      return Response.json({ ok: true });
    }

    return Response.json({ error: 'Unbekannte Aktion' }, { status: 400 });
  } catch (e) {
    console.error('verwalteVeranstaltungsvorlage:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
