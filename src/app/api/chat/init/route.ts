import { NextResponse } from 'next/server';
import { verifySession, activatePageToken } from '@/lib/auth';

/** POST /api/chat/init — 激活页面，生成 page_token（单标签页机制） */
export async function POST(request: Request) {
  try {
    const session = await verifySession(request);
    if (!session) {
      return NextResponse.json({ error: '未登录' }, { status: 401 });
    }

    const pageToken = await activatePageToken(session.token);

    return NextResponse.json({ success: true, pageToken });
  } catch (err) {
    const message = err instanceof Error ? err.message : '激活失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
