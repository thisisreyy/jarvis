export type AssistantState = 'idle' | 'listening' | 'thinking' | 'speaking';

export type PanelId = 'comms' | 'memory' | 'voice' | 'systems';

export interface Message {
  id: string;
  text: string;
  isUser: boolean;
  timestamp: Date;
}
