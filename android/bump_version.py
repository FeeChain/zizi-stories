#!/usr/bin/env python3
"""Raise the app version and write the release notes, all in one place.

  python3 android/bump_version.py 0.2.0 --note "用户会看到的变化" [--note "再一条"]

The version lives only in android/AndroidManifest.xml (versionName; versionCode goes up by one) and is
copied to package.json. The notes go to android/notes/<version>.md, which the release uses as its text.
"""
import argparse, json, re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser()
parser.add_argument('version')
parser.add_argument('--note', action='append', default=[])
args = parser.parse_args()

if not re.fullmatch(r'\d+\.\d+\.\d+(-(preview|alpha|beta|rc)(\.?\d+)?)?', args.version):
    raise SystemExit('版本号要写成 0.2.0 或 0.2.0-beta 这样。')
if not args.note:
    raise SystemExit('至少写一条 --note，说明这一版有什么变化。')

manifest = root / 'android/AndroidManifest.xml'
text = manifest.read_text(encoding='utf-8')
old = re.search(r'android:versionName="([^"]+)"', text).group(1)
numbers = lambda v: tuple(int(n) for n in re.match(r'(\d+)\.(\d+)\.(\d+)', v).groups())
if args.version == old or numbers(args.version) < numbers(old):
    raise SystemExit(f'新版本要高于现在的 {old}。')
code = int(re.search(r'android:versionCode="(\d+)"', text).group(1)) + 1
text = re.sub(r'android:versionCode="\d+"', f'android:versionCode="{code}"', text, count=1)
text = re.sub(r'android:versionName="[^"]+"', f'android:versionName="{args.version}"', text, count=1)
manifest.write_text(text, encoding='utf-8')

package = root / 'package.json'
data = json.loads(package.read_text(encoding='utf-8'))
data['version'] = args.version
package.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

install = (root / 'android/notes/INSTALL.md').read_text(encoding='utf-8').replace('{version}', args.version)
notes = root / 'android/notes' / f'{args.version}.md'
notes.write_text('\n'.join(f'- {n}' for n in args.note) + '\n\n' + install, encoding='utf-8')
print(f'{old} → {args.version}（versionCode {code}），说明写在 {notes.relative_to(root)}')
