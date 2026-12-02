import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVtt } from '../../context/VttContext';

const DEFAULT_DOC_URL = 'https://docs.google.com/document/d/1uBWEitKlPfFP_Z5tmSYKqRzuForlwv1tgnnS6lyAK6U/edit';
const DEFAULT_FOLDER_URL = 'https://drive.google.com/drive/folders/1fY8URu1zmJKB6sKNtDza-V0fNsGdFRNW?usp=sharing';

type ChronicleSubTab = 'capture' | 'draft' | 'events';

const NOTE_TAGS = [
  { id: '', label: 'Plain Note' },
  { id: 'MVP Moment', label: '⭐ MVP Moment' },
  { id: 'Banter', label: '😂 Banter' },
  { id: 'Close Call', label: '💀 Close Call' },
  { id: 'Lore Clue', label: '🗝️ Lore Clue' },
] as const;

const EVENT_CAT_FILTERS = ['All', 'Combat', 'Loot', 'Spells', 'Story', 'Notes'] as const;

export function DmChroniclePanel({ className = '' }: { className?: string }) {
  const { state, sendAction, pushLocalToast, setUnsavedDraft } = useVtt();
  const currentNum = Math.max(1, Number(state?.currentSessionNumber || 1));
  const [selectedSession, setSelectedSession] = useState<number>(currentNum);
  const [subTab, setSubTab] = useState<ChronicleSubTab>('capture');
  const [noteInput, setNoteInput] = useState('');
  const [noteTag, setNoteTag] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [directorNotes, setDirectorNotes] = useState('');
  const [narrativeDraft, setNarrativeDraft] = useState('');
  const [draftDirty, setDraftDirty] = useState(false);
  const lastLoadedSessionRef = useRef<number | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genElapsedSec, setGenElapsedSec] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [includeActionLog, setIncludeActionLog] = useState(false);

  // MVP Award state
  const [mvpCharId, setMvpCharId] = useState('all');
  const [mvpXp, setMvpXp] = useState(50);
  const [mvpGold, setMvpGold] = useState(25);
  const [mvpFavor, setMvpFavor] = useState(1);
  const [mvpReason, setMvpReason] = useState('');

  // Events filter state
  const [eventSearch, setEventSearch] = useState('');
  const [eventCat, setEventCat] = useState<string>('All');

  const recaps = state?.sessionRecaps || [];
  const allEntries = state?.sessionChronicle || [];
  const characters = Object.values(state?.characters || {});

  const sessionNumbers = useMemo(() => {
    const nums = new Set<number>([currentNum]);
    for (const r of recaps) nums.add(r.sessionNumber);
    for (const e of allEntries) nums.add(e.sessionNumber);
    return [...nums].sort((a, b) => b - a);
  }, [currentNum, recaps, allEntries]);

  const activeRecap = recaps.find((r) => r.sessionNumber === selectedSession);
  const sessionEntries = useMemo(
    () => allEntries.filter((e) => e.sessionNumber === selectedSession),
    [allEntries, selectedSession],
  );

  const sessionStats = useMemo(() => {
    let combat = 0;
    let loot = 0;
    let spell = 0;
    let notes = 0;
    for (const e of sessionEntries) {
      if (e.category === 'combat') combat++;
      else if (e.category === 'loot') loot++;
      else if (e.category === 'spell') spell++;
      else if (e.category === 'dm_note') notes++;
    }
    return { combat, loot, spell, notes };
  }, [sessionEntries]);

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    return [...sessionEntries]
      .reverse()
      .filter((ev) => {
        if (eventCat === 'Combat' && ev.category !== 'combat') return false;
        if (eventCat === 'Loot' && ev.category !== 'loot') return false;
        if (eventCat === 'Spells' && ev.category !== 'spell') return false;
        if (eventCat === 'Story' && ev.category !== 'story' && ev.category !== 'session') return false;
        if (eventCat === 'Notes' && ev.category !== 'dm_note') return false;
        if (!q) return true;
        return `${ev.summary} ${ev.actor || ''} ${ev.details || ''}`.toLowerCase().includes(q);
      });
  }, [sessionEntries, eventSearch, eventCat]);

  useEffect(() => {
    const sessionChanged = lastLoadedSessionRef.current !== selectedSession;
    if (sessionChanged) {
      lastLoadedSessionRef.current = selectedSession;
      setDraftDirty(false);
    }
    if (sessionChanged || !draftDirty) {
      setTitleDraft(activeRecap?.title || `Session #${selectedSession}`);
      setDirectorNotes(activeRecap?.directorNotes || '');
      setNarrativeDraft(activeRecap?.generatedNarrative || '');
    }
  }, [selectedSession, draftDirty, activeRecap?.title, activeRecap?.directorNotes, activeRecap?.generatedNarrative]);

  useEffect(() => {
    const hasUnsaved = draftDirty || noteInput.trim().length > 0;
    setUnsavedDraft('dm-chronicle', hasUnsaved);
    return () => setUnsavedDraft('dm-chronicle', false);
  }, [draftDirty, noteInput, setUnsavedDraft]);

  useEffect(() => {
    if (!generating) {
      setGenElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => setGenElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [generating]);

  if (!state) return null;

  const integrations = state.chronicleIntegrations;
  const targetDocUrl = integrations?.targetDocUrl || DEFAULT_DOC_URL;
  const targetFolderUrl = integrations?.targetFolderUrl || DEFAULT_FOLDER_URL;

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const payload = {
      sessionNumber: selectedSession,
      title: titleDraft || `Session #${selectedSession}`,
      exportedAt: new Date().toISOString(),
      directorNotes,
      party: characters.map((c) => ({
        name: c.name,
        level: c.level,
        race: c.race,
        className: c.className,
        hp: `${c.hp}/${c.maxHp}`,
        weapon: c.equipment?.mainHand?.name || 'Unarmed',
      })),
      events: sessionEntries,
    };
    downloadFile(`tower-session-${selectedSession}.json`, JSON.stringify(payload, null, 2), 'application/json');
  };

  const handleDownloadMarkdown = () => {
    const lines = [
      `# ${titleDraft || `Session #${selectedSession}`}`,
      `- **Events:** ${sessionEntries.length}`,
      directorNotes.trim() ? `\n## DM Director Notes\n${directorNotes.trim()}\n` : '',
      '## Chronological Log',
      ...sessionEntries.map(
        (e) =>
          `- \`${e.timestamp.slice(11, 19)}\` [${e.floor}F] **(${e.category.toUpperCase()})** ${e.summary}${e.details ? `\n  > ${e.details}` : ''}`,
      ),
    ];
    downloadFile(`tower-session-${selectedSession}.md`, lines.filter(Boolean).join('\n'), 'text/markdown');
  };

  const handleAddNote = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const text = noteInput.trim();
    if (!text) return;
    const res = await sendAction<{ ok?: boolean }>('chronicle_action', {
      subAction: 'add_note',
      sessionNumber: selectedSession,
      text,
      tag: noteTag || undefined,
    });
    if (res?.ok) {
      setNoteInput('');
      pushLocalToast({ title: 'TABLE NOTE LOGGED', message: 'Added note to Session Chronicle.', category: 'info' });
    }
  };

  const handleAwardMvp = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const res = await sendAction<{ ok?: boolean }>('chronicle_action', {
      subAction: 'award_mvp',
      sessionNumber: selectedSession,
      characterId: mvpCharId,
      xp: mvpXp,
      gold: mvpGold,
      favor: mvpFavor,
      reason: mvpReason.trim(),
    });
    if (res?.ok) {
      setMvpReason('');
    }
  };

  const handleNewSession = async () => {
    const res = await sendAction<{ ok?: boolean; currentSessionNumber?: number }>('chronicle_action', {
      subAction: 'start_new_session',
    });
    if (res?.ok && res.currentSessionNumber) {
      setSelectedSession(res.currentSessionNumber);
      pushLocalToast({
        title: `SESSION #${res.currentSessionNumber} OPENED`,
        message: 'Chronicle rolled over to a fresh session.',
        category: 'loot',
      });
    }
  };

  const handleGenerate = async (mode: 'ai' | 'local' = 'ai') => {
    setGenerating(true);
    setGenElapsedSec(0);
    try {
      const res = await sendAction<{ ok?: boolean; recap?: { generatedNarrative?: string; modelUsed?: string } }>(
        'chronicle_action',
        {
          subAction: 'generate_narrative',
          sessionNumber: selectedSession,
          title: titleDraft.trim() || `Session #${selectedSession}`,
          directorNotes,
          mode,
        },
      );
      if (res?.ok && res.recap?.generatedNarrative) {
        setNarrativeDraft(res.recap.generatedNarrative);
        setDraftDirty(false);
        setSubTab('draft');
        pushLocalToast({
          title: mode === 'local' ? 'FAST LOCAL DRAFT READY' : 'LITRPG CHAPTER READY',
          message: `Narrated with ${res.recap.modelUsed || 'Gemini'}.`,
          category: 'loot',
        });
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveDraft = async () => {
    const res = await sendAction<{ ok?: boolean }>('chronicle_action', {
      subAction: 'save_narrative',
      sessionNumber: selectedSession,
      title: titleDraft.trim() || `Session #${selectedSession}`,
      directorNotes,
      generatedNarrative: narrativeDraft,
    });
    if (res?.ok) {
      setDraftDirty(false);
      pushLocalToast({ title: 'CHAPTER SAVED', message: 'Saved narrative draft to server state.', category: 'info' });
    }
  };

  const handleExportDoc = async () => {
    if (!narrativeDraft.trim()) {
      pushLocalToast({ title: 'NO CHAPTER YET', message: 'Generate or paste a chapter first.', category: 'warning' });
      return;
    }
    setExporting(true);
    try {
      const res = await sendAction<{ ok?: boolean; docUrl?: string; appendedBlocks?: number }>('chronicle_action', {
        subAction: 'export_google_doc',
        sessionNumber: selectedSession,
        title: titleDraft.trim() || `Session #${selectedSession}`,
        markdown: narrativeDraft,
        includeActionLog,
      });
      if (res?.ok) {
        pushLocalToast({
          title: 'EXPORTED TO GOOGLE DOC',
          message: `Appended ${res.appendedBlocks ?? ''} blocks to Tower Chronicle Doc!`,
          category: 'loot',
        });
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <div id="dm-chronicle-panel" className={`panel card-glow-gold ${className}`.trim()}>
      <div className="panel-header">
        <div style={{ minWidth: 0 }}>
          <h3>Session Chronicle &amp; Recap Studio</h3>
          <div className="dm-bestiary-tags mt-xs">
            <span className="tag tag-gold">{sessionEntries.length} Events</span>
            <span className={`tag ${integrations?.geminiConfigured ? 'tag-green' : 'tag-outline'}`}>
              Gemini: {integrations?.geminiConfigured ? 'Ready' : 'No Key'}
            </span>
            <span className={`tag ${integrations?.webhookConfigured ? 'tag-cyan' : 'tag-outline'}`}>
              Doc Webhook: {integrations?.webhookConfigured ? 'Ready' : 'Not Set'}
            </span>
          </div>
        </div>
        <button type="button" id="btn-chronicle-new-session" className="btn btn-xs btn-gold" onClick={handleNewSession}>
          + Session #{currentNum + 1}
        </button>
      </div>

      {/* Session Selector & Quick Links */}
      <div className="btn-row mb-xs" style={{ gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <select
          id="chronicle-session-select"
          value={selectedSession}
          onChange={(e) => setSelectedSession(Number(e.target.value || currentNum))}
          style={{ flex: '1 1 150px', minHeight: '34px' }}
        >
          {sessionNumbers.map((num) => (
            <option key={num} value={num}>
              Session #{num} {num === currentNum ? '(Current)' : ''}
            </option>
          ))}
        </select>
        <a href={targetFolderUrl} target="_blank" rel="noreferrer" className="btn btn-xs btn-outline">
          Folder
        </a>
        <a href={targetDocUrl} target="_blank" rel="noreferrer" className="btn btn-xs btn-cyan">
          Google Doc
        </a>
        <button type="button" className="btn btn-xs btn-outline" onClick={handleDownloadJson}>
          JSON
        </button>
        <button type="button" className="btn btn-xs btn-outline" onClick={handleDownloadMarkdown}>
          .MD
        </button>
      </div>

      {/* Session Stats Pills */}
      <div className="dm-bestiary-vitals mb-xs">
        <span className="dm-loot-pill is-hit">⚔️ {sessionStats.combat} Combat</span>
        <span className="dm-loot-pill is-gold">🎁 {sessionStats.loot} Loot</span>
        <span className="dm-loot-pill is-stone">✨ {sessionStats.spell} Spells</span>
        <span className="dm-loot-pill is-lore">💬 {sessionStats.notes} Notes</span>
      </div>

      {/* 3 Sub-Tabs */}
      <div className="dm-forge-section-tabs" role="tablist" aria-label="Chronicle Studio Sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'capture'}
          className={`dm-forge-section-btn ${subTab === 'capture' ? 'active' : ''}`}
          onClick={() => setSubTab('capture')}
        >
          📝 Capture &amp; MVP
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'draft'}
          className={`dm-forge-section-btn ${subTab === 'draft' ? 'active' : ''}`}
          onClick={() => setSubTab('draft')}
        >
          📖 Chapter Draft
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'events'}
          className={`dm-forge-section-btn ${subTab === 'events' ? 'active' : ''}`}
          onClick={() => setSubTab('events')}
        >
          📜 Events ({sessionEntries.length})
        </button>
      </div>

      {subTab === 'capture' && (
        <div className="stack-form">
          <form onSubmit={handleAddNote} className="stack-form">
            <div>
              <div className="small muted mb-xs">Quick Table-Talk Note</div>
              <div className="dm-archetype-row mb-xs">
                {NOTE_TAGS.map((t) => (
                  <button
                    key={t.id || 'plain'}
                    type="button"
                    className={`chip-btn ${noteTag === t.id ? 'active' : ''}`}
                    onClick={() => setNoteTag(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="btn-row" style={{ gap: '6px' }}>
              <input
                id="chronicle-note-input"
                type="text"
                placeholder="e.g. Party spent 10 minutes arguing with a locked door..."
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                style={{ flex: 1 }}
              />
              <button type="submit" id="btn-chronicle-add-note" className="btn btn-sm btn-cyan">
                + Add
              </button>
            </div>
          </form>

          <label>
            <span>Chapter Title</span>
            <input
              id="chronicle-title-input"
              type="text"
              value={titleDraft}
              onChange={(e) => {
                setTitleDraft(e.target.value);
                setDraftDirty(true);
              }}
              placeholder={`Session #${selectedSession} — Into The Tower`}
            />
          </label>

          <label>
            <span>DM Director&apos;s Notes (Context for Narrator)</span>
            <textarea
              id="chronicle-director-notes"
              rows={3}
              placeholder="Spoken banter, character voice moments, MVP shoutouts..."
              value={directorNotes}
              onChange={(e) => {
                setDirectorNotes(e.target.value);
                setDraftDirty(true);
              }}
            />
          </label>

          <div className="btn-row" style={{ gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              id="btn-chronicle-generate"
              className="btn btn-gold btn-lg"
              style={{ flex: '1 1 200px' }}
              disabled={generating}
              onClick={() => handleGenerate('ai')}
            >
              {generating ? `Narrating (Tower AI)... ${genElapsedSec}s` : 'Narrate Chapter (Dungeon Crawler Carl AI)'}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={generating}
              onClick={() => handleGenerate('local')}
            >
              ⚡ Fast Local Draft
            </button>
          </div>

          {/* 1-Tap Session MVP Award */}
          <form onSubmit={handleAwardMvp} className="dm-npc-deploy-drawer">
            <div className="small" style={{ color: '#fbbf24', fontWeight: 700, marginBottom: '6px' }}>
              ⭐ Award Session MVP (Grants Bonus &amp; Logs to Narrator)
            </div>
            <div className="stack-form">
              <div className="grid-2">
                <label>
                  <span>Recipient</span>
                  <select value={mvpCharId} onChange={(e) => setMvpCharId(e.target.value)}>
                    <option value="all">✨ Whole Party ({characters.length})</option>
                    {characters.map((ch) => (
                      <option key={ch.id} value={ch.id}>{ch.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Shoutout Reason (opt.)</span>
                  <input
                    type="text"
                    placeholder="e.g. Clutch parry vs Boss"
                    value={mvpReason}
                    onChange={(e) => setMvpReason(e.target.value)}
                  />
                </label>
              </div>
              <div className="grid-3">
                <label>
                  <span>+XP</span>
                  <input type="number" min={0} max={50000} value={mvpXp} onChange={(e) => setMvpXp(Math.max(0, Number(e.target.value || 0)))} />
                </label>
                <label>
                  <span>+Gold</span>
                  <input type="number" min={0} max={50000} value={mvpGold} onChange={(e) => setMvpGold(Math.max(0, Number(e.target.value || 0)))} />
                </label>
                <label>
                  <span>+Favor</span>
                  <input type="number" min={0} max={10} value={mvpFavor} onChange={(e) => setMvpFavor(Math.max(0, Number(e.target.value || 0)))} />
                </label>
              </div>
              <button type="submit" className="btn btn-xs btn-gold" disabled={characters.length === 0}>
                ⭐ Award Session MVP
              </button>
            </div>
          </form>
        </div>
      )}

      {subTab === 'draft' && (
        <div className="stack-form">
          <label>
            <span>LitRPG Chapter Draft (Markdown • &ldquo;&gt; &rdquo; blocks become System Boxes in Google Docs)</span>
            <textarea
              id="chronicle-narrative-draft"
              rows={12}
              placeholder="Click 'Narrate Chapter' to generate your Dungeon Crawler Carl style recap, or paste a chapter here..."
              value={narrativeDraft}
              onChange={(e) => {
                setNarrativeDraft(e.target.value);
                setDraftDirty(true);
              }}
            />
          </label>
          <div className="btn-row" style={{ gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" id="btn-chronicle-save" className="btn btn-sm btn-outline" onClick={handleSaveDraft}>
              Save Draft
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={!narrativeDraft.trim()}
              onClick={async () => {
                await navigator.clipboard.writeText(narrativeDraft);
                pushLocalToast({ title: 'COPIED', message: 'Chapter Markdown copied to clipboard.', category: 'info' });
              }}
            >
              Copy Text
            </button>
            <button
              type="button"
              id="btn-chronicle-export-doc"
              className="btn btn-sm btn-cyan"
              disabled={exporting || !narrativeDraft.trim()}
              onClick={handleExportDoc}
            >
              {exporting ? 'Exporting...' : 'Export to Google Doc'}
            </button>
          </div>
          <label className="checkbox-row">
            <input
              id="chronicle-include-action-log"
              type="checkbox"
              checked={includeActionLog}
              onChange={(e) => setIncludeActionLog(e.target.checked)}
            />
            <span>Include Raw Action Log ({sessionEntries.length})</span>
          </label>
          {activeRecap?.exportedAt && (
            <span className="muted small">Last exported: {new Date(activeRecap.exportedAt).toLocaleString()}</span>
          )}
        </div>
      )}

      {subTab === 'events' && (
        <div className="stack-form">
          <div className="dm-bestiary-toolbar">
            <input
              type="search"
              placeholder="Filter session events..."
              value={eventSearch}
              onChange={(e) => setEventSearch(e.target.value)}
            />
            <div className="demo-chips">
              {EVENT_CAT_FILTERS.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`chip-btn ${eventCat === cat ? 'active' : ''}`}
                  onClick={() => setEventCat(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
          <div className="list-stack" style={{ maxHeight: '360px', overflowY: 'auto' }}>
            {filteredEvents.length === 0 ? (
              <div className="muted small">No events match that filter in Session #{selectedSession}.</div>
            ) : (
              filteredEvents.slice(0, 60).map((ev) => (
                <div key={ev.id} className="dm-bestiary-card">
                  <div className="dm-bestiary-head">
                    <div className="dm-bestiary-tags">
                      <span className="tag tag-outline">{ev.category.toUpperCase()}</span>
                      {ev.actor && <span className="tag tag-cyan">{ev.actor}</span>}
                    </div>
                    <span className="muted small">{ev.floor}F • {ev.timestamp.slice(11, 19)}</span>
                  </div>
                  <div className="small">{ev.summary}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
