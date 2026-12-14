import { createClientFromRequest } from 'npm:@base44/sdk@0.8.48'; // redeploy 6562760

/**
 * HTML-Entity-Escaping für Benutzereingaben, die in E-Mail-Templates eingebettet werden.
 * Verhindert HTML-Injektion / Content-Spoofing in versendeten E-Mails.
 */
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Öffentliche Verleih-Anfrage (aufgerufen von der QR-Seite /verleih/:id — bewusst OHNE Login).
 *
 * Diese Function ist absichtlich anonym erreichbar: Externe (Vereine, Privatpersonen)
 * fordern über den QR-Code am Gegenstand Leihgeräte an und haben kein App-Konto.
 * Ein Login-Check würde den kompletten Verleih-Ablauf abschalten. Statt einer
 * Identitätsprüfung wird der Aufruf deshalb inhaltlich geprüft:
 *   - Honeypot-Feld (Bots)
 *   - app-weit max. 8 Anfragen/Stunde, je Gegenstand max. 3 offene Anfragen/Stunde
 *   - je Absender max. 2 Anfragen/Stunde (IP nur als gekürzter SHA-256-Hash gespeichert)
 *   - Doppelsendung-Block (gleicher Name + Telefon innerhalb 15 Minuten)
 *   - der Gegenstand muss existieren, aktiv und ausdrücklich verleihbar sein
 *   - alle Eingaben serverseitig validiert und in E-Mails HTML-escaped
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const { id, website, name, telefon, email, von_datum, bis_datum, zweck } = body;

    // Honeypot: nur Bots füllen das unsichtbare Feld — still erfolgsreich antworten
    if (website && String(website).trim()) {
      return Response.json({ ok: true });
    }

    // Validierung
    if (!id || !String(name || '').trim() || !String(telefon || '').trim() || !von_datum || !bis_datum) {
      return Response.json({ error: 'Bitte alle Pflichtfelder ausfüllen.' }, { status: 400 });
    }
    const n = String(name).trim().slice(0, 80);
    const tel = String(telefon).trim().slice(0, 40);
    const em = String(email || '').trim().slice(0, 120);
    const daten = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (!daten(von_datum) || !daten(bis_datum)) {
      return Response.json({ error: 'Ungültiges Datum.' }, { status: 400 });
    }
    if (von_datum > bis_datum) {
      return Response.json({ error: 'Das Rückgabedatum liegt vor dem Abholdatum.' }, { status: 400 });
    }
    if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) {
      return Response.json({ error: 'Ungültige E-Mail-Adresse.' }, { status: 400 });
    }

    // Missbrauchsschutz: höchstens 8 Anfragen pro Stunde app-weit. Verhindert, dass
    // jemand mit wechselnden Namen/Telefonnummern die Vorstands-Mailbox flutet.
    const letzteStunde = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const neueste = await base44.asServiceRole.entities.VerleihAnfrage.list('-created_date', 30).catch(() => []);
    const inStunde = (neueste || []).filter((r) => (r.created_date || '') >= letzteStunde).length;
    if (inStunde >= 8) {
      return Response.json({
        error: 'Es liegen gerade viele Anfragen vor. Bitte später erneut versuchen oder direkt bei der Narrenzunft melden.',
      }, { status: 429 });
    }

    // Missbrauchsbremse je Absender: höchstens 2 Anfragen pro Stunde. Damit kann
    // eine einzelne Quelle die Vorstands-Mailbox nicht gezielt fluten, auch wenn
    // sie Namen und Telefonnummern durchwechselt. Die IP wird nie im Klartext
    // gespeichert, sondern nur als gekürzter SHA-256-Hash.
    const ipRoh = String(
      req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || '',
    ).split(',')[0].trim();
    let ipHash = '';
    if (ipRoh) {
      const roh = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('verleih:' + ipRoh));
      ipHash = Array.from(new Uint8Array(roh))
        .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
      const vonQuelle = await base44.asServiceRole.entities.VerleihAnfrage
        .filter({ ip_hash: ipHash }).catch(() => []);
      const anzahlQuelle = (vonQuelle || []).filter((r) => (r.created_date || '') >= letzteStunde).length;
      if (anzahlQuelle >= 2) {
        return Response.json({
          error: 'Von diesem Gerät liegen bereits mehrere Anfragen vor. Bitte später erneut versuchen oder direkt bei der Narrenzunft melden.',
        }, { status: 429 });
      }
    }

    // Minimaler Missbrauchsschutz: gleiche Anfrage (Name+Telefon) in letzter Stunde blockieren
    const kuerzlich = await base44.asServiceRole.entities.VerleihAnfrage.filter({ name: n, telefon: tel });
    const vor15Min = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    if ((kuerzlich || []).some(r => (r.created_date || '') >= vor15Min)) {
      return Response.json({ ok: true }); // still erfolgsreich, kein Duplikat
    }

    // Gegenstand prüfen (muss öffentlich verleihbar sein)
    const treffer = await base44.asServiceRole.entities.Ausruestung.filter({ id });
    const a = treffer?.[0];
    if (!a || a.aktiv === false || !a.verleihbar) {
      return Response.json({ error: 'Dieser Gegenstand ist nicht für den Verleih freigegeben.' }, { status: 404 });
    }

    // Zusätzlicher Schutz gegen gezieltes Fluten eines einzelnen Gegenstands:
    // höchstens 3 offene Anfragen je Gegenstand pro Stunde.
    const offenAmGegenstand = await base44.asServiceRole.entities.VerleihAnfrage
      .filter({ ausruestung_id: a.id, status: 'Offen' })
      .catch(() => []);
    const neuAmGegenstand = (offenAmGegenstand || [])
      .filter((r) => (r.created_date || '') >= letzteStunde).length;
    if (neuAmGegenstand >= 3) {
      return Response.json({
        error: 'Für diesen Gegenstand liegen bereits mehrere offene Anfragen vor. Bitte später erneut versuchen oder direkt bei der Narrenzunft melden.',
      }, { status: 429 });
    }

    // Anfrage speichern
    const anfrage = await base44.asServiceRole.entities.VerleihAnfrage.create({
      ausruestung_id: a.id,
      ausruestung_name: a.name || 'Gegenstand',
      name: n,
      telefon: tel,
      email: em,
      von_datum,
      bis_datum,
      zweck: String(zweck || '').trim().slice(0, 400),
      status: 'Offen',
      ip_hash: ipHash,
    });

    // Empfänger bestimmen: Zuständiger + Vorstand. Die Rolle kommt aus dem
    // verifizierten App-Konto (User.role), NICHT aus dem selbst beschreibbaren
    // Mitglied.app_rolle — sonst könnte sich jeder in den Verteiler eintragen.
    const empfaenger = [];
    const gesehen = new Set();
    const zustaendigeIds = String(a.verleih_verantwortlicher_id || '')
      .split(',').map((x) => x.trim()).filter(Boolean);

    // Zentrale Verleih-Zuständige (AppEinstellung 'verleih') ergänzen — sie bekommen
    // alle Anfragen, unabhängig vom Gegenstand (Vorstandsentscheidung 02.11.2026).
    try {
      const konf = await base44.asServiceRole.entities.AppEinstellung.filter({ schluessel: 'verleih' });
      const roh = konf?.[0]?.wert_json;
      const geladen = typeof roh === 'string' ? JSON.parse(roh || '{}') : (roh || {});
      for (const zid of (Array.isArray(geladen.zustaendige_ids) ? geladen.zustaendige_ids : [])) {
        const sauber = String(zid || '').trim();
        if (sauber && !zustaendigeIds.includes(sauber)) zustaendigeIds.push(sauber);
      }
    } catch (e) { console.error('Zentrale Verleih-Zuständige:', e); }
    for (const zid of zustaendigeIds) {
      if (gesehen.has(zid)) continue;
      const z = await base44.asServiceRole.entities.Mitglied.filter({ id: zid });
      const zm = z?.[0];
      if (zm) { empfaenger.push(zm); gesehen.add(zm.id); }
    }
    const fuehrungsUserIds = new Set();
    for (let skip = 0; ; skip += 200) {
      const seite = await base44.asServiceRole.entities.User.list('created_date', 200, skip).catch(() => []);
      (seite || []).forEach((u) => {
        if (['admin', 'vorstand', 'stellv_vorstand'].includes(u.role)) fuehrungsUserIds.add(String(u.id));
      });
      if (!seite || seite.length < 200) break;
    }
    const alleM = await base44.asServiceRole.entities.Mitglied.list('nachname', 1000);
    for (const m of alleM) {
      if (gesehen.has(m.id)) continue;
      if (m.user_id && fuehrungsUserIds.has(String(m.user_id))) {
        empfaenger.push(m); gesehen.add(m.id);
      }
    }

    const zusammenfassung = `${escapeHtml(n)} möchte „${escapeHtml(a.name)}" vom ${escapeHtml(von_datum)} bis ${escapeHtml(bis_datum)} ausleihen.`;

    // E-Mail-Weiterleitung an Vorstand & Zuständige (alle Benutzereingaben HTML-escaped)
    const emailHtml = `
      <div style="background:#0a0a0a;padding:24px;font-family:Arial,sans-serif;">
        <div style="max-width:560px;margin:0 auto;background:#141414;border:1px solid #2a2a2a;border-radius:12px;overflow:hidden;">
          <div style="background:#EA2525;padding:16px 24px;">
            <p style="color:#ffffff;font-weight:700;margin:0;letter-spacing:2px;text-transform:uppercase;font-size:14px;">🎭 Neue Verleih-Anfrage</p>
          </div>
          <div style="padding:24px;">
            <p style="color:#e2e8f0;font-size:15px;margin:0 0 16px;">${zusammenfassung}</p>
            <table style="width:100%;color:#94a3b8;font-size:13px;border-collapse:collapse;">
              <tr><td style="padding:6px 0;color:#6b7280;">Gegenstand</td><td style="padding:6px 0;color:#e2e8f0;text-align:right;">${escapeHtml(a.name)}</td></tr>
              ${a.verleih_preis > 0 ? `<tr><td style="padding:6px 0;color:#6b7280;">Miete pro Tag</td><td style="padding:6px 0;color:#e2e8f0;text-align:right;">${Number(a.verleih_preis).toFixed(2).replace('.', ',')} €</td></tr>` : ''}
              ${a.verleih_kaution > 0 ? `<tr><td style="padding:6px 0;color:#6b7280;">Kaution</td><td style="padding:6px 0;color:#e2e8f0;text-align:right;">${Number(a.verleih_kaution).toFixed(2).replace('.', ',')} €</td></tr>` : ''}
              <tr><td style="padding:6px 0;color:#6b7280;">Zeitraum</td><td style="padding:6px 0;color:#e2e8f0;text-align:right;">${escapeHtml(von_datum)} → ${escapeHtml(bis_datum)}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Anfrage von</td><td style="padding:6px 0;color:#e2e8f0;text-align:right;">${escapeHtml(n)}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Telefon</td><td style="padding:6px 0;color:#e2e8f0;text-align:right;">${escapeHtml(tel)}</td></tr>
              ${em ? `<tr><td style="padding:6px 0;color:#6b7280;">E-Mail</td><td style="padding:6px 0;color:#e2e8f0;text-align:right;">${escapeHtml(em)}</td></tr>` : ''}
              ${anfrage.zweck ? `<tr><td style="padding:6px 0;color:#6b7280;">Zweck</td><td style="padding:6px 0;color:#e2e8f0;text-align:right;">${escapeHtml(anfrage.zweck)}</td></tr>` : ''}
            </table>
            <p style="color:#94a3b8;font-size:12px;margin:20px 0 0;padding-top:16px;border-top:1px solid #2a2a2a;">
              Anfrage in der App unter
              <a href="https://narrenzunft-frommern.base44.app/inventar?tab=anfragen" style="color:#EA2525;font-weight:600;text-decoration:underline;">Inventar &amp; Verleih → Anfragen</a>
              genehmigen oder ablehnen.
            </p>
          </div>
        </div>
      </div>`;
    let mailsGesendet = 0;
    for (const m of empfaenger) {
      if (!m.email) continue;
      try {
        await base44.asServiceRole.integrations.Core.SendEmail({
          to: m.email,
          from_name: 'Narrenzunft',
          subject: `Neue Verleih-Anfrage: ${a.name} (${von_datum} – ${bis_datum})`,
          body: emailHtml,
        });
        mailsGesendet++;
      } catch (e) {
        console.error('E-Mail fehlgeschlagen für', m.email, ':', e?.message);
      }
    }

    return Response.json({ ok: true, anfrage_id: anfrage.id, benachrichtigt: empfaenger.length, mails: mailsGesendet });
  } catch (e) {
    console.error('stelleVerleihAnfrage Fehler:', e?.message);
    return Response.json({ error: 'Anfrage konnte nicht gesendet werden.' }, { status: 500 });
  }
});