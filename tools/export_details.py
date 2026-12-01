"""Export synchronized three-panel case videos. Requires FFmpeg and Pillow."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
WIDTH, HEIGHT, FPS = 2560, 864, 24
PANELS = [(24, 116, 776, 672), (832, 116, 896, 672), (1760, 116, 776, 672)]
ROLES = ('source', 'cloud', 'result')
LABELS = ('ORIGINAL VIDEO', '4D SCENE + CAMERA PATHS', 'GENERATED VIEW')


def artwork(number, folder, font_path):
    base = Image.new('RGB', (WIDTH, HEIGHT), '#111814')
    draw = ImageDraw.Draw(base)
    title = ImageFont.truetype(str(font_path), 36)
    small = ImageFont.truetype(str(font_path), 18)
    label_font = ImageFont.truetype(str(font_path), 17)
    draw.text((24, 28), f'CASE {number:02d}', font=title, fill='#e5eee8')
    draw.text((24, 78), 'Original video / 3D reconstruction / Generated view', font=small, fill='#94aa9c')
    draw.text((WIDTH - 24, 45), 'ONE SHOT ANY VIEW', anchor='ra', font=small, fill='#94aa9c')
    labels = Image.new('RGBA', base.size)
    ld = ImageDraw.Draw(labels)
    for i, (x, y, w, h) in enumerate(PANELS):
        draw.rectangle((x, y, x+w-1, y+h-1), fill='#07100c')
        border = '#68947a' if i == 1 else '#3f5847'
        ld.rectangle((x, y, x+w-1, y+h-1), outline=border, width=2)
        for offset in range(66):
            alpha = round(235 * (1-offset/66))
            ld.line((x+2, y+2+offset, x+w-3, y+2+offset), fill=(7,20,16,alpha))
        text_x = x+16
        if i == 1:
            ld.ellipse((text_x, y+21, text_x+7, y+28), fill='#9ce0b5')
            text_x += 18
        ld.text((text_x, y+14), LABELS[i], font=label_font, fill='#e7f4eb')
    base_path, labels_path = folder/'base.png', folder/'labels.png'
    base.save(base_path)
    labels.save(labels_path)
    return base_path, labels_path


def export(case, args, folder):
    frames = round(case['duration'] * FPS)
    base, labels = artwork(case['number'], folder, args.font)
    output = args.output / f'case-{case["number"]:02d}-{case["slug"]}-detail.mp4'
    temporary = output.with_suffix('.partial.mp4')
    command = [args.ffmpeg, '-hide_banner', '-loglevel', 'error', '-y', '-filter_complex_threads', '2']
    for role in ROLES:
        command += ['-threads', '2', '-i', str(ROOT/'public'/case[role])]
    for png in (base, labels):
        command += ['-loop', '1', '-framerate', str(FPS), '-i', str(png)]
    filters = []
    for i, (_, _, w, h) in enumerate(PANELS):
        filters.append(
            f'[{i}:v]trim=end_frame={frames},setpts=PTS-STARTPTS,'
            f'scale={w-4}:{h-4}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,'
            f'pad={w-4}:{h-4}:(ow-iw)/2:(oh-ih)/2:color=0x07100c,setsar=1[v{i}]'
        )
    previous = '3:v'
    for i, (x, y, _, _) in enumerate(PANELS):
        filters.append(f'[{previous}][v{i}]overlay={x+2}:{y+2}:shortest=1[b{i}]')
        previous = f'b{i}'
    filters.append(f'[{previous}][4:v]overlay=0:0:shortest=1,format=yuv420p[out]')
    command += ['-filter_complex', ';'.join(filters), '-map', '[out]', '-an', '-frames:v', str(frames),
                '-r', str(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-threads', '4',
                '-movflags', '+faststart', '-metadata', f'title=CASE {case["number"]:02d} - One Shot Any View',
                str(temporary)]
    subprocess.run(command, check=True)
    # Decode the complete export and ensure it contains the full synchronized timeline.
    checked = subprocess.run([args.ffmpeg, '-hide_banner', '-loglevel', 'error', '-xerror', '-threads', '2',
                              '-i', str(temporary), '-map', '0:v:0', '-progress', 'pipe:1', '-f', 'null', '-'],
                             check=True, capture_output=True, text=True)
    decoded = [int(line.split('=')[1]) for line in checked.stdout.splitlines() if line.startswith('frame=')][-1]
    if decoded != frames:
        raise RuntimeError(f'{output.name}: expected {frames} frames, decoded {decoded}')
    temporary.replace(output)
    print(f'{output.name}: {frames} frames, {frames/FPS:.3f}s, {output.stat().st_size/1e6:.2f} MB; decode OK', flush=True)
    return {'file': output.name, 'case': case['number'], 'original_case': case['originalCase'],
            'frames': frames, 'duration': frames/FPS, 'bytes': output.stat().st_size,
            'inputs': {role: case[role] for role in ROLES}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ffmpeg', default=os.environ.get('FFMPEG_BINARY') or shutil.which('ffmpeg'))
    parser.add_argument('--font', type=Path, default=Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
    parser.add_argument('--output', type=Path, default=ROOT/'exports'/'case-details')
    parser.add_argument('--case', type=int, help='Export one displayed case number; omit for all cases.')
    args = parser.parse_args()
    if not args.ffmpeg:
        parser.error('FFmpeg not found; pass --ffmpeg /path/to/ffmpeg')
    args.output.mkdir(parents=True, exist_ok=True)
    cases = json.loads((ROOT/'public/cases.json').read_text())['cases']
    if args.case is not None:
        cases = [case for case in cases if case['number'] == args.case]
        if not cases:
            parser.error('Unknown case number')
    results = []
    with tempfile.TemporaryDirectory(prefix='case-detail-export-') as temporary:
        for case in cases:
            results.append(export(case, args, Path(temporary)))
    manifest = args.output / ('manifest.json' if args.case is None else f'manifest-case-{args.case:02d}.json')
    manifest.write_text(json.dumps({'width': WIDTH, 'height': HEIGHT, 'fps': FPS, 'audio': False,
                                    'panel_order': ROLES, 'cases': results}, indent=2)+'\n')
    if args.case is None:
        archive = args.output.parent/'one-shot-any-view-case-details.zip'
        with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_STORED) as bundle:
            for entry in results:
                bundle.write(args.output/entry['file'], entry['file'])
            bundle.write(manifest, manifest.name)
        print(f'Archive: {archive} ({archive.stat().st_size/1e6:.2f} MB)', flush=True)


if __name__ == '__main__':
    main()
