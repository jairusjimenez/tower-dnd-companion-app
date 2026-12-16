import React, { useMemo, useRef, useState } from 'react';
import { useVtt } from '../../context/VttContext';
import { DmChroniclePanel } from './DmChroniclePanel';

type SessionViewTab = 'chronicle' | 'invites' | 'log';
type LogFeedKind = 'activity' | 'chronicle' | 'rolls';

const BROADCAST_PRESETS = [
  {
    id: 'boss',
    label: '👹 Boss Approaches',
    category: 'combat' as const,
    title: 'FLOOR GUARDIAN AWAKENS',
    message: 'A towering shadow blocks the gate—roll initiative and brace for battle!',
  },
  {
    id: 'cleared',
    label: '🏆 Floor Cleared',
    category: 'loot' as const,
    title: 'TRIAL CLEARED!',
    message: 'The Floor Trial is complete. Claim your rewards and prepare to ascend!',
  },
  {
    id: 'ambush',
    label: '⚠️ Ambush!',
    category: 'warning' as const,
    title: 'AMBUSH DETECTED!',
    message: 'Hostiles emerge from the blind spots—defend yourselves!',
  },
  {
    id: 'rest',
    label: '🏕️ Short Rest',
    category: 'info' as const,
    title: 'SAFE HAVEN',
    message: 'You have reached a quiet alcove. Catch your breath and tend your wounds.',
  },
  {
    id: 'secret',
    label: '🗝️ Secret Found',
    category: 'loot' as const,
    title: 'HIDDEN DISCOVERY',
    message: 'Sharp eyes uncover a concealed mechanism nearby...',
  },
] as const;

const LOG_CAT_FILTERS = ['All', 'Combat', 'Loot', 'Spells', 'Story', 'Notes'] as const;

