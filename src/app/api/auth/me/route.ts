import { NextRequest, NextResponse } from 'next/server';
import { getUserBySessionToken, getSessionTokenFromCookies } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const token = getSessionTokenFromCookies(request);
    const user = await getUserBySessionToken(token || '');

    if (!user) {
      return NextResponse.json({ authenticated: false }, { status: 401 });
    }

    return NextResponse.json({ authenticated: true, user });
  } catch {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
}
