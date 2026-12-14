import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { toast } from 'sonner';
import {
  ShieldCheck, AlertTriangle, Check, Clock, Loader2, Bus, MapPin, UserPlus, Printer, ChevronRight,
} from 'lucide-react';
import { meldeAnAusfahrtSicher } from '@/lib/ausfahrtAnmeldung';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import PullToRefreshIndicator from '@/components/PullToRefreshIndicator';
import { confirmDialog } from '@/components/ui/ConfirmProvider';
import { isAdmin as istVerwaltung } from '@/lib/roles';
import { Send } from 'lucide-react';

/**
 * "Offene Aufsichten" für Eltern (Vorgabe Pierre 13.12.2026).
 *
 * Zeigt alle kommenden Ausfahrten, bei denen ein Kind aus der eigenen Familie
 * angemeldet ist, aber niemand die Aufsicht übernommen hat. Pro Ausfahrt zwei
 * Wege: selbst mitfahren (dann braucht es keinen Auftrag) oder eine
 * Aufsichtsperson eintragen.
 */
function datumKurz(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}.${d[1]}.${d[0]}` : '';
}

const STATUS_TEXT = {
  Ausstehend: 'Aufsicht eingetragen, Bestätigung offen',
  Abgelehnt: 'Aufsicht abgegeben, bitte neu eintragen',
};

export default function OffeneAufsichten() {
  const { user } = useAuth();
  const [daten, setDaten] = useState(null);
  const [laden, setLaden] = useState(true);
  const [busy, setBusy] = useState(null);
  const [sendet, setSendet] = useState(false);

  const laden_ = useCallback(async () => {
    try {
      const res = await base44.functions.invoke('getOffeneAufsichtenSicher', {});
      const body = res?.data || res;
      if (body?.error) throw new Error(body.error);
      setDaten(body);
    } catch (e) {
      console.error('Offene Aufsichten:', e);
      toast.error('Offene Aufsichten konnten nicht geladen werden.');
    }
    setLaden(false);
  }, []);

  useEffect(() => { laden_(); }, [laden_]);

  const { pullDistance, refreshing } = usePullToRefresh(async () => { await laden_(); });

  const selbstMitfahren = async (gruppe) => {
    const meinId = daten?.mein?.id;
    if (!meinId) return;
    setBusy(gruppe.ausfahrt.id);
    try {
      await meldeAnAusfahrtSicher({
        ausfahrtId: gruppe.ausfahrt.id,
        mitgliedId: meinId,
        transport: 'Bus',
      });
      toast.success(`Du bist für ${gruppe.ausfahrt.titel} angemeldet. Die Aufsicht ist damit geklärt.`);
      await laden_();
    } catch (e) {
      toast.error(String(e?.message || e).slice(0, 140));
    }
    setBusy(null);
  };

  const alleErinnern = async () => {
    if (!(await confirmDialog('Alle Eltern mit offenen Aufsichten per Push und E-Mail erinnern?'))) return;
    setSendet(true);
    try {
      const res = await base44.functions.invoke('erinnereOffeneAufsichten', {});
      const body = res?.data || res;
      if (body?.error) throw new Error(body.error);
      toast.success(`${body.push_gesendet} Push und ${body.mails_gesendet} E-Mails an ${body.anzahl_eltern} Eltern verschickt.`);
    } catch (e) {
      toast.error(String(e?.message || e).slice(0, 140));
    }
    setSendet(false);
  };

  const kinderLabel = (kinder) =>
    kinder.map((k) => `${k.name}${k.alter != null ? ` (${k.alter})` : ''}`).join(', ');

  if (laden) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!daten?.mein) {
    return (
      <div className="p-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">
            Für dieses Konto ist kein Mitgliedsprofil verknüpft. Bitte im Profil die E-Mail
            eintragen, die auch in der Mitgliederliste steht.
          </p>
          <Link to="/profil" className="mt-3 inline-flex items-center gap-1 text-sm text-primary font-medium">
            Zum Profil <ChevronRight size={14} />
          </Link>
        </div>
      </div>
    );
  }

  const gruppen = daten.gruppen || [];

  return (
    <div className="p-4 space-y-4">
      <PullToRefreshIndicator pullDistance={pullDistance} refreshing={refreshing} />

      <div>
        <h1 className="text-2xl font-oswald font-bold uppercase text-foreground">Offene Aufsichten</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {gruppen.length === 0
            ? 'Alles erledigt. Für alle angemeldeten Kinder ist die Aufsicht geklärt.'
            : `${daten.anzahl} offene ${daten.anzahl === 1 ? 'Aufsicht' : 'Aufsichten'} bei ${gruppen.length} ${gruppen.length === 1 ? 'Ausfahrt' : 'Ausfahrten'}`}
        </p>
      </div>

      {istVerwaltung(user) && gruppen.length > 0 && (
        <button
          onClick={alleErinnern}
          disabled={sendet}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm font-medium text-foreground hover:bg-secondary/70 disabled:opacity-50"
        >
          {sendet ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          Alle Eltern erinnern (Push und E-Mail)
        </button>
      )}

      {gruppen.length === 0 && (
        <div className="rounded-xl border border-green-500/20 bg-green-500/10 p-4 flex items-start gap-3">
          <Check className="text-green-400 shrink-0 mt-0.5" size={18} />
          <p className="text-sm text-foreground">
            Keine offenen Aufsichten. Sobald ein Kind ohne erwachsene Begleitung angemeldet wird,
            erscheint es hier.
          </p>
        </div>
      )}

      {gruppen.map((g) => (
        <div key={g.ausfahrt.id} className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="p-4 border-b border-border">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-foreground truncate">{g.ausfahrt.titel}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {datumKurz(g.ausfahrt.datum)}
                  {g.ausfahrt.abfahrt_zeit ? ` · Abfahrt ${g.ausfahrt.abfahrt_zeit}` : ''}
                  {g.ausfahrt.abfahrt_ort ? ` · ${g.ausfahrt.abfahrt_ort}` : ''}
                </p>
              </div>
              <Link
                to={`/ausfahrten/${g.ausfahrt.id}`}
                className="text-xs text-primary font-medium shrink-0"
              >
                Details
              </Link>
            </div>
          </div>

          <div className="p-4 space-y-3">
            {g.kinder.map((kind) => {
              const auftrag = (g.auftraege || []).find((a) => a.kindId === kind.id);
              const offen = !auftrag?.status;
              return (
                <div key={kind.id} className="rounded-lg border border-border/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-foreground">
                      {kind.name}
                      {kind.alter != null && <span className="text-muted-foreground"> ({kind.alter})</span>}
                    </p>
                    {offen ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-yellow-400">
                        <AlertTriangle size={12} /> ohne Aufsicht
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-400">
                        <Clock size={12} /> offen
                      </span>
                    )}
                  </div>

                  {auftrag?.status && (
                    <p className="text-xs text-muted-foreground mt-1">
                      {STATUS_TEXT[auftrag.status] || auftrag.status}
                      {auftrag.aufsicht ? ` · ${auftrag.aufsicht}` : ''}
                    </p>
                  )}

                  {!kind.geburtsdatum && (
                    <p className="text-[11px] text-destructive mt-1">
                      Geburtsdatum fehlt – die Prüfung auf unter 18 ist erst danach möglich.{' '}
                      <Link to={`/mitglieder/${kind.id}`} className="underline">
                        Im Profil ergänzen
                      </Link>
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap gap-2">
                    {!g.ichAngemeldet && (
                      <button
                        onClick={() => selbstMitfahren(g)}
                        disabled={busy === g.ausfahrt.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary/90 disabled:opacity-50"
                      >
                        {busy === g.ausfahrt.id
                          ? <Loader2 size={12} className="animate-spin" />
                          : <Bus size={12} />}
                        Ich fahre selbst mit
                      </button>
                    )}
                    <Link
                      to={`/ausfahrten/${g.ausfahrt.id}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-secondary border border-border text-xs font-medium text-foreground hover:bg-secondary/70"
                    >
                      <UserPlus size={12} /> Aufsicht eintragen
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <div className="rounded-xl border border-border bg-secondary/30 p-4">
        <p className="text-xs text-muted-foreground">
          Wer bei einer Ausfahrt mitfährt, braucht keinen Erziehungsauftrag. Wer nicht mitfahren
          kann, trägt eine volljährige Aufsichtsperson ein; die bestätigt selbst, danach bestätigt
          die Aufsicht die Eltern.
        </p>
        <Link
          to="/ausfahrten"
          className="mt-2 inline-flex items-center gap-1 text-xs text-primary font-medium"
        >
          Zu den Ausfahrten <ChevronRight size={12} />
        </Link>
      </div>
    </div>
  );
}
