import { useState, useEffect } from 'react';
import DateSelect from '../components/ui/DateSelect';
import TimeSelect from '../components/ui/TimeSelect';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { kannCheckinDurchfuehren, isAdmin as checkAdmin } from '@/lib/roles';
import {
  ArrowLeft, Edit, Save, X,
  Bus, Check, Search, Trash2, CheckCircle, Send, Link, Copy, RefreshCw
} from 'lucide-react';
import ArbeitsdienstTab from '@/components/veranstaltung/ArbeitsdienstTab';
import DokumenteTab from '@/components/veranstaltung/DokumenteTab';
import PlanungTab from '@/components/veranstaltung/PlanungTab';
import NachbereitungTab from '@/components/veranstaltung/NachbereitungTab';
import InventarTab from '@/components/veranstaltung/InventarTab';
import { istVeranstaltungAnmeldungOffen, veranstaltungAnmeldeText } from '@/lib/veranstaltungAnmeldung';
import { familienIdsAusVerwandtschaft } from '@/lib/kalenderMeineTermine';
import { istU18 } from '@/lib/u18Begleitung';
import AdresseAutocomplete from '@/components/AdresseAutocomplete';
import { VeranstaltungsDetailsForm, VeranstaltungsDetailsView } from '@/components/veranstaltung/VeranstaltungsDetails';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmProvider';
import MobileSelect from '@/components/MobileSelect';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import PullToRefreshIndicator from '@/components/PullToRefreshIndicator';

const TYPEN = ['Umzug', 'Abendveranstaltung', 'Intern', 'Arbeitsdienst', 'Fest'];
const STATUS_LIST = ['Geplant', 'Aktiv', 'Abgeschlossen', 'Abgesagt'];

