'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { createWsConnection, type WsMessage } from '@/lib/ws-client';
import { getDeviceFingerprint } from '@/lib/device';

interface ChatMessage {
  id?: string;
  username: string;
  content: string;
  timestamp: string;
  isSystem?: boolean;
  recalled?: boolean;
  userId?: string;
  originalContent?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
}

interface AdminUser {
  id: string;
  username: string;
  role: string;
  muted?: boolean;
  device_ids?: string[];
  sessions?: Array<{
    device_id: string;
    ip_address: string | null;
    last_active_at: string | null;
    login_at: string;
  }>;
  hardware_id?: string | null;
  last_login_at?: string | null;
  last_login_ip?: string | null;
  created_at: string;
}

/** 带 pageToken 的 fetch 封装 */
function authFetch(url: string, options: RequestInit = {}, pageToken?: string) {
  const headers = new Headers(options.headers || {});
  if (pageToken) headers.set('X-Page-Token', pageToken);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(url, { ...options, headers });
}

/** 格式化文件大小 */
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 判断是否为图片（用于消息渲染） */
function isImageFileType(fileName?: string, mimeType?: string): boolean {
  if (mimeType?.startsWith('image/')) return true;
  if (fileName) {
    const ext = fileName.split('.').pop()?.toLowerCase();
    return ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(ext || '');
  }
  return false;
}

