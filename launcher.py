"""便携版启动器：双击 exe 后启动本地服务并打开浏览器，关掉窗口即退出。

打包见 scripts/package.py。开发时直接用 uvicorn 启动即可，不需要这个文件。
"""
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

HOME = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent
os.environ["REVIEW_INSIGHT_HOME"] = str(HOME)
os.environ["NLTK_DATA"] = str(HOME / "nltk_data")


def free_port(preferred: int = 8000) -> int:
    for port in [preferred, *range(8001, 8050)]:
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def open_when_ready(url: str):
    for _ in range(120):
        try:
            urllib.request.urlopen(url + "/api/health", timeout=1)
            break
        except Exception:
            time.sleep(0.5)
    print(f"已启动：{url}\n浏览器没有自动打开的话，复制上面的地址到浏览器。\n关闭这个窗口即退出。")
    webbrowser.open(url)


def main():
    import nltk
    nltk.data.path.insert(0, str(HOME / "nltk_data"))
    import uvicorn
    from backend.app.main import app

    port = free_port()
    url = f"http://127.0.0.1:{port}"
    print("正在启动评论分析，请稍候……")
    threading.Thread(target=open_when_ready, args=(url,), daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # 出错时别让窗口一闪而过
        import traceback
        traceback.print_exc()
        input(f"\n启动失败：{e}\n按回车键关闭")
