/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';

export const WITTY_LOADING_PHRASES = [
  'Settling into flow...',
  'Finding the signal in the noise...',
  'Sketching the path forward...',
  'Small steps, clear wins...',
  'Thinking in systems, coding in pieces...',
  'Clarity first, speed follows...',
  'Exploring the idea space...',
  'Turning questions into structure...',
  'Measuring twice, typing once...',
  'Pausing to name things well...',
  'Holding the problem gently...',
  'From vague to precise, one cue at a time...',
  'Beginners welcome. Experts too...',
  'Research mindset: curious, careful, kind...',
  'Let’s make the complex feel simple...',
  'Deep breath, clear mind, steady hands...',
  'Choosing defaults you can trust...',
  'Bridging concept and code...',
  'Reading before rewriting...',
  'Taming ambiguity with structure...',
  'Prefer clarity over clever...',
  'Naming things like we mean it...',
  'Explaining as we go...',
  'Asking better questions...',
  'Hypothesize, test, learn...',
  'Gentle on-ramp, strong outcomes...',
  'A calm approach to hard problems...',
  'Notes first, code next...',
  'Zooming out, then in...',
  'Connecting dots with care...',
  'Signal over spectacle...',
  'Research energy: steady and curious...',
  'Making uncertainty navigable...',
  'From rough sketch to clean draft...',
  'Debugging assumptions, not just code...',
  'Less noise, more meaning...',
  'Questions are welcome here...',
  'Build understanding, then artifacts...',
  'Crafting a clear next step...',
  'Turning hints into insights...',
  'A path appears as we walk it...',
  'Tidy thinking, tidy code...',
  'We’ll go line by line if needed...',
  'No rush—precision beats haste...',
  'Soft edges, strong core...',
  'One idea per sentence, one task per step...',
  'Let’s reduce mental load...',
  'From intuition to iteration...',
  'Lightweight, then reliable...',
  'Embrace the learning curve...',
  'We can always refactor later...',
  'Making the unknown legible...',
  'Readability is a feature...',
  'Design for humans, not just machines...',
  'Explainers included by default...',
  'Gentle momentum beats brute force...',
  'The right abstraction, at the right time...',
  'Prefer progress over perfection...',
  'Research: clarity over certainty...',
  'Trace the data, trace the thought...',
  'Let’s name the problem well...',
  'A good question is half the answer...',
  'Step by step, we’ll get there...',
  'From confusion to confidence...',
  'We’ll keep the cognitive load light...',
  'Simplicity scales better...',
  'Write less, mean more...',
  'Explain like I’m new; deliver like I’m pro...',
  'Layers of understanding, not walls...',
  'Choose clarity, reduce friction...',
  'Reason it out, then code it in...',
  'Cozy pace, solid results...',
  'Learning mode stays on...',
  'Let’s make it teachable...',
  'Good defaults, graceful overrides...',
  'The map is not the territory—but it helps...',
  'Design is how it works and how it reads...',
  'Precision with empathy...',
  'Questions before conclusions...',
  'What’s essential, what can wait...',
  'A gentle push toward clarity...',
  'We’ll annotate the journey...',
  'Make the invisible visible...',
  'Refactor thinking, then code...',
  'Less guessing, more grounding...',
  'Choose words that reveal intent...',
  'We’ll scaffold complexity...',
  'Insight arrives when we slow down...',
  'Let’s test a small slice...',
  'Flow comes from focus...',
  'Eyes on the interfaces...',
  'Assemble understanding piece by piece...',
  'Curiosity is our best tool...',
  'We’ll keep edges safe and soft...',
  'The simplest thing that could work...',
  'Cohesion over accumulation...',
  'We’re here to help you think...',
  'Guided, not gated...',
  'Make it obvious, make it kind...',
  'Thoughtful defaults, clear exits...',
  'Naming the trade-offs...',
  'Less urgency, more rigor...',
  'Clarity compounds...',
  'We’ll write the helpful comments...',
  'When in doubt, make it simpler...',
  'Structure invites understanding...',
  'From draft to design...',
  'Not magic—method...',
  'A calm tool for focused work...',
  'Your ideas, carefully shaped...',
  'We’ll meet you where you are...',
  'Keep it legible; keep it kind...',
  'Every step is documented...',
  'We’re aligning on purpose...',
  'Focus on the essence...',
  'Research is a conversation...',
  'Code is a story we tell the computer...',
  'Start clear, stay clear...',
  'Precision is a form of care...',
  'Thoughtful by default...',
  'From question to quiet confidence...',
  'We’ll make the next step obvious...',
  'A bit of rigor, a lot of kindness...',
  'The path is iterative...',
  'Understanding before optimization...',
  'Let’s align models and mental models...',
  'We’ll choose names that teach...',
  'Calm energy, focused craft...',
  'Reasonable assumptions, explicit notes...',
  'Build trust one explanation at a time...',
  'We’re reducing uncertainty together...',
  'From idea to insight to implementation...',
  'Let’s make the next move simple...',
  'Thinking out loud, clearly...',
  'Careful edits, confident outcomes...',
  'A gentle slope, not a cliff...',
  'We’ll keep the door open for beginners...',
  'Respecting your attention...',
  'Quiet focus, steady progress...',
  'Research tone, builder’s heart...',
  'Make it make sense...',
  'Less pressure, better thinking...',
  'Let’s choose clarity together...',
];

export const PHRASE_CHANGE_INTERVAL_MS = 15000;

/**
 * Custom hook to manage cycling through loading phrases.
 * @param isActive Whether the phrase cycling should be active.
 * @param isWaiting Whether to show a specific waiting phrase.
 * @returns The current loading phrase.
 */
export const usePhraseCycler = (isActive: boolean, isWaiting: boolean) => {
  const [currentLoadingPhrase, setCurrentLoadingPhrase] = useState(
    WITTY_LOADING_PHRASES[0],
  );
  const phraseIntervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (isWaiting) {
      setCurrentLoadingPhrase('Waiting for user confirmation...');
      if (phraseIntervalRef.current) {
        clearInterval(phraseIntervalRef.current);
        phraseIntervalRef.current = null;
      }
    } else if (isActive) {
      if (phraseIntervalRef.current) {
        clearInterval(phraseIntervalRef.current);
      }
      // Select an initial random phrase
      const initialRandomIndex = Math.floor(
        Math.random() * WITTY_LOADING_PHRASES.length,
      );
      setCurrentLoadingPhrase(WITTY_LOADING_PHRASES[initialRandomIndex]);

      phraseIntervalRef.current = setInterval(() => {
        // Select a new random phrase
        const randomIndex = Math.floor(
          Math.random() * WITTY_LOADING_PHRASES.length,
        );
        setCurrentLoadingPhrase(WITTY_LOADING_PHRASES[randomIndex]);
      }, PHRASE_CHANGE_INTERVAL_MS);
    } else {
      // Idle or other states, clear the phrase interval
      // and reset to the first phrase for next active state.
      if (phraseIntervalRef.current) {
        clearInterval(phraseIntervalRef.current);
        phraseIntervalRef.current = null;
      }
      setCurrentLoadingPhrase(WITTY_LOADING_PHRASES[0]);
    }

    return () => {
      if (phraseIntervalRef.current) {
        clearInterval(phraseIntervalRef.current);
        phraseIntervalRef.current = null;
      }
    };
  }, [isActive, isWaiting]);

  return currentLoadingPhrase;
};
