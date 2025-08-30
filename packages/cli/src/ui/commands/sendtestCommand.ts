import { CommandKind, SlashCommand } from './types.js';
import { MessageType } from '../types.js';

export const sendtestCommand: SlashCommand = {
  name: 'sendtest',
  description: 'Send a test message to the active DAIR session',
  kind: CommandKind.BUILT_IN,
  action: async (context: any, args: any) => {
    // Check if there's an active DAIR session
    const activeSession = (global as any).activeDairSession;
    if (!activeSession || !activeSession.ws) {
      context.ui.addItem(
        { 
          type: MessageType.ERROR, 
          text: '❌ No active DAIR session. Use /connect first to establish a connection.' 
        }, 
        Date.now()
      );
      return;
    }

    const message = args?.trim() || 'Hello from CLI';
    
    try {
      activeSession.ws.send({
        agent: 'cli_test',
        payload: { 
          type: 'test_message', 
          content: message, 
          from: 'cli',
          timestamp: new Date().toISOString()
        },
      }, activeSession.sessionId);
      
      context.ui.addItem(
        { 
          type: MessageType.INFO, 
          text: `📤 [SENT] ${message}` 
        }, 
        Date.now()
      );
    } catch (error) {
      context.ui.addItem(
        { 
          type: MessageType.ERROR, 
          text: `❌ Failed to send message: ${error instanceof Error ? error.message : String(error)}` 
        }, 
        Date.now()
      );
    }
  },
};
