import { NextRequest, NextResponse } from 'next/server';
import { readFile, stat } from 'fs/promises';
import { join } from 'path';
import { verifySession } from '@/lib/auth';
import { getFilesDir, getFileMetadata, guessMimeType } from '@/lib/file-storage';

/** GET /api/chat/files/[id] — 下载/查看文件
 *  必须登录才能访问（防止未授权用户扫描文件 ID）
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await verifySession(request);
    if (!session) {
      return NextResponse.json({ error: '未登录' }, { status: 401 });
    }

    const { id } = await params;
    if (!id || !/^[a-f0-9-]{36}$/i.test(id)) {
      return NextResponse.json({ error: '无效的文件 ID' }, { status: 400 });
    }

    const meta = getFileMetadata(id);
    if (!meta) {
      return NextResponse.json({ error: '文件不存在' }, { status: 404 });
    }

    const filesDir = getFilesDir();
    const fullPath = join(filesDir, meta.stored_name);

    // 安全检查：确保文件路径在 filesDir 内
    const normalizedPath = await import('path').then(p => p.resolve(fullPath));
    const normalizedDir = await import('path').then(p => p.resolve(filesDir));
    if (!normalizedPath.startsWith(normalizedDir)) {
      return NextResponse.json({ error: '非法路径' }, { status: 400 });
    }

    let fileStat;
    try {
      fileStat = await stat(fullPath);
    } catch {
      return NextResponse.json({ error: '文件不存在于磁盘' }, { status: 404 });
    }

    const buffer = await readFile(fullPath);
    const mimeType = meta.mime_type || guessMimeType(meta.ext);

    const response = new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(fileStat.size),
        'Content-Disposition': `inline; filename="${encodeURIComponent(meta.original_name)}"`,
        'Cache-Control': 'private, max-age=3600',
      },
    });

    return response;
  } catch (err) {
    console.error('文件读取失败:', err);
    return NextResponse.json({ error: '文件读取失败' }, { status: 500 });
  }
}
