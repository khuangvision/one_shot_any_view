"""Build the standalone static website using only the Python standard library."""
import json
import shutil
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build():
    public = ROOT / 'public'
    data = json.loads((public / 'cases.json').read_text())
    assert len(data['cases']) == len({c['taskId'] for c in data['cases']}), 'Duplicate cases'
    paths = {'cases.json', 'assets/favicon.svg'}
    for case in data['cases']:
        paths.update(case[k] for k in ['source', 'result', 'poster', 'sourcePoster', 'cloud', 'cloudPoster'])
        paths.update(case.get('inline', {}).values())
        for reference in case.get('references', []):
            assert reference['type'] in ('character', 'scene'), reference
            assert reference['width'] > 0 and reference['height'] > 0, reference
            paths.add(reference['src'])
    paths.update(str(p.relative_to(public)) for p in (public / 'hero').rglob('*') if p.is_file())
    for name in paths:
        path = (public / name).resolve()
        assert path.is_relative_to(public.resolve()) and path.is_file() and not (public / name).is_symlink(), name
    out = ROOT / f'.dist-build-{time.time_ns()}'
    out.mkdir()
    try:
        for name in ['index.html', 'styles.css', 'app.js']:
            shutil.copyfile(ROOT / name, out / name)
        for name in sorted(paths):
            target = out / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(public / name, target)
        (out / '.nojekyll').touch()
        size = sum(p.stat().st_size for p in out.rglob('*') if p.is_file())
        assert all(p.stat().st_size < 95 * 1024 * 1024 for p in out.rglob('*') if p.is_file())
        published, previous = ROOT / 'dist', ROOT / f'.dist-previous-{time.time_ns()}'
        if published.exists():
            published.rename(previous)
        try:
            out.rename(published)
        except Exception:
            if previous.exists():
                previous.rename(published)
            raise
        if previous.exists():
            shutil.rmtree(previous, ignore_errors=True)
        print(f'Built {published}: {len(data["cases"])} cases, {size / 1e6:.1f} MB. All media is local.')
    finally:
        if out.exists():
            shutil.rmtree(out, ignore_errors=True)


if __name__ == '__main__':
    build()