export default function VeranstaltungDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const isNew = id === 'neu';
  const isAdmin = checkAdmin(user);
  const kannCheckin = kannCheckinDurchfuehren(user);

  const [veranstaltung, setVeranstaltung] = useState({
    titel: '', typ: 'Intern', datum: '', uhrzeit: '', ort: '',
    beschreibung: '', anmeldeschluss: '', max_teilnehmer: '', anmeldung_start: '', anmeldung_ende: '',
    bus_erforderlich: false, anmeldung_aktiv: true, status: 'Geplant'
  });
  const [editing, setEditing] = useState(isNew);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [teilnahmen, setTeilnahmen] = useState([]);
  const [mitglieder, setMitglieder] = useState([]);
  const [meineTeilnahme, setMeineTeilnahme] = useState(null);
  const [searchMember, setSearchMember] = useState('');
  const [myMitglied, setMyMitglied] = useState(null);
  // Familienanmeldung (Vorgabe Pierre 10.12.): man meldet die ganze Familie mit an.
  const [familie, setFamilie] = useState([]);
  const [auswahl, setAuswahl] = useState([]);
  const ORG_TABS = ['arbeitsdienste', 'dokumente', 'planung', 'nachbereitung'];
  const initialTab = searchParams.get('tab') || 'info';
  const [activeTab, setActiveTab] = useState(ORG_TABS.includes(initialTab) ? 'organisation' : (initialTab === 'check-in' ? 'teilnahmen' : initialTab));
  const [orgTab, setOrgTab] = useState(ORG_TABS.includes(initialTab) ? initialTab : 'arbeitsdienste');
  const [busFilter, setBusFilter] = useState('alle');
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [generatingToken, setGeneratingToken] = useState(false);

  useEffect(() => {
    if (!isNew) loadData();
    if (kannCheckin) loadMitglieder();
  }, [id]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [v, t] = await Promise.all([
        base44.entities.Veranstaltung.filter({ id }),
        base44.entities.Teilnahme.filter({ veranstaltung_id: id }),
      ]);
      if (v[0]) setVeranstaltung(v[0]);
      setTeilnahmen(t);

      // Find my Mitglied
      const myM = await base44.entities.Mitglied.filter({ user_id: user?.id });
      if (myM[0]) {
        setMyMitglied(myM[0]);
        const mine = t.find(t => t.mitglied_id === myM[0].id);
        setMeineTeilnahme(mine || null);

        // Familie ersten Grades beidseitig laden (Kind, Elternteil, Partner).
        try {
          const [direkt, umgekehrt] = await Promise.all([
            base44.entities.Verwandtschaft.filter({ mitglied_id: myM[0].id }),
            base44.entities.Verwandtschaft.filter({ verwandter_id: myM[0].id }),
          ]);
          const ids = familienIdsAusVerwandtschaft([...(direkt || []), ...(umgekehrt || [])], myM[0].id);
          if (ids.length) {
            const rows = await Promise.all(ids.map(fid => base44.entities.Mitglied.filter({ id: fid })));
            const fam = rows.flat().filter(Boolean);
            setFamilie(fam);
            // Standard: ich selbst, wenn ich noch nicht angemeldet bin.
            setAuswahl(mine && mine.status !== 'Abgesagt' ? [] : [myM[0].id]);
          }
        } catch (e) {
          console.error('Familie laden fehlgeschlagen:', e);
        }
      }
    } catch (e) {
      console.error('Laden fehlgeschlagen:', e);
    }
    setLoading(false);
  };

  // Pull-to-Refresh (Vorgabe Pierre 19.11.): fehlte auf dieser Seite.
  const { pullDistance, refreshing } = usePullToRefresh(async () => { await loadData(); });

  const loadMitglieder = async () => {
    try {
      const data = await base44.entities.Mitglied.list('nachname', 500);
      setMitglieder(data);
    } catch (e) {
      console.error('Mitglieder laden fehlgeschlagen:', e);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      // Zahlenfelder säubern: leere Strings würden die Schemavalidierung brechen
      const payload = { ...veranstaltung };
      ['max_teilnehmer'].forEach((feld) => {
        const v = payload[feld];
        if (v === '' || v === null || v === undefined) delete payload[feld];
        else if (typeof v === 'string') payload[feld] = Number(v.replace(',', '.'));
      });
      if (isNew) {
        await base44.entities.Veranstaltung.create({ ...payload, nachbereitung_status: 'Ausstehend' });
        navigate('/veranstaltungen');
      } else {
        await base44.entities.Veranstaltung.update(veranstaltung.id, payload);
        setEditing(false);
      }
    } catch (e) {
      console.error('Speichern fehlgeschlagen:', e);
      const grund = e?.response?.data?.message || e?.response?.data?.detail || (e instanceof Error ? e.message : String(e));
      toast.error('Speichern fehlgeschlagen: ' + String(grund).slice(0, 160));
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!(await confirmDialog('Veranstaltung wirklich löschen? Alle Teilnahmen und Arbeitsdienste bleiben erhalten.'))) return;
    try {
      await base44.entities.Veranstaltung.delete(veranstaltung.id);
      navigate('/veranstaltungen');
    } catch (e) {
      console.error('Anmeldung fehlgeschlagen:', e);
      toast.error('Anmeldung fehlgeschlagen');
    }
  };

  /** Einzelne Person anmelden: bestehenden Satz reaktivieren statt neu anlegen. */
  const meldePersonAn = async (person, bus) => {
    if (!person?.geburtsdatum) {
      const wer = `${person?.vorname || ''} ${person?.nachname || ''}`.trim() || 'Diese Person';
      throw new Error(`Anmeldung nicht möglich: bei ${wer} fehlt das Geburtsdatum.`);
    }
    const meine = (teilnahmen || []).filter(t => t.mitglied_id === person.id);
    const aktiv = meine.find(t => t.status !== 'Abgesagt');
    if (aktiv) return { bereits: true, teilnahme: aktiv };
    const alt = meine[0];
    const t = alt
      ? await base44.entities.Teilnahme.update(alt.id, { status: 'Angemeldet', bus })
      : await base44.entities.Teilnahme.create({
          veranstaltung_id: id,
          mitglied_id: person.id,
          status: 'Angemeldet',
          bus
        });
    return { bereits: false, teilnahme: t };
  };

  const handleAnmelden = async (bus = false, personen = null) => {
    if (!myMitglied) return;
    if (saving) return;
    const wer = (personen && personen.length ? personen : [myMitglied]).filter(Boolean);
    setSaving(true);
    try {
      let neu = 0;
      let meineTeilnahmeNeu = null;
      for (const person of wer) {
        const res = await meldePersonAn(person, bus);
        if (!res.bereits) neu += 1;
        if (person.id === myMitglied.id) meineTeilnahmeNeu = res.teilnahme;
      }
      if (meineTeilnahmeNeu) setMeineTeilnahme(meineTeilnahmeNeu);
      if (neu === 0) {
        toast.info(wer.length > 1 ? 'Die Auswahl war bereits angemeldet.' : 'Du bist für diese Veranstaltung bereits angemeldet.');
      } else if (neu === 1) {
        toast.success('Anmeldung gespeichert.');
      } else {
        toast.success(`${neu} Personen angemeldet.`);
      }
      loadData();
    } catch (e) {
      console.error('Anmeldung fehlgeschlagen:', e);
      toast.error('Anmeldung fehlgeschlagen: ' + String(e?.message || e).slice(0, 120));
    }
    setSaving(false);
  };

  const toggleAuswahl = (mid) => {
    setAuswahl(prev => prev.includes(mid) ? prev.filter(x => x !== mid) : [...prev, mid]);
  };

  const auswahlPersonen = [myMitglied, ...familie]
    .filter(Boolean)
    .filter(p => auswahl.includes(p.id));

  /** Vorstand: Anmeldung der Veranstaltung per Klick aktivieren/deaktivieren. */
  const handleToggleAnmeldung = async (aktiv) => {
    try {
      const patch = { anmeldung_aktiv: aktiv };
      // Beim Aktivieren: abgelaufenes/zukuenftiges Fenster zuruecksetzen, damit die Anmeldung wirklich aufgeht
      if (aktiv && veranstaltung.anmeldung_ende && new Date(veranstaltung.anmeldung_ende + 'T23:59:59.999') < new Date()) {
        patch.anmeldung_ende = '';
      }
      if (aktiv && veranstaltung.anmeldung_start && new Date(veranstaltung.anmeldung_start + 'T00:00:00') > new Date()) {
        patch.anmeldung_start = '';
      }
      await base44.entities.Veranstaltung.update(veranstaltung.id, patch);
      setVeranstaltung(prev => ({ ...prev, ...patch }));
      toast.success(aktiv ? 'Anmeldung aktiviert.' : 'Anmeldung deaktiviert.');
    } catch (e) {
      console.error('Anmeldung umschalten fehlgeschlagen:', e);
      toast.error('Umschalten fehlgeschlagen');
    }
  };

  const handleAbsagen = async () => {
    if (!meineTeilnahme) return;
    if (!(await confirmDialog('Möchtest du deine Teilnahme wirklich absagen?'))) return;
    try {
      await base44.entities.Teilnahme.update(meineTeilnahme.id, { status: 'Abgesagt' });
      loadData();
    } catch (e) { console.error('Error:', e); }
  };

  /**
   * Check-In: Setzt Anwesenheit auf "Anwesend" (bestätigt) oder zurück.
   * Nur "Anwesend" zählt für Umzugsehrungen.
   */
  const toggleAnwesenheit = async (teilnahme) => {
    try {
      const newStatus = teilnahme.status === 'Anwesend' ? 'Angemeldet' : 'Anwesend';
      await base44.entities.Teilnahme.update(teilnahme.id, { status: newStatus });
      setTeilnahmen(prev => prev.map(t => t.id === teilnahme.id ? { ...t, status: newStatus } : t));
    } catch (e) { console.error('Error:', e); }
  };

  const handleGenerateToken = async () => {
    setGeneratingToken(true);
    try {
      // Kryptografisch sicherer Token: Math.random ist vorhersagbar und taugt
      // nicht als Zugangsschutz für die öffentliche /busfahrer/:token-Seite.
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      const token = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
      await base44.entities.Veranstaltung.update(veranstaltung.id, { busfahrer_token: token });
      setVeranstaltung(prev => ({ ...prev, busfahrer_token: token }));
    } catch (e) { console.error('Error:', e); }
    setGeneratingToken(false);
  };

  const handleCopyBusLink = () => {
    const url = `${window.location.origin}/busfahrer/${veranstaltung.busfahrer_token}`;
    navigator.clipboard.writeText(url);
    setTokenCopied(true);
    setTimeout(() => setTokenCopied(false), 2000);
  };

  const handleSendInfobrief = async () => {
    setSending(true);
    setSendResult(null);
    try {
      const res = await base44.functions.invoke('sendeInfobrief', { veranstaltung_id: id });
      setSendResult(res.data);
    } catch (e) {
      setSendResult({ error: e.message });
    }
    setSending(false);
  };

  const getMitgliedName = (id) => {
    const m = mitglieder.find(m => m.id === id);
    return m ? `${m.vorname} ${m.nachname}` : '–';
  };

  const filteredTeilnahmen = teilnahmen.filter(t => {
    const name = getMitgliedName(t.mitglied_id).toLowerCase();
    return name.includes(searchMember.toLowerCase());
  });

  const Field = ({ label, field, type = 'text', options }) => (
    <div>
      <label className="text-xs text-muted-foreground font-medium block mb-1">{label}</label>
      {editing ? (
        options ? (
          <MobileSelect
            value={veranstaltung[field] || ''}
            onChange={v => setVeranstaltung(p => ({ ...p, [field]: v }))}
            options={options}
          />
        ) : type === 'checkbox' ? (
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={veranstaltung[field] || false}
              onChange={e => setVeranstaltung(p => ({ ...p, [field]: e.target.checked }))}
              className="rounded"
            />
            <span className="text-sm text-foreground">{label}</span>
          </label>
        ) : type === 'date' ? (
          <DateSelect
            value={veranstaltung[field] || ''}
            onChange={e => setVeranstaltung(p => ({ ...p, [field]: e.target.value }))}
            className="w-full"
          />
        ) : type === 'time' ? (
          <TimeSelect
            value={veranstaltung[field] || ''}
            onChange={e => setVeranstaltung(p => ({ ...p, [field]: e.target.value }))}
            className="w-full"
          />
        ) : (
          <input
            type={type}
            value={veranstaltung[field] || ''}
            onChange={e => setVeranstaltung(p => ({ ...p, [field]: e.target.value }))}
            className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary"
          />
        )
      ) : (
        <p className="text-sm text-foreground py-1">
          {type === 'checkbox' ? (veranstaltung[field] ? 'Ja' : 'Nein') : (veranstaltung[field] || '–')}
        </p>
      )}
    </div>
  );

  if (loading) return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="w-9 h-9 border-[3px] border-border border-t-primary rounded-full animate-spin" />
    </div>
  );

  const angemeldete = teilnahmen.filter(t => ['Angemeldet', 'Bestätigt', 'Anwesend'].includes(t.status));
  // "Anwesend" = einziger Status der für Ehrungen zählt
  const anwesende = teilnahmen.filter(t => t.status === 'Anwesend');
  const abgesagte = teilnahmen.filter(t => t.status === 'Abgesagt');

  return (
    <div className="px-4 lg:px-6 py-6 max-w-3xl mx-auto">
      <PullToRefreshIndicator pullDistance={pullDistance} refreshing={refreshing} />
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => navigate(-1)} className="p-2 rounded-lg hover:bg-secondary transition-colors text-muted-foreground">
          <ArrowLeft size={20} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-oswald font-semibold text-foreground truncate">{isNew ? 'Neue Veranstaltung' : veranstaltung.titel}</h1>
          {!isNew && veranstaltung.datum && (
            <p className="text-sm text-muted-foreground">
              {format(new Date(veranstaltung.datum), 'EEEE, d. MMMM yyyy', { locale: de })}
            </p>
          )}
        </div>
        {isAdmin && !editing && !isNew && (
          <button onClick={() => setEditing(true)} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary/90">
            <Edit size={14} /> Bearbeiten
          </button>
        )}
        {editing && (
          <div className="flex gap-2">
            <button onClick={() => { setEditing(false); if (isNew) navigate(-1); }} className="p-2 rounded-lg bg-secondary text-muted-foreground">
              <X size={18} />
            </button>
            <button onClick={handleSave} disabled={saving} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-white text-sm font-medium disabled:opacity-50">
              <Save size={14} /> {saving ? '...' : 'Speichern'}
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      {!isNew && (
         <div className="flex gap-1.5 overflow-x-auto pb-1 mb-4 scrollbar-hide">
          {[
            { id: 'info',        label: 'Info' },
            { id: 'teilnahmen',  label: `Teilnahmen (${angemeldete.length})` },
            { id: 'bus',         label: `Bus (${teilnahmen.filter(t => t.bus).length})` },
            { id: 'organisation',label: 'Organisation' },
            { id: 'inventar',    label: 'Inventar' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-shrink-0 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === tab.id
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-secondary text-muted-foreground hover:text-foreground hover:bg-secondary/80'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Info Tab */}
      {(activeTab === 'info' || isNew) && (
        <div className="space-y-4">
          {/* Meine Anmeldung */}
          {!isNew && myMitglied && (
            <div className="bg-card border border-border rounded-xl p-4">
              <h3 className="font-semibold text-foreground mb-3">Meine Anmeldung</h3>
              {meineTeilnahme && meineTeilnahme.status !== 'Abgesagt' ? (
                <div className="flex items-center justify-between">
                  <div>
                    <span className={`text-sm font-medium ${meineTeilnahme.status === 'Abgesagt' ? 'text-red-400' : 'text-green-400'}`}>
                      {meineTeilnahme.status}
                    </span>
                    {meineTeilnahme.bus && <span className="ml-2 text-xs text-blue-400">🚌 Bus</span>}
                  </div>
                  {meineTeilnahme.status !== 'Abgesagt' && (
                    <button onClick={handleAbsagen} className="text-sm text-destructive hover:text-destructive/80 transition-colors">
                      Absagen
                    </button>
                  )}
                </div>
              ) : (() => {
                // #5 – Anmeldezeitfenster erzwingen
                const anmeldungMoeglich = istVeranstaltungAnmeldungOffen(veranstaltung);
                if (anmeldungMoeglich) {
                  return (
                    <div className="space-y-2">
                    {meineTeilnahme?.status === 'Abgesagt' && (
                      <p className="text-xs text-red-400">
                        Deine Teilnahme ist abgesagt – du kannst dich hier wieder anmelden.
                      </p>
                    )}
                    {familie.length > 0 && (
                      <div className="rounded-lg border border-border bg-secondary/40 p-3 space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">Wer kommt mit?</p>
                        {[myMitglied, ...familie].filter(Boolean).map(p => {
                          const schon = teilnahmen.some(t => t.mitglied_id === p.id && t.status !== 'Abgesagt');
                          const ohneDatum = !p.geburtsdatum;
                          const kind = p.geburtsdatum && veranstaltung?.datum
                            ? istU18(p.geburtsdatum, veranstaltung.datum) : false;
                          return (
                            <label key={p.id} className={`flex items-center gap-2 text-sm ${schon || ohneDatum ? 'opacity-50' : 'text-foreground'}`}>
                              <input
                                type="checkbox"
                                disabled={schon || ohneDatum || saving}
                                checked={schon || auswahl.includes(p.id)}
                                onChange={() => toggleAuswahl(p.id)}
                                className="accent-primary w-4 h-4"
                              />
                              <span>{p.vorname} {p.nachname}{p.id === myMitglied?.id ? ' (ich)' : ''}</span>
                              {kind && <span className="text-[11px] text-yellow-400">Kind</span>}
                              {schon && <span className="text-[11px] text-green-400">angemeldet</span>}
                              {ohneDatum && <span className="text-[11px] text-destructive">Geburtsdatum fehlt</span>}
                            </label>
                          );
                        })}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleAnmelden(false, auswahlPersonen)}
                        disabled={saving || auswahlPersonen.length === 0}
                        className="flex-1 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                      >
                        {auswahlPersonen.length > 1 ? `Anmelden (${auswahlPersonen.length})` : 'Anmelden'}
                      </button>
                      {isAdmin && (
                        <button
                          onClick={() => handleToggleAnmeldung(false)}
                          title="Anmeldung für alle schließen"
                          className="px-3 py-2.5 rounded-lg bg-secondary border border-border text-muted-foreground text-xs hover:text-foreground transition-colors"
                        >
                          Schließen
                        </button>
                      )}
                      {veranstaltung.bus_erforderlich && (
                        <button
                          onClick={() => handleAnmelden(true, auswahlPersonen)}
                          disabled={saving || auswahlPersonen.length === 0}
                          className="flex-1 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          <Bus size={14} /> Mit Bus
                        </button>
                      )}
                    </div>
                    </div>
                  );
                }
                return (
                  <div className="py-2 px-3 rounded-lg bg-secondary text-center">
                    <p className="text-sm text-muted-foreground font-medium">
                      ⏰ {veranstaltungAnmeldeText(veranstaltung) || 'Anmeldung geschlossen'}
                    </p>
                    {isAdmin && !veranstaltung.anmeldung_aktiv && (
                      <button
                        onClick={() => handleToggleAnmeldung(true)}
                        className="mt-2 px-4 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary/90 transition-colors"
                      >
                        Anmeldung aktivieren
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          <div className="bg-card border border-border rounded-xl p-5">
            <h2 className="font-semibold text-foreground mb-4 font-oswald uppercase tracking-wide">Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <Field label="Titel" field="titel" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground font-medium block mb-1">Typ</label>
                <div className="flex gap-2 flex-wrap">
                  {TYPEN.map(t => (
                    <button
                      key={t}
                      type="button"
                      disabled={!editing}
                      onClick={() => editing && setVeranstaltung(p => ({ ...p, typ: t }))}
                      className={`flex-1 min-w-[120px] py-2.5 rounded-lg text-sm font-medium transition-all border ${
                        veranstaltung.typ === t
                          ? 'bg-primary/20 text-primary border-primary/40'
                          : 'bg-secondary text-muted-foreground border-border'
                      } ${editing ? 'hover:border-primary/40' : 'cursor-default'}`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs text-muted-foreground font-medium block mb-1">Status</label>
                <div className="flex gap-2 flex-wrap">
                  {STATUS_LIST.map(s => (
                    <button
                      key={s}
                      type="button"
                      disabled={!editing}
                      onClick={() => editing && setVeranstaltung(p => ({ ...p, status: s }))}
                      className={`flex-1 min-w-[100px] py-2.5 rounded-lg text-sm font-medium transition-all border ${
                        veranstaltung.status === s
                          ? 'bg-primary/20 text-primary border-primary/40'
                          : 'bg-secondary text-muted-foreground border-border'
                      } ${editing ? 'hover:border-primary/40' : 'cursor-default'}`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              <Field label="Datum" field="datum" type="date" />
              <Field label="Uhrzeit" field="uhrzeit" type="time" />
              <div>
                <label className="text-xs text-muted-foreground font-medium block mb-1">Ort</label>
                {editing ? (
                  <AdresseAutocomplete
                    value={veranstaltung.ort || ''}
                    onChange={(val) => setVeranstaltung(p => ({ ...p, ort: val }))}
                    placeholder="Ort suchen..."
                  />
                ) : (
                  <p className="text-sm text-foreground py-1">{veranstaltung.ort || '–'}</p>
                )}
              </div>
              {editing && <Field label="Anmeldung aktiv" field="anmeldung_aktiv" type="checkbox" />}
              {editing && veranstaltung.anmeldung_aktiv !== false && <Field label="Anmeldung ab" field="anmeldung_start" type="date" />}
              {editing && veranstaltung.anmeldung_aktiv !== false && <Field label="Anmeldung bis" field="anmeldung_ende" type="date" />}
              {!editing && veranstaltung.anmeldung_start && <Field label="Anmeldung ab" field="anmeldung_start" type="date" />}
              {!editing && veranstaltung.anmeldung_ende && <Field label="Anmeldung bis" field="anmeldung_ende" type="date" />}
              {!editing && !veranstaltung.anmeldung_ende && veranstaltung.anmeldeschluss && <Field label="Anmeldeschluss" field="anmeldeschluss" type="date" />}
              <Field label="Max. Teilnehmer" field="max_teilnehmer" type="number" />

            </div>
          </div>

          {(editing || veranstaltung.beschreibung) && (
            <div className="bg-card border border-border rounded-xl p-5">
              <label className="text-xs text-muted-foreground font-medium block mb-2">Beschreibung</label>
              {editing ? (
                <textarea
                  value={veranstaltung.beschreibung || ''}
                  onChange={e => setVeranstaltung(p => ({ ...p, beschreibung: e.target.value }))}
                  rows={4}
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary resize-none"
                />
              ) : (
                <p className="text-sm text-foreground whitespace-pre-wrap">{veranstaltung.beschreibung}</p>
              )}
            </div>
          )}

          {/* Typ-spezifische Detailinfos */}
          <div className="bg-card border border-border rounded-xl p-5">
            <h2 className="font-semibold text-foreground mb-4 font-oswald uppercase tracking-wide">
              {veranstaltung.typ === 'Umzug' ? '🎪 Umzugsinfos' : veranstaltung.typ === 'Abendveranstaltung' ? '🎭 Veranstaltungsinfos' : veranstaltung.typ === 'Fest' ? '🎉 Festinfos' : '📋 Details'}
            </h2>
            {editing ? (
              <VeranstaltungsDetailsForm
                data={veranstaltung}
                onChange={(field, val) => setVeranstaltung(p => ({ ...p, [field]: val }))}
                typ={veranstaltung.typ}
              />
            ) : (
              <VeranstaltungsDetailsView data={veranstaltung} />
            )}
          </div>

          {/* Busfahrer-Link – nur für Admins */}
          {isAdmin && !isNew && (
            <div className="bg-card border border-border rounded-xl p-5">
              <h2 className="font-semibold text-foreground mb-2 flex items-center gap-2 font-oswald uppercase tracking-wide">
                <Bus size={16} className="text-primary" /> Busfahrer-Zugang
              </h2>
              <p className="text-sm text-muted-foreground mb-4">
                Erstelle einen öffentlichen Link mit allen Busfahrer-Infos – ohne Login, ideal für eigene und fremde Busfahrer.
              </p>
              {veranstaltung.busfahrer_token ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 p-3 rounded-lg bg-secondary border border-border">
                    <Link size={13} className="text-muted-foreground shrink-0" />
                    <span className="text-xs text-muted-foreground truncate flex-1">
                      {window.location.origin}/busfahrer/{veranstaltung.busfahrer_token}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={handleCopyBusLink}
                      className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors"
                    >
                      <Copy size={14} />
                      {tokenCopied ? '✓ Kopiert!' : 'Link kopieren'}
                    </button>
                    <button
                      onClick={handleGenerateToken}
                      disabled={generatingToken}
                      title="Neuen Link generieren (macht alten Link ungültig)"
                      className="px-3 py-2.5 rounded-xl bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">⚠ Neuer Link macht den alten ungültig.</p>
                </div>
              ) : (
                <button
                  onClick={handleGenerateToken}
                  disabled={generatingToken}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                >
                  <Bus size={14} />
                  {generatingToken ? 'Wird erstellt...' : 'Busfahrer-Link erstellen'}
                </button>
              )}
            </div>
          )}

          {/* Löschen – nur für Admins */}
          {isAdmin && !isNew && (
            <div className="bg-card border border-destructive/30 rounded-xl p-5">
              <h2 className="font-semibold text-foreground mb-1 flex items-center gap-2 font-oswald uppercase tracking-wide">
                <Trash2 size={16} className="text-destructive" /> Veranstaltung löschen
              </h2>
              <p className="text-sm text-muted-foreground mb-4">
                Die Veranstaltung wird dauerhaft gelöscht. Tipp: Status auf „Abgeschlossen" setzen um sie zu archivieren.
              </p>
              <button
                onClick={handleDelete}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-destructive/10 text-destructive text-sm font-semibold hover:bg-destructive/20 transition-colors"
              >
                <Trash2 size={14} /> Veranstaltung löschen
              </button>
            </div>
          )}

          {/* Infobrief versenden – nur für Admins, nur bei existierenden Veranstaltungen */}
          {isAdmin && !isNew && (
            <div className="bg-card border border-border rounded-xl p-5">
              <h2 className="font-semibold text-foreground mb-2 flex items-center gap-2 font-oswald uppercase tracking-wide">
                <Send size={16} className="text-primary" /> Infobrief versenden
              </h2>
              <p className="text-sm text-muted-foreground mb-4">
                Sendet alle eingetragenen Infos als formatierten Infobrief per E-Mail an alle {angemeldete.length} angemeldeten Mitglieder mit E-Mail-Adresse.
              </p>
              {sendResult && (
                <div className={`mb-3 px-4 py-2.5 rounded-lg text-sm ${sendResult.error ? 'bg-red-500/10 text-red-400' : 'bg-green-500/10 text-green-400'}`}>
                  {sendResult.error ? `❌ Fehler: ${sendResult.error}` : `✓ ${sendResult.message}`}
                </div>
              )}
              <button
                onClick={handleSendInfobrief}
                disabled={sending || angemeldete.length === 0}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
              >
                <Send size={14} />
                {sending ? 'Wird gesendet...' : `Infobrief an ${angemeldete.length} Mitglieder senden`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Teilnahmen Tab */}
      {activeTab === 'teilnahmen' && !isNew && (
        <div>
          {/* Check-in Statistik */}
          <div className="grid grid-cols-3 gap-2 mb-4">
            <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-green-400">{anwesende.length}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Anwesend ✓</p>
            </div>
            <div className="bg-card border border-border rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-foreground">{angemeldete.length - anwesende.length}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Nicht eingecheckt</p>
            </div>
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-red-400">{abgesagte.length}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Abgesagt</p>
            </div>
          </div>

          <div className="relative mb-4">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder="Name suchen..."
              value={searchMember}
              onChange={e => setSearchMember(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 min-h-[44px] rounded-xl bg-card border border-border text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
            />
          </div>

          {isAdmin && (
            <p className="text-xs text-muted-foreground mb-3 text-center">
              {kannCheckin ? 'Zum Ein-/Auschecken einfach antippen.' : 'Check-in ist nur am Veranstaltungstag möglich.'}
            </p>
          )}

          {/* Liste: Tippen = ein-/auschecken */}
          <div className="space-y-2">
            {filteredTeilnahmen.map(t => (
              <button
                key={t.id}
                onClick={() => kannCheckin && toggleAnwesenheit(t)}
                disabled={!kannCheckin}
                className={`w-full flex items-center gap-3 rounded-xl px-4 py-3.5 min-h-[60px] border transition-all ${
                  t.status === 'Anwesend'
                    ? 'bg-green-500/10 border-green-500/30'
                    : t.status === 'Abgesagt' || t.status === 'Abgemeldet'
                      ? 'bg-card border-border opacity-60'
                      : 'bg-card border-border hover:border-primary/50'
                } ${kannCheckin ? 'cursor-pointer active:scale-[0.98]' : 'cursor-default'}`}
              >
                <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                  t.status === 'Anwesend' ? 'bg-green-500/20 text-green-400' : 'bg-primary/20 text-primary'
                }`}>
                  {t.status === 'Anwesend' ? <CheckCircle size={20} /> : getMitgliedName(t.mitglied_id)[0]}
                </div>
                <div className="flex-1 min-w-0 text-left">
                  <p className="text-sm font-medium text-foreground truncate">{getMitgliedName(t.mitglied_id)}</p>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    <span className={`text-xs font-medium ${
                      t.status === 'Anwesend' ? 'text-green-400' :
                      t.status === 'Abgesagt' || t.status === 'Abgemeldet' ? 'text-red-400' :
                      'text-muted-foreground'
                    }`}>
                      {t.status === 'Anwesend' ? '✓ Anwesend bestätigt' : t.status}
                    </span>
                    {t.bus && <span className="text-xs text-blue-400 flex items-center gap-0.5"><Bus size={10} /> Bus</span>}
                  </div>
                </div>
                {kannCheckin && t.status !== 'Abgesagt' && t.status !== 'Abgemeldet' && (
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                    t.status === 'Anwesend' ? 'bg-green-500/30' : 'bg-secondary'
                  }`}>
                    <Check size={16} className={t.status === 'Anwesend' ? 'text-green-400' : 'text-muted-foreground'} />
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Bus Check-In Tab – #4 */}
      {activeTab === 'bus' && !isNew && (
        <div>
          <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-3 mb-4 text-sm text-blue-400">
            🚌 Bus-Anwesenheit und Umzugsteilnahme werden <strong>separat</strong> erfasst. Bitte beide bestätigen.
          </div>

          {/* Bus Filter */}
          <div className="flex gap-2 mb-4">
            {[
              { id: 'alle', label: 'Alle Busfahrer' },
              { id: 'unbestaetigt', label: 'Nicht bestätigt' },
            ].map(f => (
              <button key={f.id} onClick={() => setBusFilter(f.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${busFilter === f.id ? 'bg-primary text-white' : 'bg-card border border-border text-muted-foreground'}`}>
                {f.label}
              </button>
            ))}
          </div>

          {/* Bus Statistik */}
          <div className="grid grid-cols-3 gap-2 mb-4">
            <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-blue-400">{teilnahmen.filter(t => t.bus).length}</p>
              <p className="text-xs text-muted-foreground">Bus angemeldet</p>
            </div>
            <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-green-400">{teilnahmen.filter(t => t.bus && t.bus_anwesend).length}</p>
              <p className="text-xs text-muted-foreground">Bus bestätigt</p>
            </div>
            <div className="bg-card border border-border rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-yellow-400">{teilnahmen.filter(t => t.bus && !t.bus_anwesend).length}</p>
              <p className="text-xs text-muted-foreground">Ausstehend</p>
            </div>
          </div>

          <div className="space-y-2">
            {teilnahmen
              .filter(t => t.bus)
              .filter(t => busFilter === 'unbestaetigt' ? !t.bus_anwesend : true)
              .filter(t => {
                const name = getMitgliedName(t.mitglied_id).toLowerCase();
                return name.includes(searchMember.toLowerCase());
              })
              .map(t => (
                <div key={t.id} className={`flex items-center gap-3 rounded-xl px-4 py-3.5 border transition-all ${t.bus_anwesend ? 'bg-green-500/10 border-green-500/30' : 'bg-card border-border'}`}>
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${t.bus_anwesend ? 'bg-green-500/20 text-green-400' : 'bg-blue-500/20 text-blue-400'}`}>
                    {getMitgliedName(t.mitglied_id)[0]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-foreground text-sm">{getMitgliedName(t.mitglied_id)}</p>
                    <p className={`text-xs mt-0.5 ${t.bus_anwesend ? 'text-green-400' : 'text-muted-foreground'}`}>
                      {t.bus_anwesend ? '✓ Im Bus bestätigt' : '🚌 Angemeldet, noch nicht bestätigt'}
                    </p>
                  </div>
                  {kannCheckin && (
                    <button
                      onClick={async () => {
                        const newVal = !t.bus_anwesend;
                        await base44.entities.Teilnahme.update(t.id, { bus_anwesend: newVal });
                        setTeilnahmen(prev => prev.map(p => p.id === t.id ? { ...p, bus_anwesend: newVal } : p));
                      }}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${t.bus_anwesend ? 'bg-green-500/20 text-green-400 hover:bg-green-500/30' : 'bg-blue-500/10 text-blue-400 hover:bg-blue-500/20'}`}
                    >
                      {t.bus_anwesend ? '✓ Da' : 'Bestätigen'}
                    </button>
                  )}
                </div>
              ))}
            {teilnahmen.filter(t => t.bus).length === 0 && (
              <div className="text-center py-12">
                <Bus size={40} className="text-muted-foreground mx-auto mb-3" />
                <p className="text-muted-foreground">Keine Busanmeldungen</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inventar: eigene Ausrüstung für diese Veranstaltung reservieren */}
      {activeTab === 'inventar' && !isNew && (
        <InventarTab
          veranstaltung={veranstaltung}
          meinMitglied={myMitglied}
          kannBearbeiten={Boolean(isAdmin || ['vorstand', 'stellv_vorstand'].includes(user?.role))}
        />
      )}

      {/* Arbeitsdienste Tab */}
      {activeTab === 'organisation' && !isNew && (
        <div>
          <div className="flex gap-1.5 overflow-x-auto pb-1 mb-4 scrollbar-hide">
            {[
              { id: 'arbeitsdienste', label: 'Dienste' },
              { id: 'dokumente', label: 'Dokumente' },
              { id: 'planung', label: 'Planung' },
              { id: 'nachbereitung', label: 'Nachbereitung' },
            ].map(t => (
              <button
                key={t.id}
                onClick={() => setOrgTab(t.id)}
                className={`flex-shrink-0 px-4 py-2.5 min-h-[44px] rounded-lg text-sm font-medium transition-all ${
                  orgTab === t.id
                    ? 'bg-primary text-white shadow-sm'
                    : 'bg-secondary text-muted-foreground hover:text-foreground hover:bg-secondary/80'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {orgTab === 'arbeitsdienste' && <ArbeitsdienstTab veranstaltung={veranstaltung} isAdmin={isAdmin} />}
          {orgTab === 'dokumente' && <DokumenteTab veranstaltung={veranstaltung} isAdmin={isAdmin} veranstaltungsName={veranstaltung.titel} />}
          {orgTab === 'planung' && <PlanungTab veranstaltung={veranstaltung} isAdmin={isAdmin} />}
          {orgTab === 'nachbereitung' && (
            <NachbereitungTab
              veranstaltung={veranstaltung}
              isAdmin={isAdmin}
              onVeranstaltungChange={(patch) => setVeranstaltung(prev => ({ ...prev, ...patch }))}
            />
          )}
        </div>
      )}


      {/* Check-In Tab */}
      {activeTab === 'check-in' && !isNew && (
        <div>
          {/* Statuslegende */}
          <div className="bg-card border border-border rounded-xl p-3 mb-4">
            <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">Status-Bedeutung</p>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-green-400" />
                <span className="text-foreground">Anwesend bestätigt</span>
                <span className="text-muted-foreground">(zählt für Ehrung)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-400" />
                <span className="text-foreground">Angemeldet</span>
                <span className="text-muted-foreground">(zählt nicht)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-400" />
                <span className="text-foreground">Abgesagt</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Bus size={10} className="text-blue-400" />
                <span className="text-foreground">Bus angemeldet</span>
              </div>
            </div>
          </div>

          {/* Statistik */}
          <div className="grid grid-cols-3 gap-2 mb-4">
            <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-green-400">{anwesende.length}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Anwesend ✓</p>
            </div>
            <div className="bg-card border border-border rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-foreground">{angemeldete.length - anwesende.length}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Nicht eingecheckt</p>
            </div>
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-red-400">{abgesagte.length}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Abgesagt</p>
            </div>
          </div>

          <div className="relative mb-4">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder="Name suchen..."
              value={searchMember}
              onChange={e => setSearchMember(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-card border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
            />
          </div>

          {/* Angemeldete Liste */}
          <div className="space-y-2">
            {filteredTeilnahmen
              .filter(t => ['Angemeldet', 'Bestätigt', 'Anwesend'].includes(t.status))
              .map(t => (
                <button
                  key={t.id}
                  onClick={() => kannCheckin && toggleAnwesenheit(t)}
                  disabled={!kannCheckin}
                  className={`w-full flex items-center gap-3 rounded-xl px-4 py-4 border transition-all ${
                    t.status === 'Anwesend'
                      ? 'bg-green-500/10 border-green-500/30'
                      : 'bg-card border-border hover:border-primary/50'
                  } ${!kannCheckin ? 'cursor-default' : 'cursor-pointer'}`}
                >
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                    t.status === 'Anwesend' ? 'bg-green-500/20 text-green-400' : 'bg-primary/20 text-primary'
                  }`}>
                    {t.status === 'Anwesend' ? <CheckCircle size={20} /> : getMitgliedName(t.mitglied_id)[0]}
                  </div>
                  <div className="flex-1 text-left">
                    <p className="font-semibold text-foreground">{getMitgliedName(t.mitglied_id)}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className={`text-xs font-medium ${
                        t.status === 'Anwesend' ? 'text-green-400' : 'text-muted-foreground'
                      }`}>
                        {t.status === 'Anwesend' ? '✓ Anwesend bestätigt' : t.status}
                      </span>
                      {t.bus && <span className="text-xs text-blue-400 flex items-center gap-0.5"><Bus size={10} /> Bus</span>}
                    </div>
                  </div>
                  {kannCheckin && (
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      t.status === 'Anwesend' ? 'bg-green-500/30' : 'bg-secondary'
                    }`}>
                      <Check size={16} className={t.status === 'Anwesend' ? 'text-green-400' : 'text-muted-foreground'} />
                    </div>
                  )}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}