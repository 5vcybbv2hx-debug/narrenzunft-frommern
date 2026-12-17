import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';
import { sendePush, holeIdsMitAppKonto } from '../../shared/pushSenden.ts';
import { istVerwaltung } from '../../shared/mitgliedBerechtigung.ts';
import { ladeAufsichtsDaten, berechneOffeneFaelle } from '../../shared/aufsichtsFaelle.ts';

/**
 * Tägliche Erinnerungen der Zunft-App (Vorgabe Pierre 17.12.2026).
 *
 * Läuft einmal täglich per Workflow. Vier Erinnerungen:
 *  1. Aufsicht fehlt: Ausfahrt in 3 Tagen, Kind ohne bestätigte Aufsicht -> Eltern
 *  2. Anmeldeschluss: Anmeldefenster endet in 2 Tagen -> alle ohne Anmeldung
 *  3. Bus voll: mehr Bus-Anmeldungen als Plätze -> Busverantwortliche
 *  4. Arbeitsdienst: Dienst in 2 Tagen -> alle Eingeteilten
 *
 * Jede Push hat einen Deeplink (route). Doppelversand verhindert
 * PushErinnerungLog über den Schlüssel.
 */
const heuteISO = () => new Date().toISOString().split('T')[0];

function plusTage(iso, tage) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + tage);
  return d.toISOString().split('T')[0];
}

