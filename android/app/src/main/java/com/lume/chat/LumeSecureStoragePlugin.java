package com.lume.chat;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Stores provider API keys encrypted with an Android Keystore AES-GCM key.
 * Only ciphertext + IV are written to private SharedPreferences.
 */
@CapacitorPlugin(name = "LumeSecureStorage")
public class LumeSecureStoragePlugin extends Plugin {

    private static final String TAG = "LumeSecureStorage";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String ALIAS = "lume_provider_keys";
    private static final String PREFS = "lume_secure_storage";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private synchronized SecretKey getOrCreateKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance(KEYSTORE);
        keyStore.load(null);
        if (!keyStore.containsAlias(ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
            generator.init(new KeyGenParameterSpec.Builder(
                    ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setRandomizedEncryptionRequired(true)
                    .build());
            return generator.generateKey();
        }
        SecretKey key = (SecretKey) keyStore.getKey(ALIAS, null);
        if (key == null) throw new IllegalStateException("Keystore key missing");
        return key;
    }

    private String encrypt(String value) throws Exception {
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
        byte[] iv = cipher.getIV();
        byte[] ciphertext = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(iv, Base64.NO_WRAP)
                + ":" + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
    }

    private String decrypt(String stored) throws Exception {
        int separator = stored.indexOf(':');
        if (separator <= 0) throw new IllegalArgumentException("Malformed ciphertext");
        byte[] iv = Base64.decode(stored.substring(0, separator), Base64.NO_WRAP);
        byte[] ciphertext = Base64.decode(stored.substring(separator + 1), Base64.NO_WRAP);
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
        return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void setValue(PluginCall call) {
        String key = call.getString("key");
        if (key == null || key.isEmpty()) {
            call.reject("Missing key");
            return;
        }
        String value = call.getString("value", "");
        if (value == null) value = "";
        try {
            String encrypted = encrypt(value);
            prefs().edit().putString(key, encrypted).apply();
            call.resolve();
        } catch (Exception e) {
            Log.w(TAG, "setValue failed: " + e.getClass().getSimpleName() + ": " + e.getMessage());
            call.reject("无法写入本机安全存储");
        }
    }

    @PluginMethod
    public void getValue(PluginCall call) {
        String key = call.getString("key");
        if (key == null || key.isEmpty()) {
            call.reject("Missing key");
            return;
        }
        String stored = prefs().getString(key, null);
        JSObject ret = new JSObject();
        if (stored == null) {
            ret.put("value", "");
            call.resolve(ret);
            return;
        }
        try {
            ret.put("value", decrypt(stored));
            call.resolve(ret);
        } catch (Exception e) {
            // A restored backup or invalidated keystore entry cannot be
            // decrypted anymore; drop the unreadable entry and report empty.
            Log.w(TAG, "getValue failed, dropping entry: " + e.getClass().getSimpleName());
            prefs().edit().remove(key).apply();
            ret.put("value", "");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void removeValue(PluginCall call) {
        String key = call.getString("key");
        if (key == null || key.isEmpty()) {
            call.reject("Missing key");
            return;
        }
        prefs().edit().remove(key).apply();
        call.resolve();
    }
}
