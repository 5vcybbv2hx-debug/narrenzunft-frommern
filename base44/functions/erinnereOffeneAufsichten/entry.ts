import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';
import { ladeAufsichtsDaten, berechneOffeneFaelle } from '../../shared/offeneAufsichten.ts';
import { sendePush } from '../../shared/pushSenden.ts';
import { istVerwaltung } from '../../shared/mitgliedBerechtigung.ts';

/**
 * Erinnert alle Eltern, deren Kind für eine kommende Ausfahrt angemeldet ist,
 * aber keine Aufsicht eingetragen hat (Vorgabe Pierre 13.12.2026).
 *
 * Verschickt Push UND E-Mail mit Deep-Link auf /offene-aufsichten.
 * Nur Verwaltung darf den Versand auslösen.
 */
const APP_URL = 'https://narrenzunft-frommern.base44.app';

/** Maskiert dynamische Werte für den HTML-Mail-Body (Schutz vor Inhalts-Injektion). */
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function datumKurz(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}` : '';
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (!istVerwaltung(user)) {
      return Response.json({ error: 'Nur Vorstand, Stellvertretung oder Admin' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const nurTest = body?.test === true;
    const nurMail = body?.nur_mail === true;   // Nachversand: nur E-Mails, kein Push
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));

    const daten = await ladeAufsichtsDaten(base44);
    const faelle = berechneOffeneFaelle(daten);

    // Fälle je erwachsenem Familienmitglied bündeln
    const proEltern = new Map();
    for (const f of faelle) {
      for (const elternId of f.elternIds || []) {
        if (!proEltern.has(elternId)) proEltern.set(elternId, []);
        proEltern.get(elternId).push(f);
      }
    }

    const empfaenger = [];
    let pushGesendet = 0;
    let mailsGesendet = 0;

    for (const [elternId, liste] of proEltern.entries()) {
      const eltern = daten.mById.get(elternId);
      if (!eltern || eltern.archiviert) continue;

      const zeilen = liste
        .map((f) => `${f.kind.name}: ${f.ausfahrt.titel} am ${datumKurz(f.ausfahrt.datum)}`)
        .join('\n');

      const titel = 'Aufsicht fehlt noch';
      const nachricht = liste.length === 1
        ? `Für ${liste[0].kind.name} fehlt bei ${liste[0].ausfahrt.titel} die Aufsicht.`
        : `Für ${liste.length} Ausfahrten fehlt noch die Aufsicht.`;

      const fehler = [];
      if (!nurTest && !nurMail) {
        try {
          const res = await sendePush([elternId], titel, nachricht, { route: '/offene-aufsichten' });
          if (res?.ok !== false) pushGesendet += 1;
        } catch (e) {
          fehler.push('Push: ' + String(e?.message || e));
          console.error('Push:', elternId, e);
        }
      }

      if (!nurTest && eltern.email) {
        // Der E-Mail-Dienst drosselt bei vielen Nachrichten in kurzer Folge.
        // Deshalb kleine Pause und ein zweiter Versuch.
        for (let versuch = 1; versuch <= 2; versuch += 1) {
          try {
            await base44.asServiceRole.integrations.Core.SendEmail({
              to: eltern.email,
              subject: 'Erziehungsauftrag fehlt – Narrenzunft Frommern',
              from_name: 'Narrenzunft Frommern',
              body: `
                <div style="font-family:Arial,sans-serif;font-size:15px;color:#111">
                  <p>Hallo ${escapeHtml(eltern.vorname || '')},</p>
                  <p>für folgende Ausfahrten ist dein Kind angemeldet, aber es ist noch keine
                  Aufsicht eingetragen:</p>
                  <p style="margin:12px 0;padding:12px;background:#f5f5f5;border-radius:8px;white-space:pre-line">${escapeHtml(zeilen)}</p>
                  <p>Du kannst es in zwei Minuten erledigen: entweder selbst mitfahren oder eine
                  volljährige Aufsichtsperson eintragen.</p>
                  <p><a href="${APP_URL}/offene-aufsichten"
                        style="display:inline-block;background:#EA2525;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">
                    Offene Aufsichten öffnen</a></p>
                  <p style="font-size:13px;color:#666">Falls der Knopf nicht funktioniert:
                  ${APP_URL}/offene-aufsichten</p>
                  <p>Närrische Grüße<br>Eure Narrenzunft Frommern 🎭</p>
                </div>`,
            });
            mailsGesendet += 1;
            break;
          } catch (e) {
            console.error('Mail:', elternId, 'Versuch', versuch, e);
            if (versuch === 2) fehler.push('Mail: ' + String(e?.message || e));
            else await pause(1200);
          }
        }
        await pause(400);
      }

      empfaenger.push({
        eltern: `${eltern.vorname || ''} ${eltern.nachname || ''}`.trim(),
        email: eltern.email || '',
        faelle: liste.length,
        fehler: fehler.length ? fehler : undefined,
      });
    }

    return Response.json({
      erfolg: true,
      stand: daten.heute,
      anzahl_faelle: faelle.length,
      anzahl_eltern: proEltern.size,
      push_gesendet: pushGesendet,
      mails_gesendet: mailsGesendet,
      empfaenger: empfaenger.sort((a, b) => b.faelle - a.faelle),
    });
  } catch (e) {
    console.error('erinnereOffeneAufsichten:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}