function datumKurz(iso) {
  const d = String(iso || '').slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.` : '';
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (!istVerwaltung(user)) {
      return Response.json({ error: 'Nur Vorstand/Stellv./Admin (Workflow)' }, { status: 403 });
    }

    const S = base44.asServiceRole.entities;
    const heute = heuteISO();
    const in2 = plusTage(heute, 2);
    const in3 = plusTage(heute, 3);

    const logs = await S.PushErinnerungLog.list('-created_date', 500).catch(() => []);
    const gesendet = new Set((logs || []).map((l) => l.schluessel));

    const bericht = { aufsicht: 0, anmeldeschluss: 0, bus: 0, arbeitsdienst: 0, uebersprungen: 0 };

    async function merke(schluessel, typ, empfaenger) {
      try {
        await S.PushErinnerungLog.create({
          schluessel,
          typ,
          empfaenger: Array.isArray(empfaenger) ? empfaenger.join(',') : String(empfaenger || ''),
          gesendet_am: new Date().toISOString(),
        });
      } catch (e) {
        console.error('Log schreiben:', e);
      }
      gesendet.add(schluessel);
    }

    // 1) Aufsicht fehlt, Ausfahrt in 3 Tagen
    try {
      const daten = await ladeAufsichtsDaten(base44);
      const faelle = berechneOffeneFaelle(daten).filter(
        (f) => f.ausfahrt?.datum === in3 && f.auftragStatus !== 'Bestätigt'
      );
      for (const f of faelle) {
        const schluessel = `aufsicht:${f.ausfahrt.id}:${f.kind.id}`;
        if (gesendet.has(schluessel)) { bericht.uebersprungen += 1; continue; }
        const ids = (f.elternIds || []).filter(Boolean);
        if (!ids.length) continue;
        const erg = await sendePush(
          ids,
          'Aufsicht fehlt',
          `${f.kind.vorname || 'Dein Kind'} fährt am ${datumKurz(f.ausfahrt.datum)} nach ${f.ausfahrt.titel || f.ausfahrt.ort || ''}. Bitte trage die Aufsicht ein.`,
          { route: '/offene-aufsichten' }
        );
        if (erg?.erfolg) { await merke(schluessel, 'aufsicht', ids); bericht.aufsicht += 1; }
      }
    } catch (e) { console.error('Aufsicht-Erinnerung:', e); }

    // 2) Anmeldeschluss in 2 Tagen
    try {
      const ausfahrten = await S.Ausfahrt.list('datum', 200).catch(() => []);
      const faellig = (ausfahrten || []).filter(
        (a) => a?.anmeldung_ende === in2 && a.status !== 'Abgesagt' && a.datum >= heute
      );
      for (const a of faellig) {
        const schluessel = `anmeldeschluss:${a.id}`;
        if (gesendet.has(schluessel)) { bericht.uebersprungen += 1; continue; }
        const alle = await S.Mitglied.list('-created_date', 1000).catch(() => []);
        const aktiv = (alle || []).filter(
          (m) => m.user_id && m.archiviert !== true && !m.todesdatum && m.mitgliedsstatus !== 'Passiv'
        );
        const anm = await S.AusfahrtAnmeldung.filter({ ausfahrt_id: a.id }).catch(() => []);
        const angemeldet = new Set((anm || []).filter((x) => x.status !== 'Abgemeldet').map((x) => x.mitglied_id));
        const offen = aktiv.filter((m) => !angemeldet.has(m.id)).map((m) => m.id);
        if (!offen.length) continue;
        const erg = await sendePush(
          offen,
          'Anmeldung schließt',
          `Für ${a.titel || 'die Ausfahrt'} am ${datumKurz(a.datum)} endet die Anmeldung in zwei Tagen.`,
          { route: `/ausfahrten/${a.id}` }
        );
        if (erg?.erfolg) { await merke(schluessel, 'anmeldeschluss', offen); bericht.anmeldeschluss += 1; }
      }
    } catch (e) { console.error('Anmeldeschluss-Erinnerung:', e); }

    // 3) Bus voll
    try {
      const ausfahrten = await S.Ausfahrt.list('datum', 200).catch(() => []);
      const relevant = (ausfahrten || []).filter(
        (a) => a?.datum && a.datum >= heute && a.status !== 'Abgesagt' && a.bus_benoetigt !== false && Number(a.bus_kapazitaet) > 0
      );
      for (const a of relevant) {
        const schluessel = `busvoll:${a.id}`;
        if (gesendet.has(schluessel)) { bericht.uebersprungen += 1; continue; }
        const anm = await S.AusfahrtAnmeldung.filter({ ausfahrt_id: a.id }).catch(() => []);
        const bus = (anm || []).filter((x) => x.status !== 'Abgemeldet' && x.transport === 'Bus').length;
        if (bus <= Number(a.bus_kapazitaet)) continue;
        const verant = await holeIdsMitAppKonto(S, a.bus_verantwortliche || []);
        if (!verant.length) continue;
        const erg = await sendePush(
          verant,
          'Bus ist voll',
          `${a.titel || 'Ausfahrt'} am ${datumKurz(a.datum)}: ${bus} Anmeldungen bei ${a.bus_kapazitaet} Plätzen.`,
          { route: `/ausfahrten/${a.id}` }
        );
        if (erg?.erfolg) { await merke(schluessel, 'bus', verant); bericht.bus += 1; }
      }
    } catch (e) { console.error('Bus-Erinnerung:', e); }

    // 4) Arbeitsdienst in 2 Tagen
    try {
      const dienste = await S.Arbeitsdienst.list('datum', 500).catch(() => []);
      const faellig = (dienste || []).filter((d) => d?.datum === in2 && d.status !== 'Abgesagt');
      for (const d of faellig) {
        const schluessel = `dienst:${d.id}`;
        if (gesendet.has(schluessel)) { bericht.uebersprungen += 1; continue; }
        const zuw = await S.ArbeitsdienstZuweisung.filter({ arbeitsdienst_id: d.id }).catch(() => []);
        const ids = [...new Set((zuw || [])
          .filter((z) => z.status !== 'Abgesagt' && z.mitglied_id)
          .map((z) => String(z.mitglied_id)))];
        if (d.verantwortlicher_id) ids.push(String(d.verantwortlicher_id));
        const mitKonto = await holeIdsMitAppKonto(S, [...new Set(ids)]);
        if (!mitKonto.length) continue;
        const erg = await sendePush(
          mitKonto,
          'Arbeitsdienst übermorgen',
          `${d.titel || 'Arbeitsdienst'} am ${datumKurz(d.datum)}${d.uhrzeit ? ` um ${d.uhrzeit}` : ''}${d.ort ? ` in ${d.ort}` : ''}.`,
          { route: '/arbeitsdienste' }
        );
        if (erg?.erfolg) { await merke(schluessel, 'arbeitsdienst', mitKonto); bericht.arbeitsdienst += 1; }
      }
    } catch (e) { console.error('Arbeitsdienst-Erinnerung:', e); }

    return Response.json({ ok: true, heute, ...bericht });
  } catch (e) {
    console.error('erinnereFaelliges:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
