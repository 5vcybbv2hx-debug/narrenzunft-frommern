import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';

// redeploy fcee00b — typs: figur/schritt/musik/haesordnung/info(+empfehlungen)/warteliste/haesteil/marktplatz (ordnung entfernt, haesordnung = Kleiderordnung)

/**
 * Sichere Verwaltung der Tanzgruppen-Daten: Figuren (mit Aufstellung),
 * Tanzablauf-Schritte und Musik.
 *
 * Erlaubt für:
 *  - Admin, Vorstand, Stv. Vorstand
 *  - Aktuelle Spartenleiter/Verantwortliche der Gruppe (verantwortliche_ids)
 *
 * Typen:
 *  - 'figur'  : TanzFigur  (name, reihenfolge, pdf_url, aufstellung als JSON-String)
 *  - 'schritt': TanzSchritt (nr, beschreibung, figur_id)
 *  - 'musik'  : TanzMusik  (titel, datei_url, sortierung)
 *  - 'haesordnung': Haesgruppe.haesordnung (JSON-Array der Hästeile — KLEIDERORDNUNG, ALLE Gruppen)
 *  - 'info'   : Haesgruppe.eltern_info / kosten_info (Eltern-Infoseite, ALLE Gruppen)
 *  - 'warteliste': Warteliste-Einträge (Interessenten, ALLE Gruppen)
 *  - 'haesteil'  : HaesTeilVergessen (dokumentierte vergessene Hästeile)
 *
 * Aktionen: 'create' | 'update' | 'delete'
 */
