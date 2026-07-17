import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: '群聊 - 登录/注册',
};

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
