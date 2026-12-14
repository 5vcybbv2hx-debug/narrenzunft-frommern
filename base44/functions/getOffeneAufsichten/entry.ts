import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';
import {
  ladeAufsichtsDaten,
  berechneOffeneFaelle,
  gruppiereNachAusfahrt,
} from '../../shared/aufsichtsFaelle.ts';

/**
 * Liefert für die angemeldete Person alle kommenden Ausfahrten, bei denen ein
 * Kind aus ihrer Familie angemeldet ist, aber keine Aufsicht eingetragen wurde.
 *
 * Grundlage: base44/shared/aufsichtsFaelle.ts (gleiche Logik wie die
 * Prüf-Function pruefeU18Aufsicht, damit App und Prüfbericht nie auseinanderlaufen).
 */
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const S = base44.asServiceRole.entities;
    let mein = (await S.Mitglied.filter({ user_id: user.id }))?.[0] || null;
    if (!mein && user.email) {
      const perMail = await S.Mitglied.filter({ email: user.email });
      // Nur freie Profile oder das eigene Konto — nie ein fremd verknüpftes Profil.
      const frei = (perMail || []).filter((m) => !m.user_id || m.user_id === user.id);
      if (frei.length === 1) mein = frei[0];
    }
    if (!mein) {
      return Response.json({ erfolg: true, mein: null, anzahl: 0, gruppen: [] });
    }

    const daten = await ladeAufsichtsDaten(base44);
    const alle = berechneOffeneFaelle(daten);

    // Nur Fälle, bei denen ich als erwachsenes Familienmitglied infrage komme.
    const meine = alle.filter((f) => (f.elternIds || []).includes(mein.id));
    const gruppen = gruppiereNachAusfahrt(meine).map((g) => ({
      ...g,
      ichAngemeldet: (daten.anmByAusfahrt.get(g.ausfahrt.id) || [])
        .some((a) => a.mitglied_id === mein.id),
    }));

    return Response.json({
      erfolg: true,
      stand: daten.heute,
      mein: {
        id: mein.id,
        name: `${mein.vorname || ''} ${mein.nachname || ''}`.trim(),
      },
      anzahl: meine.length,
      gruppen,
    });
  } catch (e) {
    console.error('getOffeneAufsichten:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}