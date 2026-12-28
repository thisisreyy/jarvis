import type { MicState, ModelLink } from '../../hooks/useAssistant';
import type { AssistantState } from '../../types/assistant';
import type { Tone } from './StatusLamp';

type Row = { value: string; tone: Tone };

export const STATE_ROW: Record<AssistantState, Row> = {
  idle: { value: 'Standing by', tone: 'idle' },
  listening: { value: 'Listening', tone: 'active' },
  thinking: { value: 'Thinking', tone: 'warn' },
  speaking: { value: 'Speaking', tone: 'ok' },
};

/** Never says "live" until a real reply has been received. */
export function modelRow(link: ModelLink, online: boolean): Row {
  if (!online) return { value: 'Offline', tone: 'alert' };
  return {
    checking: { value: 'Checking', tone: 'idle' },
    none: { value: 'Demo script', tone: 'warn' },
    configured: { value: 'Ready', tone: 'active' },
    live: { value: 'Live', tone: 'ok' },
    failing: { value: 'Not responding', tone: 'alert' },
  }[link] as Row;
}

export function micRow(mic: MicState, supported: boolean): Row {
  if (!supported) return { value: 'Unsupported', tone: 'idle' };
  return {
    off: { value: 'Off', tone: 'idle' },
    analysing: { value: 'Live spectrum', tone: 'active' },
    'recognition-only': { value: 'Words only', tone: 'active' },
  }[mic] as Row;
}
