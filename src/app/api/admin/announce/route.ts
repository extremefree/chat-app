import { NextRequest, NextResponse } from 'next/server';
import { verifyPageSession, isAdmin } from '@/lib/auth';
import { getClientIp, sanitizeMessageContent } from '@/lib/security';
import { writeAuditLog } from '@/lib/audit';

/** POST /api/admin/announce — 广播系统公告
 *  Body: { message: string }
 *  所有在线用户会收到 announcement 类型的 WS 消息
 */
export async function POST(request: NextRequest) {
  try {
    const session = await verifyPageSession(request);
    if (!session) {
      return NextResponse.json({ error: '未登录或页面已失效' }, { status: 401 });
    }

    if (!isAdmin(session.user)) {
      return NextResponse.json({ error: '权限不足' }, { status: 403 });
    }

    const { message } = await request.json() as { message: string };
    if (!message || !message.trim()) {
      return NextResponse.json({ error: '公告内容不能为空' }, { status: 400 });
    }

    const cleaned = sanitizeMessageContent(message).trim();
    if (!cleaned) {
      return NextResponse.json({ error: '公告内容无效' }, { status: 400 });
    }

    // 广播公告
    const broadcast = (globalThis as Record<string, unknown>).__chatBroadcast as {
      broadcastAnnouncement?: (message: string, adminUsername: string) => void;
    } | undefined;
    broadcast?.broadcastAnnouncement?.(cleaned, session.user.username);

    // 审计
    await writeAuditLog({
      adminId: session.user.id,
      adminUsername: session.user.username,
      action: 'announce',
      targetType: 'announcement',
      targetValue: cleaned.substring(0, 100),
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('公告广播失败:', err);
    return NextResponse.json({ error: '公告广播失败' }, { status: 500 });
  }
}
