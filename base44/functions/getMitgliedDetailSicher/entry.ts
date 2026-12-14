import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import { istElternVon } from '../../shared/mitgliedBerechtigung.ts';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { mitglied_id } = await req.json();
    if (!mitglied_id) {
      return Response.json({ error: 'mitglied_id erforderlich' }, { status: 400 });
    }

    // 1. Zielmitglied laden
    const zielMResp = await base44.asServiceRole.entities.Mitglied.filter({ id: mitglied_id });
    const zielMitglied = zielMResp[0];
    if (!zielMitglied) {
      return Response.json({ error: 'Mitglied nicht gefunden' }, { status: 404 });
    }

    // 2. Eigenes Mitglied ermitteln
    const eigeneMResp = await base44.asServiceRole.entities.Mitglied.filter({ user_id: user.id });
    const eigenMitglied = eigeneMResp[0];

    // 3. Berechtigung prüfen
    const isAdmin = user.role === 'admin' || user.role === 'vorstand' || user.role === 'stellv_vorstand';
    const isEltern = user.role === 'elternkonto';
    const isSpartenleiter = user.role === 'spartenleiter';
    
    let darfSehen = false;
    let darfSensitiveSehen = false;

    // Admin/Vorstand sieht alles
    if (isAdmin) {
      darfSehen = true;
      darfSensitiveSehen = true;
    }
    // Eigenes Profil
    else if (eigenMitglied && eigenMitglied.id === mitglied_id) {
      darfSehen = true;
      // Bankverbindung sieht das Mitglied nicht — nur Vorstand/Kassierer/Admin
      darfSensitiveSehen = true;
    }
    // Elternkonto: eigene Kinder
    else if (isEltern && eigenMitglied) {
      // Nur verwaltungsseitig gepflegte (oder über familie_id bestätigte)
      // Verwandtschaften zählen — selbst angelegte Zeilen sind fälschbar.
      const isFamilienMitglied = await istElternVon(base44, eigenMitglied.id, mitglied_id, user.id);
      if (isFamilienMitglied) {
        darfSehen = true;
        darfSensitiveSehen = false; // Kinderdaten, aber nicht alle Bankdaten
      }
    }
    // Spartenleiter: nur minimale Daten von Sparte-Mitgliedern
    else if (isSpartenleiter && eigenMitglied) {
      // Gruppen-Verantwortung serverseitig aus der Haesgruppe prüfen — das Feld
      // spartenleiter_haesgruppen_ids am Mitglied ist selbst beschreibbar.
      const gruppen = await base44.asServiceRole.entities.Haesgruppe.list('name', 250).catch(() => []);
      const meineGruppen = (gruppen || [])
        .filter(g => (Array.isArray(g.verantwortliche_ids) && g.verantwortliche_ids.includes(eigenMitglied.id))
          || g.verantwortlicher_id === eigenMitglied.id)
        .map(g => g.id);
      const istInSpartenleiterSparte = meineGruppen.includes(zielMitglied.haesgruppe_id) ||
        (zielMitglied.haesgruppen_ids || []).some(id => meineGruppen.includes(id));
      if (istInSpartenleiterSparte) {
        darfSehen = true;
        darfSensitiveSehen = false;
      }
    }

    if (!darfSehen) {
      return Response.json({ error: 'Kein Zugriff auf dieses Mitglied' }, { status: 403 });
    }

    // 4. Daten laden je nach Berechtigung
    const [haes, ehrungen, beitraege] = await Promise.all([
      base44.asServiceRole.entities.Haes.filter({ aktueller_besitzer_id: mitglied_id }),
      base44.asServiceRole.entities.Ehrung.filter({ mitglied_id: mitglied_id }),
      darfSensitiveSehen ? base44.asServiceRole.entities.Beitrag.filter({ mitglied_id: mitglied_id }) : Promise.resolve([]),
    ]);

    // 5. Antwort je nach Berechtigung staffeln
    const mitgliedData = {
      id: zielMitglied.id,
      vorname: zielMitglied.vorname,
      nachname: zielMitglied.nachname,
      mitgliedsstatus: zielMitglied.mitgliedsstatus,
      geburtsdatum: zielMitglied.geburtsdatum,
      eintrittsdatum: zielMitglied.eintrittsdatum,
      email: zielMitglied.email,
      telefon: zielMitglied.telefon,
      profilbild_url: zielMitglied.profilbild_url,
    };

    // Für Admin/eigenes Profil: zusätzliche Daten
    if (darfSensitiveSehen) {
      mitgliedData.strasse = zielMitglied.strasse;
      mitgliedData.plz = zielMitglied.plz;
      mitgliedData.ort = zielMitglied.ort;
      mitgliedData.notfallkontakt_name = zielMitglied.notfallkontakt_name;
      mitgliedData.notfallkontakt_telefon = zielMitglied.notfallkontakt_telefon;
      // Bankverbindung/SEPA: ausschließlich Vorstand, Stellv., Kassierer, Admin —
      // gelesen aus der geschützten Entity MitgliedBankverbindung (Fallback: alte
      // Mitglied-Felder, bis die Migration gelaufen ist). Eigenes Profil und
      // Elternansicht erhalten bewusst keine Bankdaten.
      const BANK_ROLLEN = ['admin', 'vorstand', 'stellv_vorstand', 'kassierer'];
      if (BANK_ROLLEN.includes(user.role)) {
        let bank = null;
        try {
          const treffer = await base44.asServiceRole.entities.MitgliedBankverbindung.filter({ mitglied_id: zielMitglied.id });
          bank = treffer?.[0] || null;
        } catch (e) { /* Entity evtl. noch nicht vorhanden */ }
        mitgliedData.iban = bank?.iban || zielMitglied.iban || '';
        mitgliedData.kontoinhaber = bank?.kontoinhaber || zielMitglied.kontoinhaber || '';
        mitgliedData.sepa_mandatnummer = bank?.sepa_mandatnummer || zielMitglied.sepa_mandatnummer || '';
        mitgliedData.bankname = bank?.bankname || zielMitglied.bankname || '';
        mitgliedData.sepa_mandatdatum = bank?.sepa_mandatdatum || zielMitglied.sepa_mandatdatum || '';
      }
      mitgliedData.notizen = zielMitglied.notizen;
      mitgliedData.haesgruppen_ids = zielMitglied.haesgruppen_ids;
      mitgliedData.app_rolle = zielMitglied.app_rolle;
    }

    return Response.json({
      mitglied: mitgliedData,
      haes,
      ehrungen,
      beitraege: darfSensitiveSehen ? beitraege : [],
      darfBearbeiten: darfSensitiveSehen,
    });
  } catch (error) {
    console.error(error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});