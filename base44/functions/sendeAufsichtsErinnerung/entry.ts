import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';
import { sendePush } from '../../shared/pushSenden.ts';
import { istVerwaltung } from '../../shared/mitgliedBerechtigung.ts';

/**
 * Gezielte Erinnerung an einzelne Eltern (Vorgabe Pierre 16.12.2026).
 *
 * Anders als erinnereOffeneAufsichten (alle Eltern) schickt diese Function nur
 * an die übergebenen Mitglieder: Push und, wenn eine E-Mail-Adresse hinterlegt
 * ist, zusätzlich eine Mail mit Deep-Link. Nötig, weil Push bei Eltern ohne
 * registriertes Gerät nicht ankommt.
 */
const APP_URL = 'https://narrenzunft-frommern.base44.app';

const escapeHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (!istVerwaltung(user)) {
      return Response.json({ error: 'Nur Vorstand, Stellvertretung oder Admin' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const ids = [...new Set((body?.mitglied_ids || []).map(String).filter(Boolean))];
    const titel = body?.titel || 'Aufsicht fehlt';
    const nachricht = body?.nachricht || 'Für eine Ausfahrt fehlt noch die Aufsicht.';
    const route = body?.route || '/offene-aufsichten';
    const mitMail = body?.mail !== false;

    if (!ids.length) return Response.json({ error: 'mitglied_ids fehlen' }, { status: 400 });

    const S = base44.asServiceRole.entities;
    let push = 0;
    let mails = 0;
    const details = [];

    for (const id of ids) {
      const m = await S.Mitglied.get(id).catch(() => null);
      if (!m) {
        details.push({ id, status: 'unbekannt' });
        continue;
      }
      const eintrag = { id, name: `${m.vorname || ''} ${m.nachname || ''}`.trim(), email: m.email || '' };

      try {
        const r = await sendePush([id], titel, nachricht, { route });
        eintrag.push = r?.erfolg === true;
        if (eintrag.push) push += 1;
      } catch (e) {
        eintrag.push_fehler = String(e?.message || e);
      }

      if (mitMail && m.email) {
        try {
          await base44.asServiceRole.integrations.Core.SendEmail({
            to: m.email,
            subject: `${titel} – Narrenzunft Frommern`,
            from_name: 'Narrenzunft Frommern',
            body: `
              <div style="font-family:Arial,sans-serif;font-size:15px;color:#111">
                <p>Hallo ${escapeHtml(m.vorname || '')},</p>
                <p style="white-space:pre-line">${escapeHtml(nachricht)}</p>
                <p><a href="${APP_URL}${route}"
                      style="display:inline-block;background:#EA2525;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">
                  Jetzt erledigen</a></p>
                <p style="font-size:13px;color:#666">Falls der Knopf nicht funktioniert: ${APP_URL}${route}</p>
                <p>Närrische Grüße<br>Eure Narrenzunft Frommern 🎭</p>
              </div>`,
          });
          eintrag.mail = true;
          mails += 1;
        } catch (e) {
          eintrag.mail_fehler = String(e?.message || e);
        }
      }

      details.push(eintrag);
    }

    return Response.json({ ok: true, push_gesendet: push, mails_gesendet: mails, details });
  } catch (e) {
    console.error('sendeAufsichtsErinnerung:', e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
