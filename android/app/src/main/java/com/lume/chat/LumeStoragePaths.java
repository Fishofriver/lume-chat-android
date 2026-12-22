package com.lume.chat;

import java.io.File;
import java.io.IOException;

final class LumeStoragePaths {
    private LumeStoragePaths() {}

    static File directory(File parent, String name) {
        File dir = new File(parent, name);
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    static File child(File dir, String id) {
        try {
            File file = new File(dir, id);
            String prefix = dir.getCanonicalPath() + File.separator;
            return file.getCanonicalPath().startsWith(prefix) ? file : null;
        } catch (IOException e) {
            return null;
        }
    }
}
