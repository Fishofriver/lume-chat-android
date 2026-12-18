package com.lume.chat;

import android.system.Os;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.HashMap;
import java.util.Map;

/**
 * Extracts the minimal Ubuntu rootfs tar.gz shipped inside the runtime plugin.
 * It handles ustar, GNU long names and PAX headers, plus the permissions and
 * symlinks the rootfs needs. Ownership is intentionally ignored: files belong
 * to the app uid and PRoot's -0 emulation makes them appear as root inside.
 */
final class LumeTarGz {
    interface Progress {
        void onEntry(int count, long bytes) throws IOException;
    }

    private static final long MAX_EXTRACTED_BYTES = 2L * 1024L * 1024L * 1024L;

    private LumeTarGz() {}

    static void extract(File archive, File destination, Progress progress) throws IOException {
        File dest = destination.getCanonicalFile();
        if (!dest.isDirectory() && !dest.mkdirs()) {
            throw new IOException("无法创建解压目录");
        }
        String destPrefix = dest.getPath() + File.separator;
        long totalBytes = 0;
        int entries = 0;
        Map<String, String> pax = new HashMap<>();
        String pendingName = null;
        String pendingLink = null;

        try (InputStream raw = new BufferedInputStream(new FileInputStream(archive), 128 * 1024);
             InputStream in = new BufferedInputStream(new java.util.zip.GZIPInputStream(raw, 128 * 1024), 128 * 1024)) {
            byte[] header = new byte[512];
            while (readBlock(in, header)) {
                if (isZero(header)) break;
                verifyChecksum(header);
                String name = cString(header, 0, 100);
                String prefix = cString(header, 345, 155);
                if (!prefix.isEmpty()) name = prefix + "/" + name;
                char type = (char) (header[156] & 0xff);
                String linkName = cString(header, 157, 100);
                long size = parseNumber(header, 124, 12);

                if (type == 'x' || type == 'g') {
                    String data = readDataString(in, size);
                    Map<String, String> parsed = parsePax(data);
                    if (type == 'x') {
                        if (parsed.containsKey("path")) pendingName = parsed.get("path");
                        if (parsed.containsKey("linkpath")) pendingLink = parsed.get("linkpath");
                        if (parsed.containsKey("size")) size = Long.parseLong(parsed.get("size"));
                    }
                    skipPadding(in, size);
                    continue;
                }
                if (type == 'L') {
                    pendingName = readDataString(in, size).trim();
                    skipPadding(in, size);
                    continue;
                }
                if (type == 'K') {
                    pendingLink = readDataString(in, size).trim();
                    skipPadding(in, size);
                    continue;
                }
                if (pendingName != null) {
                    name = pendingName;
                    pendingName = null;
                }
                if (pendingLink != null) {
                    linkName = pendingLink;
                    pendingLink = null;
                }
                if (pax.containsKey("path")) name = pax.get("path");
                if (pax.containsKey("linkpath")) linkName = pax.get("linkpath");
                if (pax.containsKey("size")) size = Long.parseLong(pax.get("size"));
                pax.clear();

                String rel = sanitize(name);
                if (rel.isEmpty()) {
                    skipData(in, size);
                    continue;
                }
                File target = new File(dest, rel);
                if (!target.getCanonicalPath().startsWith(destPrefix) && !target.getCanonicalPath().equals(dest.getPath())) {
                    throw new IOException("插件包含越界路径");
                }

                if (type == '5') {
                    ensureParents(dest, rel);
                    if (!target.isDirectory() && !target.mkdirs()) throw new IOException("无法创建目录");
                    try {
                        Os.chmod(target.getPath(), 0755);
                    } catch (Exception ignored) {
                    }
                    skipData(in, size);
                } else if (type == '0' || type == '\0' || type == '7') {
                    totalBytes += size;
                    if (totalBytes > MAX_EXTRACTED_BYTES) throw new IOException("插件解压后体积超出限制");
                    ensureParents(dest, rel);
                    if (Files.isSymbolicLink(target.toPath()) || (target.exists() && !target.isFile())) {
                        throw new IOException("插件路径类型冲突");
                    }
                    if (!target.getParentFile().isDirectory() && !target.getParentFile().mkdirs()) {
                        throw new IOException("无法创建父目录");
                    }
                    try (OutputStream out = new FileOutputStream(target)) {
                        copyLimited(in, out, size, null);
                    }
                    long mode = parseOctal(header, 100, 8);
                    if (mode == 0) mode = 0644;
                    try {
                        Os.chmod(target.getPath(), (int) (mode & 0777));
                    } catch (Exception ignored) {
                    }
                    skipPadding(in, size);
                } else if (type == '2') {
                    ensureParents(dest, rel);
                    if (target.exists() || Files.isSymbolicLink(target.toPath())) deleteRecursive(target);
                    if (linkName.isEmpty()) throw new IOException("符号链接缺少目标");
                    try {
                        Os.symlink(linkName, target.getPath());
                    } catch (Exception error) {
                        throw new IOException("无法创建符号链接：" + rel);
                    }
                    skipData(in, size);
                } else if (type == '1') {
                    String linkRel = sanitize(linkName);
                    File linkTarget = new File(dest, linkRel);
                    ensureParents(dest, rel);
                    if (linkTarget.isFile() && !Files.isSymbolicLink(linkTarget.toPath())) {
                        if (target.exists() || Files.isSymbolicLink(target.toPath())) deleteRecursive(target);
                        try {
                            Os.link(linkTarget.getPath(), target.getPath());
                        } catch (Exception error) {
                            copyFile(linkTarget, target);
                        }
                    }
                    skipData(in, size);
                } else {
                    skipData(in, size);
                }
                entries += 1;
                if (progress != null && entries % 50 == 0) {
                    progress.onEntry(entries, totalBytes);
                }
            }
        }
        if (progress != null) progress.onEntry(entries, totalBytes);
    }

