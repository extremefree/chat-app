/**
 * 跨模块广播桥接
 * Next.js API Routes 和 WebSocket handler 运行在不同模块，
 * 通过 globalThis 共享广播函数
 */

/* eslint-disable no-var */
declare global {
  var __chatBroadcast:
    | {
        broadcastClearMessages: () => void;
        broadcastRecallMessage: (messageId: string, username: string) => void;
        kickByUsername: (username: string, reason?: string) => void;
        broadcastAdminChange: (action: string, detail?: Record<string, unknown>) => void;
        broadcastUserMuted: (username: string, muted: boolean) => void;
        broadcastUserDeleted: (username: string) => void;
        broadcastAnnouncement: (message: string, adminUsername: string) => void;
        getOnlineClients: () => Array<{
          username: string;
          userId: string;
          deviceId: string;
          hardwareId: string;
          connectedAt: string;
          connectionCount: number;
        }>;
      }
    | undefined;
}

export function getChatBroadcast() {
  return globalThis.__chatBroadcast;
}
