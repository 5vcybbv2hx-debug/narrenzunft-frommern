import { base44 } from '@/api/base44Client';

/**
 * Reibungs-Log — bewusst schlank.
 *
 * Ziel: erkennen, welche Abläufe zu viele Klicks brauchen, zu lange dauern
 * oder abgebrochen werden. Keine Personenauswertung: nur die Rolle, nie ein
 * Name, nie eine user_id, keine Freitexte, keine Eingabewerte.
 *
 * Nutzung:
 *   const flow = startFlow('mitglied-bearbeiten');
 *   flow.click();          // bei jedem relevanten Klick
 *   flow.finish('done');   // genau EIN Event
 *   flow.error('validation');
 *
 * Alles fire-and-forget: nichts wird awaited, Schreibfehler werden geschluckt.
 * Ohne eingeloggten Nutzer wird nichts geschrieben.
 */

let rollenPromise = null;

function ladeRolle() {
  if (!rollenPromise) {
    rollenPromise = base44.auth
      .me()
      .then((u) => (u ? String(u.role || 'user') : null))
      .catch(() => null);
  }
  return rollenPromise;
}

function schreibe(event) {
  try {
    const p = base44.entities.FrictionEvent.create(event);
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (e) {
    /* Reibungs-Log darf nie stören */
  }
}

export function startFlow(flow, route) {
  const start = Date.now();
  const pfad = route || (typeof window !== 'undefined' ? window.location.pathname : '');
  let clicks = 0;
  let abgeschlossen = false;

  const abschliessen = (outcome, error_kind) => {
    if (abgeschlossen) return;
    abgeschlossen = true;
    ladeRolle()
      .then((role) => {
        if (!role) return; // nicht eingeloggt -> nichts loggen
        schreibe({
          flow,
          step: '',
          role,
          duration_ms: Date.now() - start,
          clicks,
          outcome,
          error_kind: error_kind || '',
          route: pfad,
        });
      })
      .catch(() => {});
  };

  return {
    click() {
      if (!abgeschlossen) clicks += 1;
      return this;
    },
    finish(outcome = 'done') {
      abschliessen(outcome);
    },
    error(kind = 'unknown') {
      abschliessen('error', kind);
    },
    abandon() {
      abschliessen('abandoned');
    },
  };
}

/** Klick-Handler für Aufräum-Fälle (z. B. Navigation verlässt die Seite). */
export function beendeFlow(handle, outcome = 'done') {
  if (handle && typeof handle.finish === 'function') handle.finish(outcome);
}