    private static void ensureParents(File dest, String rel) throws IOException {
        String[] parts = rel.split("/");
        File current = dest;
        for (int i = 0; i < parts.length - 1; i++) {
            current = new File(current, parts[i]);
            if (Files.isSymbolicLink(current.toPath())) {
                throw new IOException("插件路径穿越符号链接");
            }
            if (current.exists() && !current.isDirectory()) {
                throw new IOException("插件路径类型冲突");
            }
            if (!current.isDirectory() && !current.mkdirs()) {
                throw new IOException("无法创建目录");
            }
        }
    }

    private static String sanitize(String raw) throws IOException {
        String path = raw == null ? "" : raw.replace('\\', '/');
        while (path.startsWith("./")) path = path.substring(2);
        while (path.startsWith("/")) path = path.substring(1);
        if (path.isEmpty() || ".".equals(path)) return "";
        StringBuilder out = new StringBuilder();
        for (String segment : path.split("/")) {
            if (segment.isEmpty() || ".".equals(segment)) continue;
            if ("..".equals(segment)) throw new IOException("插件包含越界路径");
            if (out.length() > 0) out.append('/');
            out.append(segment);
        }
        return out.toString();
    }

    private static boolean readBlock(InputStream in, byte[] block) throws IOException {
        int offset = 0;
        while (offset < block.length) {
            int read = in.read(block, offset, block.length - offset);
            if (read < 0) {
                if (offset == 0) return false;
                throw new EOFException("tar 头不完整");
            }
            offset += read;
        }
        return true;
    }

    private static boolean isZero(byte[] block) {
        for (byte value : block) if (value != 0) return false;
        return true;
    }

    private static void verifyChecksum(byte[] header) throws IOException {
        long recorded = parseOctal(header, 148, 8);
        long sum = 0;
        for (int i = 0; i < 512; i++) {
            if (i >= 148 && i < 156) sum += ' ';
            else sum += header[i] & 0xff;
        }
        if (recorded != 0 && recorded != sum) throw new IOException("tar 校验和错误");
    }