export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });

    const body = await req.json();
    const { typ, aktion, haesgruppe_id } = body;
    if (!typ) return Response.json({ error: 'typ fehlt' }, { status: 400 });
    if (!aktion) return Response.json({ error: 'aktion fehlt' }, { status: 400 });
    if (!haesgruppe_id) return Response.json({ error: 'haesgruppe_id fehlt' }, { status: 400 });

    const srv = base44.asServiceRole;

    // ── Autorisierung: Führung ODER aktuelle Verantwortliche der Gruppe ──
    const gruppen = await srv.entities.Haesgruppe.filter({ id: haesgruppe_id });
    const gruppe = gruppen?.[0];
    if (!gruppe) return Response.json({ error: 'Gruppe nicht gefunden' }, { status: 404 });

    const isFuehrung = ['admin', 'vorstand', 'stellv_vorstand'].includes(user.role);
    if (!isFuehrung) {
      const meineMitglieder = await srv.entities.Mitglied.filter({ user_id: user.id });
      const meinMitglied = meineMitglieder?.[0];
      const aktuelleVerantwortliche = gruppe.verantwortliche_ids || (gruppe.verantwortlicher_id ? [gruppe.verantwortlicher_id] : []);
      const istVerantwortlich = meinMitglied && aktuelleVerantwortliche.includes(meinMitglied.id);
      if (!istVerantwortlich) {
        return Response.json({ error: 'Keine Berechtigung — nur Vorstand oder Spartenleiter der Gruppe dürfen Tanz-Daten verwalten.' }, { status: 403 });
      }
    }

    /**
     * Der per ID adressierte Datensatz muss zur übergebenen Gruppe gehören.
     * Sonst könnte eine Spartenleitung mit der eigenen Gruppen-ID fremde
     * Figuren/Schritte/Musik/Wartelisten-Einträge ändern oder löschen.
     */
    const gehoertZurGruppe = async (ENT, id) => {
      if (!id) return false;
      const rec = await ENT.get(id).catch(() => null);
      return !!rec && rec.haesgruppe_id === haesgruppe_id;
    };

    const str = (v, maxLen = 2000) => (typeof v === 'string' ? v.trim().slice(0, maxLen) : '');
    const num = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v));

    // ── Aufstellungs-JSON validieren: [{mitglied_id, x, y}] ──
    const pruefeAufstellung = (raw) => {
      let arr;
      try {
        arr = raw === undefined || raw === null ? undefined : JSON.parse(raw);
      } catch {
        return { invalid: true };
      }
      if (arr === undefined) return { value: undefined };
      if (!Array.isArray(arr)) return { invalid: true };
      const sauber = [];
      for (const p of arr) {
        if (!p || typeof p !== 'object') return { invalid: true };
        const x = Number(p.x), y = Number(p.y);
        if (!p.mitglied_id || !Number.isFinite(x) || !Number.isFinite(y)) return { invalid: true };
        sauber.push({
          mitglied_id: String(p.mitglied_id),
          x: Math.min(100, Math.max(0, Math.round(x * 10) / 10)),
          y: Math.min(100, Math.max(0, Math.round(y * 10) / 10)),
        });
      }
      return { value: JSON.stringify(sauber) };
    };

    // ── Linien-JSON validieren: [{a, b}] (jeweils mitglied_id) ──
    const pruefeLinien = (raw) => {
      let arr;
      try {
        arr = raw === undefined || raw === null ? undefined : JSON.parse(raw);
      } catch {
        return { invalid: true };
      }
      if (arr === undefined) return { value: undefined };
      if (!Array.isArray(arr) || arr.length > 300) return { invalid: true };
      const sauber = [];
      for (const l of arr) {
        if (!l || typeof l !== 'object') return { invalid: true };
        const a = String(l.a || ''), b = String(l.b || '');
        if (!a || !b) return { invalid: true };
        sauber.push({ a, b });
      }
      return { value: JSON.stringify(sauber) };
    };

    // ── Musik-Marker-JSON validieren: [{zeit, figur_id?, label?}] ──
    const pruefeMarker = (raw) => {
      let arr;
      try {
        arr = raw === undefined || raw === null ? undefined : JSON.parse(raw);
      } catch {
        return { invalid: true };
      }
      if (arr === undefined) return { value: undefined };
      if (!Array.isArray(arr)) return { invalid: true };
      if (arr.length > 200) return { invalid: true };
      const sauber = [];
      for (const mk of arr) {
        if (!mk || typeof mk !== 'object') return { invalid: true };
        const zeit = Number(mk.zeit);
        if (!Number.isFinite(zeit) || zeit < 0 || zeit > 86400) return { invalid: true };
        sauber.push({
          zeit: Math.round(zeit * 10) / 10,
          figur_id: str(mk.figur_id, 100) || '',
          label: str(mk.label, 120) || '',
        });
      }
      sauber.sort((a, b) => a.zeit - b.zeit);
      return { value: JSON.stringify(sauber) };
    };

    // ══════════ FIGUREN ══════════
    if (typ === 'figur') {
      const ENT = srv.entities.TanzFigur;

      if (aktion === 'create') {
        const name = str(body.name, 120);
        if (!name) return Response.json({ error: 'Name fehlt' }, { status: 400 });
        const aufst = pruefeAufstellung(body.aufstellung);
        if (aufst.invalid) return Response.json({ error: 'Ungültiges Aufstellungs-Format' }, { status: 400 });
        const neu = await ENT.create({
          haesgruppe_id,
          name,
          reihenfolge: num(body.reihenfolge) ?? 0,
          pdf_url: str(body.pdf_url, 1000) || '',
          aufstellung: aufst.value ?? JSON.stringify([]),
        });
        return Response.json({ erfolg: true, eintrag: neu });
      }

      if (aktion === 'update') {
        const figurId = str(body.figur_id);
        if (!figurId) return Response.json({ error: 'figur_id fehlt' }, { status: 400 });
        if (!(await gehoertZurGruppe(ENT, figurId))) {
          return Response.json({ error: 'Figur gehört nicht zu dieser Gruppe.' }, { status: 403 });
        }
        const patch = {};
        if (body.name !== undefined) {
          const name = str(body.name, 120);
          if (!name) return Response.json({ error: 'Name darf nicht leer sein' }, { status: 400 });
          patch.name = name;
        }
        if (body.reihenfolge !== undefined) patch.reihenfolge = num(body.reihenfolge) ?? 0;
        if (body.pdf_url !== undefined) patch.pdf_url = str(body.pdf_url, 1000);
        if (body.aufstellung !== undefined) {
          const aufst = pruefeAufstellung(body.aufstellung);
          if (aufst.invalid) return Response.json({ error: 'Ungültiges Aufstellungs-Format' }, { status: 400 });
          patch.aufstellung = aufst.value ?? JSON.stringify([]);
        }
        if (body.linien !== undefined) {
          const li = pruefeLinien(body.linien);
          if (li.invalid) return Response.json({ error: 'Ungültiges Linien-Format' }, { status: 400 });
          patch.linien = li.value ?? JSON.stringify([]);
        }
        const t = await ENT.update(figurId, patch);
        return Response.json({ erfolg: true, eintrag: t });
      }

      if (aktion === 'delete') {
        const figurId = str(body.figur_id);
        if (!figurId) return Response.json({ error: 'figur_id fehlt' }, { status: 400 });
        if (!(await gehoertZurGruppe(ENT, figurId))) {
          return Response.json({ error: 'Figur gehört nicht zu dieser Gruppe.' }, { status: 403 });
        }
        await ENT.delete(figurId);
        return Response.json({ erfolg: true });
      }
    }

    // ══════════ ELTERN-INFO (alle Gruppen) ══════════
    if (typ === 'info') {
      if (aktion !== 'update') return Response.json({ error: 'Nur aktion=update für info' }, { status: 400 });
      const eltern_info = str(body.eltern_info, 8000);
      const kosten_info = str(body.kosten_info, 4000);
      const empfehlungen = str(body.empfehlungen, 12000);
      await srv.entities.Haesgruppe.update(haesgruppe_id, { eltern_info, kosten_info, empfehlungen });
      return Response.json({ ok: true });
    }

    // ══════════ MARKTPLATZ-SCHALTER (Gruppe) ══════════
    if (typ === 'marktplatz') {
      if (aktion !== 'update') return Response.json({ error: 'Nur aktion=update für marktplatz' }, { status: 400 });
      await srv.entities.Haesgruppe.update(haesgruppe_id, { marktplatz_aktiv: body.marktplatz_aktiv === true });
      return Response.json({ ok: true });
    }

    // ══════════ WARTELISTE (Interessenten, alle Gruppen) ══════════
    if (typ === 'warteliste') {
      const ENT = srv.entities.Warteliste;
      if (aktion === 'create') {
        const name = str(body.name, 120);
        if (!name) return Response.json({ error: 'Name fehlt' }, { status: 400 });
        const bestehende = await ENT.filter({ haesgruppe_id });
        const neu = await ENT.create({
          haesgruppe_id,
          name,
          kontakt: str(body.kontakt, 200),
          geburtsdatum: str(body.geburtsdatum, 10),
          eltern_name: str(body.eltern_name, 120),
          position: (bestehende || []).filter(x => x.status === 'Wartend').length + 1,
          status: 'Wartend',
          notiz: str(body.notiz, 500),
        });
        return Response.json({ ok: true, eintrag: neu });
      }
      if (aktion === 'update') {
        const id = str(body.eintrag_id);
        if (!id) return Response.json({ error: 'eintrag_id fehlt' }, { status: 400 });
        if (!(await gehoertZurGruppe(ENT, id))) {
          return Response.json({ error: 'Eintrag gehört nicht zu dieser Gruppe.' }, { status: 403 });
        }
        const patch = {};
        if (body.name !== undefined) patch.name = str(body.name, 120);
        if (body.kontakt !== undefined) patch.kontakt = str(body.kontakt, 200);
        if (body.geburtsdatum !== undefined) patch.geburtsdatum = str(body.geburtsdatum, 10);
        if (body.eltern_name !== undefined) patch.eltern_name = str(body.eltern_name, 120);
        if (body.status !== undefined) patch.status = str(body.status, 20) || 'Wartend';
        if (body.position !== undefined) patch.position = num(body.position) ?? 1;
        if (body.notiz !== undefined) patch.notiz = str(body.notiz, 500);
        if (Object.keys(patch).length === 0) return Response.json({ error: 'Keine Änderungen' }, { status: 400 });
        const erg = await ENT.update(id, patch);
        return Response.json({ ok: true, eintrag: erg });
      }
      if (aktion === 'delete') {
        const id = str(body.eintrag_id);
        if (!id) return Response.json({ error: 'eintrag_id fehlt' }, { status: 400 });
        if (!(await gehoertZurGruppe(ENT, id))) {
          return Response.json({ error: 'Eintrag gehört nicht zu dieser Gruppe.' }, { status: 403 });
        }
        await ENT.delete(id);
        return Response.json({ ok: true });
      }
    }

    // ══════════ HÄSTEIL VERGESSEN (Doku für Verantwortliche) ══════════
    if (typ === 'haesteil') {
      const ENT = srv.entities.HaesTeilVergessen;
      if (aktion === 'create') {
        const mitglied_id = str(body.mitglied_id);
        const teil = str(body.teil, 80);
        if (!mitglied_id || !teil) return Response.json({ error: 'mitglied_id und teil fehlen' }, { status: 400 });
        const neu = await ENT.create({
          haesgruppe_id,
          mitglied_id,
          teil,
          datum: str(body.datum, 10) || new Date().toISOString().split('T')[0],
          notiz: str(body.notiz, 300),
        });
        return Response.json({ ok: true, eintrag: neu });
      }
      if (aktion === 'delete') {
        const id = str(body.eintrag_id);
        if (!id) return Response.json({ error: 'eintrag_id fehlt' }, { status: 400 });
        if (!(await gehoertZurGruppe(ENT, id))) {
          return Response.json({ error: 'Eintrag gehört nicht zu dieser Gruppe.' }, { status: 403 });
        }
        await ENT.delete(id);
        return Response.json({ ok: true });
      }
    }

    // ══════════ TANZABLAUF-SCHRITTE ══════════
    if (typ === 'schritt') {
      const ENT = srv.entities.TanzSchritt;

      if (aktion === 'create') {
        const beschreibung = str(body.beschreibung, 2000);
        if (!beschreibung) return Response.json({ error: 'Beschreibung fehlt' }, { status: 400 });
        const neu = await ENT.create({
          haesgruppe_id,
          nr: num(body.nr) ?? 0,
          beschreibung,
          figur_id: str(body.figur_id) || '',
        });
        return Response.json({ erfolg: true, eintrag: neu });
      }

      if (aktion === 'update') {
        const schrittId = str(body.schritt_id);
        if (!schrittId) return Response.json({ error: 'schritt_id fehlt' }, { status: 400 });
        if (!(await gehoertZurGruppe(ENT, schrittId))) {
          return Response.json({ error: 'Schritt gehört nicht zu dieser Gruppe.' }, { status: 403 });
        }
        const patch = {};
        if (body.beschreibung !== undefined) {
          const beschreibung = str(body.beschreibung, 2000);
          if (!beschreibung) return Response.json({ error: 'Beschreibung darf nicht leer sein' }, { status: 400 });
          patch.beschreibung = beschreibung;
        }
        if (body.nr !== undefined) patch.nr = num(body.nr) ?? 0;
        if (body.figur_id !== undefined) patch.figur_id = str(body.figur_id);
        const t = await ENT.update(schrittId, patch);
        return Response.json({ erfolg: true, eintrag: t });
      }

      if (aktion === 'delete') {
        const schrittId = str(body.schritt_id);
        if (!schrittId) return Response.json({ error: 'schritt_id fehlt' }, { status: 400 });
        if (!(await gehoertZurGruppe(ENT, schrittId))) {
          return Response.json({ error: 'Schritt gehört nicht zu dieser Gruppe.' }, { status: 403 });
        }
        await ENT.delete(schrittId);
        return Response.json({ erfolg: true });
      }
    }

    // ══════════ MUSIK ══════════
    if (typ === 'haesordnung') {
      // Häsordnung = KLEIDERORDNUNG: Haesgruppe.haesordnung = JSON-Array der
      // Hästeile [{ titel, beschreibung, beschaffung, notiz }].
      if (aktion !== 'update') return Response.json({ error: 'Nur aktion=update für haesordnung' }, { status: 400 });
      let teile;
      try {
        const roh = body.haesordnung === undefined || body.haesordnung === null ? '[]' : JSON.parse(body.haesordnung);
        if (!Array.isArray(roh)) throw new Error('kein Array');
        teile = roh
          .filter(x => x && typeof x === 'object' && typeof x.titel === 'string' && x.titel.trim())
          .slice(0, 60)
          .map(x => ({
            titel: str(x.titel, 120),
            beschreibung: str(x.beschreibung, 500),
            beschaffung: x.beschaffung === 'selbst' ? 'selbst' : 'verein',
            notiz: str(x.notiz, 300),
          }));
      } catch {
        return Response.json({ error: 'haesordnung muss ein JSON-Array sein' }, { status: 400 });
      }
      await srv.entities.Haesgruppe.update(haesgruppe_id, { haesordnung: JSON.stringify(teile) });
      return Response.json({ ok: true, haesordnung: teile });
    }

    if (typ === 'musik') {
      const ENT = srv.entities.TanzMusik;

      if (aktion === 'create') {
        const titel = str(body.titel, 160) || 'Musikstück';
        const datei_url = str(body.datei_url, 1000);
        if (!datei_url) return Response.json({ error: 'datei_url fehlt' }, { status: 400 });
        const mk = pruefeMarker(body.marker);
        if (mk.invalid) return Response.json({ error: 'Ungültiges Marker-Format' }, { status: 400 });
        const neu = await ENT.create({
          haesgruppe_id,
          titel,
          datei_url,
          sortierung: num(body.sortierung) ?? 0,
          marker: mk.value ?? JSON.stringify([]),
        });
        return Response.json({ erfolg: true, eintrag: neu });
      }

      if (aktion === 'update') {
        const musikId = str(body.musik_id);
        if (!musikId) return Response.json({ error: 'musik_id fehlt' }, { status: 400 });
        if (!(await gehoertZurGruppe(ENT, musikId))) {
          return Response.json({ error: 'Musikstück gehört nicht zu dieser Gruppe.' }, { status: 403 });
        }
        const patch = {};
        if (body.titel !== undefined) patch.titel = str(body.titel, 160) || 'Musikstück';
        if (body.datei_url !== undefined) {
          const datei_url = str(body.datei_url, 1000);
          if (!datei_url) return Response.json({ error: 'datei_url darf nicht leer sein' }, { status: 400 });
          patch.datei_url = datei_url;
        }
        if (body.sortierung !== undefined) patch.sortierung = num(body.sortierung) ?? 0;
        if (body.marker !== undefined) {
          const mk = pruefeMarker(body.marker);
          if (mk.invalid) return Response.json({ error: 'Ungültiges Marker-Format' }, { status: 400 });
          patch.marker = mk.value ?? JSON.stringify([]);
        }
        const t = await ENT.update(musikId, patch);
        return Response.json({ erfolg: true, eintrag: t });
      }

      if (aktion === 'delete') {
        const musikId = str(body.musik_id);
        if (!musikId) return Response.json({ error: 'musik_id fehlt' }, { status: 400 });
        if (!(await gehoertZurGruppe(ENT, musikId))) {
          return Response.json({ error: 'Musikstück gehört nicht zu dieser Gruppe.' }, { status: 403 });
        }
        await ENT.delete(musikId);
        return Response.json({ erfolg: true });
      }
    }

    return Response.json({ error: 'Unbekannter typ' }, { status: 400 });
  } catch (error) {
    console.error(error);
    return Response.json({ error: 'Interner Fehler' }, { status: 500 });
  }
}