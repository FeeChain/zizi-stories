package app.zizistories;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.HashMap;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * API keys never reach the web layer. Each key is bound to the origin it was entered for and is
 * encrypted with an AES key that lives in the Android Keystore (not extractable, not backed up).
 *
 * Policy: the family build saves keys. The public build is expected to add "use once" and
 * "this session only"; {@link #POLICY_SESSION} keeps that slot (memory-only storage) ready.
 */
final class KeyVault {
    static final String POLICY_SAVED = "saved";
    static final String POLICY_SESSION = "session"; // Reserved for the public build.
    private static final String ALIAS = "zizi-api-keys";
    private final SharedPreferences prefs;
    private final HashMap<String, String[]> memory = new HashMap<>();

    KeyVault(Context context) {
        prefs = context.getSharedPreferences("vault", Context.MODE_PRIVATE);
    }

    static boolean validSlot(String slot) {
        return "text".equals(slot) || "image".equals(slot);
    }

    private SecretKey secret() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return generator.generateKey();
    }

    synchronized void save(String slot, String origin, String key, String policy) throws Exception {
        delete(slot);
        if (POLICY_SESSION.equals(policy)) {
            memory.put(slot, new String[]{origin, key});
            return;
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, secret());
        byte[] sealed = cipher.doFinal(key.getBytes(StandardCharsets.UTF_8));
        boolean ok = prefs.edit()
                .putString(slot + ".origin", origin)
                .putString(slot + ".iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .putString(slot + ".data", Base64.encodeToString(sealed, Base64.NO_WRAP))
                .commit();
        if (!ok) throw new Exception("手机未能保存 Key。");
    }

    synchronized String origin(String slot) {
        String[] held = memory.get(slot);
        if (held != null) return held[0];
        return prefs.getString(slot + ".origin", null);
    }

    synchronized String key(String slot) throws Exception {
        String[] held = memory.get(slot);
        if (held != null) return held[1];
        String iv = prefs.getString(slot + ".iv", null), data = prefs.getString(slot + ".data", null);
        if (iv == null || data == null) return null;
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, secret(), new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(data, Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    synchronized void delete(String slot) {
        memory.remove(slot);
        prefs.edit().remove(slot + ".origin").remove(slot + ".iv").remove(slot + ".data").commit();
    }
}
