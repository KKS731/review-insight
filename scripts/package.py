"""打包便携版：PyInstaller 生成 exe，再把数据、前端、NLTK 词典放到 exe 旁边，压成 zip。

先构建前端（frontend 里 npx vite build），再运行：
    python scripts/package.py --out ../评论分析_便携版.zip [--with-env] [--extra 测试评论.xlsx ...]
--with-env 会把本地 .env（DeepSeek 密钥）一起打进去，压缩包只给信任的人。
"""
import argparse
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
APP = "评论分析"
NLTK_NEEDED = ["corpora/stopwords.zip", "corpora/wordnet.zip", "corpora/omw-1.4.zip"]

README = """评论分析 · 便携版

使用方法
  1. 双击「评论分析.exe」，会弹出一个黑色窗口，稍等几秒浏览器会自动打开。
  2. 在网页里点「上传评论文件」，或把 Excel / CSV 文件直接拖进页面。
     没有文件可以先点「用示例数据试试」，或用「测试文件」文件夹里的表格。
  3. 用完关掉黑色窗口即可退出。

说明
  · 不需要安装 Python，也不需要联网就能做统计分析；
    「选品建议」和新品类的评价方面需要联网调用 DeepSeek。
  · 上传过的文件和分析结果保存在 data\\uploads、data\\cache，删掉这两个文件夹即可清空。
  · DeepSeek 密钥写在同目录的 .env 文件里，可以换成自己的。
  · 浏览器没有自动打开时，把黑色窗口里显示的地址复制到浏览器。
"""


def nltk_root() -> Path:
    import nltk
    for p in nltk.data.path:
        if (Path(p) / "corpora" / "wordnet.zip").exists():
            return Path(p)
    sys.exit("找不到 NLTK 词典（wordnet / stopwords），先运行 nltk.download")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--with-env", action="store_true")
    ap.add_argument("--extra", nargs="*", default=[], help="放进「测试文件」文件夹的表格")
    args = ap.parse_args()

    if not (ROOT / "frontend" / "dist" / "index.html").exists():
        sys.exit("先构建前端：cd frontend && npx vite build")

    subprocess.run([
        sys.executable, "-m", "PyInstaller", str(ROOT / "launcher.py"),
        "--name", "ReviewInsight", "--noconfirm", "--console", "--clean",
        "--distpath", str(BUILD / "dist"), "--workpath", str(BUILD / "work"), "--specpath", str(BUILD),
        "--paths", str(ROOT), "--noupx",
        "--additional-hooks-dir", str(ROOT / "scripts" / "pyi_hooks"),
        "--collect-submodules", "backend",
        "--hidden-import", "sklearn.feature_extraction.text",
        "--hidden-import", "sklearn.linear_model",
        "--hidden-import", "sklearn.pipeline",
        "--hidden-import", "openpyxl",
        *[x for m in ["matplotlib", "tkinter", "gensim", "jieba", "IPython", "notebook", "pytest", "torch", "PIL", "lxml"]
          for x in ("--exclude-module", m)],
    ], check=True, cwd=ROOT)

    out_dir = BUILD / "dist" / APP
    if out_dir.exists():
        shutil.rmtree(out_dir)
    (BUILD / "dist" / "ReviewInsight").rename(out_dir)
    (out_dir / "ReviewInsight.exe").rename(out_dir / f"{APP}.exe")

    for sub in ["sample", "models", "aspects"]:
        shutil.copytree(ROOT / "data" / sub, out_dir / "data" / sub)
    shutil.copytree(ROOT / "frontend" / "dist", out_dir / "frontend" / "dist")
    src = nltk_root()
    for rel in NLTK_NEEDED:
        if (src / rel).exists():
            (out_dir / "nltk_data" / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src / rel, out_dir / "nltk_data" / rel)
    if args.with_env and (ROOT / ".env").exists():
        shutil.copy2(ROOT / ".env", out_dir / ".env")
    else:
        shutil.copy2(ROOT / ".env.example", out_dir / ".env")
    if args.extra:
        (out_dir / "测试文件").mkdir()
        for f in args.extra:
            shutil.copy2(f, out_dir / "测试文件" / Path(f).name)
    (out_dir / "使用说明.txt").write_text(README, encoding="utf-8-sig")

    out = Path(args.out).resolve()
    out.unlink(missing_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for f in sorted(out_dir.rglob("*")):
            if f.is_file():
                z.write(f, Path(APP) / f.relative_to(out_dir))
    print(f"→ {out}  {out.stat().st_size / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