/** 文件扩展名对应的 emoji 图标 */
function fileIcon(fileName?: string): string {
  if (!fileName) return '📎';
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (!ext) return '📎';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) return '🖼️';
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) return '🎵';
  if (['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(ext)) return '🎬';
  if (['pdf'].includes(ext)) return '📕';
  if (['doc', 'docx'].includes(ext)) return '📘';
  if (['xls', 'xlsx', 'csv'].includes(ext)) return '📊';
  if (['ppt', 'pptx'].includes(ext)) return '📙';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return '🗜️';
  if (['js', 'ts', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'json', 'xml', 'yaml', 'yml', 'md', 'txt'].includes(ext)) return '📝';
  return '📎';
}

export default function ChatPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [userId, setUserId] = useState('');
  const [userRole, setUserRole] = useState('user');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [onlineCount, setOnlineCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<'account' | 'messages' | null>(null);
  const [showRecallConfirm, setShowRecallConfirm] = useState<string | null>(null);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [mutedDevices, setMutedDevices] = useState<Array<{ id: string; device_id: string; created_at: string }>>([]);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<ReturnType<typeof createWsConnection> | null>(null);
  const [pageToken, setPageToken] = useState('');
  const pageTokenRef = useRef<string>('');
  const deviceIdRef = useRef<string>('');
  const hardwareIdRef = useRef<string>('');

  // ──── 管理面板状态 ────
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [adminTab, setAdminTab] = useState<'users' | 'devices' | 'bans' | 'ip' | 'online' | 'audit' | 'stats' | 'announce'>('users');
  const [bannedDevices, setBannedDevices] = useState<Array<{ id: string; device_id: string; created_at: string }>>([]);
  const [bannedUsernames, setBannedUsernames] = useState<Array<{ id: string; username: string; created_at: string }>>([]);
  const [bannedIps, setBannedIps] = useState<Array<{ id: string; ip_address: string; reason: string | null; banned_by: string | null; created_at: string }>>([]);
  const [onlineClients, setOnlineClients] = useState<Array<{ username: string; userId: string; deviceId: string; hardwareId: string; connectedAt: string; connectionCount: number }>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; admin_username: string; action: string; target_type: string | null; target_value: string | null; detail: string | null; ip_address: string | null; created_at: string }>>([]);
  const [stats, setStats] = useState<{
    totals: { users: number; messages: number; online: number };
    today: { newUsers: number; messages: number; activeUsers: number };
    bans: { ips: number; devices: number; usernames: number; mutedUsers: number };
    generatedAt: string;
  } | null>(null);
  const [announceText, setAnnounceText] = useState('');
  const [banDeviceInput, setBanDeviceInput] = useState('');
  const [banUsernameInput, setBanUsernameInput] = useState('');
  const [banIpInput, setBanIpInput] = useState('');
  const [banIpReason, setBanIpReason] = useState('');
  const [kickUserInput, setKickUserInput] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // 上次成功上传的 fileId（发送时附带，避免重复上传）
  const uploadedFileIdRef = useRef<string | null>(null);

  const isRoot = userRole === 'admin';

  // 初始化 device_id + hardware_id
  useEffect(() => {
    const fp = getDeviceFingerprint();
    deviceIdRef.current = fp.deviceId;
    hardwareIdRef.current = fp.hardwareId;
  }, []);

  // 定时更新当前时间
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  // 获取当前用户 + 激活 page_token
  useEffect(() => {
    fetch('/api/auth/me')
      .then(res => res.json())
      .then(data => {
        if (data.authenticated) {
          setUsername(data.user.username);
          setUserId(data.user.id);
          setUserRole(data.user.role || 'user');
          setIsMuted(data.user.muted || false);
          // 激活 page_token（单标签页机制）
          return fetch('/api/chat/init', { method: 'POST' });
        } else {
          router.replace('/auth');
          return null;
        }
      })
      .then(res => res?.json())
      .then(data => {
        if (data?.success) {
          pageTokenRef.current = data.pageToken;
          setPageToken(data.pageToken);
        }
      })
      .catch(() => router.replace('/auth'));
  }, [router]);

  // 加载历史消息
  const loadHistory = useCallback(async () => {
    try {
      const res = await authFetch('/api/chat/messages?limit=50', {}, pageTokenRef.current);
      if (res.ok) {
        const data = await res.json();
        if (data.messages) {
          setMessages(prev => {
            const existingIds = new Set(prev.filter(m => m.id).map(m => m.id));
            const newMsgs = data.messages.filter(
              (m: ChatMessage) => !m.id || !existingIds.has(m.id)
            );
            return [...newMsgs, ...prev.filter(m => m.isSystem)];
          });
        }
      } else if (res.status === 401) {
        alert('页面已失效（可能在其他标签页打开了），请重新登录');
        window.location.href = '/auth';
      }
    } catch (err) {
      console.error('加载历史消息失败:', err);
    }
  }, []);

  useEffect(() => {
    if (!username || !pageToken) return;
    setLoading(false);
    loadHistory();
  }, [username, pageToken, loadHistory]);

  // ──── 管理面板数据加载函数（提前声明，避免前向引用）────
  const loadAdminUsers = async () => {
    try {
      const res = await authFetch('/api/admin/users', {}, pageTokenRef.current);
      if (res.ok) { const data = await res.json(); setAdminUsers(data.users || []); }
    } catch (err) { console.error('加载用户列表失败:', err); }
  };

  const loadBannedDevices = async () => {
    try {
      const res = await authFetch('/api/admin/ban-device', {}, pageTokenRef.current);
      if (res.ok) { const data = await res.json(); setBannedDevices(data.devices || []); }
    } catch (err) { console.error('加载封禁设备列表失败:', err); }
  };

  const loadBannedUsernames = async () => {
    try {
      const res = await authFetch('/api/admin/ban-username', {}, pageTokenRef.current);
      if (res.ok) { const data = await res.json(); setBannedUsernames(data.usernames || []); }
    } catch (err) { console.error('加载封禁用户名列表失败:', err); }
  };

  const loadMutedDevices = async () => {
    try {
      const res = await authFetch('/api/admin/mute-device', {}, pageTokenRef.current);
      if (res.ok) { const data = await res.json(); setMutedDevices(data.devices || []); }
    } catch (err) { console.error('加载禁言设备列表失败:', err); }
  };

  const loadBannedIps = async () => {
    try {
      const res = await authFetch('/api/admin/ban-ip', {}, pageTokenRef.current);
      if (res.ok) { const data = await res.json(); setBannedIps(data.ips || []); }
    } catch (err) { console.error('加载 IP 封禁列表失败:', err); }
  };

  const loadOnlineClients = async () => {
    try {
      const res = await authFetch('/api/admin/online', {}, pageTokenRef.current);
      if (res.ok) { const data = await res.json(); setOnlineClients(data.online || []); }
    } catch (err) { console.error('加载在线用户失败:', err); }
  };

  const loadAuditLogs = async () => {
    try {
      const res = await authFetch('/api/admin/audit-logs?limit=100', {}, pageTokenRef.current);
      if (res.ok) { const data = await res.json(); setAuditLogs(data.logs || []); }
    } catch (err) { console.error('加载审计日志失败:', err); }
  };

  const loadStats = async () => {
    try {
      const res = await authFetch('/api/admin/stats', {}, pageTokenRef.current);
      if (res.ok) { const data = await res.json(); setStats(data); }
    } catch (err) { console.error('加载统计数据失败:', err); }
  };

  // WebSocket 连接
  useEffect(() => {
    if (!username || !pageToken) return;

    const ws = createWsConnection({
      path: '/ws/chat',
      onMessage: (msg: WsMessage) => {
        switch (msg.type) {
          case 'chat': {
            const { id, username: sender, content, timestamp, fileUrl, fileName, fileSize, fileType } = msg.payload as {
              id?: string;
              username: string;
              content: string;
              timestamp: string;
              fileUrl?: string;
              fileName?: string;
              fileSize?: number;
              fileType?: string;
            };
            setMessages(prev => [...prev, {
              id, username: sender, content, timestamp,
              ...(fileUrl ? { fileUrl, fileName, fileSize, fileType } : {}),
            }]);
            break;
          }
          case 'user_joined': {
            const { username: joinedUser, count } = msg.payload as { username: string; count: number };
            setOnlineCount(count);
            setMessages(prev => [...prev, {
              username: 'system', content: `${joinedUser} 加入了聊天`,
              timestamp: new Date().toISOString(), isSystem: true,
            }]);
            break;
          }
          case 'user_left': {
            const { username: leftUser, count } = msg.payload as { username: string; count: number };
            setOnlineCount(count);
            setMessages(prev => [...prev, {
              username: 'system', content: `${leftUser} 离开了聊天`,
              timestamp: new Date().toISOString(), isSystem: true,
            }]);
            break;
          }
          case 'online_count': {
            const { count } = msg.payload as { count: number };
            setOnlineCount(count);
            break;
          }
          case 'clear_messages': {
            setMessages([]);
            setMessages(prev => [...prev, {
              username: 'system', content: '聊天记录已被清空',
              timestamp: new Date().toISOString(), isSystem: true,
            }]);
            break;
          }
          case 'recall': {
            const { messageId, username: recalledUser } = msg.payload as {
              messageId: string; username: string;
            };
            setMessages(prev => prev.map(m =>
              m.id === messageId ? { ...m, recalled: true, content: '', username: recalledUser } : m
            ));
            break;
          }
          case 'kicked': {
            const { reason } = msg.payload as { reason?: string };
            alert(reason || '您的连接已被断开');
            window.location.href = '/auth';
            break;
          }
          case 'muted': {
            const { reason } = msg.payload as { reason?: string };
            alert(reason || '你已被禁言');
            break;
          }
          case 'admin_change': {
            // 管理员操作变更 — 如果管理面板打开，静默刷新数据
            if (showAdminPanel) {
              loadAdminUsers();
              loadBannedDevices();
              loadBannedUsernames();
              loadMutedDevices();
            }
            break;
          }
          case 'user_muted': {
            const { username: mutedUser, muted } = msg.payload as { username: string; muted: boolean };
            if (mutedUser === username) {
              setIsMuted(muted);
              if (muted) {
                alert('你已被管理员禁言');
              } else {
                alert('你已被管理员解除禁言');
              }
            }
            // 刷新消息列表以更新禁言状态
            if (showAdminPanel) loadAdminUsers();
            break;
          }
          case 'user_deleted': {
            const { username: deletedUser } = msg.payload as { username: string };
            if (deletedUser === username) {
              alert('你的账号已被管理员删除');
              window.location.href = '/auth';
            }
            if (showAdminPanel) loadAdminUsers();
            break;
          }
          case 'announcement': {
            const { message: ann, adminUsername: annAdmin } = msg.payload as {
              message: string;
              adminUsername: string;
              timestamp?: string;
            };
            setMessages(prev => [...prev, {
              username: 'system',
              content: `📢 系统公告（来自 ${annAdmin}）: ${ann}`,
              timestamp: new Date().toISOString(),
              isSystem: true,
            }]);
            break;
          }
        }
      },
      onOpen: () => {
        ws.send({
          type: 'auth',
          payload: {
            username,
            userId,
            pageToken: pageTokenRef.current,
            deviceId: deviceIdRef.current,
            hardwareId: hardwareIdRef.current,
          },
        });
      },
      onClose: () => {
        setOnlineCount(0);
      },
    });

    wsRef.current = ws;
    return () => { ws.close(); wsRef.current = null; };
  }, [username, userId, pageToken]);

  // 自动滚动
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = async () => {
    if (isMuted) { alert('你已被禁言，无法发送消息'); return; }
    const text = input.trim();
    const hasFile = !!pendingFile;

    if (!text && !hasFile) return;

    // 如果有文件，先上传
    let fileId: string | null = null;
    if (hasFile && pendingFile) {
      // 复用已上传的（避免重复上传）
      if (uploadedFileIdRef.current) {
        fileId = uploadedFileIdRef.current;
      } else {
        try {
          setUploading(true);
          const formData = new FormData();
          formData.append('file', pendingFile);
          const res = await authFetch('/api/chat/upload', {
            method: 'POST',
            body: formData,
          }, pageTokenRef.current);
          const data = await res.json();
          if (!res.ok || !data.success) {
            alert(data.error || '文件上传失败');
            setUploading(false);
            return;
          }
          fileId = data.file.id;
        } catch (err) {
          console.error('文件上传失败:', err);
          alert('文件上传失败');
          setUploading(false);
          return;
        }
        setUploading(false);
      }
    }

    wsRef.current?.send({
      type: 'chat',
      payload: {
        content: text,
        ...(fileId ? { fileId } : {}),
      },
    });

    setInput('');
    setPendingFile(null);
    uploadedFileIdRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  /** 选择文件（点击附件按钮） */
  const handleSelectFile = () => {
    fileInputRef.current?.click();
  };

  /** 文件选择变化 */
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // 大小限制（10MB）
    if (file.size > 10 * 1024 * 1024) {
      alert('文件过大，最大支持 10MB');
      e.target.value = '';
      return;
    }
    setPendingFile(file);
    uploadedFileIdRef.current = null;
  };

  /** 取消待发送文件 */
  const handleClearFile = () => {
    setPendingFile(null);
    uploadedFileIdRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/auth');
  };

  const handleDeleteAccount = async () => {
    try {
      const res = await authFetch('/api/auth/delete-account', { method: 'POST' }, pageTokenRef.current);
      if (res.ok) { wsRef.current?.close(); router.replace('/auth'); }
      else { const data = await res.json(); alert(data.error || '注销失败'); }
    } catch { alert('注销失败'); }
    setShowDeleteConfirm(null); setShowDropdown(false);
  };

  const handleClearMessages = async () => {
    try {
      const res = await authFetch('/api/chat/messages', { method: 'DELETE' }, pageTokenRef.current);
      if (res.ok) setMessages([]);
      else { const data = await res.json(); alert(data.error || '清空失败'); }
    } catch { alert('清空失败'); }
    setShowDeleteConfirm(null); setShowDropdown(false);
  };

  const handleRecall = async (messageId: string) => {
    try {
      const res = await authFetch('/api/chat/recall', {
        method: 'POST',
        body: JSON.stringify({ messageId }),
      }, pageTokenRef.current);
      if (res.ok) {
        setMessages(prev => prev.map(m => m.id === messageId ? { ...m, recalled: true, content: '' } : m));
      } else {
        const data = await res.json(); alert(data.error || '撤回失败');
      }
    } catch { alert('撤回失败'); }
    setShowRecallConfirm(null);
  };

  // ──── 管理功能 ────

  const handleAdminDeleteUser = async (uid: string) => {
    if (!confirm('确认删除该用户？')) return;
    try {
      const res = await authFetch('/api/admin/users', {
        method: 'DELETE',
        body: JSON.stringify({ userId: uid }),
      }, pageTokenRef.current);
      if (res.ok) loadAdminUsers();
      else { const data = await res.json(); alert(data.error || '删除失败'); }
    } catch { alert('删除失败'); }
  };

  const handleMuteUser = async (uid: string, muted: boolean) => {
    try {
      const res = await authFetch('/api/admin/mute-user', {
        method: 'POST',
        body: JSON.stringify({ userId: uid, muted }),
      }, pageTokenRef.current);
      if (res.ok) loadAdminUsers();
      else { const data = await res.json(); alert(data.error || '操作失败'); }
    } catch { alert('操作失败'); }
  };

  const handleMuteDevice = async (deviceId: string, muted: boolean) => {
    try {
      const res = await authFetch('/api/admin/mute-device', {
        method: 'POST',
        body: JSON.stringify({ deviceId, muted }),
      }, pageTokenRef.current);
      if (res.ok) { loadAdminUsers(); loadMutedDevices(); }
      else { const data = await res.json(); alert(data.error || '操作失败'); }
    } catch { alert('操作失败'); }
  };

  const handleBanDevice = async () => {
    if (!banDeviceInput.trim()) return;
    try {
      const res = await authFetch('/api/admin/ban-device', {
        method: 'POST',
        body: JSON.stringify({ deviceId: banDeviceInput.trim(), banned: true }),
      }, pageTokenRef.current);
      if (res.ok) { setBanDeviceInput(''); loadBannedDevices(); }
      else { const data = await res.json(); alert(data.error || '操作失败'); }
    } catch { alert('操作失败'); }
  };

  const handleUnbanDevice = async (deviceId: string) => {
    try {
      const res = await authFetch('/api/admin/ban-device', {
        method: 'POST',
        body: JSON.stringify({ deviceId, banned: false }),
      }, pageTokenRef.current);
      if (res.ok) loadBannedDevices();
      else { const data = await res.json(); alert(data.error || '操作失败'); }
    } catch { alert('操作失败'); }
  };

  const handleBanUsername = async () => {
    if (!banUsernameInput.trim()) return;
    try {
      const res = await authFetch('/api/admin/ban-username', {
        method: 'POST',
        body: JSON.stringify({ username: banUsernameInput.trim(), banned: true }),
      }, pageTokenRef.current);
      if (res.ok) { setBanUsernameInput(''); loadBannedUsernames(); }
      else { const data = await res.json(); alert(data.error || '操作失败'); }
    } catch { alert('操作失败'); }
  };

  const handleUnbanUsername = async (uname: string) => {
    try {
      const res = await authFetch('/api/admin/ban-username', {
        method: 'POST',
        body: JSON.stringify({ username: uname, banned: false }),
      }, pageTokenRef.current);
      if (res.ok) loadBannedUsernames();
      else { const data = await res.json(); alert(data.error || '操作失败'); }
    } catch { alert('操作失败'); }
  };

  // load* 函数已提前在 loadHistory 后定义

  // ──── 新管理操作 ────

  const handleBanIp = async () => {
    if (!banIpInput.trim()) return;
    try {
      const res = await authFetch('/api/admin/ban-ip', {
        method: 'POST',
        body: JSON.stringify({ ipAddress: banIpInput.trim(), banned: true, reason: banIpReason.trim() || undefined }),
      }, pageTokenRef.current);
      if (res.ok) { setBanIpInput(''); setBanIpReason(''); loadBannedIps(); loadStats(); }
      else { const data = await res.json(); alert(data.error || '操作失败'); }
    } catch { alert('操作失败'); }
  };

  const handleUnbanIp = async (ip: string) => {
    try {
      const res = await authFetch('/api/admin/ban-ip', {
        method: 'POST',
        body: JSON.stringify({ ipAddress: ip, banned: false }),
      }, pageTokenRef.current);
      if (res.ok) { loadBannedIps(); loadStats(); }
      else { const data = await res.json(); alert(data.error || '操作失败'); }
    } catch { alert('操作失败'); }
  };

  const handleKickUser = async () => {
    if (!kickUserInput.trim()) return;
    if (!confirm(`确认强制下线用户 "${kickUserInput.trim()}"？`)) return;
    try {
      const res = await authFetch('/api/admin/kick-user', {
        method: 'POST',
        body: JSON.stringify({ username: kickUserInput.trim() }),
      }, pageTokenRef.current);
      if (res.ok) {
        setKickUserInput('');
        alert('已强制下线');
        loadOnlineClients();
      } else {
        const data = await res.json();
        alert(data.error || '操作失败');
      }
    } catch { alert('操作失败'); }
  };

  const handleAnnounce = async () => {
    if (!announceText.trim()) return;
    if (!confirm('确认向所有在线用户广播此公告？')) return;
    try {
      const res = await authFetch('/api/admin/announce', {
        method: 'POST',
        body: JSON.stringify({ message: announceText.trim() }),
      }, pageTokenRef.current);
      if (res.ok) {
        setAnnounceText('');
        alert('公告已发送');
      } else {
        const data = await res.json();
        alert(data.error || '发送失败');
      }
    } catch { alert('发送失败'); }
  };

  const toggleAdminPanel = () => {
    if (!showAdminPanel) {
      loadAdminUsers();
      loadBannedDevices();
      loadBannedUsernames();
      loadMutedDevices();
      loadBannedIps();
      loadOnlineClients();
      loadAuditLogs();
      loadStats();
    }
    setShowAdminPanel(!showAdminPanel);
    setShowDropdown(false);
  };

  const canRecall = (msg: ChatMessage): boolean => {
    if (msg.isSystem || msg.recalled || !msg.id) return false;
    if (isRoot) return true;
    if (msg.username !== username) return false;
    const msgTime = new Date(msg.timestamp).getTime();
    return currentTime - msgTime <= 20 * 60 * 1000;
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0d1117]">
        <div className="text-[#8b949e]">加载中...</div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-[#0d1117]">
      {/* 顶栏 */}
      <header className="flex items-center justify-between border-b border-[#30363d] bg-[#161b22] px-4 py-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold text-[#e6edf3]">群聊</h1>
          <span className="rounded-full bg-[#e8a317]/20 px-2.5 py-0.5 text-xs font-medium text-[#e8a317]">
            {onlineCount} 人在线
          </span>
        </div>
        <div className="relative">
          <button
            onClick={() => setShowDropdown(!showDropdown)}
            className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-[#e6edf3] transition-colors hover:bg-[#21262d]"
          >
            <span className="h-6 w-6 rounded-full bg-[#e8a317] flex items-center justify-center text-xs font-bold text-[#0d1117]">
              {username.charAt(0).toUpperCase()}
            </span>
            {username}
            {isRoot && (
              <span className="rounded bg-red-600/80 px-1.5 py-0.5 text-[10px] font-bold text-white">ADMIN</span>
            )}
            <svg className="h-4 w-4 text-[#8b949e]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {showDropdown && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setShowDropdown(false)} />
              <div className="absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border border-[#30363d] bg-[#161b22] py-1 shadow-xl">
                <button onClick={handleLogout} className="w-full px-4 py-2 text-left text-sm text-[#e6edf3] hover:bg-[#21262d]">
                  退出登录
                </button>
                {isRoot && (
                  <button onClick={toggleAdminPanel} className="w-full px-4 py-2 text-left text-sm text-[#e8a317] hover:bg-[#21262d]">
                    {showAdminPanel ? '关闭管理面板' : '管理面板'}
                  </button>
                )}
                {isRoot && (
                  <button onClick={() => setShowDeleteConfirm('messages')} className="w-full px-4 py-2 text-left text-sm text-[#e8a317] hover:bg-[#21262d]">
                    清空聊天记录
                  </button>
                )}
                {!isRoot && (
                  <>
                    <div className="my-1 border-t border-[#30363d]" />
                    <button onClick={() => setShowDeleteConfirm('account')} className="w-full px-4 py-2 text-left text-sm text-red-400 hover:bg-[#21262d]">
                      注销账号
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      {/* 确认弹窗 */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="w-full max-w-sm rounded-xl border border-[#30363d] bg-[#161b22] p-6">
            <h3 className="text-lg font-semibold text-[#e6edf3]">
              {showDeleteConfirm === 'account' ? '确认注销账号' : '确认清空聊天记录'}
            </h3>
            <p className="mt-2 text-sm text-[#8b949e]">
              {showDeleteConfirm === 'account'
                ? '注销后账号及所有数据将被永久删除，此操作不可撤销。'
                : '清空后所有聊天记录将被删除，此操作不可撤销。'}
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button onClick={() => setShowDeleteConfirm(null)} className="rounded-lg border border-[#30363d] px-4 py-2 text-sm text-[#e6edf3] hover:bg-[#21262d]">取消</button>
              <button onClick={showDeleteConfirm === 'account' ? handleDeleteAccount : handleClearMessages} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700">确认</button>
            </div>
          </div>
        </div>
      )}

      {/* 撤回确认弹窗 */}
      {showRecallConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="w-full max-w-sm rounded-xl border border-[#30363d] bg-[#161b22] p-6">
            <h3 className="text-lg font-semibold text-[#e6edf3]">确认撤回消息</h3>
            <p className="mt-2 text-sm text-[#8b949e]">撤回后将显示&quot;xxx 撤回了一条消息&quot;，此操作不可撤销。</p>
            <div className="mt-5 flex justify-end gap-3">
              <button onClick={() => setShowRecallConfirm(null)} className="rounded-lg border border-[#30363d] px-4 py-2 text-sm text-[#e6edf3] hover:bg-[#21262d]">取消</button>
              <button onClick={() => handleRecall(showRecallConfirm)} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700">确认撤回</button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* 主聊天区域 */}
        <div className="flex flex-1 flex-col">
          {/* 消息列表 */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-1">
            {messages.map((msg, idx) => {
              if (msg.isSystem) {
                return (
                  <div key={`sys-${idx}`} className="flex justify-center py-1">
                    <span className="rounded-full bg-[#21262d] px-3 py-1 text-xs text-[#8b949e]">{msg.content}</span>
                  </div>
                );
              }

              const isOwn = msg.username === username;
              const isRecalled = msg.recalled;
              const showRecallBtn = canRecall(msg) && !isRecalled;

              return (
                <div key={msg.id || `msg-${idx}`} className={`group flex ${isOwn ? 'justify-end' : 'justify-start'} items-end gap-2`}>
                  {/* 管理员撤回他人消息的按钮 - 在消息左侧 */}
                  {!isOwn && showRecallBtn && (
                    <button onClick={() => setShowRecallConfirm(msg.id!)} className="mb-1 rounded px-1.5 py-0.5 text-[10px] text-[#8b949e] opacity-0 group-hover:opacity-100 transition-opacity hover:bg-[#21262d] hover:text-[#e6edf3]" title="撤回消息">撤回</button>
                  )}

                  <div className={`max-w-[70%] ${isOwn ? 'order-1' : ''}`}>
                    {!isOwn && !isRecalled && (
                      <div className="mb-0.5 flex items-center gap-1.5">
                        <span className="text-[13px] font-bold text-[#e8a317]">{msg.username}</span>
                        {msg.username === 'root' && (
                          <span className="rounded bg-red-600/60 px-1 py-0 text-[9px] font-bold text-white">ROOT</span>
                        )}
                      </div>
                    )}
                    {isRecalled ? (
                      <div className="rounded-lg px-3 py-2">
                        <span className="text-xs italic text-[#8b949e]">{msg.username} 撤回了一条消息</span>
                        {isRoot && msg.originalContent && (
                          <span className="ml-2 text-xs text-[#e8a317]/60">(原内容: {msg.originalContent})</span>
                        )}
                      </div>
                    ) : (
                      <div className={`rounded-lg px-3 py-2 ${isOwn ? 'bg-[#2d1f0e] text-[#e6edf3]' : 'bg-[#21262d] text-[#e6edf3]'}`}>
                        {/* 文件展示（图片预览或文件下载卡片） */}
                        {msg.fileUrl && (
                          <div className="mb-2">
                            {isImageFileType(msg.fileName, msg.fileType) ? (
                              // 图片：缩略图，点击新窗口打开
                              <a href={msg.fileUrl} target="_blank" rel="noopener noreferrer" className="block">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={msg.fileUrl}
                                  alt={msg.fileName || '图片'}
                                  className="max-w-full max-h-64 rounded-md border border-[#30363d] cursor-pointer hover:opacity-90 transition-opacity"
                                  loading="lazy"
                                />
                              </a>
                            ) : (
                              // 其他文件：下载卡片
                              <a
                                href={msg.fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                download={msg.fileName}
                                className="flex items-center gap-2 rounded-md border border-[#30363d] bg-[#0d1117] px-3 py-2 hover:border-[#e8a317] transition-colors"
                              >
                                <span className="text-2xl flex-shrink-0">{fileIcon(msg.fileName)}</span>
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs text-[#e6edf3] truncate">{msg.fileName || '未命名文件'}</div>
                                  {msg.fileSize != null && (
                                    <div className="text-[10px] text-[#8b949e]">{formatFileSize(msg.fileSize)}</div>
                                  )}
                                </div>
                                <span className="text-[10px] text-[#e8a317] flex-shrink-0">下载</span>
                              </a>
                            )}
                          </div>
                        )}
                        {/* 文本内容（如果有） */}
                        {msg.content && (
                          <p className="text-[14px] leading-[1.5] break-words">{msg.content}</p>
                        )}
                      </div>
                    )}
                    {!isRecalled && (
                      <div className={`mt-0.5 ${isOwn ? 'text-right' : ''}`}>
                        <span className="text-[10px] text-[#8b949e]/60">
                          {new Date(msg.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* 自己的消息撤回按钮 - 在消息右侧 */}
                  {isOwn && showRecallBtn && (
                    <button onClick={() => setShowRecallConfirm(msg.id!)} className="mb-1 rounded px-1.5 py-0.5 text-[10px] text-[#8b949e] opacity-0 group-hover:opacity-100 transition-opacity hover:bg-[#21262d] hover:text-[#e6edf3] order-2" title="撤回消息">撤回</button>
                  )}
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* 输入框 */}
          <div className="border-t border-[#30363d] bg-[#161b22] p-4">
            {isMuted && (
              <div className="mb-2 rounded-lg bg-red-900/30 border border-red-800 px-4 py-2 text-sm text-red-400 text-center">
                你已被管理员禁言，无法发送消息
              </div>
            )}
            {/* 待发送文件预览 */}
            {pendingFile && (
              <div className="mb-2 flex items-center justify-between rounded-lg border border-[#e8a317]/40 bg-[#2d1f0e]/40 px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xl flex-shrink-0">{fileIcon(pendingFile.name)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-[#e6edf3] truncate">{pendingFile.name}</div>
                    <div className="text-[10px] text-[#8b949e]">{formatFileSize(pendingFile.size)}</div>
                  </div>
                  {uploading && <span className="text-[10px] text-[#e8a317] animate-pulse">上传中...</span>}
                </div>
                <button
                  onClick={handleClearFile}
                  disabled={uploading}
                  className="ml-2 rounded px-2 py-1 text-xs text-red-400 hover:bg-red-900/30 disabled:opacity-40"
                  title="移除文件"
                >
                  ✕
                </button>
              </div>
            )}
            <div className="flex gap-2">
              {/* 隐藏的文件输入 */}
              <input
                ref={fileInputRef}
                type="file"
                onChange={handleFileChange}
                className="hidden"
                disabled={isMuted}
              />
              {/* 附件按钮 */}
              <button
                onClick={handleSelectFile}
                disabled={isMuted || uploading}
                className="rounded-lg border border-[#30363d] bg-[#0d1117] px-3 py-2.5 text-[#e8a317] transition-colors hover:bg-[#21262d] disabled:opacity-40 disabled:hover:bg-[#0d1117]"
                title="发送文件（最大 10MB）"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                </svg>
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={isMuted ? '你已被禁言...' : (pendingFile ? '添加说明（可选）...' : '输入消息...')}
                disabled={isMuted}
                className="flex-1 rounded-lg border border-[#30363d] bg-[#0d1117] px-4 py-2.5 text-sm text-[#e6edf3] placeholder:text-[#8b949e] outline-none transition-colors focus:border-[#e8a317] focus:shadow-[0_0_0_2px_rgba(232,163,23,0.15)] disabled:opacity-40"
              />
              <button
                onClick={sendMessage}
                disabled={(!input.trim() && !pendingFile) || isMuted || uploading}
                className="rounded-lg bg-[#e8a317] px-5 py-2.5 text-sm font-semibold text-[#0d1117] transition-all hover:bg-[#f0b830] hover:scale-105 disabled:opacity-40 disabled:hover:scale-100"
              >
                {uploading ? '上传中...' : '发送'}
              </button>
            </div>
            <div className="mt-1 text-[10px] text-[#8b949e]/60">
              支持图片/文档/压缩包/音视频/代码文件，单个文件最大 10MB
            </div>
          </div>
        </div>

        {/* 管理面板 */}
        {showAdminPanel && isRoot && (
          <div className="w-80 border-l border-[#30363d] bg-[#161b22] flex flex-col">
            <div className="border-b border-[#30363d] px-4 py-3">
              <h2 className="text-sm font-semibold text-[#e8a317]">管理面板</h2>
            </div>

            {/* Tab 切换 */}
            <div className="flex flex-wrap border-b border-[#30363d]">
              {([
                ['users', '用户'],
                ['devices', '设备'],
                ['bans', '封禁'],
                ['ip', 'IP'],
                ['online', '在线'],
                ['stats', '统计'],
                ['audit', '日志'],
                ['announce', '公告'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => {
                    setAdminTab(key);
                    if (key === 'online') loadOnlineClients();
                    if (key === 'audit') loadAuditLogs();
                    if (key === 'stats') loadStats();
                    if (key === 'ip') loadBannedIps();
                  }}
                  className={`flex-1 min-w-[60px] px-2 py-2 text-xs font-medium transition-colors ${
                    adminTab === key ? 'text-[#e8a317] border-b-2 border-[#e8a317]' : 'text-[#8b949e] hover:text-[#e6edf3]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {/* 用户管理 Tab */}
              {adminTab === 'users' && (
                <div className="space-y-2">
                  {adminUsers.map(u => (
                    <div key={u.id} className="rounded-lg bg-[#0d1117] px-3 py-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="h-5 w-5 rounded-full bg-[#e8a317] flex items-center justify-center text-[10px] font-bold text-[#0d1117] flex-shrink-0">
                            {u.username.charAt(0).toUpperCase()}
                          </span>
                          <span className="text-sm text-[#e6edf3] truncate">{u.username}</span>
                          {u.role === 'admin' && (
                            <span className="rounded bg-red-600/60 px-1 py-0 text-[8px] font-bold text-white">ADMIN</span>
                          )}
                          {u.muted && (
                            <span className="rounded bg-yellow-600/60 px-1 py-0 text-[8px] font-bold text-white">禁言</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {u.role !== 'admin' && (
                            <>
                              <button
                                onClick={() => handleMuteUser(u.id, !u.muted)}
                                className={`rounded px-1.5 py-0.5 text-[10px] ${u.muted ? 'text-green-400 hover:bg-green-900/30' : 'text-yellow-400 hover:bg-yellow-900/30'}`}
                                title={u.muted ? '解除禁言' : '禁言'}
                              >
                                {u.muted ? '解禁' : '禁言'}
                              </button>
                              <button
                                onClick={() => handleAdminDeleteUser(u.id)}
                                className="rounded px-1.5 py-0.5 text-[10px] text-red-400 hover:bg-red-900/30"
                                title="删除用户"
                              >
                                删除
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      {/* 设备信息 */}
                      {u.device_ids && u.device_ids.length > 0 && (
                        <div className="mt-1.5 space-y-1">
                          {u.device_ids.map(did => (
                            <div key={did} className="flex items-center justify-between pl-7">
                              <span className="text-[10px] text-[#8b949e] truncate" title={did}>
                                设备: {did.substring(0, 12)}...
                              </span>
                              <button
                                onClick={() => handleMuteDevice(did, true)}
                                className="rounded px-1 py-0 text-[9px] text-yellow-400 hover:bg-yellow-900/30"
                                title="禁言此设备"
                              >
                                禁言设备
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* 设备管理 Tab */}
              {adminTab === 'devices' && (
                <div className="space-y-4">
                  {/* 禁言设备列表 */}
                  <div>
                    <h3 className="mb-2 text-xs font-medium text-[#8b949e] uppercase tracking-wider">已禁言设备</h3>
                    <div className="space-y-1">
                      {mutedDevices.map(md => (
                        <div key={md.id} className="flex items-center justify-between rounded bg-[#0d1117] px-2 py-1">
                          <code className="text-[10px] text-[#8b949e] truncate">{md.device_id}</code>
                          <button
                            onClick={() => handleMuteDevice(md.device_id, false)}
                            className="rounded px-1 py-0 text-[9px] text-green-400 hover:bg-green-900/30 flex-shrink-0"
                          >
                            解禁
                          </button>
                        </div>
                      ))}
                      {mutedDevices.length === 0 && <p className="text-[10px] text-[#8b949e]">暂无禁言设备</p>}
                    </div>
                  </div>

                  {/* 在线用户设备 */}
                  <div>
                    <h3 className="mb-2 text-xs font-medium text-[#8b949e] uppercase tracking-wider">在线用户设备</h3>
                    {adminUsers.filter(u => u.device_ids && u.device_ids.length > 0).map(u => (
                      <div key={u.id} className="rounded-lg bg-[#0d1117] px-3 py-2 mb-2">
                        <div className="text-xs text-[#e8a317] font-medium">{u.username}</div>
                        {u.device_ids?.map(did => (
                          <div key={did} className="mt-1 flex items-center justify-between">
                            <code className="text-[10px] text-[#8b949e] break-all">{did}</code>
                            <button
                              onClick={() => handleMuteDevice(did, true)}
                              className="ml-2 rounded px-1 py-0 text-[9px] text-yellow-400 hover:bg-yellow-900/30 flex-shrink-0"
                            >
                              禁言
                            </button>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 封禁管理 Tab */}
              {adminTab === 'bans' && (
                <div className="space-y-4">
                  {/* 封禁设备 */}
                  <div>
                    <h3 className="mb-2 text-xs font-medium text-[#8b949e] uppercase tracking-wider">封禁设备</h3>
                    <div className="flex gap-1.5 mb-2">
                      <input
                        type="text"
                        value={banDeviceInput}
                        onChange={e => setBanDeviceInput(e.target.value)}
                        placeholder="输入设备 ID"
                        className="flex-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-xs text-[#e6edf3] outline-none focus:border-[#e8a317]"
                      />
                      <button
                        onClick={handleBanDevice}
                        className="rounded bg-red-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-red-700"
                      >
                        封禁
                      </button>
                    </div>
                    <div className="space-y-1">
                      {bannedDevices.map(bd => (
                        <div key={bd.id} className="flex items-center justify-between rounded bg-[#0d1117] px-2 py-1">
                          <code className="text-[10px] text-[#8b949e] truncate">{bd.device_id}</code>
                          <button onClick={() => handleUnbanDevice(bd.device_id)} className="rounded px-1 py-0 text-[9px] text-green-400 hover:bg-green-900/30 flex-shrink-0">解封</button>
                        </div>
                      ))}
                      {bannedDevices.length === 0 && <p className="text-[10px] text-[#8b949e]">暂无封禁设备</p>}
                    </div>
                  </div>

                  {/* 封禁用户名 */}
                  <div>
                    <h3 className="mb-2 text-xs font-medium text-[#8b949e] uppercase tracking-wider">封禁用户名</h3>
                    <div className="flex gap-1.5 mb-2">
                      <input
                        type="text"
                        value={banUsernameInput}
                        onChange={e => setBanUsernameInput(e.target.value)}
                        placeholder="输入用户名"
                        className="flex-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-xs text-[#e6edf3] outline-none focus:border-[#e8a317]"
                      />
                      <button
                        onClick={handleBanUsername}
                        className="rounded bg-red-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-red-700"
                      >
                        封禁
                      </button>
                    </div>
                    <div className="space-y-1">
                      {bannedUsernames.map(bu => (
                        <div key={bu.id} className="flex items-center justify-between rounded bg-[#0d1117] px-2 py-1">
                          <span className="text-xs text-[#e6edf3]">{bu.username}</span>
                          <button onClick={() => handleUnbanUsername(bu.username)} className="rounded px-1 py-0 text-[9px] text-green-400 hover:bg-green-900/30 flex-shrink-0">解封</button>
                        </div>
                      ))}
                      {bannedUsernames.length === 0 && <p className="text-[10px] text-[#8b949e]">暂无封禁用户名</p>}
                    </div>
                  </div>
                </div>
              )}

              {/* IP 封禁 Tab */}
              {adminTab === 'ip' && (
                <div className="space-y-3">
                  <div>
                    <h3 className="mb-2 text-xs font-medium text-[#8b949e] uppercase tracking-wider">封禁 IP</h3>
                    <input
                      type="text"
                      value={banIpInput}
                      onChange={e => setBanIpInput(e.target.value)}
                      placeholder="IP 地址 (如 1.2.3.4)"
                      className="w-full rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-xs text-[#e6edf3] outline-none focus:border-[#e8a317] mb-1"
                    />
                    <input
                      type="text"
                      value={banIpReason}
                      onChange={e => setBanIpReason(e.target.value)}
                      placeholder="原因（可选）"
                      className="w-full rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-xs text-[#e6edf3] outline-none focus:border-[#e8a317] mb-1"
                    />
                    <button
                      onClick={handleBanIp}
                      className="w-full rounded bg-red-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-red-700"
                    >
                      封禁
                    </button>
                  </div>
                  <div className="space-y-1">
                    {bannedIps.map(bi => (
                      <div key={bi.id} className="rounded bg-[#0d1117] px-2 py-1.5">
                        <div className="flex items-center justify-between">
                          <code className="text-[11px] text-[#e8a317]">{bi.ip_address}</code>
                          <button onClick={() => handleUnbanIp(bi.ip_address)} className="rounded px-1 py-0 text-[9px] text-green-400 hover:bg-green-900/30 flex-shrink-0">解封</button>
                        </div>
                        {bi.reason && <div className="text-[9px] text-[#8b949e] mt-0.5">原因: {bi.reason}</div>}
                        <div className="text-[9px] text-[#8b949e]/70">由 {bi.banned_by || '未知'} · {new Date(bi.created_at).toLocaleString('zh-CN')}</div>
                      </div>
                    ))}
                    {bannedIps.length === 0 && <p className="text-[10px] text-[#8b949e]">暂无封禁 IP</p>}
                  </div>
                </div>
              )}

              {/* 在线用户 Tab */}
              {adminTab === 'online' && (
                <div className="space-y-3">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={kickUserInput}
                      onChange={e => setKickUserInput(e.target.value)}
                      placeholder="用户名"
                      className="flex-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-xs text-[#e6edf3] outline-none focus:border-[#e8a317]"
                    />
                    <button
                      onClick={handleKickUser}
                      className="rounded bg-red-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-red-700"
                    >
                      强制下线
                    </button>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-xs font-medium text-[#8b949e] uppercase tracking-wider">在线用户</h3>
                      <button onClick={loadOnlineClients} className="text-[10px] text-[#e8a317] hover:underline">刷新</button>
                    </div>
                    <div className="space-y-1">
                      {onlineClients.map((oc, i) => (
                        <div key={`${oc.userId}-${i}`} className="rounded bg-[#0d1117] px-2 py-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-[#e8a317] font-medium">{oc.username}</span>
                            <span className="text-[9px] text-[#8b949e]">{oc.connectionCount} 连接</span>
                          </div>
                          <div className="mt-1 space-y-0.5 text-[9px] text-[#8b949e]">
                            <div>设备: {oc.deviceId ? `${oc.deviceId.substring(0, 16)}...` : '无'}</div>
                            <div>硬件: {oc.hardwareId || '无'}</div>
                            <div>上线: {new Date(oc.connectedAt).toLocaleTimeString('zh-CN')}</div>
                          </div>
                          {oc.username !== username && (
                            <button
                              onClick={() => { setKickUserInput(oc.username); }}
                              className="mt-1 rounded px-1 py-0 text-[9px] text-red-400 hover:bg-red-900/30"
                            >
                              填入踢出框
                            </button>
                          )}
                        </div>
                      ))}
                      {onlineClients.length === 0 && <p className="text-[10px] text-[#8b949e]">暂无在线用户</p>}
                    </div>
                  </div>
                </div>
              )}

              {/* 统计 Tab */}
              {adminTab === 'stats' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-medium text-[#8b949e] uppercase tracking-wider">数据统计</h3>
                    <button onClick={loadStats} className="text-[10px] text-[#e8a317] hover:underline">刷新</button>
                  </div>
                  {stats ? (
                    <>
                      <div>
                        <div className="text-[10px] text-[#8b949e] uppercase mb-1">总量</div>
                        <div className="rounded bg-[#0d1117] p-2 space-y-1 text-xs">
                          <div className="flex justify-between"><span className="text-[#8b949e]">总用户</span><span className="text-[#e6edf3] font-medium">{stats.totals.users}</span></div>
                          <div className="flex justify-between"><span className="text-[#8b949e]">总消息</span><span className="text-[#e6edf3] font-medium">{stats.totals.messages}</span></div>
                          <div className="flex justify-between"><span className="text-[#8b949e]">在线</span><span className="text-green-400 font-medium">{stats.totals.online}</span></div>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#8b949e] uppercase mb-1">今日</div>
                        <div className="rounded bg-[#0d1117] p-2 space-y-1 text-xs">
                          <div className="flex justify-between"><span className="text-[#8b949e]">新增用户</span><span className="text-[#e6edf3]">{stats.today.newUsers}</span></div>
                          <div className="flex justify-between"><span className="text-[#8b949e]">消息</span><span className="text-[#e6edf3]">{stats.today.messages}</span></div>
                          <div className="flex justify-between"><span className="text-[#8b949e]">活跃用户</span><span className="text-[#e6edf3]">{stats.today.activeUsers}</span></div>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#8b949e] uppercase mb-1">封禁状态</div>
                        <div className="rounded bg-[#0d1117] p-2 space-y-1 text-xs">
                          <div className="flex justify-between"><span className="text-[#8b949e]">IP</span><span className="text-red-400">{stats.bans.ips}</span></div>
                          <div className="flex justify-between"><span className="text-[#8b949e]">设备</span><span className="text-red-400">{stats.bans.devices}</span></div>
                          <div className="flex justify-between"><span className="text-[#8b949e]">用户名</span><span className="text-red-400">{stats.bans.usernames}</span></div>
                          <div className="flex justify-between"><span className="text-[#8b949e]">禁言中</span><span className="text-yellow-400">{stats.bans.mutedUsers}</span></div>
                        </div>
                      </div>
                      <div className="text-[9px] text-[#8b949e]/60 text-center">
                        生成于 {new Date(stats.generatedAt).toLocaleTimeString('zh-CN')}
                      </div>
                    </>
                  ) : (
                    <p className="text-[10px] text-[#8b949e]">加载中...</p>
                  )}
                </div>
              )}

              {/* 审计日志 Tab */}
              {adminTab === 'audit' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-medium text-[#8b949e] uppercase tracking-wider">操作日志</h3>
                    <button onClick={loadAuditLogs} className="text-[10px] text-[#e8a317] hover:underline">刷新</button>
                  </div>
                  <div className="space-y-1 max-h-[60vh] overflow-y-auto">
                    {auditLogs.map(log => (
                      <div key={log.id} className="rounded bg-[#0d1117] px-2 py-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-medium text-[#e8a317]">{log.admin_username}</span>
                          <span className="text-[9px] text-[#8b949e]">{new Date(log.created_at).toLocaleString('zh-CN')}</span>
                        </div>
                        <div className="text-[10px] text-[#e6edf3] mt-0.5">
                          <span className="inline-block rounded bg-[#21262d] px-1 py-0 mr-1 text-[#e8a317]">{log.action}</span>
                          {log.target_type && <span className="text-[#8b949e]">{log.target_type}: </span>}
                          <span className="text-[#e6edf3]">{log.target_value}</span>
                        </div>
                        {log.detail && <div className="text-[9px] text-[#8b949e] mt-0.5">{log.detail}</div>}
                        {log.ip_address && <div className="text-[9px] text-[#8b949e]/70 mt-0.5">IP: {log.ip_address}</div>}
                      </div>
                    ))}
                    {auditLogs.length === 0 && <p className="text-[10px] text-[#8b949e]">暂无操作日志</p>}
                  </div>
                </div>
              )}

              {/* 公告 Tab */}
              {adminTab === 'announce' && (
                <div className="space-y-3">
                  <h3 className="text-xs font-medium text-[#8b949e] uppercase tracking-wider">广播系统公告</h3>
                  <textarea
                    value={announceText}
                    onChange={e => setAnnounceText(e.target.value)}
                    placeholder="输入公告内容（所有在线用户会立即收到）"
                    rows={5}
                    maxLength={500}
                    className="w-full rounded border border-[#30363d] bg-[#0d1117] px-2 py-1.5 text-xs text-[#e6edf3] outline-none focus:border-[#e8a317] resize-none"
                  />
                  <div className="text-[9px] text-[#8b949e] text-right">{announceText.length}/500</div>
                  <button
                    onClick={handleAnnounce}
                    disabled={!announceText.trim()}
                    className="w-full rounded bg-[#e8a317] px-2 py-1.5 text-xs font-semibold text-[#0d1117] hover:bg-[#f0b830] disabled:opacity-40"
                  >
                    发送公告
                  </button>
                  <div className="mt-2 rounded bg-red-900/20 border border-red-800/40 p-2">
                    <p className="text-[10px] text-red-400">
                      ⚠ 公告会立即以系统消息形式推送给所有在线用户，请谨慎使用。
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
