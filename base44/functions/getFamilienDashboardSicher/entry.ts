import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import { istVertrauenswuerdigeZeile } from '../../shared/mitgliedBerechtigung.ts';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ erfolg: false, error: 'Nicht authentifiziert' }, { status: 401 });

    // Find Mitglied for current user
    let selbst = null;
    try {
      const byUserId = await base44.asServiceRole.entities.Mitglied.filter({ user_id: user.id });
      if (byUserId && byUserId.length > 0) selbst = byUserId[0];
    } catch (e) { console.error('Mitglied by user_id:', e); }

    if (!selbst) {
      try {
        const byEmail = await base44.asServiceRole.entities.Mitglied.filter({ email: user.email });
        // Nur freie Profile oder das eigene Konto — nie ein fremd verknüpftes Profil.
        const frei = (byEmail || []).filter(m => !m.user_id || m.user_id === user.id);
        if (frei.length > 0) selbst = frei[0];
      } catch (e) { console.error('Mitglied by email:', e); }
    }

    if (!selbst) {
      return Response.json({ erfolg: false, error: 'Kein Mitgliedsprofil gefunden' });
    }

    // Get Verwandtschaft entries for this member (both directions)
    let verwandtschaftenDirect = [];
    let verwandtschaftenReverse = [];
    try {
      verwandtschaftenDirect = await base44.asServiceRole.entities.Verwandtschaft.filter({ mitglied_id: selbst.id });
    } catch (e) { console.error('Verwandtschaft direct:', e); }
    try {
      verwandtschaftenReverse = await base44.asServiceRole.entities.Verwandtschaft.filter({ verwandter_id: selbst.id });
    } catch (e) { console.error('Verwandtschaft reverse:', e); }

    // Combine all relationships (die Zeile wird mitgeführt: nur vertrauenswürdige
    // Zeilen zählen — selbst angelegte Verwandtschaften sind kein Rechte-Nachweis).
    const alleBeziehungen = [];
    for (const v of verwandtschaftenDirect) {
      alleBeziehungen.push({ zeile: v, verwandterId: v.verwandter_id, beziehung: v.beziehung });
    }
    for (const v of verwandtschaftenReverse) {
      let reverseBeziehung = v.beziehung;
      if (v.beziehung === 'Kind') reverseBeziehung = 'Elternteil';
      else if (v.beziehung === 'Elternteil') reverseBeziehung = 'Kind';
      alleBeziehungen.push({ zeile: v, verwandterId: v.mitglied_id, beziehung: reverseBeziehung });
    }

    // Fetch all related members
    const verwandteIds = [...new Set(alleBeziehungen.map(b => b.verwandterId))];
    const verwandteMitglieder = [];
    for (const vid of verwandteIds) {
      try {
        const m = await base44.asServiceRole.entities.Mitglied.get(vid);
        if (m) verwandteMitglieder.push(m);
      } catch (e) { console.error('Verwandter Mitglied:', e); }
    }

    /**
     * Nur die Felder, die das Familien-Dashboard wirklich anzeigt.
     * Adresse, Notizen, Notfallkontakt und Bank-/SEPA-Felder bleiben draußen.
     */
    const oeffentlich = (m) => m ? ({
      id: m.id,
      vorname: m.vorname,
      nachname: m.nachname,
      geburtsdatum: m.geburtsdatum,
      mitgliedsstatus: m.mitgliedsstatus,
      haesgruppe_id: m.haesgruppe_id,
      haesgruppen_ids: m.haesgruppen_ids,
      telefon: m.telefon,
      email: m.email,
      profilbild_url: m.profilbild_url,
    }) : null;

    /**
     * Von der Verwaltung gepflegt oder gemeinsame familie_id — sonst nicht
     * vertrauenswürdig. Die Verwaltung pflegt die Verwandtschaften selbst und
     * darf ohnehin alle Mitglieder sehen.
     */
    const istVerwaltung = ['admin', 'vorstand', 'stellv_vorstand'].includes(user.role);
    const vertrauenswuerdig = (b) => {
      const partner = verwandteMitglieder.find(m => m.id === b.verwandterId);
      if (!partner) return false;
      return istVerwaltung || istVertrauenswuerdigeZeile(b.zeile, selbst, partner, user.id);
    };

    // Categorize by relationship type
    const ehepartner = oeffentlich(verwandteMitglieder.find(m =>
      alleBeziehungen.some(b => b.beziehung === 'Ehepartner/in' && b.verwandterId === m.id && vertrauenswuerdig(b))
    ));

    const kinder = alleBeziehungen
      .filter(b => b.beziehung === 'Kind' && vertrauenswuerdig(b))
      .map(b => oeffentlich(verwandteMitglieder.find(m => m.id === b.verwandterId)))
      .filter(Boolean);

    const verwandte = alleBeziehungen
      .filter(b => !['Ehepartner/in', 'Kind'].includes(b.beziehung) && vertrauenswuerdig(b))
      .map(b => {
        const m = oeffentlich(verwandteMitglieder.find(x => x.id === b.verwandterId));
        return m ? { ...m, beziehung: b.beziehung } : null;
      })
      .filter(Boolean);

    // Get haes, dienste, ausfahrten for the family
    const familienIds = [selbst.id, ...(ehepartner ? [ehepartner.id] : []), ...kinder.map(k => k.id), ...verwandte.map(v => v.id)];

    let haes = [], dienste = [], ausfahrten = [];
    try {
      const alleHaes = await base44.asServiceRole.entities.Haes.list(500);
      haes = alleHaes.filter(h => familienIds.includes(h.aktueller_besitzer_id));
    } catch (e) { console.error('Haes laden:', e); }

    try {
      const alleDienste = await base44.asServiceRole.entities.Arbeitsdienst.list(500);
      dienste = alleDienste.filter(d => familienIds.includes(d.mitglied_id));
    } catch (e) { console.error('Dienste laden:', e); }

    try {
      const alleAusfahrten = await base44.asServiceRole.entities.AusfahrtAnmeldung.list(500);
      ausfahrten = alleAusfahrten.filter(a => familienIds.includes(a.mitglied_id));
    } catch (e) { console.error('Ausfahrten laden:', e); }

    const isAdmin = ['admin', 'vorstand', 'stellv_vorstand'].includes(user.role);

    return Response.json({
      erfolg: true,
      selbst,
      ehepartner,
      kinder,
      verwandte,
      termine: [],
      dienste,
      haes,
      ausfahrten,
      isAdmin
    });
  } catch (error) {
    return Response.json({ erfolg: false, error: error.message }, { status: 500 });
  }
});