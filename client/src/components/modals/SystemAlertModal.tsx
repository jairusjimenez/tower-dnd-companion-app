import { useEffect } from 'react';
import { SparklesIcon } from '../Icons';

export interface SystemAlertPayload {
  kicker: string;
  title: string;
  subtitle?: string;
  tone?: 'gold' | 'cyan' | 'purple' | 'crimson';
  badges?: Array<{ label: string; tone?: 'gold' | 'cyan' | 'green' | 'purple' }>;
  note?: string;
}

interface Props {
  alert: SystemAlertPayload | null;
  onClose: () => void;
}

export function SystemAlertModal({ alert, onClose }: Props) {
  useEffect(() => {
    if (!alert) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' || ev.key === 'Enter') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [alert, onClose]);

  if (!alert) return null;
  const tone = alert.tone || 'gold';

  return (
    <div
      id="system-milestone-modal"
      className="modal-backdrop system-alert-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={alert.title}
      onClick={onClose}
    >
      <div
        className={`system-alert-card is-${tone}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="system-alert-kicker">
          <SparklesIcon size={14} />
          <span>{alert.kicker}</span>
        </div>
        <h2 className="system-alert-title">{alert.title}</h2>
        {alert.subtitle && <p className="system-alert-subtitle">{alert.subtitle}</p>}
        {alert.badges && alert.badges.length > 0 && (
          <div className="system-alert-badges">
            {alert.badges.map((b, idx) => (
              <span key={`${b.label}-${idx}`} className={`tag tag-${b.tone || 'gold'}`}>
                {b.label}
              </span>
            ))}
          </div>
        )}
        {alert.note && <p className="system-alert-note">{alert.note}</p>}
        <button type="button" className="btn btn-gold btn-sm system-alert-btn" onClick={onClose}>
          Acknowledge
        </button>
      </div>
    </div>
  );
}
