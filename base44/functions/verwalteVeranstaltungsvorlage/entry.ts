import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { istVerwaltung } from '../../shared/mitgliedBerechtigung.ts';

/**
 * Veranstaltungsvorlagen speichern und löschen (Vorgabe Pierre 18.12.2026).
 *
 * Die Vorlagen hängen an der Entity Veranstaltungsvorlage, deren RLS nur
 * admin/vorstand/stellv_vorstand schreiben lässt. Kim Eppler pflegt die
 * Vorlagen, hat aber eine andere System-Rolle. Statt die RLS für alle zu
 * öffnen, läuft das Schreiben über diese Function mit einer engen Freigabeliste.
 *
 * Erlaubt: Verwaltung (admin/vorstand/stellv.) sowie die hier eingetragenen
 * Personen (Login-ID oder E-Mail). Alles andere wird abgewiesen.
 */
const ZUSATZ_ERLAUBT = [
  '6a8596caf1fb995d0104dd3b', // Kim Eppler (Login-ID)
];
const ZUSATZ_EMAILS = ['nzfrommern@gmx.de'];

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });

    const erlaubt =
      istVerwaltung(user) ||
      ZUSATZ_ERLAUBT.includes(String(user.id)) ||
      ZUSATZ_EMAILS.includes(String(user.email || '').toLowerCase());
    if (!erlaubt) {
      return Response.json({
        error: 'Keine Berechtigung — Vorlagen dürfen nur die Verwaltung und freigegebene Personen ändern.',
      }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const { aktion, id } = body || {};
    // Der Aufrufer schickt die Felder als `daten`; `vorlage` bleibt als
    // Altlast-Schlüssel akzeptiert, damit ältere Clients nicht brechen.
    const daten = body?.daten || body?.vorlage || null;
    const S = base44.asServiceRole.entities;

    if (aktion === 'loeschen') {
      if (!id) return Response.json({ error: 'id fehlt' }, { status: 400 });
      const vorhanden = await S.Veranstaltungsvorlage.get(id)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!vorhanden) return Response.json({ error: 'Vorlage nicht gefunden' }, { status: 404 });
      await S.Veranstaltungsvorlage.delete(id);
      return Response.json({ ok: true });
    }

    if (aktion === 'speichern') {
      if (!daten || typeof daten !== 'object') return Response.json({ error: 'daten fehlen' }, { status: 400 });
      const name = String(daten.name || '').trim();
      if (name.length < 2) return Response.json({ error: 'Die Vorlage braucht einen Namen.' }, { status: 400 });

      const patch = { ...daten, name };
      // Systemfelder nie aus dem Browser übernehmen
      delete patch.id;
      delete patch.created_date;
      delete patch.updated_date;
      delete patch.created_by_id;

      const vorlage = id
        ? await S.Veranstaltungsvorlage.update(id, patch)
        : await S.Veranstaltungsvorlage.create(patch);
      return Response.json({ ok: true, vorlage });
    }

    return Response.json({ error: 'Unbekannte Aktion' }, { status: 400 });
  } catch (e) {
    console.error('verwalteVeranstaltungsvorlage:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
// Ende verwalteVeranstaltungsvorlage