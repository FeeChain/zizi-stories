#!/usr/bin/env python3
"""Build the Android app with JDK 17+ and Android SDK platform/build-tools 35. No Gradle.

  JAVA_HOME=... ANDROID_SDK_ROOT=... python3 android/build.py           # normal build
  JAVA_HOME=... ANDROID_SDK_ROOT=... python3 android/build.py --debug   # debuggable, may call a mock AI on the dev computer
  ... python3 android/build.py --edition gz [--debug]                   # the Guangzhou app (Qwen) instead of Hong Kong

Two apps come from the same code. Each has its own app id and name, so they install side by side and an
update of one never replaces the other. Both are signed with the same key.
"""
from pathlib import Path
import hashlib, json, os, re, shutil, subprocess, sys, zipfile

project = Path(__file__).resolve().parent
root = project.parent
EDITIONS = {
    'hk': {'package': 'app.zizistories', 'name': '字字故事', 'file': 'zizi-stories'},
    'gz': {'package': 'app.zizistories.guangzhou', 'name': '字字故事·广州', 'file': 'zizi-stories-guangzhou'},
}
args = sys.argv[1:]
debug = '--debug' in args
edition_id = args[args.index('--edition') + 1] if '--edition' in args and args.index('--edition') + 1 < len(args) else 'hk'
if edition_id not in EDITIONS:
    raise SystemExit('--edition is hk or gz.')
edition = EDITIONS[edition_id]
build = root / 'build' / ('android' + ('-debug' if debug else '') + ('' if edition_id == 'hk' else '-' + edition_id))
env = os.environ.copy()


def required_path(value, name):
    path = Path(value).expanduser() if value else None
    if path is None or not path.exists():
        raise SystemExit('Set %s to an installed tool path (see DEVELOPMENT.md).' % name)
    return path.resolve()


sdk = required_path(env.get('ANDROID_SDK_ROOT') or env.get('ANDROID_HOME'), 'ANDROID_SDK_ROOT')
jdk = required_path(env.get('JAVA_HOME'), 'JAVA_HOME')
android = required_path(env.get('ANDROID_JAR', str(sdk / 'platforms/android-35/android.jar')), 'ANDROID_JAR')
versions = sorted((sdk / 'build-tools').glob('*'), key=lambda p: tuple(int(n) for n in re.findall(r'\d+', p.name)))
bt = required_path(env.get('ANDROID_BUILD_TOOLS', str(versions[-1]) if versions else ''), 'ANDROID_BUILD_TOOLS')
env['JAVA_HOME'] = str(jdk)
env['PATH'] = str(jdk / 'bin') + os.pathsep + env.get('PATH', '')

if build.exists():
    shutil.rmtree(build)
build.mkdir(parents=True)
shutil.copytree(root / 'app/www', build / 'assets/www')
# The page learns which app it is from js/edition.js (app/www keeps the Hong Kong one for the browser).
(build / 'assets/www/js/edition.js').write_text(
    "'use strict';\nconst ZEdition = %s;\n" % json.dumps({'id': edition_id, 'name': edition['name']}, ensure_ascii=False), encoding='utf-8')
shutil.copytree(project / 'res', build / 'res')
manifest = (project / 'AndroidManifest.xml').read_text(encoding='utf-8')
if debug:
    # Lets the debug build reach dev/mock_ai.py at http://10.0.2.2 from the emulator.
    manifest = manifest.replace('android:usesCleartextTraffic="false"', 'android:usesCleartextTraffic="true"')
if 'android:label="字字故事"' not in manifest:
    raise SystemExit('AndroidManifest.xml should name the app 字字故事.')
manifest = manifest.replace('android:label="字字故事"', 'android:label="%s"' % edition['name'])
(build / 'AndroidManifest.xml').write_text(manifest, encoding='utf-8')


def run(command):
    subprocess.run([str(part) for part in command], env=env, check=True)


