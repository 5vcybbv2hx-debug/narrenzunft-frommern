import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Redeploy-Trigger: Feld-Projektion im Admin-Pfad + Bulk-Loads im Mitglied-Pfad (Commit 89d228b)

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const isAdminUser = ['vorstand', 'stellv_vorstand', 'admin'].includes(user.role);

    // Admin-Dashboard
    if (isAdminUser) {
      const [mitgliederRaw, veranstaltungenRaw, arbeitsdiensteRaw] = await Promise.all([
        base44.asServiceRole.entities.Mitglied.list('nachname', 1000),
        base44.asServiceRole.entities.Veranstaltung.list('-datum', 100),
        base44.asServiceRole.entities.Arbeitsdienst.list('-datum', 100),
      ]);

      // Feld-Projektion: Das Frontend nutzt nur diese Felder — das Antwort-Payload
      // sinkt damit von mehreren MB auf wenige KB (wichtig bei vielen Nutzern).
      // Ehrungen/Beitraege/Haesgruppen wurden im Frontend nie verwendet (totes Gewicht).
      return Response.json({
        erfolg: true,
        dashboard: 'admin',
        mitglieder: mitgliederRaw.map(m => ({
          id: m.id, vorname: m.vorname, nachname: m.nachname,
          geburtsdatum: m.geburtsdatum, archiviert: m.archiviert,
          mitgliedsstatus: m.mitgliedsstatus, user_id: m.user_id,
        })),
        veranstaltungen: veranstaltungenRaw.map(v => ({
          id: v.id, titel: v.titel, datum: v.datum, ort: v.ort, typ: v.typ,
        })),
        arbeitsdienste: arbeitsdiensteRaw.map(d => ({
          id: d.id, titel: d.titel, datum: d.datum, uhrzeit: d.uhrzeit,
          ort: d.ort, benoetigte_personen: d.benoetigte_personen, status: d.status,
        })),
      });
    }

    // Mitglied-Dashboard: nur eigene Daten
    const myMitgliedResp = await base44.asServiceRole.entities.Mitglied.filter({ user_id: user.id });
    const myMitglied = myMitgliedResp[0];

    if (!myMitglied) {
      return Response.json({
        erfolg: true,
        dashboard: 'mitglied',
        myMitglied: null,
        termine: [],
        dienste: [],
        ehrungen: [],
      });
    }

    // Lokales Datum in der Vereins-Zeitzone (Europe/Berlin), NICHT UTC — sonst würden
    // 'kommende Termine' in den frühen Morgenstunden am falschen Tag gefiltert.
    const heute = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());

    // Eigene Termine laden
    const alleAnmeldungen = await base44.asServiceRole.entities.KalenderAnmeldung.filter({
      mitglied_id: myMitglied.id,
    });
    // Bulk-Load statt einer Abfrage pro Termin-ID (weniger Runden bei Last)
    const terminIds = new Set(alleAnmeldungen.map(a => a.termin_id));
    let termine = [];
    if (terminIds.size > 0) {
      const alleTermine = await base44.asServiceRole.entities.KalenderTermin.list('datum', 500);
      termine = alleTermine
        .filter(t => terminIds.has(t.id) && t.datum >= heute)
        .slice(0, 10);
    }

    // Eigene Arbeitsdienste laden
    const zuweisungen = await base44.asServiceRole.entities.ArbeitsdienstZuweisung.filter({
      mitglied_id: myMitglied.id,
    });
    const dienstIds = new Set(zuweisungen.map(z => z.arbeitsdienst_id));
    let dienste = [];
    if (dienstIds.size > 0) {
      const alleDienste = await base44.asServiceRole.entities.Arbeitsdienst.list('-datum', 300);
      dienste = alleDienste
        .filter(d => dienstIds.has(d.id) && d.datum >= heute)
        .slice(0, 10);
    }

    // Eigene Ehrungen laden — die fünf ersten kommen direkt per Limit aus der Abfrage
    const ehrungenPage = await base44.asServiceRole.entities.Ehrung.filter(
      { mitglied_id: myMitglied.id },
      { limit: 5 },
    );
    const ehrungen = ehrungenPage.items || ehrungenPage;

    return Response.json({
      erfolg: true,
      dashboard: 'mitglied',
      myMitglied,
      termine,
      dienste,
      ehrungen,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    console.error('[getDashboardSicher]', msg);
    return Response.json({ erfolg: false, error: msg }, { status: 500 });
  }
});