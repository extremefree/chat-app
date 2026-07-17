import { NextRequest, NextResponse } from 'next/server';
import { createUser, createAdminUser, createSession, isDeviceBanned, isUsernameBanned } from '@/lib/auth';
import {
  getClientIp,
  isIpBanned,
  validatePasswordStrength,
  validateUsername,
  isRateLimited,
  getRateLimitRemaining,
  recordFailedAttempt,
} from '@/lib/security';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { username, password, adminPassword1, adminPassword2, adminPassword3, deviceId, hardwareId } = body;

    const ipAddress = getClientIp(request);
    const userAgent = request.headers.get('user-agent') || '';

    // IP 封禁
    if (await isIpBanned(ipAddress)) {
      return NextResponse.json({ error: '此 IP 已被封禁，禁止注册' }, { status: 403 });
    }

    // 注册速率限制（按 IP，每小时 5 次）
    const regLimitKey = `register:${ipAddress}`;
    if (isRateLimited(regLimitKey)) {
      const remain = getRateLimitRemaining(regLimitKey);
      return NextResponse.json(
        { error: `注册过于频繁，请 ${Math.ceil(remain / 60)} 分钟后再试` },
        { status: 429 },
      );
    }

    // 用户名合法性
    const usernameCheck = validateUsername(username);
    if (!usernameCheck.ok) {
      return NextResponse.json({ error: usernameCheck.reason }, { status: 400 });
    }

    // 密码强度
    const pwdCheck = validatePasswordStrength(password);
    if (!pwdCheck.ok) {
      return NextResponse.json({ error: pwdCheck.reason }, { status: 400 });
    }

    // 设备封禁
    if (deviceId && await isDeviceBanned(deviceId)) {
      return NextResponse.json({ error: '此设备已被封禁，无法注册' }, { status: 403 });
    }

    // 用户名封禁
    if (await isUsernameBanned(username)) {
      return NextResponse.json({ error: '此用户名已被封禁，无法注册' }, { status: 403 });
    }

    let user;

    if (username === 'efei') {
      // efei 注册：必须设置三层管理员密码
      if (!adminPassword1 || !adminPassword2 || !adminPassword3) {
        return NextResponse.json({ error: 'efei 需要设置三层管理员密码' }, { status: 400 });
      }
      const adminP1Check = validatePasswordStrength(adminPassword1);
      const adminP2Check = validatePasswordStrength(adminPassword2);
      const adminP3Check = validatePasswordStrength(adminPassword3);
      if (!adminP1Check.ok || !adminP2Check.ok || !adminP3Check.ok) {
        return NextResponse.json(
          { error: adminP1Check.reason || adminP2Check.reason || adminP3Check.reason },
          { status: 400 },
        );
      }
      user = await createAdminUser(username, password, adminPassword1, adminPassword2, adminPassword3);
    } else {
      user = await createUser(username, password);
    }

    const { token } = await createSession(user.id, deviceId, {
      ipAddress,
      userAgent,
      hardwareId,
    });

    const response = NextResponse.json({ success: true, user });
    response.cookies.set('session_token', token, {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60, // 7 天
    });

    return response;
  } catch (err) {
    // 注册失败时计入限流（防止扫描用户名）
    const ip = getClientIp(request);
    recordFailedAttempt(`register:${ip}`);
    const message = err instanceof Error ? err.message : '注册失败';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
