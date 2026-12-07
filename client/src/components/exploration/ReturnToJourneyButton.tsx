import React, { useState } from 'react';
import type { StoryBeat } from '@shared/index';
import { useVtt } from '../../context/VttContext';

export interface ReturnToJourneyButtonProps {
  beat: StoryBeat;
  isDm?: boolean;
  id?: string;
  className?: string;
  onReturned?: () => void;
}

export function ReturnToJourneyButton({
  beat,
  isDm = false,
  id = 'btn-return-to-journey',
  className = 'btn btn-sm btn-gold exp-return-journey-btn',
  onReturned,
}: ReturnToJourneyButtonProps) {
  const { state, sendAction, setActiveBeatDetailId } = useVtt();
  const [returning, setReturning] = useState(false);

  if (!beat.returnToBeatId) return null;

  const targetBeatId = beat.returnToBeatId;
  const targetBeat = (state?.storyBeats || []).find((b) => b.id === targetBeatId);
  const canReturn = Boolean(isDm || beat.status === 'resolved' || beat.status === 'failed');

  const buttonLabel =
    targetBeat?.beatType === 'settlement_build'
      ? '🏕️ Return to Settlement Build'
      : targetBeat?.beatType === 'exploration_hub'
        ? '🗺️ Return to Exploration Hub'
        : '🧭 Return to Journey';

  const handleClick = async () => {
    if (!canReturn || returning) return;
    setReturning(true);
    try {
      if (targetBeat?.beatType === 'settlement_build') {
        if (!isDm && (beat.status === 'resolved' || beat.status === 'failed')) {
          onReturned?.();
          setActiveBeatDetailId(targetBeatId);
          return;
        }
        const res = await sendAction<{ ok?: boolean }>('settlement_build_action', {
          subAction: 'return_to_settlement_build',
          beatId: targetBeatId,
        });
        if (res?.ok) {
          onReturned?.();
          setActiveBeatDetailId(targetBeatId);
        }
        return;
      }

      if (targetBeat?.beatType === 'exploration_hub') {
        if (!isDm && (beat.status === 'resolved' || beat.status === 'failed')) {
          onReturned?.();
          setActiveBeatDetailId(targetBeatId);
          return;
        }
        const res = await sendAction<{ ok?: boolean }>('exploration_hub_action', {
          action: 'return_to_hub',
          beatId: targetBeatId,
          childBeatId: beat.id,
        });
        if (res?.ok) {
          onReturned?.();
          setActiveBeatDetailId(targetBeatId);
        }
        return;
      }

      const res = await sendAction<{ ok?: boolean }>('exploration_action', {
        subAction: 'return_to_exploration',
        beatId: targetBeatId,
        combatBeatId: beat.id,
      });
      if (res?.ok) {
        onReturned?.();
        setActiveBeatDetailId(targetBeatId);
      }
    } finally {
      setReturning(false);
    }
  };

  return (
    <button
      type="button"
      id={id}
      className={className}
      disabled={returning || !canReturn}
      title={
        canReturn
          ? buttonLabel
          : 'Available once combat concludes (or DM returns party)'
      }
      onClick={() => void handleClick()}
    >
      {returning ? 'Returning...' : buttonLabel}
    </button>
  );
}
