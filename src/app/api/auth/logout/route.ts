import { NextRequest, NextResponse } from 'next/server';
import { getUserBySessionToken, deleteSession, getSessionTokenFromCookies } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const token = getSessionTokenFromCookies(request);

    if (token) {
      await deleteSession(token);
    }

    const response = NextResponse.json({ success: true });
    response.cookies.set('session_token', '', {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });

    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : '登出失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
