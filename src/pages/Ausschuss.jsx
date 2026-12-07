import { fmtDatum } from '@/lib/datum';
import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import DateSelect from '../components/ui/DateSelect';
import TimeSelect from '../components/ui/TimeSelect';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ClipboardList, CheckSquare, FileText, Lock, Plus, X,
  Trash2, ChevronRight, Circle, CheckCircle2, Clock, Users,
  AlertTriangle, Calendar, MapPin, User as UserIcon, Gavel, Vote, Shield, ListPlus, Pencil, Check, RotateCcw,
} from 'lucide-react';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import AusschussMitgliederTab from '@/components/ausschuss/AusschussMitgliederTab';
import Mitgliedsantraege from '@/pages/Mitgliedsantraege';
import AbstimmungenTab from '@/components/ausschuss/AbstimmungenTab';
import ProtokollTab from '@/components/ausschuss/ProtokollTab';
import MitgliedLiveSuche from '@/components/MitgliedLiveSuche';
import MobileSelect from '@/components/MobileSelect';
import { kannAusschussSehn } from '@/lib/roles';
import CockpitTab from '@/components/ausschuss/CockpitTab';
import JahresplanungTab from '@/components/ausschuss/JahresplanungTab';
import AuditLogListe from '@/components/ausschuss/AuditLogListe';
import { ausschussAktion } from '@/lib/ausschussAktionen';
import { Gavel as GavelIcon } from 'lucide-react';
import { LayoutDashboard, Repeat } from 'lucide-react';
import BottomModal from '@/components/ui/BottomModal';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import PullToRefreshIndicator from '@/components/PullToRefreshIndicator';

const PRIO_FARBEN = {
  'Niedrig':  'bg-neutral-700 text-neutral-300',
  'Mittel':   'bg-blue-900/30 text-blue-400 border border-blue-700/30',
  'Hoch':     'bg-primary/15 text-primary',
  'Dringend': 'bg-red-900/20 text-red-400 border border-red-700/30',
};

const STATUS_ICONS = {
  'Offen':          <Circle size={14} className="text-yellow-400" />,
  'In Bearbeitung': <Clock size={14} className="text-blue-400" />,
  'Erledigt':       <CheckCircle2 size={14} className="text-green-400" />,
  'Abgebrochen':    <X size={14} className="text-red-400" />,
};

const BESCHLUSS_STATUS_FARBEN = {
  'Offen':     'bg-yellow-900/20 text-yellow-400 border border-yellow-700/30',
  'Umgesetzt': 'bg-green-900/20 text-green-400 border border-green-700/30',
  'Verworfen': 'bg-red-900/20 text-red-400 border border-red-700/30',
};

const TABS = [
  { id: 'cockpit', label: 'Cockpit', icon: LayoutDashboard },
  { id: 'sitzungen', label: 'Sitzungen', icon: ClipboardList },
  { id: 'aufgaben', label: 'Aufgaben', icon: CheckSquare },
  { id: 'beschluesse', label: 'Beschlüsse', icon: Gavel },
  { id: 'antraege', label: 'Mitgliedsanträge', icon: FileText },
  { id: 'abstimmungen', label: 'Abstimmungen', icon: Vote },
  { id: 'protokolle', label: 'Protokolle', icon: FileText },
  { id: 'jahresplanung', label: 'Jahresplanung', icon: Repeat },
  { id: 'mitglieder', label: 'Ausschuss', icon: Users },
];