    private static void skipData(InputStream in, long size) throws IOException {
        long remaining = size;
        byte[] buffer = new byte[64 * 1024];
        while (remaining > 0) {
            int read = in.read(buffer, 0, (int) Math.min(buffer.length, remaining));
            if (read < 0) throw new EOFException("tar 数据不完整");
            remaining -= read;
        }
        skipPadding(in, size);
    }

    private static void skipPadding(InputStream in, long size) throws IOException {
        long padding = (512 - (size % 512)) % 512;
        byte[] buffer = new byte[(int) padding];
        int offset = 0;
        while (offset < padding) {
            int read = in.read(buffer, offset, (int) padding - offset);
            if (read < 0) throw new EOFException("tar 填充不完整");
            offset += read;
        }
    }

    private static String readDataString(InputStream in, long size) throws IOException {
        if (size <= 0 || size > 1024 * 1024) return "";
        byte[] data = new byte[(int) size];
        int offset = 0;
        while (offset < data.length) {
            int read = in.read(data, offset, data.length - offset);
            if (read < 0) throw new EOFException("tar 扩展头不完整");
            offset += read;
        }
        return new String(data, StandardCharsets.UTF_8);
    }

    private static Map<String, String> parsePax(String data) {
        Map<String, String> result = new HashMap<>();
        int index = 0;
        while (index < data.length()) {
            int space = data.indexOf(' ', index);
            if (space < 0) break;
            int length;
            try {
                length = Integer.parseInt(data.substring(index, space));
            } catch (NumberFormatException error) {
                break;
            }
            if (length <= 0 || index + length > data.length()) break;
            String record = data.substring(space + 1, index + length);
            if (record.endsWith("\n")) record = record.substring(0, record.length() - 1);
            int equals = record.indexOf('=');
            if (equals > 0) result.put(record.substring(0, equals), record.substring(equals + 1));
            index += length;
        }
        return result;
    }

    private static String cString(byte[] data, int offset, int length) {
        int end = offset;
        int max = offset + length;
        while (end < max && data[end] != 0) end++;
        return new String(data, offset, end - offset, StandardCharsets.UTF_8);
    }

    private static long parseNumber(byte[] data, int offset, int length) throws IOException {
        int first = data[offset] & 0xff;
        if ((first & 0x80) != 0) {
            long value = 0;
            for (int i = 1; i < length; i++) value = (value << 8) | (data[offset + i] & 0xff);
            return value;
        }
        return parseOctal(data, offset, length);
    }

    private static long parseOctal(byte[] data, int offset, int length) {
        long value = 0;
        for (int i = offset; i < offset + length; i++) {
            int c = data[i] & 0xff;
            if (c == 0 || c == ' ') continue;
            if (c < '0' || c > '7') return 0;
            value = (value << 3) | (c - '0');
        }
        return value;
    }

    private static void copyLimited(InputStream in, OutputStream out, long size, byte[] ignored) throws IOException {
        long remaining = size;
        byte[] buffer = new byte[64 * 1024];
        while (remaining > 0) {
            int read = in.read(buffer, 0, (int) Math.min(buffer.length, remaining));
            if (read < 0) throw new EOFException("tar 文件数据不完整");
            out.write(buffer, 0, read);
            remaining -= read;
        }
    }

    static void deleteRecursive(File file) {
        if (file == null || !file.exists()) {
            if (file != null && Files.isSymbolicLink(file.toPath())) {
                try { Files.deleteIfExists(file.toPath()); } catch (Exception ignored) {}
            }
            return;
        }
        if (file.isDirectory() && !Files.isSymbolicLink(file.toPath())) {
            File[] children = file.listFiles();
            if (children != null) for (File child : children) deleteRecursive(child);
        }
        try { Files.deleteIfExists(file.toPath()); } catch (Exception ignored) {}
    }

    private static void copyFile(File source, File target) throws IOException {
        try (InputStream in = new FileInputStream(source); OutputStream out = new FileOutputStream(target)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) >= 0) out.write(buffer, 0, read);
        }
    }
}
