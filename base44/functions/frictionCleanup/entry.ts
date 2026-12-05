import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * Aufbewahrung des Reibungs-Logs: löscht FrictionEvents, die älter als 30 Tage sind.
 * Wird täglich per Workflow aufgerufen und ist admin-only.
 */
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

    const grenze = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    let geloescht = 0;
    for (let i = 0; i < 20; i++) {
      const res = await base44.asServiceRole.entities.FrictionEvent.deleteMany({ created_date: { $lt: grenze } });
      const anzahl = typeof res === 'number'
        ? res
        : (res?.deleted ?? res?.deleted_count ?? res?.count ?? 0);
      geloescht += anzahl;
      if (!anzahl) break;
    }

    return Response.json({ erfolg: true, grenze, geloescht });
  } catch (error) {
    return Response.json({ error: error.message || 'Unbekannter Fehler' }, { status: 500 });
  }
}