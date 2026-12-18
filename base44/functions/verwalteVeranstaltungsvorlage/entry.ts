import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { istVerwaltung, loeseMeinMitglied } from '../../shared/mitgliedBerechtigung.ts';

/**
 * Veranstaltungsvorlagen speichern und löschen (Vorgabe Pierre 18.12.).
 *
 * Warum eine eigene Function: Die Entity-RLS von Veranstaltungsvorlage erlaubt
 * Schreiben nur der Verwaltung. Freigegebene Einzelpersonen (z. B. Kim Eppler)
 * könnten sonst nichts bearbeiten. Die RLS bleibt deshalb bewusst zu — der
 * Schreibweg läuft über diese Function mit einer Freigabeliste.
 *
 * Freigabe: Verwaltung (admin, vorstand, stellv_vorstand) ODER eine Person aus
 * FREIGABE_NAMEN (Vor-/Nachname, wie im Mitgliedsprofil gepflegt).
 */
const FREIGABE_NAMEN = ['kim eppler'];

function normalisiere(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });

    let darf = istVerwaltung(user);
    if (!darf) {
      const meinMitglied = await loeseMeinMitglied(base44, user);
      const name = normalisiere(`${meinMitglied?.vorname || ''} ${meinMitglied?.nachname || ''}`);
      darf = !!name && FREIGABE_NAMEN.includes(name);
    }
    if (!darf) {
      return Response.json({
        error: 'Keine Berechtigung — Vorlagen dürfen nur die Verwaltung und freigegebene Personen ändern.',
      }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const { aktion, id, daten } = body || {};
    const srv = base44.asServiceRole;

    if (aktion === 'loeschen') {
      if (!id) return Response.json({ error: 'id fehlt' }, { status: 400 });
      const vorhanden = await srv.entities.Veranstaltungsvorlage.get(id)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!vorhanden) return Response.json({ error: 'Vorlage nicht gefunden' }, { status: 404 });
      await srv.entities.Veranstaltungsvorlage.delete(id);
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
        ? await srv.entities.Veranstaltungsvorlage.update(id, patch)
        : await srv.entities.Veranstaltungsvorlage.create(patch);
      return Response.json({ ok: true, vorlage });
    }

    return Response.json({ error: 'Unbekannte Aktion' }, { status: 400 });
  } catch (error) {
    console.error('verwalteVeranstaltungsvorlage:', error);
    return Response.json({ error: error.message || 'Interner Fehler' }, { status: 500 });
  }
}
// Ende verwalteVeranstaltungsvorlage