export default function Ausschuss() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => TABS.some(t => t.id === searchParams.get('tab')) ? searchParams.get('tab') : 'sitzungen');
  const [termine, setTermine] = useState([]);
  const [aufgaben, setAufgaben] = useState([]);
  const [beschluesse, setBeschluesse] = useState([]);
  const [abstimmungen, setAbstimmungen] = useState([]);
  const [protokolle, setProtokolle] = useState([]);
  const [mitglieder, setMitglieder] = useState([]);
  const [ausschussMitglieder, setAusschussMitglieder] = useState([]);
  const [jahresplaene, setJahresplaene] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [tops, setTops] = useState([]);
  const [stimmen, setStimmen] = useState([]);
  const [antraege, setAntraege] = useState([]);
  const [veranstaltungen, setVeranstaltungen] = useState([]);
  const [currentMitgliedId, setCurrentMitgliedId] = useState(null);
  const [canManage, setCanManage] = useState(false);
  const [istVorstand, setIstVorstand] = useState(false);
  const [aufgabenFilter, setAufgabenFilter] = useState('Alle');
  const [beschlussJahr, setBeschlussJahr] = useState('Alle');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [showAufgabeModal, setShowAufgabeModal] = useState(false);
  const [showBeschlussModal, setShowBeschlussModal] = useState(false);
  const [showSitzungModal, setShowSitzungModal] = useState(false);
  const [alleVergangenen, setAlleVergangenen] = useState(false);
  const [showAbstimmungModal, setShowAbstimmungModal] = useState(false);
  const [editAbstimmung, setEditAbstimmung] = useState(null);
  const [editAufgabe, setEditAufgabe] = useState(null);
  const [editBeschluss, setEditBeschluss] = useState(null);
  const [topVerschieben, setTopVerschieben] = useState(null);
  const [verschiebt, setVerschiebt] = useState(false);

  // ── Offene Punkte → Tagesordnungspunkt verschieben ──
  const handleInTopVerschieben = async () => {
    const { aufgabe, termin_id, titel, beschreibung } = topVerschieben || {};
    if (!termin_id || !titel) return;
    setVerschiebt(true);
    try {
      // WICHTIG: Aufgabe wird NICHT gelöscht — über sichere Backend-Action
      // wird ein TOP mit quell_aufgabe_id angelegt und die Aufgabe verknüpft.
      await ausschussAktion('aufgabe_in_top', {
        aufgabe_id: aufgabe.id, termin_id, titel, beschreibung,
      });
      setTopVerschieben(null);
      toast.success('Als Tagesordnungspunkt übernommen (Aufgabe bleibt verknüpft)');
      loadData();
    } catch (e) {
      console.error('TOP-Verschiebung:', e);
      toast.error(e.message || 'Verschieben fehlgeschlagen');
    }
    setVerschiebt(false);
  };

  const hatZugriff = kannAusschussSehn(user);

  useEffect(() => {
    if (!hatZugriff) return;
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await base44.functions.invoke('getAusschussDataSicher', {});
      const data = res.data;
      setTermine(data.termine || []);
      setAufgaben(data.aufgaben || []);
      setBeschluesse(data.beschluesse || []);
      setMitglieder(data.mitglieder || []);
      setAusschussMitglieder(data.ausschussMitglieder || []);
      setAbstimmungen(data.abstimmungen || []);
      setProtokolle(data.protokolle || []);
      setJahresplaene(data.jahresplaene || []);
      setAuditLogs(data.auditLogs || []);
      setTops(data.tops || []);
      setStimmen(data.stimmen || []);
      setAntraege(data.antraege || []);
      setVeranstaltungen(data.veranstaltungen || []);
      setCurrentMitgliedId(data.currentMitgliedId || null);
      setCanManage(!!data.canManage);
      setIstVorstand(!!data.istVorstand);
    } catch (e) {
      console.error('Ausschuss laden:', e);
      setError('Ausschussdaten konnten nicht geladen werden.');
    }
    setLoading(false);
  };

  // Pull-to-Refresh (Vorgabe Pierre 19.11.): fehlte auf dieser Seite.
  const { pullDistance, refreshing } = usePullToRefresh(async () => { await loadData(); });

  if (!hatZugriff) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-4 text-center">
        <PullToRefreshIndicator pullDistance={pullDistance} refreshing={refreshing} />
        <Lock size={40} className="text-muted-foreground mb-3" />
        <h2 className="text-xl font-bold font-oswald uppercase tracking-wide text-foreground mb-2">Kein Zugriff</h2>
        <p className="text-sm text-muted-foreground">Dieser Bereich ist nur für Vorstand und Ausschuss zugänglich.</p>
      </div>
    );
  }

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-10 h-10 border-[3px] border-border border-t-primary rounded-full animate-spin mb-3" />
      <p className="text-sm text-muted-foreground">Ausschussdaten werden geladen…</p>
    </div>
  );

  const getMitgliedName = (id) => {
    const m = mitglieder.find(m => m.id === id);
    return m ? `${m.vorname} ${m.nachname}` : '–';
  };

  const today = format(new Date(), 'yyyy-MM-dd');
  const kommendeSitzungen = termine.filter(t => t.datum >= today).slice(0, 5);
  // Alle vergangenen Sitzungen bleiben erreichbar – die Liste zeigt zunächst die letzten 10
  const alleVergangenenSitzungen = termine.filter(t => t.datum < today).slice().reverse();
  const vergangeneSitzungen = alleVergangenenSitzungen.slice(0, 10);
  const sichtbareVergangene = alleVergangenen ? alleVergangenenSitzungen : vergangeneSitzungen;
  const naechsteSitzung = kommendeSitzungen[0] || alleVergangenenSitzungen[0] || null;

  const offeneAufgaben = aufgaben.filter(a => a.status !== 'Erledigt' && a.status !== 'Abgebrochen');
  const erledigteAufgaben = aufgaben.filter(a => a.status === 'Erledigt');

  const tabBadges = { aufgaben: offeneAufgaben.length };

  const gefilterteAufgaben = (() => {
    switch (aufgabenFilter) {
      case 'Meine': return aufgaben.filter(a => a.verantwortlicher_id === currentMitgliedId && a.status !== 'Erledigt' && a.status !== 'Abgebrochen');
      case 'Überfällig': return aufgaben.filter(a => a.status !== 'Erledigt' && a.status !== 'Abgebrochen' && a.faellig_am && a.faellig_am < today);
      case 'Ohne': return aufgaben.filter(a => !a.verantwortlicher_id && a.status !== 'Erledigt' && a.status !== 'Abgebrochen');
      case 'Offen': return offeneAufgaben;
      case 'Erledigt': return erledigteAufgaben;
      default: return aufgaben;
    }
  })();

  // Ein-Tipp-Abhaken für Ausschuss-Aufgaben (Backend setzt abgeschlossen_am mit)
  const aufgabeStatusWechseln = async (a, status) => {
    try {
      await ausschussAktion('aufgabe_update', { aufgabe_id: a.id, status });
      toast.success(status === 'Erledigt' ? 'Aufgabe erledigt' : 'Aufgabe wieder geöffnet');
      loadData();
    } catch (e) {
      console.error('Aufgaben-Status:', e);
      toast.error('Status konnte nicht geändert werden');
    }
  };

  const AUFGABEN_FILTER = ['Alle', 'Meine', 'Überfällig', 'Ohne', 'Offen', 'Erledigt'];

  const beschlussJahre = ['Alle', ...Array.from(new Set((beschluesse || []).map(b => b.jahr).filter(Boolean))).sort((a, b) => b - a)];
  const gefilterteBeschluesse = (beschluesse || []).filter(b => beschlussJahr === 'Alle' || b.jahr === Number(beschlussJahr) || (beschlussJahr === 'Ohne' && !b.jahr));

  return (
    <div className="px-4 lg:px-6 py-6 max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Shield size={14} className="text-primary" />
            <span className="text-xs text-primary font-semibold uppercase tracking-wide">Vertraulich</span>
          </div>
          <h1 className="text-2xl font-bold font-oswald uppercase tracking-wide text-foreground">Ausschussbereich</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Nur für Vorstand & Ausschuss</p>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-900/20 border border-red-700/40 text-sm text-red-400 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="shrink-0 ml-2"><X size={16} /></button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-neutral-900 rounded-xl p-1 mb-5 overflow-x-auto">
        {TABS.filter(tab => tab.id !== 'antraege' || istVorstand).map(tab => {
          const Icon = tab.icon;
          const badge = tabBadges[tab.id];
          return (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-all ${activeTab === tab.id ? 'bg-card text-foreground shadow' : 'text-muted-foreground hover:text-foreground'}`}>
              <Icon size={14} />
              {tab.label}
              {badge ? <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary text-white font-bold">{badge}</span> : null}
            </button>
          );
        })}
      </div>

      {/* COCKPIT */}
      {activeTab === 'cockpit' && (
        <div className="space-y-4">
          <CockpitTab
            data={{ termine, aufgaben, beschluesse, protokolle, antraege, veranstaltungen, tops, abstimmungen, currentMitgliedId, mitglieder }}
            canManage={canManage}
            istVorstand={istVorstand}
            onNavigate={(t) => setActiveTab(t === 'antraege' && !istVorstand ? 'cockpit' : t)}
            onOpenSitzung={(sid) => navigate(`/ausschuss/sitzung/${sid}`)}
            onFilterAufgaben={(f) => { setAufgabenFilter(f === 'meine' ? 'Meine' : 'Überfällig'); setActiveTab('aufgaben'); }}
          />
          {auditLogs.length > 0 && (
            <div className="bg-card border border-border rounded-xl p-4">
              <AuditLogListe logs={auditLogs} mitglieder={mitglieder} />
            </div>
          )}
        </div>
      )}

      {/* SITZUNGEN */}
      {activeTab === 'sitzungen' && (
        <div className="space-y-4">
          {canManage && <div className="flex justify-end">
            <button onClick={() => setShowSitzungModal(true)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-red-700 transition-colors">
              <Plus size={15} /> Neue Sitzung
            </button>
          </div>}
          {kommendeSitzungen.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Kommende Sitzungen</h3>
              <div className="space-y-2">
                {kommendeSitzungen.map(t => (
                  <SitzungsKarte key={t.id} termin={t} aufgaben={aufgaben.filter(a => a.termin_id === t.id)} />
                ))}
              </div>
            </div>
          )}
          {kommendeSitzungen.length === 0 && (
            <div className="text-center py-10 bg-card border border-border rounded-xl">
              <ClipboardList size={32} className="text-muted-foreground/40 mx-auto mb-2" />
              <p className="text-sm text-foreground">Keine kommenden Sitzungen</p>
              <p className="text-xs text-muted-foreground mt-1">Sitzungen im Kalender als „Ausschusssitzung" anlegen</p>
            </div>
          )}
          {vergangeneSitzungen.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Vergangene Sitzungen</h3>
              <div className="space-y-2 opacity-70">
                {sichtbareVergangene.map(t => (
                  <SitzungsKarte key={t.id} termin={t} aufgaben={aufgaben.filter(a => a.termin_id === t.id)} vergangen hatProtokoll={protokolle.some(pr => pr.termin_id === t.id)} />
                ))}
              </div>
              {alleVergangenenSitzungen.length > 10 && (
                <button onClick={() => setAlleVergangenen(v => !v)}
                  className="w-full mt-2 py-2.5 rounded-lg bg-secondary text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
                  {alleVergangenen
                    ? 'Nur die letzten 10 Sitzungen anzeigen'
                    : `Alle ${alleVergangenenSitzungen.length} vergangenen Sitzungen anzeigen`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ABSTIMMUNGEN */}
      {activeTab === 'abstimmungen' && (
        <AbstimmungenTab
          abstimmungen={abstimmungen}
          setAbstimmungen={setAbstimmungen}
          mitglieder={mitglieder}
          ausschussMitglieder={ausschussMitglieder}
          termine={termine}
          isAdmin={canManage}
          initialStimmen={stimmen}
          myMitgliedId={currentMitgliedId}
          onNew={() => { setEditAbstimmung(null); setShowAbstimmungModal(true); }}
          onEdit={(a) => { setEditAbstimmung(a); setShowAbstimmungModal(true); }}
        />
      )}

      {/* PROTOKOLLE */}
      {activeTab === 'protokolle' && (
        <ProtokollTab termine={termine} mitglieder={mitglieder} protokolle={protokolle} ausschussMitglieder={ausschussMitglieder} onSaved={loadData} canManage={canManage} istVorstand={istVorstand} currentMitgliedId={currentMitgliedId} />
      )}

      {/* AUSSCHUSSMITGLIEDER */}
      {activeTab === 'mitglieder' && (
        <AusschussMitgliederTab mitglieder={mitglieder} ausschussMitglieder={ausschussMitglieder} onSaved={loadData} isAdmin={istVorstand} />
      )}

      {/* JAHRESPLANUNG */}
      {activeTab === 'jahresplanung' && (
        <JahresplanungTab plaene={jahresplaene} mitglieder={mitglieder} canManage={canManage} onSaved={loadData} />
      )}

      {/* AUFGABEN */}
      {activeTab === 'aufgaben' && (
        <div>
          <div className="flex items-center justify-between mb-4">
            <div className="flex gap-3 text-sm">
              <span className="text-yellow-400 font-semibold">{offeneAufgaben.length} offen</span>
              <span className="text-green-400 font-semibold">{erledigteAufgaben.length} erledigt</span>
            </div>
            <button onClick={() => { setEditAufgabe(null); setShowAufgabeModal(true); }}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-red-700 transition-colors">
              <Plus size={15} /> Aufgabe
            </button>
          </div>
          <div className="flex gap-1.5 mb-3 overflow-x-auto pb-1">
            {AUFGABEN_FILTER.map(f => (
              <button key={f} onClick={() => setAufgabenFilter(f)}
                className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${aufgabenFilter === f ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground hover:text-foreground'}`}>
                {f === 'Ohne' ? 'Ohne Verantw.' : f}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {gefilterteAufgaben.map(a => (
              <div key={a.id} className={`bg-card border border-border rounded-xl px-4 py-3 flex items-center gap-3 ${a.status === 'Erledigt' ? 'opacity-50' : ''}`}>
                <div className="shrink-0">{STATUS_ICONS[a.status] || STATUS_ICONS['Offen']}</div>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-medium ${a.status === 'Erledigt' ? 'line-through text-muted-foreground' : 'text-foreground'}`}>{a.titel}</p>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${PRIO_FARBEN[a.prioritaet] || ''}`}>{a.prioritaet}</span>
                    {a.faellig_am && <span className="text-xs text-muted-foreground flex items-center gap-1"><Calendar size={10} /> {format(new Date(a.faellig_am), 'dd.MM.yyyy')}</span>}
                    {a.verantwortlicher_id && <span className="text-xs text-muted-foreground flex items-center gap-1"><UserIcon size={10} /> {getMitgliedName(a.verantwortlicher_id)}</span>}
                  </div>
                </div>
                {a.status !== 'Erledigt' ? (
                  <button onClick={() => aufgabeStatusWechseln(a, 'Erledigt')}
                    title="Als erledigt markieren"
                    className="shrink-0 p-1.5 rounded-lg text-green-400 hover:bg-green-500/10 transition-colors">
                    <Check size={15} />
                  </button>
                ) : (
                  <button onClick={() => aufgabeStatusWechseln(a, 'Offen')}
                    title="Wieder öffnen"
                    className="shrink-0 p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors">
                    <RotateCcw size={14} />
                  </button>
                )}
                <button onClick={() => { setEditAufgabe(a); setShowAufgabeModal(true); }}
                  className="shrink-0 p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors">
                  <Pencil size={14} />
                </button>
                {a.status !== 'Erledigt' && (
                  <button onClick={() => setTopVerschieben({
                    aufgabe: a,
                    termin_id: naechsteSitzung?.id || '',
                    titel: a.titel,
                    beschreibung: a.beschreibung || '',
                  })}
                    title="Als Tagesordnungspunkt übernehmen"
                    className="shrink-0 p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors">
                    <ListPlus size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {gefilterteAufgaben.length === 0 && (
            <div className="text-center py-12 bg-card border border-border rounded-xl">
              <CheckSquare size={32} className="text-muted-foreground/40 mx-auto mb-2" />
              <p className="text-sm text-foreground">Keine Aufgaben in diesem Filter</p>
            </div>
          )}
        </div>
      )}

      {/* BESCHLÜSSE */}
      {activeTab === 'beschluesse' && (
        <div>
          <div className="flex justify-end mb-3">
            <button onClick={() => { setEditBeschluss(null); setShowBeschlussModal(true); }}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-red-700 transition-colors">
              <Plus size={15} /> Beschluss
            </button>
          </div>
          {beschlussJahre.length > 2 && (
            <div className="flex gap-1.5 mb-3 overflow-x-auto pb-1">
              {beschlussJahre.map(j => (
                <button key={j} onClick={() => setBeschlussJahr(j)}
                  className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${beschlussJahr === j ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground hover:text-foreground'}`}>
                  {j === 'Alle' ? 'Alle' : j}
                </button>
              ))}
            </div>
          )}
          <div className="space-y-2">
            {gefilterteBeschluesse.map(b => (
              <div key={b.id} className="bg-card border border-border rounded-xl p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      {b.beschlussnummer && <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary font-mono font-semibold">{b.beschlussnummer}</span>}
                      <p className="text-sm font-semibold text-foreground">{b.titel}</p>
                      {b.vertraulich && <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-900/20 text-red-400 border border-red-700/30 flex items-center gap-1"><Lock size={9} /> Vertraulich</span>}
                      <span className={`text-[10px] px-2 py-0.5 rounded-full ${BESCHLUSS_STATUS_FARBEN[b.status] || ''}`}>{b.status}</span>
                      {b.kategorie && <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-muted-foreground">{b.kategorie}</span>}
                    </div>
                    <p className="text-xs text-muted-foreground">{format(new Date(b.datum), 'dd.MM.yyyy', { locale: de })}{b.beschlussorgan ? ` · ${b.beschlussorgan}` : ''}</p>
                    {b.inhalt && <p className="text-sm text-muted-foreground mt-2 whitespace-pre-wrap">{b.inhalt}</p>}
                    {b.faellig_am && <p className="text-xs text-muted-foreground mt-1">Umsetzungsfrist: {format(new Date(b.faellig_am), 'dd.MM.yyyy', { locale: de })}</p>}
                  </div>
                  <button onClick={() => { setEditBeschluss(b); setShowBeschlussModal(true); }}
                    className="shrink-0 p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors">
                    <Pencil size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          {gefilterteBeschluesse.length === 0 && (
            <div className="text-center py-12 bg-card border border-border rounded-xl">
              <Gavel size={32} className="text-muted-foreground/40 mx-auto mb-2" />
              <p className="text-sm text-foreground">Keine Beschlüsse in diesem Filter</p>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {/* Offenen Punkt in Tagesordnung verschieben */}
      {topVerschieben && (
        <BottomModal onClose={() => setTopVerschieben(null)} cardClass="bg-card border border-border rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-foreground">In Tagesordnung verschieben</h3>
              <button onClick={() => setTopVerschieben(null)} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground">
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground font-medium block mb-1">Sitzung *</label>
                <MobileSelect
                  value={topVerschieben.termin_id}
                  onChange={v => setTopVerschieben(p => ({ ...p, termin_id: v }))}
                  options={[
                    ...kommendeSitzungen.map(t => ({ label: `${t.titel} (${format(new Date(t.datum), 'dd.MM.yyyy', { locale: de })})`, value: t.id })),
                    ...(alleVergangenenSitzungen.length > 0 ? [{ label: '── Vergangene ──', value: '' }] : []),
                    ...alleVergangenenSitzungen.map(t => ({ label: `${t.titel} (${format(new Date(t.datum), 'dd.MM.yyyy', { locale: de })})`, value: t.id })),
                  ]}
                  className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground font-medium block mb-1">TOP-Titel *</label>
                <input
                  type="text" value={topVerschieben.titel}
                  onChange={e => setTopVerschieben(p => ({ ...p, titel: e.target.value }))}
                  className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground font-medium block mb-1">Beschreibung (optional)</label>
                <textarea
                  value={topVerschieben.beschreibung}
                  onChange={e => setTopVerschieben(p => ({ ...p, beschreibung: e.target.value }))}
                  rows={3}
                  className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary resize-y"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Der offene Punkt wird als Tagesordnungspunkt in der gewählten Sitzung angelegt
                und aus der Liste der offenen Punkte entfernt.
              </p>
              <div className="flex gap-2 pt-1">
                <button onClick={() => setTopVerschieben(null)}
                  className="flex-1 py-2.5 rounded-lg bg-secondary text-muted-foreground text-sm border border-border">
                  Abbrechen
                </button>
                <button onClick={handleInTopVerschieben} disabled={verschiebt || !topVerschieben.termin_id || !topVerschieben.titel}
                  className="flex-1 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50">
                  {verschiebt ? '...' : 'Verschieben'}
                </button>
              </div>
            </div>
          </BottomModal>
      )}

      {/* MITGLIEDSANTRÄGE */}
      {activeTab === 'antraege' && istVorstand && (
        <Mitgliedsantraege embedded />
      )}

      {showAufgabeModal && (
        <AufgabeModal
          aufgabe={editAufgabe}
          mitglieder={mitglieder}
          termine={termine}
          onClose={() => { setShowAufgabeModal(false); setEditAufgabe(null); }}
          onSaved={() => { setShowAufgabeModal(false); setEditAufgabe(null); loadData(); }}
        />
      )}
      {showAbstimmungModal && (
        <AbstimmungModal
          abstimmung={editAbstimmung}
          termine={termine}
          onClose={() => { setShowAbstimmungModal(false); setEditAbstimmung(null); }}
          onSaved={() => { setShowAbstimmungModal(false); setEditAbstimmung(null); loadData(); }}
        />
      )}
      {showSitzungModal && (
        <SitzungModal
          onClose={() => setShowSitzungModal(false)}
          onSaved={() => { setShowSitzungModal(false); loadData(); }}
        />
      )}
      {showBeschlussModal && (
        <BeschlussModal
          beschluss={editBeschluss}
          termine={termine}
          mitglieder={mitglieder}
          onClose={() => { setShowBeschlussModal(false); setEditBeschluss(null); }}
          onSaved={() => { setShowBeschlussModal(false); setEditBeschluss(null); loadData(); }}
        />
      )}
    </div>
  );
}

function SitzungsKarte({ termin, aufgaben, vergangen, hatProtokoll }) {
  const navigate = useNavigate();
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden hover:border-primary/40 transition-colors">
      <button onClick={() => navigate(`/ausschuss/sitzung/${termin.id}`)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex flex-col items-center justify-center shrink-0">
          <span className="text-[9px] text-muted-foreground uppercase">{format(new Date(termin.datum + 'T12:00:00'), 'MMM', { locale: de })}</span>
          <span className="text-sm font-bold text-primary font-oswald">{format(new Date(termin.datum + 'T12:00:00'), 'd')}</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-foreground truncate">{termin.titel}</p>
          <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5 flex-wrap">
            {termin.startzeit && <span className="flex items-center gap-1"><Clock size={10} /> {termin.startzeit}{termin.endzeit ? `–${termin.endzeit}` : ''}</span>}
            {termin.ort && <span className="flex items-center gap-1"><MapPin size={10} /> {termin.ort}</span>}
            {aufgaben.length > 0 && <span className="text-primary flex items-center gap-1"><ClipboardList size={10} /> {aufgaben.length} Aufgaben</span>}
            {vergangen && hatProtokoll === false && (
              <span className="text-yellow-400 flex items-center gap-1 font-medium">📝 Protokoll fehlt</span>
            )}
            {vergangen && hatProtokoll === true && (
              <span className="text-green-400 flex items-center gap-1">📝 Protokoll ✓</span>
            )}
          </div>
        </div>
        <ChevronRight size={15} className="text-muted-foreground shrink-0" />
      </button>
    </div>
  );
}

/* === Shared Delete Confirm === */
function DeleteBar({ show, onConfirm, onCancel, deleting }) {
  if (!show) return null;
  return (
    <div className="flex items-center gap-2 p-3 rounded-lg bg-red-900/20 border border-red-700/30">
      <AlertTriangle size={14} className="text-red-400 shrink-0" />
      <span className="text-xs text-red-400 flex-1">Wirklich löschen?</span>
      <button onClick={onCancel} className="text-xs px-2 py-1 rounded text-muted-foreground hover:text-foreground">Abbrechen</button>
      <button onClick={onConfirm} disabled={deleting} className="text-xs px-3 py-1 rounded bg-red-900/80 text-white font-medium disabled:opacity-50">{deleting ? '…' : 'Löschen'}</button>
    </div>
  );
}

const inputCls = "w-full px-3 py-2.5 min-h-[44px] rounded-lg bg-neutral-900 border border-border text-sm text-white focus:outline-none focus:border-primary transition-colors";
const selectCls = inputCls;
const labelCls = "text-xs text-muted-foreground block mb-1";

function AufgabeModal({ aufgabe, mitglieder, termine, onClose, onSaved }) {
  const isNew = !aufgabe;
  const [form, setForm] = useState({
    titel: '', beschreibung: '', status: 'Offen', prioritaet: 'Mittel',
    faellig_am: '', verantwortlicher_id: '', termin_id: '', notizen: '',
    ...aufgabe,
  });
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const set = (f, v) => setForm(p => ({ ...p, [f]: v }));

  const handleSave = async () => {
    if (!form.titel) return;
    setSaving(true);
    try {
      if (isNew) await ausschussAktion('aufgabe_anlegen', form);
      else await ausschussAktion('aufgabe_update', { aufgabe_id: aufgabe.id, ...form });
      onSaved();
    } catch (e) {
      console.error('Aufgabe speichern:', e);
      toast.error('Aufgabe konnte nicht gespeichert werden');
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await ausschussAktion('aufgabe_loeschen', { aufgabe_id: aufgabe.id });
      onSaved();
    } catch (e) {
      console.error('Aufgabe löschen:', e);
      toast.error('Aufgabe konnte nicht gelöscht werden');
    }
    setDeleting(false);
  };

  return (
    <BottomModal onClose={onClose} cardClass="bg-card border border-border rounded-2xl p-6 w-full max-w-md max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold font-oswald uppercase tracking-wide text-foreground">{isNew ? 'Neuer offener Punkt' : 'Offenen Punkt bearbeiten'}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>
        <div className="space-y-3">
          <input type="text" placeholder="Titel *" value={form.titel} onChange={e => set('titel', e.target.value)} className={inputCls} />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Status</label>
              <MobileSelect value={form.status} onChange={v => set('status', v)} options={['Offen','In Bearbeitung','Erledigt','Abgebrochen']} className={selectCls} />
            </div>
            <div>
              <label className={labelCls}>Priorität</label>
              <MobileSelect value={form.prioritaet} onChange={v => set('prioritaet', v)} options={['Niedrig','Mittel','Hoch','Dringend']} className={selectCls} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Fällig am</label>
            <DateSelect value={form.faellig_am || ''} onChange={e => set('faellig_am', e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Verantwortlich</label>
            <MitgliedLiveSuche
              mitglieder={mitglieder}
              value={(() => { const m = mitglieder.find(x => x.id === form.verantwortlicher_id); return m ? `${m.vorname} ${m.nachname}` : ''; })()}
              onSelect={(m) => set('verantwortlicher_id', m.id)}
              onClear={() => set('verantwortlicher_id', '')}
              placeholder="Verantwortlichen suchen…"
            />
          </div>
          <div>
            <label className={labelCls}>Zugehörige Sitzung</label>
            <MobileSelect value={form.termin_id || ''} onChange={v => set('termin_id', v)} placeholder="–" options={[{label:'–', value:''}, ...termine.map(t => ({label:`${t.titel} (${fmtDatum(t.datum)})`, value:t.id}))]} className={selectCls} />
          </div>
          <textarea placeholder="Notizen" value={form.notizen || ''} onChange={e => set('notizen', e.target.value)} rows={2} className={`${inputCls} resize-none`} />
        </div>
        {confirmDelete && <div className="mt-3"><DeleteBar show={true} onConfirm={handleDelete} onCancel={() => setConfirmDelete(false)} deleting={deleting} /></div>}
        <div className="flex gap-2 mt-4">
          {!isNew && !confirmDelete && <button onClick={() => setConfirmDelete(true)} className="p-2.5 rounded-lg bg-red-900/20 text-red-400 hover:bg-red-900/30 transition-colors"><Trash2 size={16} /></button>}
          <button onClick={onClose} className="flex-1 py-2.5 rounded-lg bg-neutral-800 text-muted-foreground text-sm hover:text-foreground transition-colors">Abbrechen</button>
          <button onClick={handleSave} disabled={saving || !form.titel}
            className="flex-1 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50 hover:bg-red-700 transition-colors">
            {saving ? '…' : 'Speichern'}
          </button>
        </div>
      </BottomModal>
  );
}

function AbstimmungModal({ abstimmung, termine, onClose, onSaved }) {
  const isNew = !abstimmung;
  const [form, setForm] = useState({
    titel: '', beschreibung: '', status: 'Offen', angenommen_ab: 50, termin_id: '',
    antwort_optionen: [],
    ...abstimmung,
  });
  const [neueOption, setNeueOption] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const set = (f, v) => setForm(p => ({ ...p, [f]: v }));

  const addOption = () => {
    const val = neueOption.trim();
    if (!val) return;
    set('antwort_optionen', [...(form.antwort_optionen || []), val]);
    setNeueOption('');
  };

  const removeOption = (idx) => {
    set('antwort_optionen', (form.antwort_optionen || []).filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (!form.titel) return;
    setSaving(true);
    try {
      const daten = { titel: form.titel, beschreibung: form.beschreibung, termin_id: form.termin_id,
        angenommen_ab: form.angenommen_ab, antwort_optionen: form.antwort_optionen || [] };
      if (isNew) await ausschussAktion('abstimmung_anlegen', daten);
      else await ausschussAktion('abstimmung_update', { abstimmung_id: abstimmung.id, ...daten });
      onSaved();
    } catch (e) {
      console.error('Abstimmung speichern:', e);
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await ausschussAktion('abstimmung_loeschen', { abstimmung_id: abstimmung.id });
      onSaved();
    } catch (e) {
      console.error('Abstimmung löschen:', e);
    }
    setDeleting(false);
  };

  const optionen = form.antwort_optionen || [];

  return (
    <BottomModal onClose={onClose} cardClass="bg-card border border-border rounded-2xl p-6 w-full max-w-md max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold font-oswald uppercase tracking-wide text-foreground">{isNew ? 'Neue Abstimmung' : 'Abstimmung bearbeiten'}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>
        <div className="space-y-3">
          <input type="text" placeholder="Titel *" value={form.titel} onChange={e => set('titel', e.target.value)} className={inputCls} />
          <textarea placeholder="Beschreibung / Antrag" value={form.beschreibung || ''} onChange={e => set('beschreibung', e.target.value)} rows={3} className={`${inputCls} resize-none`} />
          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">
              Antwortoptionen <span className="font-normal">(leer = Standard: Ja / Nein / Enthaltung)</span>
            </label>
            {optionen.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {optionen.map((opt, idx) => (
                  <span key={idx} className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/15 text-primary text-xs font-medium">
                    {opt}
                    <button type="button" onClick={() => removeOption(idx)} className="hover:text-red-400 transition-colors ml-0.5"><X size={11} /></button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input type="text" placeholder="Neue Option hinzufügen…" value={neueOption}
                onChange={e => setNeueOption(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOption(); } }}
                className={inputCls} />
              <button type="button" onClick={addOption}
                className="px-3 py-2 rounded-lg bg-primary/20 text-primary text-sm font-semibold hover:bg-primary/30 transition-colors">
                <Plus size={15} />
              </button>
            </div>
          </div>
          <div>
            <div>
              <label className={labelCls}>Angenommen ab (%)</label>
              <input type="number" min="1" max="100" value={form.angenommen_ab} onChange={e => set('angenommen_ab', Number(e.target.value))} className={inputCls} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Zugehörige Sitzung</label>
            <MobileSelect value={form.termin_id || ''} onChange={v => set('termin_id', v)} placeholder="–" options={[{label:'–', value:''}, ...termine.map(t => ({label:`${t.titel} (${fmtDatum(t.datum)})`, value:t.id}))]} className={selectCls} />
          </div>
        </div>
        {confirmDelete && <div className="mt-3"><DeleteBar show={true} onConfirm={handleDelete} onCancel={() => setConfirmDelete(false)} deleting={deleting} /></div>}
        <div className="flex gap-2 mt-4">
          {!isNew && !confirmDelete && <button onClick={() => setConfirmDelete(true)} className="p-2.5 rounded-lg bg-red-900/20 text-red-400 hover:bg-red-900/30 transition-colors"><Trash2 size={16} /></button>}
          <button onClick={onClose} className="flex-1 py-2.5 rounded-lg bg-neutral-800 text-muted-foreground text-sm hover:text-foreground transition-colors">Abbrechen</button>
          <button onClick={handleSave} disabled={saving || !form.titel}
            className="flex-1 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50 hover:bg-red-700 transition-colors">
            {saving ? '…' : 'Speichern'}
          </button>
        </div>
      </BottomModal>
  );
}

function SitzungModal({ onClose, onSaved }) {
  const [form, setForm] = useState({
    titel: '', datum: format(new Date(), 'yyyy-MM-dd'), startzeit: '', endzeit: '', ort: '', beschreibung: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const handleDatumChange = (val) => {
    setForm(p => ({
      ...p,
      datum: val,
      titel: val ? `Ausschusssitzung ${val.split('-').reverse().join('.')}` : p.titel,
    }));
  };
  const set = (f, v) => setForm(p => ({ ...p, [f]: v }));

  const handleSave = async () => {
    if (!form.titel || !form.datum) return;
    setSaving(true);
    setError(null);
    try {
      const { nachbesprechungen: n, nachbesprechungen_fehler } = await ausschussAktion('sitzung_anlegen', form);
      if (nachbesprechungen_fehler) toast.error('Sitzung erstellt, aber Nachbesprechungs-TOPs bitte prüfen');
      if (n) toast.success(`${n} Nachbesprechungs-TOP${n > 1 ? 's' : ''} automatisch zur Tagesordnung hinzugefügt`);
      onSaved();
    } catch (e) {
      console.error('Sitzung erstellen:', e);
      setError('Sitzung konnte nicht erstellt werden.');
    }
    setSaving(false);
  };

  return (
    <BottomModal onClose={onClose} cardClass="bg-card border border-border rounded-2xl p-6 w-full max-w-md max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold font-oswald uppercase tracking-wide text-foreground">Neue Sitzung</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>
        {error && <div className="mb-3 p-3 rounded-lg bg-red-900/20 border border-red-700/30 text-sm text-red-400">{error}</div>}
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Datum *</label>
              <DateSelect value={form.datum} onChange={e => handleDatumChange(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Uhrzeit</label>
              <TimeSelect value={form.startzeit} onChange={e => set('startzeit', e.target.value)} className={inputCls} />
            </div>
          </div>
          <input type="text" placeholder="Ort (optional)" value={form.ort} onChange={e => set('ort', e.target.value)} className={inputCls} />
          <textarea placeholder="Beschreibung (optional)" value={form.beschreibung} onChange={e => set('beschreibung', e.target.value)} rows={2} className={`${inputCls} resize-none`} />
        </div>
        <div className="flex gap-2 mt-4">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-lg bg-neutral-800 text-muted-foreground text-sm hover:text-foreground transition-colors">Abbrechen</button>
          <button onClick={handleSave} disabled={saving || !form.datum}
            className="flex-1 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50 hover:bg-red-700 transition-colors">
            {saving ? '…' : 'Erstellen'}
          </button>
        </div>
      </BottomModal>
  );
}

function BeschlussModal({ beschluss, termine, mitglieder, onClose, onSaved }) {
  const isNew = !beschluss;
  const [form, setForm] = useState({
    titel: '', inhalt: '', datum: format(new Date(), 'yyyy-MM-dd'),
    status: 'Offen', vertraulich: false, termin_id: '', notizen: '',
    kategorie: '', beschlussorgan: 'Ausschuss', verantwortlicher_id: '', faellig_am: '',
    ...beschluss,
  });
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const set = (f, v) => setForm(p => ({ ...p, [f]: v }));

  const handleSave = async () => {
    if (!form.titel || !form.datum) return;
    setSaving(true);
    try {
      if (isNew) {
        // Über sichere Backend-Action: erzeugt automatisch beschlussnummer + jahr
        await ausschussAktion('beschluss_anlegen', {
          titel: form.titel, inhalt: form.inhalt, datum: form.datum,
          termin_id: form.termin_id, kategorie: form.kategorie,
          beschlussorgan: form.beschlussorgan, verantwortlicher_id: form.verantwortlicher_id,
          faellig_am: form.faellig_am, vertraulich: form.vertraulich, notizen: form.notizen,
        });
      } else {
        await ausschussAktion('beschluss_update', {
          beschluss_id: beschluss.id, titel: form.titel, inhalt: form.inhalt,
          status: form.status, kategorie: form.kategorie, beschlussorgan: form.beschlussorgan,
          verantwortlicher_id: form.verantwortlicher_id, faellig_am: form.faellig_am,
          vertraulich: form.vertraulich, notizen: form.notizen,
        });
      }
      onSaved();
    } catch (e) {
      console.error('Beschluss speichern:', e);
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await ausschussAktion('beschluss_loeschen', { beschluss_id: beschluss.id });
      onSaved();
    } catch (e) {
      console.error('Beschluss löschen:', e);
    }
    setDeleting(false);
  };

  return (
    <BottomModal onClose={onClose} cardClass="bg-card border border-border rounded-2xl p-6 w-full max-w-md max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold font-oswald uppercase tracking-wide text-foreground">{isNew ? 'Neuer Beschluss' : 'Beschluss bearbeiten'}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>
        {beschluss?.beschlussnummer && (
          <div className="mb-3 text-xs text-primary font-mono font-semibold flex items-center gap-1.5">
            <GavelIcon size={12} /> {beschluss.beschlussnummer}
            {beschluss.jahr && <span className="text-muted-foreground">· {beschluss.jahr}</span>}
          </div>
        )}
        <div className="space-y-3">
          <input type="text" placeholder="Titel *" value={form.titel} onChange={e => set('titel', e.target.value)} className={inputCls} />
          <textarea placeholder="Inhalt / Beschlusstext" value={form.inhalt || ''} onChange={e => set('inhalt', e.target.value)} rows={4} className={`${inputCls} resize-none`} />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Datum *</label>
              <DateSelect value={form.datum} onChange={e => set('datum', e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Status</label>
              <MobileSelect value={form.status} onChange={v => set('status', v)} options={['Offen','Umgesetzt','Verworfen','Aufgehoben']} className={selectCls} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Kategorie</label>
              <input type="text" placeholder="z.B. Finanzen" value={form.kategorie || ''} onChange={e => set('kategorie', e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Beschlussorgan</label>
              <input type="text" placeholder="Ausschuss" value={form.beschlussorgan || ''} onChange={e => set('beschlussorgan', e.target.value)} className={inputCls} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Fällig am</label>
              <DateSelect value={form.faellig_am || ''} onChange={e => set('faellig_am', e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Zugehörige Sitzung</label>
              <MobileSelect value={form.termin_id || ''} onChange={v => set('termin_id', v)} placeholder="–" options={[{label:'–', value:''}, ...termine.map(t => ({label:`${t.titel} (${fmtDatum(t.datum)})`, value:t.id}))]} className={selectCls} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Verantwortlich (Umsetzung)</label>
            {mitglieder && (
              <MitgliedLiveSuche
                mitglieder={mitglieder}
                value={(() => { const m = mitglieder.find(x => x.id === form.verantwortlicher_id); return m ? `${m.vorname} ${m.nachname}` : ''; })()}
                onSelect={(m) => set('verantwortlicher_id', m.id)}
                onClear={() => set('verantwortlicher_id', '')}
                placeholder="Verantwortlichen suchen…"
              />
            )}
          </div>
          <textarea placeholder="Notizen" value={form.notizen || ''} onChange={e => set('notizen', e.target.value)} rows={2} className={`${inputCls} resize-none`} />
          <label className="flex items-center gap-2 cursor-pointer text-sm text-foreground">
            <input type="checkbox" checked={form.vertraulich} onChange={e => set('vertraulich', e.target.checked)} className="rounded" />
            <Lock size={12} className="text-red-400" /> Vertraulich
          </label>
        </div>
        {confirmDelete && <div className="mt-3"><DeleteBar show={true} onConfirm={handleDelete} onCancel={() => setConfirmDelete(false)} deleting={deleting} /></div>}
        <div className="flex gap-2 mt-4">
          {!isNew && !confirmDelete && <button onClick={() => setConfirmDelete(true)} className="p-2.5 rounded-lg bg-red-900/20 text-red-400 hover:bg-red-900/30 transition-colors"><Trash2 size={16} /></button>}
          <button onClick={onClose} className="flex-1 py-2.5 rounded-lg bg-neutral-800 text-muted-foreground text-sm hover:text-foreground transition-colors">Abbrechen</button>
          <button onClick={handleSave} disabled={saving || !form.titel}
            className="flex-1 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50 hover:bg-red-700 transition-colors">
            {saving ? '…' : 'Speichern'}
          </button>
        </div>
      </BottomModal>
  );
}