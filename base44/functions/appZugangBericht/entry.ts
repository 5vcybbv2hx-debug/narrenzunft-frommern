import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * appZugangBericht – wer hat noch keinen App-Zugang?
 *
 * Liefert drei Gruppen (Wunsch Vorstand 02.12.2026, Flo):
 *   A  Aktive Mitglieder ohne App-Konto (direkt ansprechen)
 *   B  Jugendliche ab 15 ohne App-Konto (eigene Nutzer, nicht über die Eltern)
 *   C  Kinder ohne App-Konto, getrennt danach, ob ein Elternteil die App hat
 *      C1 Eltern haben die App  -> Eltern koennen das Kind selbst hinzufuegen
 *      C2 kein Elternteil hat die App -> Eltern muessen eingeladen werden
 *      C3 keine Eltern verknuepft -> keine Kontaktmoeglichkeit ueber die App
 *
 * Body: { teil?: 'A' | 'B' | 'C1' | 'C2' | 'C3' | 'alle' }
 * Ohne teil kommt nur die Zusammenfassung (Zaehler) zurueck.
 */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });
    if (!['admin', 'vorstand', 'stellv_vorstand'].includes(user.role)) {
      return Response.json({ error: 'Keine Berechtigung' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const teil = (body.teil || '').toUpperCase();

    const S = base44.asServiceRole.entities;

    async function ladeAlle(entity, sortFeld = 'id', groesse = 500) {
      const alle = [];
      let skip = 0;
      for (let i = 0; i < 100; i++) {
        const seite = await S[entity].list(sortFeld, groesse, skip);
        const arr = Array.isArray(seite) ? seite : (seite?.items || []);
        alle.push(...arr);
        if (arr.length < groesse) break;
        skip += groesse;
      }
      return alle;
    }

    const [mitglieder, verwandtschaften] = await Promise.all([
      ladeAlle('Mitglied'),
      ladeAlle('Verwandtschaft'),
    ]);

    const heute = new Date();
    function alterVon(geburtsdatum) {
      if (!geburtsdatum) return null;
      const g = new Date(geburtsdatum);
      if (Number.isNaN(g.getTime())) return null;
      let a = heute.getFullYear() - g.getFullYear();
      const m = heute.getMonth() - g.getMonth();
      if (m < 0 || (m === 0 && heute.getDate() < g.getDate())) a -= 1;
      return a;
    }

    const name = (m) => `${m.vorname || ''} ${m.nachname || ''}`.trim();
    const hatApp = (m) => !!m.user_id;

    const nachId = new Map(mitglieder.map(m => [m.id, m]));

    // Eltern eines Kindes: beide Richtungen (Kind/Elternteil), siehe Owner-Regel
    const elternVon = new Map(); // kindId -> Set(elternId)
    const kinderVon = new Map(); // elternId -> Set(kindId)
    const addKante = (kindId, elternId) => {
      if (!kindId || !elternId || kindId === elternId) return;
      if (!elternVon.has(kindId)) elternVon.set(kindId, new Set());
      elternVon.get(kindId).add(elternId);
      if (!kinderVon.has(elternId)) kinderVon.set(elternId, new Set());
      kinderVon.get(elternId).add(kindId);
    };
    for (const v of verwandtschaften) {
      const a = v.mitglied_id, b = v.verwandter_id, bez = (v.beziehung || '').trim();
      if (!a || !b) continue;
      if (bez === 'Kind') { addKante(b, a); }          // b ist Kind von a
      else if (bez === 'Elternteil') { addKante(a, b); } // a ist Kind von b
    }

    const AKTIV_STATUS = ['Aktiv'];
    const KIND_STATUS = ['Kinder 4-10', 'Kleinkind 0-3', 'Jugendliche 11-14'];

    const A = [], B = [], C1 = [], C2 = [], C3 = [];

    for (const m of mitglieder) {
      if (hatApp(m) || m.archiviert) continue;
      const status = (m.mitgliedsstatus || '').trim();
      const alter = alterVon(m.geburtsdatum);

      if (AKTIV_STATUS.includes(status)) {
        A.push({ n: name(m), a: alter, e: m.email || '', t: m.telefon || '' });
        continue;
      }

      const istJugendAb15 = status === 'Jungaktive 15-17'
        || (status === 'Jugendliche 11-14' && alter !== null && alter >= 15);
      if (istJugendAb15) {
        B.push({ n: name(m), a: alter, s: status });
        continue;
      }

      const istKind = KIND_STATUS.includes(status)
        || status === 'Jugendliche 11-14'
        || status === 'Kinder 4-10'
        || status === 'Kleinkind 0-3';
      if (!istKind) continue;

      const eltern = [...(elternVon.get(m.id) || [])].map(id => nachId.get(id)).filter(Boolean);
      const elternMitApp = eltern.filter(hatApp);
      if (elternMitApp.length > 0) {
        C1.push({ n: name(m), a: alter, s: status, eltern: elternMitApp.map(p => name(p)) });
      } else if (eltern.length > 0) {
        C2.push({
          n: name(m), a: alter, s: status,
          eltern: eltern.map(p => ({ n: name(p), e: p.email || '', t: p.telefon || '', s: p.mitgliedsstatus || '' })),
        });
      } else {
        C3.push({ n: name(m), a: alter, s: status });
      }
    }

    const sortN = (arr) => arr.sort((x, y) => x.n.localeCompare(y.n, 'de'));
    [A, B, C1, C2, C3].forEach(sortN);

    const zusammenfassung = {
      mitglieder_gesamt: mitglieder.length,
      mit_app: mitglieder.filter(hatApp).length,
      A_aktive_ohne_app: A.length,
      B_jugend_ab15_ohne_app: B.length,
      C1_kinder_eltern_mit_app: C1.length,
      C2_kinder_eltern_ohne_app: C2.length,
      C3_kinder_ohne_elternverknuepfung: C3.length,
      stand: new Date().toISOString(),
    };

    if (!teil) return Response.json({ erfolg: true, zusammenfassung });

    const teile = { A, B, C1, C2, C3 };
    if (teil === 'ALLE') {
      return Response.json({ erfolg: true, zusammenfassung, A, B, C1, C2, C3 });
    }
    if (!teile[teil]) return Response.json({ error: 'Unbekannter Teil' }, { status: 400 });
    const gesamt = teile[teil].length;
    const von = Math.max(0, Number(body.von) || 0);
    const bis = body.bis === undefined ? gesamt : Math.min(gesamt, Number(body.bis));
    return Response.json({
      erfolg: true, teil, anzahl: gesamt, von, bis,
      liste: teile[teil].slice(von, bis),
    });

  } catch (error) {
    return Response.json({ error: error.message || 'Unbekannter Fehler' }, { status: 500 });
  }
});