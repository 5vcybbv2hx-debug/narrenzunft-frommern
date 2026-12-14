import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Die Mitgliederliste ist für alle Aufrufe dieselbe: kurz (60 s) im Modul
// zwischenspeichern, statt sie bei jedem Aufruf erneut zu laden.
const CACHE_MS = 60 * 1000;
let mitgliederCache: any[] | null = null;
let mitgliederCacheZeit = 0;

async function ladeMitglieder(base44) {
  if (mitgliederCache && Date.now() - mitgliederCacheZeit < CACHE_MS) return mitgliederCache;
  const liste = await base44.asServiceRole.entities.Mitglied.list(500);
  mitgliederCache = liste;
  mitgliederCacheZeit = Date.now();
  return liste;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Nicht authentifiziert' }, { status: 401 });

    const erlaubteRollen = ['admin', 'vorstand', 'stellv_vorstand'];
    if (!erlaubteRollen.includes(user.role)) {
      return Response.json({ error: 'Keine Berechtigung' }, { status: 403 });
    }

    const allMembers = await ladeMitglieder(base44);
    
    const result = allMembers.map(m => ({
      id: m.id,
      vorname: m.vorname,
      nachname: m.nachname,
    }));

    return Response.json({ count: result.length, members: result });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});