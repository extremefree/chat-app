import { NextRequest, NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import { verifyPageSession, isUserMuted, getSessionDeviceId, isDeviceMuted } from '@/lib/auth';
import {
  MAX_FILE_SIZE,
  isAllowedExtension,
  getFilesDir,
  guessMimeType,
  generateSafeFileName,
  recordFileUpload,
} from '@/lib/file-storage';

/** POST /api/chat/upload — 上传文件，返回元数据
 *  multipart/form-data: field "file" = File
 */
export async function POST(request: NextRequest) {
  try {
    const session = await verifyPageSession(request);
    if (!session) {
      return NextResponse.json({ error: '未登录或页面已失效' }, { status: 401 });
    }

    // 禁言用户不能上传
    if (await isUserMuted(session.user.id)) {
      return NextResponse.json({ error: '你已被禁言' }, { status: 403 });
    }
    const deviceId = await getSessionDeviceId(session.token);
    if (deviceId && await isDeviceMuted(deviceId)) {
      return NextResponse.json({ error: '你的设备已被禁言' }, { status: 403 });
    }

    const formData = await request.formData();
    const file = formData.get('file');
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: '缺少文件' }, { status: 400 });
    }

    // 大小检查
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: `文件过大，最大支持 ${MAX_FILE_SIZE / 1024 / 1024}MB` },
        { status: 413 },
      );
    }
    if (file.size === 0) {
      return NextResponse.json({ error: '文件为空' }, { status: 400 });
    }

    // 扩展名白名单
    const originalName = file.name || 'unnamed';
    const ext = originalName.includes('.') ? originalName.split('.').pop() || '' : '';
    if (!ext || !isAllowedExtension(ext)) {
      return NextResponse.json(
        { error: `不支持的文件类型: .${ext || '未知'}` },
        { status: 400 },
      );
    }

    // 生成安全文件名
    const { id, storedName } = generateSafeFileName(originalName);
    // 优先用浏览器提供的 mime type，否则按扩展名推断
    const mimeType = file.type && file.type !== 'application/octet-stream'
      ? file.type
      : guessMimeType(ext);

    // 确保目录存在并写入
    const filesDir = getFilesDir();
    await mkdir(filesDir, { recursive: true });
    const buffer = Buffer.from(await file.arrayBuffer());
    const { join } = await import('path');
    const fullPath = join(filesDir, storedName);
    await writeFile(fullPath, buffer);

    // 记录到数据库
    recordFileUpload({
      id,
      storedName,
      originalName,
      size: file.size,
      mimeType,
      ext,
      uploadedBy: session.user.username,
      userId: session.user.id,
    });

    // 返回可访问的 URL（前端会用这个 URL 展示/下载）
    const url = `/api/chat/files/${id}`;

    return NextResponse.json({
      success: true,
      file: {
        id,
        url,
        fileName: originalName,
        size: file.size,
        mimeType,
        ext,
      },
    });
  } catch (err) {
    console.error('文件上传失败:', err);
    return NextResponse.json({ error: '文件上传失败' }, { status: 500 });
  }
}
