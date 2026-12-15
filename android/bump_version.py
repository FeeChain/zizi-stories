#!/usr/bin/env python3
"""Raise the app version and write the release notes, all in one place.

  python3 android/bump_version.py 0.2.0 --note "用户会看到的变化" [--note "再一条"] [--gz-note "千问版的变化"]

The version lives only in android/AndroidManifest.xml (versionName; versionCode goes up by one) and is
copied to package.json, to the line under 「设置」 in app/www/js/app.js and to the two download links in README.md. The notes go to android/notes/<version>.md
(the Gemini app's release) and android/notes/guangzhou/<version>.md (the Qwen app's release; --gz-note,
or the same notes when there is none).
"""
import argparse, json, re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser()
parser.add_argument('version')
parser.add_argument('--note', action='append', default=[])
parser.add_argument('--gz-note', action='append', default=[])
args = parser.parse_args()

if not re.fullmatch(r'\d+\.\d+\.\d+(-(preview|alpha|beta|rc)(\.?\d+)?)?', args.version):
    raise SystemExit('版本号要写成 0.2.0 或 0.2.0-beta 这样。')
if not args.note:
    raise SystemExit('至少写一条 --note，说明这一版有什么变化。')

readme = root / 'README.md'
linked_readme, linked = re.subn(r'(releases/download/(?:guangzhou-)?v)[^/]+(/zizi-stories(?:-guangzhou)?-)[^/]+?(\.apk)',
                                lambda m: m.group(1) + args.version + m.group(2) + args.version + m.group(3), readme.read_text(encoding='utf-8'))
if linked != 2:
    raise SystemExit(f'README.md 里应该有两个下载链接，找到 {linked} 个。')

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

app = root / 'app/www/js/app.js'
source, shown = re.subn(r"const VERSION = '[^']*';", f"const VERSION = '{args.version}';", app.read_text(encoding='utf-8'))
if shown != 1:
    raise SystemExit('app.js 里没有找到「设置」下面的版本号。')
app.write_text(source, encoding='utf-8')

readme.write_text(linked_readme, encoding='utf-8')

written = []
for folder, install, lines in [('android/notes', 'INSTALL.md', args.note), ('android/notes/guangzhou', 'INSTALL-guangzhou.md', args.gz_note or args.note)]:
    text = (root / 'android/notes' / install).read_text(encoding='utf-8').replace('{version}', args.version)
    notes = root / folder / f'{args.version}.md'
    notes.parent.mkdir(parents=True, exist_ok=True)
    notes.write_text('\n'.join(f'- {n}' for n in lines) + '\n\n' + text, encoding='utf-8')
    written.append(str(notes.relative_to(root)))
print(f'{old} → {args.version}（versionCode {code}），说明写在 {"、".join(written)}')
