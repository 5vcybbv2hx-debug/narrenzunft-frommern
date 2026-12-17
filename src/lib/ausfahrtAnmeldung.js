import { base44 } from '@/api/base44Client';

/**
 * Meldet ein Mitglied SICHER für eine Ausfahrt an:
 * Vor dem Anlegen wird geprüft, ob für das Mitglied bereits eine
 * AKTIVE Anmeldung (status !== 'Abgemeldet') für diese Ausfahrt existiert.
 * Damit ist garantiert, dass jedes Mitglied nur einmal pro Ausfahrt
 * aktiv angemeldet ist — egal von welcher Stelle (Detail, Liste, Kalender).
 *
 * Rückgabe: { bereitsAngemeldet: boolean, anmeldung }
 */
export async function meldeAnAusfahrtSicher({ ausfahrtId, mitgliedId, transport = 'Bus', durchAdminName = null }) {
  if (!ausfahrtId || !mitgliedId) throw new Error('ausfahrtId und mitgliedId sind erforderlich');

  // Ohne Bus gibt es keine Busfahrt: Anmeldungen landen dann immer auf 'Privat',
  // egal welche Stelle der App die Anmeldung auslöst (Vorgabe Pierre 17.12.).
  if (transport === 'Bus') {
    const ausfahrt = await base44.entities.Ausfahrt.get(ausfahrtId);
    if (ausfahrt?.bus_benoetigt === false) transport = 'Privat';
  }

  // Ohne Geburtsdatum ist die U18-Pruefung nicht moeglich (Vorgabe Pierre 11.12.):
  // dann darf niemand angemeldet werden, sonst entfaellt der Erziehungsauftrag still.
  const person = (await base44.entities.Mitglied.filter({ id: mitgliedId }))?.[0];
  if (!person?.geburtsdatum) {
    const wer = person ? `${person.vorname || ''} ${person.nachname || ''}`.trim() : 'Dieses Mitglied';
    throw new Error(`Anmeldung nicht möglich: bei ${wer} fehlt das Geburtsdatum. Bitte zuerst im Profil ergänzen.`);
  }

  // Ohne Bus gibt es nur Privatfahrt (Regel 04.11.2026). Zentrale Sperre hier,
  // weil jede Anmeldung über diesen Helfer läuft – die Knöpfe allein reichten
  // nicht (Fall Fackel-/Jubiläumsumzug, 17.12.).
  const fahrt = (await base44.entities.Ausfahrt.filter({ id: ausfahrtId }))?.[0];
  const transportSicher = fahrt && fahrt.bus_benoetigt === false ? 'Privat' : transport;

  const vorhandene = await base44.entities.AusfahrtAnmeldung.filter({
    ausfahrt_id: ausfahrtId,
    mitglied_id: mitgliedId,
  });
  const aktiv = (vorhandene || []).find((a) => a.status !== 'Abgemeldet');
  if (aktiv) return { bereitsAngemeldet: true, anmeldung: aktiv };

  const heute = new Date().toISOString().split('T')[0];
  const anmeldung = await base44.entities.AusfahrtAnmeldung.create({
    ausfahrt_id: ausfahrtId,
    mitglied_id: mitgliedId,
    transport: transportSicher,
    status: 'Angemeldet',
    angemeldet_am: heute,
    anzahl_begleitpersonen: 0,
    begleitpersonen: [],
    is_fremdangemeldet: false,
    ...(durchAdminName
      ? { durch_admin_angemeldet: true, durch_admin_name: durchAdminName }
      : {}),
  });
  // Faehrt ein Erziehungsberechtigter selbst mit, wird keine Aufsicht mehr
  // gebraucht: Erziehungsauftraege zu dieser Veranstaltung loeschen und die
  // Begleitperson informieren. Das Backend prueft selbst, ob die Person
  // tatsaechlich angemeldet ist und ob sie Erziehungsberechtigte/r ist.
  try {
    await base44.functions.invoke('verwalteU18Begleitung', {
      aktion: 'aufsicht_pruefen',
      termin_id: ausfahrtId,
      mitglied_id: mitgliedId,
    });
  } catch (e) { console.error('Aufsicht-Prüfung:', e); }

  return { bereitsAngemeldet: false, anmeldung };
}