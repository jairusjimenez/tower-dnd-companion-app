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
  const { sendAction, setActiveBeatDetailId } = useVtt();
  const [returning, setReturning] = useState(false);

  if (!beat.returnToBeatId) return null;

  const targetBeatId = beat.returnToBeatId;
  const canReturn = Boolean(isDm || beat.status === 'resolved' || beat.status === 'failed');

  const handleClick = async () => {
    if (!canReturn || returning) return;
    setReturning(true);
    try {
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
          ? 'Return to the Exploration Trail'
          : 'Available once combat concludes (or DM returns party)'
      }
      onClick={() => void handleClick()}
    >
      {returning ? 'Returning...' : '🧭 Return to Journey'}
    </button>
  );
}
