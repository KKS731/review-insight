"""路径与配置。密钥从项目根目录的 .env 读取（见 .env.example）。"""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
SAMPLE_DIR = DATA / "sample"
MODEL_DIR = DATA / "models"
ASPECT_DIR = DATA / "aspects"
UPLOAD_DIR = DATA / "uploads"
CACHE_DIR = DATA / "cache"

load_dotenv(ROOT / ".env")

DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "").strip()
DEEPSEEK_BASE_URL = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").strip()
DEEPSEEK_MODEL = os.getenv("DEEPSEEK_MODEL", "deepseek-chat").strip()

MAX_UPLOAD_MB = 30
MAX_UPLOAD_ROWS = 100_000