export function DmSessionTab() {
  const { state, sendAction, pushLocalToast, setDmCharModalId } = useVtt();

  const [viewTab, setViewTab] = useState<SessionViewTab>('chronicle');

  // Invite form state
  const [email, setEmail] = useState('');
  const [characterId, setCharacterId] = useState('__new__');
  const [characterName, setCharacterName] = useState('');
  const [race, setRace] = useState('Human');
  const [className, setClassName] = useState('Adventurer');

  // Reassign inline drawer state
  const [reassignEmail, setReassignEmail] = useState<string | null>(null);
  const [reassignCharId, setReassignCharId] = useState<string>('');

  // Broadcast form state
  const [toastTitle, setToastTitle] = useState('');
  const [toastCategory, setToastCategory] = useState<'info' | 'combat' | 'loot' | 'warning'>('info');
  const [toastTarget, setToastTarget] = useState('all');
  const [toastMessage, setToastMessage] = useState('');

  // Unified Log filter state
  const [logFeed, setLogFeed] = useState<LogFeedKind>('activity');
  const [logSearch, setLogSearch] = useState('');
  const [logCat, setLogCat] = useState<string>('All');
  const [logCharFilter, setLogCharFilter] = useState<string>('all');

  // Full campaign backup / migration state
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const chars = Object.values(state?.characters || {});
  const invites = Object.values(state?.playerAccounts || {});
  const history = state?.playerHistory || [];
  const chronicle = state?.sessionChronicle || [];
  const rollLog = state?.rollLog || [];
  const recentBroadcasts = useMemo(
    () => [...(state?.systemMessages || [])].slice(-4).reverse(),
    [state?.systemMessages],
  );

  const filteredActivity = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return history
      .filter((h) => {
        if (logCharFilter !== 'all' && h.characterId !== logCharFilter) return false;
        const c = h.category.toLowerCase();
        if (logCat === 'Combat' && !c.includes('combat') && !c.includes('dmg') && !c.includes('xp')) return false;
        if (logCat === 'Loot' && !c.includes('loot') && !c.includes('gold') && !c.includes('item')) return false;
        if (logCat === 'Spells' && !c.includes('spell')) return false;
        if (logCat === 'Story' && !c.includes('story') && !c.includes('session') && !c.includes('quest')) return false;
        if (logCat === 'Notes' && !c.includes('note')) return false;
        if (!q) return true;
        return `${h.characterName} ${h.category} ${h.summary}`.toLowerCase().includes(q);
      })
      .slice(0, 60);
  }, [history, logSearch, logCat, logCharFilter]);

  const filteredChronicle = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return [...chronicle]
      .reverse()
      .filter((ev) => {
        if (logCat === 'Combat' && ev.category !== 'combat') return false;
        if (logCat === 'Loot' && ev.category !== 'loot') return false;
        if (logCat === 'Spells' && ev.category !== 'spell') return false;
        if (logCat === 'Story' && ev.category !== 'story' && ev.category !== 'session') return false;
        if (logCat === 'Notes' && ev.category !== 'dm_note') return false;
        if (!q) return true;
        return `${ev.summary} ${ev.actor || ''} ${ev.category}`.toLowerCase().includes(q);
      })
      .slice(0, 60);
  }, [chronicle, logSearch, logCat]);

  const filteredRolls = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return [...rollLog]
      .reverse()
      .filter((r) => {
        if (!q) return true;
        return `${r.rollerName} ${r.label} ${r.formula}`.toLowerCase().includes(q);
      })
      .slice(0, 60);
  }, [rollLog, logSearch]);

  if (!state) return null;

  const handleAddInvite = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      pushLocalToast({ title: 'INVALID EMAIL', message: 'Please enter a valid player email address.', category: 'warning' });
      return;
    }
    const res = await sendAction<{ ok?: boolean }>('dm_manage_invites', {
      subAction: 'add',
      email: cleanEmail,
      characterId,
      characterName: characterName.trim() || cleanEmail.split('@')[0],
      race: race.trim() || 'Human',
      className: className.trim() || 'Adventurer',
    });
    if (res?.ok) {
      setEmail('');
      setCharacterName('');
      setRace('Human');
      setClassName('Adventurer');
      pushLocalToast({ title: 'ADVENTURER INVITED', message: `Bound ${cleanEmail} to Adventurer roster.`, category: 'info' });
    }
  };

  const handleBroadcast = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const msg = toastMessage.trim();
    if (!msg) return;
    const res = await sendAction<{ ok?: boolean }>('broadcast_toast', {
      title: toastTitle.trim() || undefined,
      category: toastCategory,
      target: toastTarget,
      message: msg,
    });
    if (res?.ok) {
      setToastMessage('');
    }
  };

  const handleCopyInvite = async (accEmail: string, charLabel: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const msg = `Join our Tower Campaign!\nLink: ${origin}\nInvited Email: ${accEmail}\nAdventurer: ${charLabel}\nSign in with your email and set your password to enter.`;
    await navigator.clipboard.writeText(msg);
    pushLocalToast({
      title: 'INVITE COPIED',
      message: `Copied invite message for ${accEmail} to clipboard.`,
      category: 'info',
    });
  };

  const handleExportBackup = async () => {
    setBackupBusy('export');
    setBackupNotice(null);
    try {
      const res = await fetch('/api/admin/export-backup', { credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || `Export failed (HTTP ${res.status})`);
      }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tower-vtt-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      const charCount = Object.keys(data?.state?.characters || {}).length;
      const accCount = Object.keys(data?.state?.playerAccounts || {}).length;
      const imgCount = Object.keys(data?.uploads || {}).length;
      const msg = `Exported ${accCount} player account(s), ${charCount} adventurer(s), and ${imgCount} uploaded image(s).`;
      setBackupNotice(msg);
      pushLocalToast({ title: 'FULL BACKUP DOWNLOADED', message: msg, category: 'loot' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export backup.';
      setBackupNotice(msg);
      pushLocalToast({ title: 'BACKUP EXPORT FAILED', message: msg, category: 'warning' });
    } finally {
      setBackupBusy(null);
    }
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBackupBusy('import');
    setBackupNotice(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawState = parsed?.state && typeof parsed.state === 'object' ? parsed.state : parsed;
      const charCount = Object.keys(rawState?.characters || {}).length;
      const accCount = Object.keys(rawState?.playerAccounts || {}).length;
      const imgCount = Object.keys(parsed?.uploads || {}).length;

      const confirmed = window.confirm(
        `Import "${file.name}"?\n\n` +
        `This bundle contains ${accCount} player account(s), ${charCount} adventurer(s), and ${imgCount} uploaded image(s).\n\n` +
        `Your current campaign state will be automatically backed up to data/backups/ before being replaced.`,
      );
      if (!confirmed) {
        setBackupBusy(null);
        return;
      }

      const res = await fetch('/api/admin/import-backup', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: text,
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result?.ok) {
        throw new Error(result?.error || `Import failed (HTTP ${res.status})`);
      }
      const r = result.restored || {};
      const msg = `Restored ${r.accounts ?? accCount} account(s), ${r.characters ?? charCount} adventurer(s), and ${r.uploads ?? imgCount} image(s) (Session #${r.sessionNumber ?? 1}).`;
      setBackupNotice(msg);
      pushLocalToast({ title: 'CAMPAIGN RESTORED', message: msg, category: 'loot' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import backup file.';
      setBackupNotice(msg);
      pushLocalToast({ title: 'BACKUP IMPORT FAILED', message: msg, category: 'warning' });
    } finally {
      setBackupBusy(null);
    }
  };

  return (
    <div className="dm-monsters-shell">
      <div className="rpg-spell-tabs dm-monsters-mobile-tabs" role="tablist" aria-label="Invites and Log Views" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'chronicle'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'chronicle' ? 'active' : ''}`}
          onClick={() => setViewTab('chronicle')}
        >
          Chronicle
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'invites'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'invites' ? 'active' : ''}`}
          onClick={() => setViewTab('invites')}
        >
          Invites ({invites.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'log'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'log' ? 'active' : ''}`}
          onClick={() => setViewTab('log')}
        >
          Broadcast &amp; Log
        </button>
      </div>

      <div className="dm-monsters-layout">
        {/* === LEFT COLUMN: CHRONICLE STUDIO & INVITES === */}
        <div className={`dm-monsters-col ${viewTab === 'log' ? 'is-mobile-hidden' : ''}`}>
          <DmChroniclePanel className={viewTab !== 'chronicle' ? 'is-mobile-hidden' : ''} />

          <div className={`panel mt-sm card-glow-cyan ${viewTab !== 'invites' ? 'is-mobile-hidden' : ''}`}>
            <div className="panel-header">
              <h3>Invite &amp; Bind Adventurer</h3>
              <span className="tag tag-cyan">RBAC ROSTER</span>
            </div>
            <form id="dm-invite-form" className="stack-form" onSubmit={handleAddInvite}>
              <div className="grid-2">
                <label>
                  <span>Player Email</span>
                  <input
                    id="inv-email"
                    type="email"
                    required
                    placeholder="adventurer@tower.gg"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <label>
                  <span>Adventurer Assignment</span>
                  <select
                    id="inv-char-select"
                    value={characterId}
                    onChange={(e) => setCharacterId(e.target.value)}
                  >
                    <option value="__new__">+ Create New Adventurer</option>
                    {chars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (Lv {c.level} {c.className})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {characterId === '__new__' && (
                <div className="grid-3">
                  <label>
                    <span>Adventurer Name</span>
                    <input
                      id="inv-char-name"
                      type="text"
                      placeholder="Aria Vane"
                      value={characterName}
                      onChange={(e) => setCharacterName(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Race</span>
                    <input
                      id="inv-char-race"
                      type="text"
                      placeholder="Human"
                      value={race}
                      onChange={(e) => setRace(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Class</span>
                    <input
                      id="inv-char-class"
                      type="text"
                      placeholder="Adventurer"
                      value={className}
                      onChange={(e) => setClassName(e.target.value)}
                    />
                  </label>
                </div>
              )}
              <button type="submit" className="btn btn-cyan">Invite / Bind Player Email</button>
            </form>

            <div className="panel-subheader mt-md">
              <span>Registered Players ({invites.length})</span>
            </div>
            <div id="dm-invites-list" className="list-stack mt-xs">
              {invites.length === 0 ? (
                <p className="muted small">No invited players yet. Add a player email above so they can log in.</p>
              ) : (
                invites.map((acc) => {
                  const boundChar = state.characters?.[acc.characterId];
                  const charLabel = boundChar ? `${boundChar.name} (Lv ${boundChar.level} ${boundChar.className})` : 'Unassigned';
                  const isReassigning = reassignEmail === acc.email;

                  return (
                    <div key={acc.email} className="dm-bestiary-card">
                      <div className="dm-bestiary-head">
                        <div style={{ minWidth: 0 }}>
                          <strong>{acc.email}</strong>
                          <div className="dm-bestiary-tags">
                            <span className={`tag ${acc.activated ? 'tag-cyan' : 'tag-gold'}`}>
                              {acc.activated ? `Active (${acc.username})` : 'Pending Setup'}
                            </span>
                            <span className="tag tag-outline">{charLabel}</span>
                            {boundChar?.pendingCharacterResetOffer && (
                              <span className="tag tag-gold">Reset Offered</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {acc.lastLoginAt && (
                        <div className="dm-bestiary-vitals">
                          <span className="dm-loot-pill is-floor">
                            🕒 Last Login: {new Date(acc.lastLoginAt).toLocaleDateString()}
                          </span>
                        </div>
                      )}

                      <div className="dm-bestiary-actions">
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() => handleCopyInvite(acc.email, charLabel)}
                        >
                          📋 Copy Invite
                        </button>
                        {chars.length > 0 && (
                          <button
                            type="button"
                            className={`btn btn-xs ${isReassigning ? 'btn-cyan' : 'btn-outline'}`}
                            onClick={() => {
                              if (isReassigning) {
                                setReassignEmail(null);
                              } else {
                                setReassignEmail(acc.email);
                                setReassignCharId(boundChar?.id || chars[0]?.id || '');
                              }
                            }}
                          >
                            🔄 Reassign
                          </button>
                        )}
                        {boundChar && (
                          <button
                            type="button"
                            className="btn btn-xs btn-cyan"
                            onClick={() => setDmCharModalId(boundChar.id)}
                          >
                            View Sheet
                          </button>
                        )}
                        {boundChar && (
                          boundChar.pendingCharacterResetOffer ? (
                            <button
                              type="button"
                              className="btn btn-xs btn-outline"
                              onClick={() => sendAction('dm_manage_invites', { subAction: 'cancel_character_reset', email: acc.email })}
                            >
                              Cancel Reset
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-xs btn-gold"
                              onClick={() => sendAction('dm_manage_invites', { subAction: 'offer_character_reset', email: acc.email })}
                            >
                              Offer Reset
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() => sendAction('dm_manage_invites', { subAction: 'reset_activation', email: acc.email })}
                        >
                          Reset PW
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger-outline"
                          onClick={() => sendAction('dm_manage_invites', { subAction: 'remove', email: acc.email })}
                        >
                          Remove
                        </button>
                      </div>

                      {isReassigning && (
                        <div className="dm-npc-deploy-drawer">
                          <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <select
                              value={reassignCharId}
                              onChange={(e) => setReassignCharId(e.target.value)}
                              style={{ flex: 1, minWidth: '150px' }}
                            >
                              {chars.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name} (Lv {c.level} {c.className})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn btn-xs btn-gold"
                              disabled={!reassignCharId}
                              onClick={async () => {
                                const res = await sendAction<{ ok?: boolean }>('dm_manage_invites', {
                                  subAction: 'reassign_character',
                                  email: acc.email,
                                  characterId: reassignCharId,
                                });
                                if (res?.ok) setReassignEmail(null);
                              }}
                            >
                              ✓ Confirm Reassign
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className={`panel mt-sm card-glow-gold ${viewTab !== 'invites' ? 'is-mobile-hidden' : ''}`}>
            <div className="panel-header">
              <h3>Campaign Backup &amp; Migration</h3>
              <span className="tag tag-gold">ACCOUNTS + IMAGES</span>
            </div>
            <p className="small muted" style={{ marginBottom: '10px' }}>
              Download a single <code>.json</code> bundle containing all player accounts (with passwords),
              allocated stats, skills, portraits, and campaign progress. Import it on another host
              (such as your local PC + Cloudflare Tunnel) to migrate cleanly without losing anything.
            </p>
            <div className="btn-row" style={{ gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                id="dm-export-backup-btn"
                className="btn btn-gold"
                disabled={backupBusy !== null}
                onClick={handleExportBackup}
              >
                {backupBusy === 'export' ? 'Exporting Backup...' : 'Download Full Backup (.json)'}
              </button>
              <button
                type="button"
                id="dm-import-backup-btn"
                className="btn btn-outline"
                disabled={backupBusy !== null}
                onClick={() => importInputRef.current?.click()}
              >
                {backupBusy === 'import' ? 'Importing Backup...' : 'Import Full Backup (.json)'}
              </button>
              <input
                ref={importInputRef}
                id="dm-import-backup-input"
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={handleImportBackupFile}
              />
            </div>
            {backupNotice && (
              <p className="small mt-xs" style={{ color: 'var(--cyan)' }}>
                {backupNotice}
              </p>
            )}
          </div>
        </div>

        {/* === RIGHT COLUMN: SYSTEM BROADCAST & UNIFIED ACTIVITY LOG === */}
        <div className={`dm-monsters-col ${viewTab !== 'log' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel card-glow-gold">
            <div className="panel-header">
              <h3>System Broadcast Alert</h3>
              <span className="tag tag-gold">LIVE SSE TOAST</span>
            </div>

            <div className="mb-xs">
              <div className="small muted mb-xs">1-Tap Alert Presets</div>
              <div className="dm-archetype-row">
                {BROADCAST_PRESETS.map((bp) => (
                  <button
                    key={bp.id}
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      setToastCategory(bp.category);
                      setToastTitle(bp.title);
                      setToastMessage(bp.message);
                    }}
                  >
                    {bp.label}
                  </button>
                ))}
              </div>
            </div>

            <form id="dm-toast-form" className="stack-form" onSubmit={handleBroadcast}>
              <div className="grid-2">
                <label>
                  <span>Category</span>
                  <select
                    value={toastCategory}
                    onChange={(e) => setToastCategory(e.target.value as 'info' | 'combat' | 'loot' | 'warning')}
                  >
                    <option value="info">System Info (Cyan)</option>
                    <option value="warning">System Warning (Gold)</option>
                    <option value="combat">Boss / Combat Alert (Red)</option>
                    <option value="loot">Quest Reward / Loot (Gold)</option>
                  </select>
                </label>
                <label>
                  <span>Recipient</span>
                  <select value={toastTarget} onChange={(e) => setToastTarget(e.target.value)}>
                    <option value="all">All Connected Adventurers</option>
                    {chars.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} Only</option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                <span>Custom Title (optional)</span>
                <input
                  type="text"
                  placeholder="SYSTEM NOTIFICATION"
                  value={toastTitle}
                  onChange={(e) => setToastTitle(e.target.value)}
                />
              </label>
              <label>
                <span>Message</span>
                <textarea
                  rows={2}
                  required
                  placeholder="Floor Guardian awakens across the stone hall..."
                  value={toastMessage}
                  onChange={(e) => setToastMessage(e.target.value)}
                />
              </label>
              <button type="submit" className="btn btn-gold">Broadcast System Toast</button>
            </form>

            {recentBroadcasts.length > 0 && (
              <div className="mt-sm">
                <div className="small muted mb-xs">Recent Broadcasts (Tap to Refill)</div>
                <div className="dm-archetype-row">
                  {recentBroadcasts.map((rb) => (
                    <button
                      key={rb.id}
                      type="button"
                      className="chip-btn"
                      title={rb.message}
                      onClick={() => {
                        setToastTitle(rb.title || '');
                        setToastMessage(rb.message || '');
                      }}
                    >
                      📢 {rb.title || rb.message.slice(0, 20)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="panel mt-sm">
            <div className="panel-header">
              <h3>Unified Activity Log</h3>
            </div>

            <div className="dm-forge-section-tabs" role="tablist" aria-label="Activity Log Feed">
              <button
                type="button"
                role="tab"
                aria-selected={logFeed === 'activity'}
                className={`dm-forge-section-btn ${logFeed === 'activity' ? 'active' : ''}`}
                onClick={() => setLogFeed('activity')}
              >
                Activity ({history.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={logFeed === 'chronicle'}
                className={`dm-forge-section-btn ${logFeed === 'chronicle' ? 'active' : ''}`}
                onClick={() => setLogFeed('chronicle')}
              >
                Chronicle ({chronicle.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={logFeed === 'rolls'}
                className={`dm-forge-section-btn ${logFeed === 'rolls' ? 'active' : ''}`}
                onClick={() => setLogFeed('rolls')}
              >
                Dice Rolls ({rollLog.length})
              </button>
            </div>

            <div className="dm-bestiary-toolbar">
              <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                <input
                  type="search"
                  placeholder="Search logs..."
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  style={{ flex: 1, minWidth: '140px' }}
                />
                {logFeed === 'activity' && (
                  <select
                    value={logCharFilter}
                    onChange={(e) => setLogCharFilter(e.target.value)}
                    style={{ width: 'auto', minWidth: '130px' }}
                  >
                    <option value="all">All Adventurers</option>
                    {chars.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                )}
              </div>
              {logFeed !== 'rolls' && (
                <div className="demo-chips">
                  {LOG_CAT_FILTERS.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`chip-btn ${logCat === cat ? 'active' : ''}`}
                      onClick={() => setLogCat(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div id="dm-player-history-log" className="list-stack" style={{ maxHeight: '380px', overflowY: 'auto' }}>
              {logFeed === 'activity' && (
                filteredActivity.length === 0 ? (
                  <p className="muted small">No matching Adventurer activity recorded.</p>
                ) : (
                  filteredActivity.map((h) => (
                    <div key={h.id} className="dm-bestiary-card">
                      <div className="dm-bestiary-head">
                        <div className="dm-bestiary-tags">
                          <span className="tag tag-cyan">{h.characterName}</span>
                          <span className="tag tag-outline">{h.category.toUpperCase()}</span>
                        </div>
                        <span className="muted small">{h.timestamp.slice(11, 19)}</span>
                      </div>
                      <div className="small">{h.summary}</div>
                    </div>
                  ))
                )
              )}

              {logFeed === 'chronicle' && (
                filteredChronicle.length === 0 ? (
                  <p className="muted small">No matching Chronicle events recorded.</p>
                ) : (
                  filteredChronicle.map((ev) => (
                    <div key={ev.id} className="dm-bestiary-card">
                      <div className="dm-bestiary-head">
                        <div className="dm-bestiary-tags">
                          <span className="tag tag-outline">{ev.category.toUpperCase()}</span>
                          {ev.actor && <span className="tag tag-gold">{ev.actor}</span>}
                        </div>
                        <span className="muted small">{ev.floor}F • {ev.timestamp.slice(11, 19)}</span>
                      </div>
                      <div className="small">{ev.summary}</div>
                    </div>
                  ))
                )
              )}

              {logFeed === 'rolls' && (
                filteredRolls.length === 0 ? (
                  <p className="muted small">No dice rolls recorded yet.</p>
                ) : (
                  filteredRolls.map((r) => (
                    <div key={r.id} className="dm-bestiary-card">
                      <div className="dm-bestiary-head">
                        <div className="dm-bestiary-tags">
                          <span className="tag tag-purple">{r.rollerName}</span>
                          <span className="tag tag-gold">{r.label}</span>
                        </div>
                        <span className="muted small">{r.timestamp.slice(11, 19)}</span>
                      </div>
                      <div className="small">
                        {r.formula} &rarr; <strong>{r.total}</strong>
                        {r.dc !== undefined && (
                          <span className={`tag ${r.passed ? 'tag-green' : 'tag-crimson'}`} style={{ marginLeft: '6px' }}>
                            {r.passed ? `PASS (DC ${r.dc})` : `FAIL (DC ${r.dc})`}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