run([bt / 'aapt2', 'compile', '--dir', build / 'res', '-o', build / 'resources.zip'])
link = [bt / 'aapt2', 'link', '-o', build / 'unsigned.apk', '--manifest', build / 'AndroidManifest.xml', '-I', android,
        '--java', build / 'generated', '-A', build / 'assets', build / 'resources.zip']
if edition['package'] != 'app.zizistories':
    # The Java code keeps its package; only the installed app id changes.
    link[2:2] = ['--rename-manifest-package', edition['package'], '--custom-package', 'app.zizistories']
if debug:
    link.insert(2, '--debug-mode')
run(link)
(build / 'classes').mkdir()
sources = list((project / 'src').rglob('*.java')) + list((build / 'generated').rglob('*.java'))
run([jdk / 'bin/javac', '-encoding', 'UTF-8', '-source', '8', '-target', '8', '-Xlint:-options', '-classpath', android, '-d', build / 'classes', *sources])
run([bt / 'd8', '--lib', android, '--min-api', '26', '--output', build, *list((build / 'classes').rglob('*.class'))])
with zipfile.ZipFile(build / 'unsigned.apk', 'a', zipfile.ZIP_DEFLATED) as archive:
    for dex in build.glob('classes*.dex'):
        archive.write(dex, dex.name)
run([bt / 'zipalign', '-f', '-p', '4', build / 'unsigned.apk', build / 'aligned.apk'])

# Local builds use a persistent development key kept outside the source tree's tracked files (*.jks is
# ignored). It lives in signing/, not build/: every update to the installed app must carry the same key,
# and build/ may be wiped. A key left in build/ by an earlier version is moved over.
default_keystore = root / 'signing/development.jks'
legacy_keystore = root / 'build/signing/development.jks'
if 'ZIZI_KEYSTORE' not in env and not default_keystore.exists() and legacy_keystore.exists():
    default_keystore.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(legacy_keystore), str(default_keystore))
keystore = Path(env.get('ZIZI_KEYSTORE', str(default_keystore))).expanduser()
alias = env.get('ZIZI_KEY_ALIAS', 'zizi')
if 'ZIZI_KEYSTORE' in env:
    required_path(str(keystore), 'ZIZI_KEYSTORE')
    if not env.get('ZIZI_KEYSTORE_PASSWORD'):
        raise SystemExit('Set ZIZI_KEYSTORE_PASSWORD when supplying a signing key.')
else:
    env['ZIZI_KEYSTORE_PASSWORD'] = 'android'
    keystore.parent.mkdir(parents=True, exist_ok=True)
    if not keystore.exists():
        run([jdk / 'bin/keytool', '-genkeypair', '-keystore', keystore, '-storetype', 'JKS', '-storepass:env', 'ZIZI_KEYSTORE_PASSWORD',
             '-keypass:env', 'ZIZI_KEYSTORE_PASSWORD', '-alias', alias, '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000',
             '-dname', 'CN=Zizi Stories Development, O=Local Development'])
        keystore.chmod(0o600)
version = re.search(r'android:versionName="([^"]+)"', manifest).group(1)
output = build / ('%s-%s%s.apk' % (edition['file'], version, '-debug' if debug else ''))
run([bt / 'apksigner', 'sign', '--ks', keystore, '--ks-key-alias', alias, '--ks-pass', 'env:ZIZI_KEYSTORE_PASSWORD',
     '--key-pass', 'env:ZIZI_KEYSTORE_PASSWORD', '--out', output, build / 'aligned.apk'])
run([bt / 'apksigner', 'verify', output])
run([bt / 'zipalign', '-c', '-p', '4', output])
digest = hashlib.sha256(output.read_bytes()).hexdigest()
print(json.dumps({'edition': edition_id, 'package': edition['package'], 'apk': str(output), 'bytes': output.stat().st_size, 'sha256': digest}, ensure_ascii=False))
