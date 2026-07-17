'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { getDeviceFingerprint } from '@/lib/device';

type TabMode = 'login' | 'register' | 'root';
type RootStep = 1 | 2 | 3;

export default function AuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<TabMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // efei 注册时的管理员密码
  const [adminP1, setAdminP1] = useState('');
  const [adminP2, setAdminP2] = useState('');
  const [adminP3, setAdminP3] = useState('');

  // root 登录
  const [rootStep, setRootStep] = useState<RootStep>(1);
  const [rootP1, setRootP1] = useState('');
  const [rootP2, setRootP2] = useState('');
  const [rootP3, setRootP3] = useState('');
  const [rootError, setRootError] = useState('');

  useEffect(() => {
    fetch('/api/auth/me')
      .then(r => r.json())
      .then(d => { if (d.authenticated) router.push('/chat'); });
  }, [router]);

  const verifyLayer = async (layer: number, pwd: string): Promise<boolean> => {
    const res = await fetch('/api/auth/root/verify-layer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ layer, password: pwd }),
    });
    if (!res.ok) {
      const d = await res.json();
      setRootError(d.error || `第${layer}层密码错误`);
      return false;
    }
    return true;
  };

  const handleRootNext = async (e: FormEvent) => {
    e.preventDefault();
    setRootError('');

    if (rootStep === 1) {
      const ok = await verifyLayer(1, rootP1);
      if (ok) setRootStep(2);
    } else if (rootStep === 2) {
      const ok = await verifyLayer(2, rootP2);
      if (ok) setRootStep(3);
    } else {
      const ok = await verifyLayer(3, rootP3);
      if (!ok) return;

      setLoading(true);
      try {
        const fp = getDeviceFingerprint();
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: 'root',
            password: rootP1,
            password2: rootP2,
            password3: rootP3,
            deviceId: fp.deviceId,
            hardwareId: fp.hardwareId,
          }),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          router.push('/chat');
        } else {
          setRootError(data.error || '登录失败');
        }
      } catch {
        setRootError('网络错误');
      } finally {
        setLoading(false);
      }
    }
  };

  const handleNormalLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          deviceId: getDeviceFingerprint().deviceId,
          hardwareId: getDeviceFingerprint().hardwareId,
        }),
      });
      const data = await res.json();

      if (data.needThreePasswords) {
        setMode('root');
        setRootP1(password);
        setRootStep(2);
        return;
      }

      if (res.ok && data.success) {
        router.push('/chat');
      } else {
        setError(data.error || '登录失败');
      }
    } catch {
      setError('网络错误');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const fp = getDeviceFingerprint();
      const body: Record<string, string> = {
        username,
        password,
        deviceId: fp.deviceId,
        hardwareId: fp.hardwareId,
      };
      if (isEfei) {
        body.adminPassword1 = adminP1;
        body.adminPassword2 = adminP2;
        body.adminPassword3 = adminP3;
      }

      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        router.push('/chat');
      } else {
        setError(data.error || '注册失败');
      }
    } catch {
      setError('网络错误');
    } finally {
      setLoading(false);
    }
  };

  const tabs: { key: TabMode; label: string }[] = [
    { key: 'login', label: '用户登录' },
    { key: 'register', label: '注册' },
    { key: 'root', label: '管理员' },
  ];

  const isEfei = username.toLowerCase() === 'efei';

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: '#0d1117' }}>
      <div className="w-full max-w-md" style={{ background: '#161b22', borderRadius: 12, border: '1px solid #30363d' }}>
        {/* Tab bar */}
        <div className="flex border-b" style={{ borderColor: '#30363d' }}>
          {tabs.map(t => (
            <button
              key={t.key}
              onClick={() => { setMode(t.key); setError(''); setRootError(''); setRootStep(1); }}
              className="flex-1 py-3 text-sm font-medium transition-colors"
              style={{
                color: mode === t.key ? '#e8a317' : '#8b949e',
                borderBottom: mode === t.key ? '2px solid #e8a317' : '2px solid transparent',
                background: 'transparent',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-6">
          {/* Root login */}
          {mode === 'root' && (
            <form onSubmit={handleRootNext} className="space-y-4">
              <div className="text-center mb-4" style={{ color: '#e8a317', fontSize: 18, fontWeight: 600 }}>
                管理员三层密码验证
              </div>
              <div className="text-center mb-2" style={{ color: '#8b949e', fontSize: 13 }}>
                {rootStep === 1 && '请输入第一层密码'}
                {rootStep === 2 && '✓ 第一层通过 — 请输入第二层密码'}
                {rootStep === 3 && '✓✓ 两层通过 — 请输入第三层密码'}
              </div>

              {rootStep >= 1 && (
                <div>
                  <label className="block text-sm mb-1" style={{ color: '#8b949e' }}>
                    第一层密码 {rootStep > 1 && <span style={{ color: '#3fb950' }}>✓</span>}
                  </label>
                  <input
                    type="password"
                    value={rootP1}
                    onChange={e => setRootP1(e.target.value)}
                    disabled={rootStep > 1}
                    required={rootStep === 1}
                    className="w-full px-3 py-2 rounded-md text-sm outline-none transition-colors"
                    style={{
                      background: rootStep > 1 ? '#0d1117' : '#21262d',
                      color: '#e6edf3',
                      border: rootStep === 1 ? '1px solid #e8a317' : '1px solid #30363d',
                    }}
                    placeholder={rootStep > 1 ? '••••••' : '输入第一层密码'}
                    autoFocus={rootStep === 1}
                  />
                </div>
              )}

              {rootStep >= 2 && (
                <div>
                  <label className="block text-sm mb-1" style={{ color: '#8b949e' }}>
                    第二层密码 {rootStep > 2 && <span style={{ color: '#3fb950' }}>✓</span>}
                  </label>
                  <input
                    type="password"
                    value={rootP2}
                    onChange={e => setRootP2(e.target.value)}
                    disabled={rootStep > 2}
                    required={rootStep === 2}
                    className="w-full px-3 py-2 rounded-md text-sm outline-none transition-colors"
                    style={{
                      background: rootStep > 2 ? '#0d1117' : '#21262d',
                      color: '#e6edf3',
                      border: rootStep === 2 ? '1px solid #e8a317' : '1px solid #30363d',
                    }}
                    placeholder={rootStep > 2 ? '••••••' : '输入第二层密码'}
                    autoFocus={rootStep === 2}
                  />
                </div>
              )}

              {rootStep >= 3 && (
                <div>
                  <label className="block text-sm mb-1" style={{ color: '#8b949e' }}>第三层密码</label>
                  <input
                    type="password"
                    value={rootP3}
                    onChange={e => setRootP3(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-md text-sm outline-none transition-colors"
                    style={{ background: '#21262d', color: '#e6edf3', border: '1px solid #e8a317' }}
                    placeholder="输入第三层密码"
                    autoFocus
                  />
                </div>
              )}

              {rootError && <div className="text-red-400 text-sm text-center">{rootError}</div>}

              <div className="flex gap-3">
                {rootStep > 1 && (
                  <button
                    type="button"
                    onClick={() => setRootStep((rootStep - 1) as RootStep)}
                    className="flex-1 py-2 rounded-md text-sm"
                    style={{ background: '#21262d', color: '#8b949e', border: '1px solid #30363d' }}
                  >
                    上一步
                  </button>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2 rounded-md text-sm font-medium transition-all"
                  style={{ background: '#e8a317', color: '#0d1117' }}
                >
                  {loading ? '验证中...' : rootStep < 3 ? '下一步' : '登录'}
                </button>
              </div>
            </form>
          )}

          {/* Normal login */}
          {mode === 'login' && (
            <form onSubmit={handleNormalLogin} className="space-y-4">
              <div>
                <label className="block text-sm mb-1" style={{ color: '#8b949e' }}>用户名</label>
                <input
                  type="text"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-md text-sm outline-none"
                  style={{ background: '#21262d', color: '#e6edf3', border: '1px solid #30363d' }}
                  placeholder="输入用户名"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm mb-1" style={{ color: '#8b949e' }}>密码</label>
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-md text-sm outline-none"
                  style={{ background: '#21262d', color: '#e6edf3', border: '1px solid #30363d' }}
                  placeholder="输入密码"
                />
              </div>

              {error && <div className="text-red-400 text-sm text-center">{error}</div>}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 rounded-md text-sm font-medium transition-all"
                style={{ background: '#e8a317', color: '#0d1117' }}
              >
                {loading ? '登录中...' : '登录'}
              </button>
            </form>
          )}

          {/* Register */}
          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <label className="block text-sm mb-1" style={{ color: '#8b949e' }}>用户名</label>
                <input
                  type="text"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-md text-sm outline-none"
                  style={{ background: '#21262d', color: '#e6edf3', border: '1px solid #30363d' }}
                  placeholder="输入用户名"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm mb-1" style={{ color: '#8b949e' }}>密码</label>
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-md text-sm outline-none"
                  style={{ background: '#21262d', color: '#e6edf3', border: '1px solid #30363d' }}
                  placeholder="输入密码"
                />
              </div>

              {/* efei 注册时显示管理员密码设置区域 */}
              {isEfei && (
                <div className="space-y-3 p-3 rounded-lg" style={{ background: '#0d1117', border: '1px solid #e8a317' }}>
                  <div className="text-sm font-medium" style={{ color: '#e8a317' }}>
                    设置管理员密码
                  </div>
                  <div className="text-xs" style={{ color: '#8b949e' }}>
                    您将自动成为管理员，并设置系统管理员的三层密码
                  </div>
                  <div>
                    <label className="block text-xs mb-1" style={{ color: '#8b949e' }}>第一层管理员密码</label>
                    <input
                      type="password"
                      value={adminP1}
                      onChange={e => setAdminP1(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-md text-sm outline-none"
                      style={{ background: '#21262d', color: '#e6edf3', border: '1px solid #e8a317' }}
                      placeholder="设置第一层管理员密码"
                    />
                  </div>
                  <div>
                    <label className="block text-xs mb-1" style={{ color: '#8b949e' }}>第二层管理员密码</label>
                    <input
                      type="password"
                      value={adminP2}
                      onChange={e => setAdminP2(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-md text-sm outline-none"
                      style={{ background: '#21262d', color: '#e6edf3', border: '1px solid #e8a317' }}
                      placeholder="设置第二层管理员密码"
                    />
                  </div>
                  <div>
                    <label className="block text-xs mb-1" style={{ color: '#8b949e' }}>第三层管理员密码</label>
                    <input
                      type="password"
                      value={adminP3}
                      onChange={e => setAdminP3(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-md text-sm outline-none"
                      style={{ background: '#21262d', color: '#e6edf3', border: '1px solid #e8a317' }}
                      placeholder="设置第三层管理员密码"
                    />
                  </div>
                </div>
              )}

              {error && <div className="text-red-400 text-sm text-center">{error}</div>}
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 rounded-md text-sm font-medium transition-all"
                style={{ background: '#e8a317', color: '#0d1117' }}
              >
                {loading ? '注册中...' : '注册'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
