import { NextRequest, NextResponse } from 'next/server';
import { verifyPageSession, isAdmin } from '@/lib/auth';

/** GET /api/admin/online — 获取在线用户详情
 *  返回当前所有活跃的 WS 连接（按用户聚合）
 */
export async function GET(request: NextRequest) {
  try {
    const session = await verifyPageSession(request);
    if (!session) {
      return NextResponse.json({ error: '未登录或页面已失效' }, { status: 401 });
    }

    if (!isAdmin(session.user)) {
      return NextResponse.json({ error: '权限不足' }, { status: 403 });
    }

    const broadcast = (globalThis as Record<string, unknown>).__chatBroadcast as {
      getOnlineClients?: () => Array<{
        username: string;
        userId: string;
        deviceId: string;
        hardwareId: string;
        connectedAt: string;
        connectionCount: number;
      }>;
    } | undefined;

    const clients = broadcast?.getOnlineClients?.() || [];

    return NextResponse.json({
      online: clients,
      count: clients.length,
    });
  } catch (err) {
    console.error('获取在线用户失败:', err);
    return NextResponse.json({ error: '获取在线用户失败' }, { status: 500 });
  }
}
