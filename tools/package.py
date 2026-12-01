"""Package a portable source checkout with every referenced asset."""
import argparse
import zipfile
from pathlib import Path
from build import ROOT, build

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
build()
args.output.parent.mkdir(parents=True, exist_ok=True)
source = ['index.html', 'styles.css', 'app.js', 'README.md', '.gitignore', 'package.json',
          '.github/workflows/pages.yml', 'cases.selection.json']
source += [str(p.relative_to(ROOT)) for p in (ROOT / 'tools').glob('*.py')]
with zipfile.ZipFile(args.output, 'w') as archive:
    for name in source:
        archive.write(ROOT / name, name, compress_type=zipfile.ZIP_DEFLATED)
    for path in sorted((ROOT / 'dist').rglob('*')):
        if not path.is_file():
            continue
        relative = path.relative_to(ROOT / 'dist')
        if relative.parts[0] not in ['assets', 'media', 'hero', 'cases.json']:
            continue
        compression = zipfile.ZIP_STORED if path.suffix in ['.mp4', '.jpg', '.webp', '.gz'] else zipfile.ZIP_DEFLATED
        archive.write(path, Path('public') / relative, compress_type=compression)
with zipfile.ZipFile(args.output) as archive:
    assert archive.testzip() is None
print(f'Packaged {args.output}: {args.output.stat().st_size / 1e6:.1f} MB')
