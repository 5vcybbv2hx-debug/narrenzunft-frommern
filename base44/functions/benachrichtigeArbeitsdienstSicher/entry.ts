import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { istVerwaltung } from '../../shared/mitgliedBerechtigung.ts';
import { sendePush } from '../../shared/pushSenden.ts';

/**
 * Push an die eingeteilten Helfer eines Arbeitsdienstes (Vorgabe Owner 29.12.2026).
 *
 * Parameter (eines von beiden):
 *   arbeitsdienst_id  – ein einzelner Dienst
 *   veranstaltung_id  – alle Dienste dieses Termins
 *
 * Ablauf: Zuweisungen mit Status "Bestätigt" lesen, über mitglied_id das Mitglied
 * und dessen E-Mail auflösen, dazu den verknüpften App-Benutzer suchen
 * (Mitglied.user_id oder AppUser mit gleicher E-Mail). Nur wer ein App-Konto hat,
 * kann die Push-Nachricht bekommen; alle anderen werden als "ohne App-Zugang"
 * gezählt und separat zurückgegeben.
 *
 * Nur Verwaltung (admin/vorstand/stellv_vorstand) darf die Function aufrufen.
 */

const STATUS_BESTAETIGT = 'Bestätigt';

const datumKurz = (iso) => {
  const d = String(iso || '').slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}` : '';
};

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });
    if (!istVerwaltung(user)) {
      return Response.json({
        error: 'Keine Berechtigung — Push an Eingeteilte dürfen nur Verwaltung und Vorstand senden.',
      }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const arbeitsdienstId = String(body?.arbeitsdienst_id || '').trim();
    const veranstaltungId = String(body?.veranstaltung_id || '').trim();
    if (!arbeitsdienstId && !veranstaltungId) {
      return Response.json({ error: 'arbeitsdienst_id oder veranstaltung_id fehlt' }, { status: 400 });
    }

    const S = base44.asServiceRole.entities;

    const dienste = arbeitsdienstId
      ? [await S.Arbeitsdienst.get(arbeitsdienstId).catch((e) => (e.status === 404 ? null : Promise.reject(e)))].filter(Boolean)
      : (await S.Arbeitsdienst.filter({ veranstaltung_id: veranstaltungId }) || []);

    if (!dienste.length) {
      return Response.json({ error: 'Kein Arbeitsdienst gefunden' }, { status: 404 });
    }

    const zuweisungen = await S.ArbeitsdienstZuweisung.filter({
      arbeitsdienst_id: { $in: dienste.map((d) => d.id) },
      status: STATUS_BESTAETIGT,
    }) || [];

    if (!zuweisungen.length) {
      return Response.json({
        ok: true,
        gesamt: 0,
        empfaenger: 0,
        benachrichtigt: 0,
        ohne_app_zugang: 0,
        ohne_app_namen: [],
        hinweis: 'Für diesen Termin ist noch niemand bestätigt eingeteilt.',
      });
    }

    const mitgliedIds = [...new Set(zuweisungen.map((z) => String(z.mitglied_id || '')).filter(Boolean))];
    const mitglieder = mitgliedIds.length
      ? (await S.Mitglied.filter({ id: { $in: mitgliedIds } }) || [])
      : [];
    const mitgliedMap = new Map(mitglieder.map((m) => [String(m.id), m]));

    // App-Benutzer: über die Login-ID am Mitglied oder über die gleiche E-Mail.
    const userIds = new Set();
    const userEmails = new Set();
    for (let skip = 0; ; skip += 200) {
      const seite = await S.User.list('created_date', 200, skip).catch(() => []);
      (seite || []).forEach((u) => {
        if (u?.id) userIds.add(String(u.id));
        if (u?.email) userEmails.add(String(u.email).toLowerCase().trim());
      });
      if (!seite || seite.length < 200) break;
    }

    const hatAppZugang = (m) => {
      if (!m) return false;
      if (m.user_id && userIds.has(String(m.user_id))) return true;
      const mail = String(m.email || '').toLowerCase().trim();
      return !!mail && userEmails.has(mail);
    };

    const gesehen = new Set();
    const ohneAppNamen = [];
    const proDienst = [];
    let benachrichtigt = 0;
    let empfaengerGesamt = 0;

    for (const dienst of dienste) {
      const ids = [...new Set(
        zuweisungen
          .filter((z) => String(z.arbeitsdienst_id) === String(dienst.id))
          .map((z) => String(z.mitglied_id || ''))
          .filter(Boolean)
      )];
      if (!ids.length) continue;

      const erreichbar = [];
      for (const id of ids) {
        const m = mitgliedMap.get(id);
        if (hatAppZugang(m)) {
          erreichbar.push(id);
        } else if (!gesehen.has(`ohne_${id}`)) {
          gesehen.add(`ohne_${id}`);
          const name = m ? `${m.vorname || ''} ${m.nachname || ''}`.trim() : '';
          ohneAppNamen.push(name || 'Unbekanntes Mitglied');
        }
      }

      if (!erreichbar.length) {
        proDienst.push({ dienst: dienst.titel, empfaenger: 0, gesendet: 0 });
        continue;
      }

      empfaengerGesamt += erreichbar.length;

      const titel = `Arbeitsdienst ${dienst.titel || ''}`.trim();
      const wann = [datumKurz(dienst.datum), dienst.uhrzeit].filter(Boolean).join(', ');
      const text = [wann, dienst.titel].filter(Boolean).join(' · ')
        + (dienst.ort ? ` · ${dienst.ort}` : '');
      // Deeplink: bei einem Termin auf die Veranstaltung, sonst auf den Dienst selbst.
      const route = veranstaltungId || dienst.veranstaltung_id
        ? `/veranstaltungen/${veranstaltungId || dienst.veranstaltung_id}`
        : `/arbeitsdienste/${dienst.id}`;

      const res = await sendePush(erreichbar, titel, text, { route });
      const ungueltig = new Set((res?.invalid || []).map(String));
      const gesendet = res?.erfolg ? erreichbar.filter((id) => !ungueltig.has(id)).length : 0;
      benachrichtigt += gesendet;
      proDienst.push({ dienst: dienst.titel, empfaenger: erreichbar.length, gesendet, fehler: res?.erfolg ? null : res?.grund });
    }

    return Response.json({
      ok: true,
      gesamt: mitgliedIds.length,
      empfaenger: empfaengerGesamt,
      benachrichtigt,
      ohne_app_zugang: ohneAppNamen.length,
      ohne_app_namen: ohneAppNamen,
      pro_dienst: proDienst,
    });
  } catch (e) {
    console.error('benachrichtigeArbeitsdienstSicher:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}