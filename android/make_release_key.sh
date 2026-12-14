#!/usr/bin/env bash
# Create the release signing key and hand it to GitHub Actions. Run it once, in your own terminal:
#
#   JAVA_HOME=/path/to/jdk bash android/make_release_key.sh [owner/repo]
#
# On a Mac the password is a random one that goes straight into the login Keychain (item
# "zizi-stories release key"): nobody has to type, remember or see it. Elsewhere you type it.
# The key goes to signing/release.jks (ignored by git), its certificate fingerprint to
# android/release-cert.sha256 (commit that file), and the key and the password to the
# repository's Actions secrets.
set -euo pipefail
cd "$(dirname "$0")/.."
repo="${1:-FeeChain/zizi-stories}"
key=signing/release.jks
keytool="${JAVA_HOME:+$JAVA_HOME/bin/}keytool"

if [ -e "$key" ]; then echo "$key 已经存在，不会覆盖。"; exit 1; fi
command -v "$keytool" > /dev/null || { echo "找不到 keytool：先把 JAVA_HOME 设成 JDK 的目录。"; exit 1; }
command -v gh > /dev/null || { echo "找不到 gh（GitHub 命令行）。"; exit 1; }

service="zizi-stories release key"
if command -v security > /dev/null; then
  # ZIZI_KEYCHAIN only exists for testing with a throwaway keychain; normally the login keychain is used.
  if security find-generic-password -s "$service" ${ZIZI_KEYCHAIN:+"$ZIZI_KEYCHAIN"} > /dev/null 2>&1; then
    echo "钥匙串里已经有「$service」，不会覆盖。"; exit 1
  fi
  # Finite pipeline on purpose: reading /dev/urandom until `head` quits would end in SIGPIPE under pipefail.
  pass=$(head -c 64 /dev/urandom | base64 | LC_ALL=C tr -dc 'A-Za-z0-9' | cut -c1-32)
  if [ "${#pass}" -ne 32 ]; then echo "没能生成随机密码。"; exit 1; fi
  security add-generic-password -a zizi -s "$service" -l "$service" -w "$pass" ${ZIZI_KEYCHAIN:+"$ZIZI_KEYCHAIN"}
  where="Mac 的钥匙串（「钥匙串访问」里搜 zizi-stories）"
else
  read -rsp "给新钥匙设一个密码（至少 12 位，输入时不显示）：" pass; echo
  if [ "${#pass}" -lt 12 ]; then echo "密码太短，至少 12 位。"; exit 1; fi
  read -rsp "再输一次：" again; echo
  if [ "$pass" != "$again" ]; then echo "两次输入不一样。"; exit 1; fi
  where="你刚才输入的密码"
fi
export ZIZI_KEYSTORE_PASSWORD="$pass"
unset pass again

mkdir -p signing
umask 077
"$keytool" -genkeypair -keystore "$key" -storetype PKCS12 -storepass:env ZIZI_KEYSTORE_PASSWORD \
  -keypass:env ZIZI_KEYSTORE_PASSWORD -alias zizi -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Zizi Stories" > /dev/null 2>&1
fingerprint=$("$keytool" -list -v -keystore "$key" -storepass:env ZIZI_KEYSTORE_PASSWORD -alias zizi \
  | sed -n 's/^[[:space:]]*SHA256: //p' | head -1 | tr -d ':' | tr 'A-F' 'a-f')
if [ "${#fingerprint}" -ne 64 ]; then echo "没读到证书指纹，什么也没上传。"; exit 1; fi
echo "$fingerprint" > android/release-cert.sha256

if ! { base64 < "$key" | gh secret set ZIZI_KEYSTORE_BASE64 --repo "$repo" &&
       printf '%s' "$ZIZI_KEYSTORE_PASSWORD" | gh secret set ZIZI_KEYSTORE_PASSWORD --repo "$repo"; }; then
  echo "钥匙和密码已经存好，但交给 GitHub 失败了。网络好了以后运行这两条重试："
  echo "  base64 < $key | gh secret set ZIZI_KEYSTORE_BASE64 --repo $repo"
  if command -v security > /dev/null; then
    echo "  security find-generic-password -s \"$service\" -w | tr -d '\\n' | gh secret set ZIZI_KEYSTORE_PASSWORD --repo $repo"
  else
    echo "  gh secret set ZIZI_KEYSTORE_PASSWORD --repo $repo   # 按提示输入密码"
  fi
  exit 1
fi
unset ZIZI_KEYSTORE_PASSWORD

echo
echo "好了。新钥匙在 $key，密码在$where，证书指纹写进了 android/release-cert.sha256。"
echo "钥匙和密码也已经交给 GitHub。GitHub 上的只能用、不能取回，所以请把 $key 另外拷一份（U 盘或网盘），"
echo "密码随这台 Mac 的钥匙串和 Time Machine 备份保存；想更保险，可以在「钥匙串访问」里把它抄进你的密码管理器。"
