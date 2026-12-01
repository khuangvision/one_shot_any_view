<div align="center">

<h1>One Shot, Any View</h1>
<h3>High-Fidelity Video Reshooting<br>with Geometry Guidance and Visual References</h3>

<p>
  Kai Huang<sup>*</sup> &nbsp; Runze Xu<sup>*</sup> &nbsp; Hui Ren &nbsp; Taiyi Wu &nbsp; Xinyuan Li &nbsp; Xun Gao<br>
  Quande Liu &nbsp; Dong Tang &nbsp; Tongtong Shen &nbsp; Xuefeng Su<sup>†</sup> &nbsp; Alan Zhao<sup>†</sup>
</p>

<p>
  <b>Online Video BU, Tencent</b><br>
  <sub><sup>*</sup> Equal contribution &nbsp;·&nbsp; <sup>†</sup> Project leads</sub>
</p>

<p>
  <a href="https://khuangvision.github.io/one_shot_any_view/"><img src="https://img.shields.io/badge/Home%20Page-Project-2563eb" alt="Visit the project home page"></a>
  <a href="https://arxiv.org/abs/2611.24253"><img src="https://img.shields.io/badge/Paper-arXiv-b31b1b" alt="Read the paper on arXiv"></a>
</p>

</div>

## Overview

**One Shot, Any View** resynthesizes a single recorded clip from a new camera — fixed or moving, with adjustable focal length — while preserving the original performance, character appearance and timing. A 3D geometry prior conditions a reference-to-video generator; training on real multi-camera footage and a geometry-anchored RoPE offset keep the output on the requested trajectory without inheriting degraded geometry. Optional character and scene references supply appearance for regions the source never shows. Videos are generated at **768P** and can be enhanced to **1440P**.

This repository hosts the **project page only**: a dependency-free static website. It does not contain the model, training, inference or dataset code, and every video, poster and reconstruction shown on the page is a precomputed asset committed locally.

## Citation

```bibtex
@article{huang2026oneshotanyview,
  title={One Shot, Any View: High-Fidelity Video Reshooting with Geometry Guidance and Visual References},
  author={Huang, Kai and Xu, Runze and Ren, Hui and Wu, Taiyi and Li, Xinyuan and Gao, Xun and Liu, Quande and Tang, Dong and Shen, Tongtong and Su, Xuefeng and Zhao, Alan},
  journal={arXiv preprint arXiv:2611.24253},
  year={2026},
  url={https://arxiv.org/abs/2611.24253}
}
```

## HomePage Build

Requires Python 3.10 or later.

```sh
python3 tools/serve.py
```

Opens <http://127.0.0.1:5180/> and builds the site first. Use `--port 8000` for another port, `--host 0.0.0.0` for a remote preview, `--prefix /osav` to mount under a URL path, or `--no-build` to serve an existing release. The server supports byte ranges for video scrubbing.

## Deploy

```sh
python3 tools/build.py
```

Upload the contents of `dist/` to any static host — GitHub Pages, object storage or a CDN. All URLs are relative, so a repository subdirectory works without configuration. Serve the site over HTTP; ES modules do not load from `file://`.

The page source is `index.html`, `styles.css` and `app.js`, with gallery data in `public/cases.json` and media in `public/`. The build copies only referenced assets and validates every path.
