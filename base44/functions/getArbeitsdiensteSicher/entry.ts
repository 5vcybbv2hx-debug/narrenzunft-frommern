import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const isAdmin = ['vorstand', 'stellv_vorstand', 'admin'].includes(user.role);
    const isSpartenleiter = user.role === 'spartenleiter';

    const heute = new Date().toISOString().split('T')[0];

    if (isAdmin) {
      // Admin: alle Dienste + alle Zuweisungen
      const [dienste, zuweisungen, mitglieder, veranstaltungen] = await Promise.all([
        base44.asServiceRole.entities.Arbeitsdienst.list('-datum', 300),
        base44.asServiceRole.entities.ArbeitsdienstZuweisung.list('-created_date', 1000),
        base44.asServiceRole.entities.Mitglied.list('nachname', 1000),
        base44.asServiceRole.entities.Veranstaltung.list('-datum', 300),
      ]);

      return Response.json({
        erfolg: true,
        dienste,
        zuweisungen,
        mitglieder,
        veranstaltungen,
        kannBearbeiten: true,
      });
    }

    // Spartenleiter: nur Dienste eigener Sparten
    const myMitgliedResp = await base44.asServiceRole.entities.Mitglied.filter({ user_id: user.id });
    const myMitglied = myMitgliedResp[0];

    if (!myMitglied && !isAdmin) {
      return Response.json({
        erfolg: true,
        dienste: [],
        zuweisungen: [],
        mitglieder: [],
        kannBearbeiten: false,
      });
    }

    if (isSpartenleiter && myMitglied) {
      // Gruppen-Verantwortung serverseitig aus der Haesgruppe prüfen — das Feld
      // spartenleiter_haesgruppen_ids am Mitglied ist selbst beschreibbar.
      const gruppen = await base44.asServiceRole.entities.Haesgruppe.list('name', 250).catch(() => []);
      const spartenIds = (gruppen || [])
        .filter(g => (Array.isArray(g.verantwortliche_ids) && g.verantwortliche_ids.includes(myMitglied.id))
          || g.verantwortlicher_id === myMitglied.id)
        .map(g => g.id);
      const [alleDienste, allZuweisungen, mitgliederResp, veranstaltungen] = await Promise.all([
        base44.asServiceRole.entities.Arbeitsdienst.list('-datum', 300),
        base44.asServiceRole.entities.ArbeitsdienstZuweisung.list('-created_date', 1000),
        base44.asServiceRole.entities.Mitglied.list('nachname', 1000),
        base44.asServiceRole.entities.Veranstaltung.list('-datum', 300),
      ]);
      const dienste = alleDienste.filter(d => spartenIds.includes(d.haesgruppe_id) || !d.haesgruppe_id);
      const diensteIds = dienste.map(d => d.id);
      const zuweisungen = allZuweisungen.filter(z => diensteIds.includes(z.arbeitsdienst_id));

      // Nur Mitglieder der eigenen Sparten (plus im eigenen Dienst eingeteilte
      // Personen) — nicht die komplette Vereinsliste mit Adress- und Kontaktdaten.
      // Nur die Felder, die die Dienstplanung braucht — keine Adress-, Notfall-
      // oder Bankdaten ganzer Sparten.
      const mitglieder = (mitgliederResp || []).filter(m =>
        m.id === myMitglied.id ||
        (m.haesgruppe_id && spartenIds.includes(m.haesgruppe_id)) ||
        (Array.isArray(m.haesgruppen_ids) && m.haesgruppen_ids.some(id => spartenIds.includes(id))) ||
        zuweisungen.some(z => z.mitglied_id === m.id)
      ).map(m => ({
        id: m.id,
        vorname: m.vorname,
        nachname: m.nachname,
        user_id: m.user_id,
        mitgliedsstatus: m.mitgliedsstatus,
        haesgruppe_id: m.haesgruppe_id,
        haesgruppen_ids: m.haesgruppen_ids,
      }));

      return Response.json({
        erfolg: true,
        dienste,
        zuweisungen,
        mitglieder,
        veranstaltungen,
        kannBearbeiten: true,
      });
    }

    // Normales Mitglied: nur eigene Zuweisungen
    if (myMitglied) {
      const myZuweisungen = await base44.asServiceRole.entities.ArbeitsdienstZuweisung.filter({
        mitglied_id: myMitglied.id,
      });
      const diensteIds = [...new Set(myZuweisungen.map(z => z.arbeitsdienst_id))];
      let dienste = [];
      if (diensteIds.length > 0) {
        const diensteResp = await Promise.all(
          diensteIds.slice(0, 50).map(did => base44.asServiceRole.entities.Arbeitsdienst.filter({ id: did }))
        );
        dienste = diensteResp.map(r => r[0]).filter(Boolean);
      }

      return Response.json({
        erfolg: true,
        dienste,
        zuweisungen: myZuweisungen,
        mitglieder: [myMitglied],
        kannBearbeiten: false,
      });
    }

    return Response.json({
      erfolg: true,
      dienste: [],
      zuweisungen: [],
      mitglieder: [],
      kannBearbeiten: false,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    console.error('[getArbeitsdiensteSicher]', msg);
    return Response.json({ erfolg: false, error: msg }, { status: 500 });
  }
});